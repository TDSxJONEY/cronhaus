/**
 * The rate limit as a worker experiences it.
 *
 * Everything else in this suite tests the limiter or the worker separately; this
 * file exists because the interesting behaviour is the seam between them — that a
 * paced job's attempt is refused *before* a request is made, and that the refusal
 * is recorded as a retryable outcome rather than burning an attempt.
 */

import { createServer, type Server } from "node:http";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJob, getJob } from "../db/jobs.js";
import { claimRuns, enqueueRun, listRuns } from "../db/runs.js";
import { createWorkerDeps } from "../worker/deps.js";
import { InMemoryRateLimiter } from "../rate-limit/limiter.js";
import { cronJobInput, makePool } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("worker rate limiting", () => {
  let pool: Pool;
  let server: Server;
  let baseUrl: string;
  let calls: number;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      calls += 1;
      res.writeHead(200).end("ok");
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
    calls = 0;
  });

  afterEach(async () => {
    await pool.end();
  });

  async function runOnce(limiter: InMemoryRateLimiter, jobId: string) {
    const deps = createWorkerDeps({
      pool,
      workerId: "w1",
      leaseMs: 60_000,
      runPreviewBytes: 2048,
      rateLimiter: limiter,
    });
    const [run] = await deps.claim(1);
    const job = await deps.loadJob(run!);
    const result = await deps.execute(job, new AbortController().signal);
    await deps.finish(run!, job, result);
    return result;
  }

  it("refuses an attempt before the target is called, and records why", async () => {
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "paced",
      targetUrl: baseUrl,
      // One call every five seconds, burst of one: the second attempt cannot
      // proceed, and the wait is short enough to be worth recording as retryable.
      rateLimitPerSecond: 0.2,      alertWebhookUrl: null,
      maxAttempts: 5,
    });

    // One call every five seconds, well inside the job's 30s timeout: the second
    // attempt is refused with a wait it would be reasonable to wait out.
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });

    const limiter = new InMemoryRateLimiter();
    const first = await runOnce(limiter, job.id);
    const second = await runOnce(limiter, job.id);

    expect(first.outcome).toBe("succeeded");
    expect(second.outcome).toBe("retryable");
    if (second.outcome !== "retryable") throw new Error("unreachable");
    expect(second.errorKind).toBe("timeout");
    expect(second.errorMessage).toContain("throttled");

    // The target was called exactly once: the second attempt never opened a socket.
    expect(calls).toBe(1);

    // The refused run is back in the queue rather than dead, so it retries when the
    // bucket refills instead of burning an attempt against a deliberate rule.
    const page = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
    expect(page.items.filter((run) => run.state === "succeeded")).toHaveLength(1);
    const requeued = page.items.find((run) => run.state === "pending")!;
    expect(requeued.errorKind).toBe("timeout");
    // Deferred by the retry backoff, not due immediately: the bucket needs time.
    expect(requeued.scheduledFor.getTime()).toBeGreaterThan(Date.now());
  });

  it("does not pace a job with no limit configured", async () => {
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "unpaced",
      targetUrl: baseUrl,
      rateLimitPerSecond: null,      alertWebhookUrl: null,
    });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });

    const limiter = new InMemoryRateLimiter();
    expect((await runOnce(limiter, job.id)).outcome).toBe("succeeded");
    expect((await runOnce(limiter, job.id)).outcome).toBe("succeeded");
    expect(calls).toBe(2);
  });

  it("fails fast when the bucket can never satisfy the job's timeout", async () => {
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "too slow",
      targetUrl: baseUrl,
      timeoutMs: 1000,
      // One call per hour against a one-second timeout: waiting is pointless, so the
      // attempt must fail now rather than hold a worker for an hour.
      rateLimitPerSecond: 1 / 3600,      alertWebhookUrl: null,
      maxAttempts: 2,
    });

    const stored = (await getJob(pool, job.id))!;
    expect(stored.rateLimitPerSecond).toBeCloseTo(1 / 3600, 6);

    // The first call is allowed because a fresh bucket holds one token — that is
    // the point of a burst. It is the *second* one that has to fail fast.
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    const limiter = new InMemoryRateLimiter();
    expect((await runOnce(limiter, job.id)).outcome).toBe("succeeded");
    expect(calls).toBe(1);

    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    const started = Date.now();
    const result = await runOnce(limiter, job.id);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result.outcome).toBe("final");
    if (result.outcome !== "final") throw new Error("unreachable");
    expect(result.errorMessage).toContain("beyond the 1000ms timeout");
    // Still one call: the refused attempt never opened a socket.
    expect(calls).toBe(1);
  });

  it("uses the job's own bucket, not a shared one", async () => {
    const first = await createJob(pool, {
      ...cronJobInput,
      name: "paced one",
      targetUrl: baseUrl,
      rateLimitPerSecond: 1 / 60,      alertWebhookUrl: null,
    });
    const second = await createJob(pool, {
      ...cronJobInput,
      name: "paced two",
      targetUrl: baseUrl,
      rateLimitPerSecond: 1 / 60,      alertWebhookUrl: null,
    });
    for (const job of [first, second]) {
      await enqueueRun(pool, {
        jobId: job.id,
        scheduledFor: new Date(Date.now() - 1000),
        requestSnapshot: {},
      });
    }

    const limiter = new InMemoryRateLimiter();
    // Two different jobs each get their own first call.
    expect((await runOnce(limiter, first.id)).outcome).toBe("succeeded");
    expect((await runOnce(limiter, second.id)).outcome).toBe("succeeded");
    expect(calls).toBe(2);
  });
});
