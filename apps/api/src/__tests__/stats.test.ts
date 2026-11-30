/**
 * Overview aggregates.
 *
 * The interesting property is that they agree with each other: a run counted in
 * the 24h total must also appear in a bucket, and the success rate is over
 * terminal runs only — a pending run is not a failure.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { claimRuns, enqueueRun, finishRun } from "../db/runs.js";
import { readOverviewStats } from "../db/stats.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { cronJobInput, makePool } from "./test-db.js";

const BACKOFF = { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const };

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("overview stats", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });
  const app = () => buildServer({ config, pool, logger: false });

  it("reports an empty stack as empty, not as a division by zero", async () => {
    const stats = await readOverviewStats(pool);
    expect(stats.activeJobs).toBe(0);
    expect(stats.runs24h).toBe(0);
    expect(stats.successRate).toBeNull();
    expect(stats.deadLetterDepth).toBe(0);
    expect(stats.buckets).toEqual([]);
    expect(stats.nextRuns).toEqual([]);
    expect(stats.recentRuns).toEqual([]);
  });

  it("counts jobs and their next fires", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "soon" });
    const paused = await createJob(pool, { ...cronJobInput, name: "paused", enabled: false });

    const stats = await readOverviewStats(pool);
    expect(stats.activeJobs).toBe(1);
    expect(stats.nextRuns.map((r) => r.name)).toEqual(["soon"]);
    // A paused job keeps its cursor but must not appear in the timeline.
    expect(stats.nextRuns.map((r) => r.id)).not.toContain(paused.id);
    expect(job.nextRunAt).not.toBeNull();
  });

  it("counts a succeeded run in the total, the rate, and a bucket", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "worker" });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
    await finishRun(pool, {
      runId: claimed!.id,
      workerId: "w1",
      outcome: "succeeded",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 10,
      httpStatus: 200,
      responsePreview: null,
      errorKind: null,
      errorMessage: null,
      maxAttempts: 5,
      backoff: BACKOFF,
    });

    const stats = await readOverviewStats(pool);
    expect(stats.runs24h).toBe(1);
    expect(stats.succeeded24h).toBe(1);
    expect(stats.successRate).toBe(1);
    expect(stats.buckets).toHaveLength(1);
    expect(stats.buckets[0]!.succeeded).toBe(1);
    expect(stats.recentRuns).toHaveLength(1);
    expect(stats.recentRuns[0]!.jobName).toBe("worker");
    expect(stats.recentRuns[0]!.httpStatus).toBe(200);
  });

  it("computes the success rate over terminal runs only", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "mixed" });
    for (const outcome of ["succeeded", "succeeded", "final"] as const) {
      await enqueueRun(pool, {
        jobId: job.id,
        scheduledFor: new Date(Date.now() - 1000),
        requestSnapshot: {},
      });
      const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
      await finishRun(pool, {
        runId: claimed!.id,
        workerId: "w1",
        outcome,
        finishedAt: new Date(),
        attempt: claimed!.attempt,
        durationMs: 5,
        httpStatus: outcome === "final" ? 500 : 200,
        responsePreview: null,
        errorKind: outcome === "final" ? "http_5xx" : null,
        errorMessage: null,
        maxAttempts: 1,
        backoff: BACKOFF,
      });
    }
    // A pending run in the same window must not count as a failure.
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() + 60_000),
      requestSnapshot: {},
    });

    const stats = await readOverviewStats(pool);
    expect(stats.runs24h).toBe(4);
    expect(stats.succeeded24h).toBe(2);
    expect(stats.terminal24h).toBe(3);
    expect(stats.successRate).toBeCloseTo(2 / 3, 5);
    expect(stats.deadLetterDepth).toBe(1);
    expect(stats.buckets[0]!.succeeded).toBe(2);
    expect(stats.buckets[0]!.dead).toBe(1);
    expect(stats.buckets[0]!.inFlight).toBe(1);
  });

  it("excludes runs older than the 24h window from the rate but keeps the DLQ depth", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "aged" });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: {},
    });
    const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
    await finishRun(pool, {
      runId: claimed!.id,
      workerId: "w1",
      outcome: "final",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 5,
      httpStatus: 500,
      responsePreview: null,
      errorKind: "http_5xx",
      errorMessage: "boom",
      maxAttempts: 1,
      backoff: BACKOFF,
    });
    await pool.query("update runs set created_at = created_at - interval '3 days'");

    const stats = await readOverviewStats(pool);
    expect(stats.runs24h).toBe(0);
    expect(stats.successRate).toBeNull();
    // The dead-letter queue is not a windowed view: it is everything awaiting replay.
    expect(stats.deadLetterDepth).toBe(1);
  });

  it("serves the aggregate over the API", async () => {
    const job = await createJob(pool, { ...cronJobInput, name: "served" });
    const response = await app().inject({ method: "GET", url: "/v1/stats" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.stats.activeJobs).toBe(1);
    expect(body.stats.nextRuns).toHaveLength(1);
    expect(body.stats.nextRuns[0].name).toBe("served");
    expect(job.id).toBeTypeOf("string");
  });
});