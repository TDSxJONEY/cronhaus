/**
 * Failure alerts.
 *
 * The behaviour worth pinning is the *policy*: alert on a run that died, not on
 * one that merely failed; skip when the job did not ask for alerts; and never let
 * a broken webhook take the run's record down with it.
 */

import { createServer, type Server } from "node:http";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { claimRuns, enqueueRun, finishRun, listRuns } from "../db/runs.js";
import { createWorkerDeps } from "../worker/deps.js";
import {
  alertOnRun,
  alertUrlFor,
  buildAlertPayload,
  isInCooldown,
} from "../alerts/dispatcher.js";
import { cronJobInput, makePool } from "./test-db.js";

const BACKOFF = { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const };

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("failure alerts", () => {
  let pool: Pool;
  let target: Server;
  let targetUrl: string;
  let calls: { body: string }[];

  beforeAll(async () => {
    calls = [];
    target = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        calls.push({ body: Buffer.concat(chunks).toString() });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const address = target.address();
    if (address === null || typeof address === "string") throw new Error("no address");
    targetUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => target.close(() => resolve()));
  });

  beforeEach(async () => {
    pool = await makePool();
    calls = [];
  });

  afterEach(async () => {
    await pool.end();
  });

  async function jobWithAlert(name: string): Promise<Awaited<ReturnType<typeof createJob>>> {
    const job = await createJob(pool, {
      ...cronJobInput,
      name,
      targetUrl,
      maxAttempts: 1,
      alertWebhookUrl: targetUrl,
    });
    return job;
  }

  /** Kill a run so it lands in the dead-letter queue, as a real failure would. */
  async function killRun(jobId: string) {
    const run = await enqueueRun(pool, {
      jobId,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: { targetUrl, method: "POST" as const, headers: {}, body: null },
    });
    const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
    return finishRun(pool, {
      runId: claimed!.id,
      workerId: "w1",
      outcome: "final",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 5,
      httpStatus: 500,
      responsePreview: null,
      errorKind: "http_5xx",
      errorMessage: "target responded 500",
      maxAttempts: 1,
      backoff: BACKOFF,
    });
  }

  it("builds a payload both Discord and Telegram can read", () => {
    const payload = buildAlertPayload({
      run: {
        id: "run-1",
        jobId: "job-1",
        attempt: 3,
        state: "dead",
        scheduledFor: new Date(),
        startedAt: null,
        finishedAt: null,
        leaseExpiresAt: null,
        lockedBy: null,
        durationMs: null,
        httpStatus: 500,
        requestSnapshot: null,
        responsePreview: null,
        errorKind: "http_5xx",
        errorMessage: "target responded 500",
        createdAt: new Date(),
      },
      job: {
        id: "job-1",
        name: "nightly sync",
        targetUrl: "https://example.com/x",
        method: "POST",
        headers: {},
        body: null,
        scheduleType: "cron",
        cronExpression: "0 3 * * *",
        timezone: "UTC",
        runAt: null,
        nextRunAt: null,
        enabled: true,
        timeoutMs: 30_000,
        maxAttempts: 3,
        backoff: BACKOFF,
        concurrencyLimit: 1,
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        rateLimitPerSecond: null,
        webhookToken: null,
        alertWebhookUrl: null,
      },
      jobUrl: "http://localhost:3000/jobs/job-1",
    });

    // Discord reads `content`, Telegram reads `text`. One payload, both readers.
    expect(payload.content).toBe(payload.text);
    expect(payload.text).toContain('job "nightly sync" is dead after 3 attempt(s)');
    expect(payload.text).toContain("error_kind=http_5xx");
    expect(payload.text).toContain("target responded 500");
    expect(payload.text).toContain("POST https://example.com/x");
    expect(payload.text).toContain("HTTP status: 500");
    expect(payload.text).toContain("http://localhost:3000/jobs/job-1");
    expect(JSON.parse(JSON.stringify(payload)).errorKind).toBe("http_5xx");
  });

  it("prefers the job's URL and falls back to the instance default", () => {
    const job = {
      alertWebhookUrl: "https://discord.example/webhook",
      ...({} as object),
    } as unknown as import("../db/jobs.js").JobRow;
    expect(alertUrlFor(job, "https://fallback.example")).toBe("https://discord.example/webhook");

    const bare = { alertWebhookUrl: null } as unknown as import("../db/jobs.js").JobRow;
    expect(alertUrlFor(bare, "https://fallback.example")).toBe("https://fallback.example");

    const neither = { alertWebhookUrl: "  " } as unknown as import("../db/jobs.js").JobRow;
    expect(alertUrlFor(neither, null)).toBeNull();
  });

  it("alertS on a dead run", async () => {
    const job = await jobWithAlert("alerted job");
    const dead = await killRun(job.id);
    expect(dead!.state).toBe("dead");

    const sent = await alertOnRun(
      { pool, defaultUrl: null },
      { run: dead!, job },
    );
    expect(sent).toBe(true);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body).text).toContain("alerted job");
  });

  it("does not alert a run that merely failed", async () => {
    const job = await jobWithAlert("still retrying");
    const run = await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: { targetUrl, method: "GET" as const, headers: {}, body: null },
    });
    const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
    const retried = await finishRun(pool, {
      runId: claimed!.id,
      workerId: "w1",
      outcome: "retryable",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 5,
      httpStatus: 503,
      responsePreview: null,
      errorKind: "http_5xx",
      errorMessage: "target responded 503",
      maxAttempts: 3,
      backoff: BACKOFF,
    });
    expect(retried!.state).toBe("pending");

    // A 503 that will be retried is not a failure worth waking anyone for.
    const sent = await alertOnRun({ pool, defaultUrl: null }, { run: retried!, job });
    expect(sent).toBe(false);
    expect(calls).toHaveLength(0);
    expect(run.id).toBe(retried!.id);
  });

  it("does not alert a job that asked for no alerts", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "quiet", targetUrl });
    const dead = await killRun(job.id);
    const sent = await alertOnRun({ pool, defaultUrl: null }, { run: dead!, job });
    expect(sent).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("stays quiet during the cooldown, then speaks again", async () => {
    const job = await jobWithAlert("cooldown job");
    const first = await killRun(job.id);
    expect(await alertOnRun({ pool, defaultUrl: null }, { run: first!, job })).toBe(true);
    expect(calls).toHaveLength(1);

    // A second death inside the window is the same broken job, not a new event.
    const second = await killRun(job.id);
    expect(await alertOnRun({ pool, defaultUrl: null }, { run: second!, job })).toBe(false);
    expect(calls).toHaveLength(1);

    // Age every earlier death out of the window: the second one is what would
    // otherwise suppress the third, correctly.
    await pool.query("update runs set finished_at = finished_at - interval '1 hour' where job_id = $1", [
      job.id,
    ]);
    const third = await killRun(job.id);
    expect(await alertOnRun({ pool, defaultUrl: null }, { run: third!, job })).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("counts the cooldown from the runs table, so it survives a restart", async () => {
    const job = await jobWithAlert("restart job");
    const first = await killRun(job.id);
    expect(await isInCooldown(pool, job.id)).toBe(true);

    await pool.query("update runs set finished_at = finished_at - interval '1 hour' where id = $1", [
      first!.id,
    ]);
    expect(await isInCooldown(pool, job.id)).toBe(false);
  });

  it("does not break the worker when the alert endpoint is down", async () => {
    const job = await jobWithAlert("unreachable alerter");
    // Point the job at a dead endpoint AND re-read the row, because the dispatcher
    // trusts the object it is handed — a stale row would alert the old URL.
    await pool.query("update jobs set alert_webhook_url = $1 where id = $2", [
      "http://127.0.0.1:1/nope",
      job.id,
    ]);
    const live = (await listRuns(pool, { jobId: job.id, state: null, limit: 1, cursor: null }), job);
    const stored = await pool.query<{ alert_webhook_url: string }>(
      "select alert_webhook_url from jobs where id = $1",
      [job.id],
    );
    const refreshed = { ...live, alertWebhookUrl: stored.rows[0]!.alert_webhook_url };

    const dead = await killRun(job.id);

    // Swallowed, and the run stays recorded.
    const sent = await alertOnRun({ pool, defaultUrl: null }, { run: dead!, job: refreshed });
    expect(sent).toBe(false);
    const page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items[0]!.state).toBe("dead");
  });

  it("alerts through the real worker path, once the run is recorded", async () => {
    const job = await jobWithAlert("end to end");
    // The run carries its own request snapshot, so the failing target has to be in
    // the snapshot — that is the design, not an oversight.
    const alerts: string[] = [];
    const deps = createWorkerDeps({
      pool,
      workerId: "w1",
      leaseMs: 60_000,
      runPreviewBytes: 2048,
      alerter: async (input) => {
        await alertOnRun({ pool, defaultUrl: null }, input);
        alerts.push(input.run.id);
      },
    });

    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {
        targetUrl: "http://127.0.0.1:1/unreachable",
        method: "POST" as const,
        headers: {},
        body: null,
      },
    });
    const [run] = await deps.claim(1);
    const loaded = await deps.loadJob(run!);
    const result = await deps.execute(loaded, new AbortController().signal);
    await deps.finish(run!, loaded, result);

    expect(alerts).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body).text).toContain("end to end");
  });
});