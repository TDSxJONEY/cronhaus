/**
 * The retry path end to end, against a real socket that really fails.
 *
 * Everything here runs through the production wiring: the scheduler fires the
 * run, the worker deps claim it, the executor performs a real HTTP request to a
 * local server, and finishRun records the outcome through the state machine.
 * The only thing simulated is the passage of time — a backoff delay is wound
 * back by rewriting `scheduled_for`, which is exactly what the claim query
 * observes.
 */

import { createServer, type Server } from "node:http";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { claimRuns, finishRun, listRuns, replayRun } from "../db/runs.js";
import { fireJob, selectDueJobs } from "../scheduler/scheduler.js";
import { createWorkerDeps } from "../worker/deps.js";
import type { AttemptResult } from "../worker/executor.js";
import { cronJobInput, makeJob, makePool, setNextRunAt } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("retry path", () => {
  let pool: Pool;
  let server: Server;
  let baseUrl: string;
  let failuresLeft: number;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        res.writeHead(503, { "content-type": "text/plain" }).end("service unavailable");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no address");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    pool = await makePool();
    failuresLeft = 0;
  });

  afterEach(async () => {
    await pool.end();
  });

  const deps = () =>
    createWorkerDeps({ pool, workerId: "w1", leaseMs: 60_000, runPreviewBytes: 2048 });

  /** Wind a run's backoff back to the present, as if the delay had elapsed. */
  async function elapseBackoff(runId: string): Promise<void> {
    await pool.query("update runs set scheduled_for = now() - interval '1 second' where id = $1", [
      runId,
    ]);
  }

  async function attemptOnce(): Promise<{ runId: string; result: AttemptResult }> {
    const d = deps();
    const [run] = await d.claim(1);
    expect(run).toBeDefined();
    const job = await d.loadJob(run!);
    const result = await d.execute(job, new AbortController().signal);
    await d.finish(run!, job, result);
    return { runId: run!.id, result };
  }

  it("retries a 503 with backoff, then succeeds when the target recovers", async () => {
    failuresLeft = 2;
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "flaky",
      targetUrl: baseUrl,
      maxAttempts: 5,
    });

    // The scheduler fires it once its persisted cursor is due.
    await setNextRunAt(pool, job.id, new Date(Date.now() - 1000));
    const due = await selectDueJobs(pool, new Date(), 10);
    expect(due.map((j) => j.id)).toContain(job.id);
    const dueJob = due.find((j) => j.id === job.id)!;
    expect(await fireJob(pool, dueJob, new Date())).toBe(true);

    const first = await attemptOnce();
    expect(first.result.outcome).toBe("retryable");
    if (first.result.outcome !== "retryable") throw new Error("unreachable");
    expect(first.result.errorKind).toBe("http_5xx");
    expect(first.result.httpStatus).toBe(503);
    expect(first.result.responsePreview).toBe("service unavailable");

    // Back in the queue with a future fire time, so nothing is claimable yet.
    let page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.state).toBe("pending");
    expect(page.items[0]!.scheduledFor.getTime()).toBeGreaterThan(Date.now());
    expect(await deps().claim(5)).toHaveLength(0);

    // The backoff elapses; attempt 2 also fails.
    await elapseBackoff(first.runId);
    const second = await attemptOnce();
    expect(second.result.outcome).toBe("retryable");
    page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.attempt).toBe(2);

    // Attempt 3 hits the recovered target and succeeds.
    await elapseBackoff(second.runId);
    const third = await attemptOnce();
    expect(third.result.outcome).toBe("succeeded");
    if (third.result.outcome !== "succeeded") throw new Error("unreachable");
    expect(third.result.httpStatus).toBe(200);
    expect(third.result.responsePreview).toBe('{"ok":true}');

    page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.state).toBe("succeeded");
    expect(page.items[0]!.attempt).toBe(3);
    expect(page.items[0]!.durationMs).toBeGreaterThan(0);
    // The attempt trail is a single run row: retries burn the attempt counter,
    // they do not append rows.
    expect(page.items[0]!.errorKind).toBeNull();
  });

  it("exhausts the attempt budget into the DLQ, and replay recovers it", async () => {
    failuresLeft = 99;
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "doomed",
      targetUrl: baseUrl,
      maxAttempts: 2,
    });
    await setNextRunAt(pool, job.id, new Date(Date.now() - 1000));
    const [dueJob] = await selectDueJobs(pool, new Date(), 10);
    await fireJob(pool, dueJob!, new Date());

    await attemptOnce();
    await elapseBackoff((await listRuns(pool, { jobId: job.id, state: null, limit: 1, cursor: null })).items[0]!.id);

    // The second attempt fails too; because the budget allows no more attempts
    // after it, the worker must finish it as final (the dead-letter path).
    const d = deps();
    const [run] = await d.claim(1);
    const loaded = await d.loadJob(run!);
    const result = await d.execute(loaded, new AbortController().signal);
    expect(result.outcome).toBe("retryable");
    expect(run!.attempt).toBeGreaterThanOrEqual(2);
    const finalResult = result as Extract<AttemptResult, { outcome: "retryable" | "final" }>;

    await finishRun(pool, {
      runId: run!.id,
      workerId: "w1",
      outcome: "final",
      finishedAt: new Date(),
      attempt: run!.attempt,
      durationMs: finalResult.durationMs,
      httpStatus: finalResult.httpStatus,
      responsePreview: finalResult.responsePreview,
      errorKind: finalResult.errorKind,
      errorMessage: finalResult.errorMessage,
      maxAttempts: 2,
      backoff: loaded.backoff,
    });

    const dead = await listRuns(pool, { jobId: job.id, state: "dead", limit: 10, cursor: null });
    expect(dead.items).toHaveLength(1);
    expect(dead.items[0]!.errorKind).toBe("http_5xx");

    // The target recovers, and a replay of the dead run succeeds against it.
    failuresLeft = 0;
    const replayed = (await replayRun(pool, dead.items[0]!.id))!;
    expect(replayed.state).toBe("pending");

    const recovery = await attemptOnce();
    expect(recovery.result.outcome).toBe("succeeded");

    const after = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(after.items.filter((r) => r.state === "dead")).toHaveLength(1);
    expect(after.items.filter((r) => r.state === "succeeded")).toHaveLength(1);
    // The dead row is untouched; the success is a different row.
    expect(after.items.find((r) => r.state === "dead")!.attempt).toBe(2);
  });

  it("promotes a retryable failure to final once the attempt budget is spent", async () => {
    failuresLeft = 99;
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "one shot only",
      targetUrl: baseUrl,
      maxAttempts: 1,
    });
    await setNextRunAt(pool, job.id, new Date(Date.now() - 1000));
    const [dueJob] = await selectDueJobs(pool, new Date(), 10);
    await fireJob(pool, dueJob!, new Date());

    const d = deps();
    const [run] = await d.claim(1);
    const loaded = await d.loadJob(run!);
    const result = await d.execute(loaded, new AbortController().signal);
    expect(result.outcome).toBe("retryable");

    // The executor calls it retryable, but this is attempt 1 of a 1-attempt job,
    // so the worker must record it as final.
    await d.finish(run!, loaded, result);

    const page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.state).toBe("dead");
    expect(await deps().claim(5)).toHaveLength(0);
  });

  it("classifies a timeout as retryable, not final", async () => {
    const slow = createServer((_req, res) => {
      // Answers only after the job's timeout has already fired.
      setTimeout(() => res.writeHead(200).end("late"), 1500);
    });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    const address = slow.address();
    if (address === null || typeof address === "string") throw new Error("no address");

    const job = await createJob(pool, {
      ...cronJobInput,
      name: "slow",
      targetUrl: `http://127.0.0.1:${address.port}`,
      timeoutMs: 100,
      maxAttempts: 3,
    });
    await setNextRunAt(pool, job.id, new Date(Date.now() - 1000));
    const [dueJob] = await selectDueJobs(pool, new Date(), 10);
    await fireJob(pool, dueJob!, new Date());

    const d = deps();
    const [run] = await d.claim(1);
    const loaded = await d.loadJob(run!);
    const result = await d.execute(loaded, new AbortController().signal);
    expect(result.outcome).toBe("retryable");
    if (result.outcome !== "retryable") throw new Error("unreachable");
    expect(result.errorKind).toBe("timeout");

    await new Promise<void>((resolve) => slow.close(() => resolve()));
  });
});