/**
 * The worker must survive a run it cannot execute.
 *
 * A target URL that is not http(s) used to throw out of the executor, reject the
 * worker's per-run promise, and take the whole process down through an unhandled
 * rejection — Docker restarted it, the lease lapsed, and it crashed again. These
 * tests pin the behaviour that replaced it: the run is recorded as dead with its
 * own error kind, and the worker keeps serving everything else.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { claimRuns, listRuns } from "../db/runs.js";
import { enqueueRun } from "../db/runs.js";
import { createWorkerDeps } from "../worker/deps.js";
import { Worker } from "../worker/worker.js";
import { cronJobInput, makePool } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("worker resilience", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  const deps = () =>
    createWorkerDeps({ pool, workerId: "w1", leaseMs: 60_000, runPreviewBytes: 2048 });

  async function runOnce(): Promise<void> {
    const d = deps();
    const [run] = await d.claim(1);
    expect(run).toBeDefined();
    const job = await d.loadJob(run!);
    const result = await d.execute(job, new AbortController().signal);
    await d.finish(run!, job, result);
  }

  it("marks a run with a non-http target dead instead of throwing", async () => {
    // Inserted directly, exactly as a misconfigured job would arrive: the API's
    // Zod validation rejects this, but the database does not.
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "misconfigured",
      targetUrl: "https://example.com/ok",
      maxAttempts: 2,
    });
    await pool.query("update jobs set target_url = '/api/test-sink?status=200' where id = $1", [
      job.id,
    ]);
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });

    const d = deps();
    const [claimed] = await d.claim(1);
    const loaded = await d.loadJob(claimed!);
    const result = await d.execute(loaded, new AbortController().signal);

    // Classified on its own, and terminal: a misconfigured job will not self-heal.
    expect(result.outcome).toBe("final");
    if (result.outcome !== "final") throw new Error("unreachable");
    expect(result.errorKind).toBe("invalid_url");
    expect(result.errorMessage).toContain("not http(s)");

    await d.finish(claimed!, loaded, result);

    const page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.state).toBe("dead");
    expect(page.items[0]!.errorKind).toBe("invalid_url");
  });

  it("does not requeue: an invalid URL is final even with budget left", async () => {
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "misconfigured again",
      targetUrl: "https://example.com/ok",
      maxAttempts: 10,
    });
    await pool.query("update jobs set target_url = 'not-a-url' where id = $1", [job.id]);
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });

    await runOnce();

    const page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.state).toBe("dead");
    // Nothing left to claim: the run is not sitting in the queue waiting to fail again.
    expect(await deps().claim(5)).toHaveLength(0);
  });

  it("keeps processing other jobs while one is misconfigured", async () => {
    const broken = await createJob(pool, {
      ...cronJobInput,
      name: "broken",
      targetUrl: "https://example.com/ok",
    });
    await pool.query("update jobs set target_url = '/relative' where id = $1", [broken.id]);

    const healthy = await createJob(pool, {
      ...cronJobInput,
      name: "healthy",
      targetUrl: "/api/test-sink",
    });
    await pool.query("update jobs set target_url = 'http://127.0.0.1:1/x' where id = $1", [
      healthy.id,
    ]);

    await enqueueRun(pool, {
      jobId: broken.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    // A job whose target refuses connections still resolves (network error), so the
    // worker's promise chain must not be broken by its sibling.
    await enqueueRun(pool, {
      jobId: healthy.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });

    const logs: string[] = [];
    // The Worker logs through its own deps.log, so the observer is attached to the
    // object it is handed rather than to the deps factory.
    const workerDeps = {
      ...createWorkerDeps({ pool, workerId: "w", leaseMs: 60_000, runPreviewBytes: 2048 }),
      log: (message: string) => logs.push(message),
    };
    const worker = new Worker({ id: "w", concurrency: 4, idleDelayMs: 50 }, workerDeps);

    worker.start();
    await new Promise((resolve) => setTimeout(resolve, 250));
    await worker.stop();

    // Both runs resolved and were recorded: nothing was abandoned, nothing crashed.
    const brokenRuns = await listRuns(pool, { jobId: broken.id, state: null, limit: 5, cursor: null });
    const healthyRuns = await listRuns(pool, {
      jobId: healthy.id,
      state: null,
      limit: 5,
      cursor: null,
    });
    expect(brokenRuns.items[0]!.state).toBe("dead");
    expect(brokenRuns.items[0]!.errorKind).toBe("invalid_url");
    expect(healthyRuns.items[0]!.state).toBe("pending");
    expect(healthyRuns.items[0]!.errorKind).toBe("network");
    expect(logs).toContain("run finished");
  });
});