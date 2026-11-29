/**
 * Seed tests run against a real Postgres because the guarantee asserted is a
 * transactional one: either the whole story lands, or none of it does.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { seedDemoData } from "../seed/demo.js";
import { JOB_TEMPLATES, findTemplate } from "../seed/templates.js";
import { listJobs } from "../db/jobs.js";
import { listRuns } from "../db/runs.js";
import { makePool } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("demo seed", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  it("writes the three jobs that tell the product story", async () => {
    const result = await seedDemoData(pool);
    expect(result).toEqual({ jobsCreated: 3, runsCreated: 14, skipped: false });

    const jobs = await listJobs(pool, { limit: 10, cursor: null });
    // Compared as a set: the three jobs are written in one transaction, so they
    // share a created_at and their order falls to random uuid.
    expect(jobs.items.map((j) => j.name).sort()).toEqual(
      [
        "Flaky endpoint — retries, then the DLQ",
        "Heartbeat — keep the demo alive",
        "Slow endpoint — the timeout killer",
      ],
    );
    expect(jobs.items).toHaveLength(3);
    // Every demo job is scheduled, not paused: a seeded dashboard that never moves
    // would be worse than an empty one.
    expect(jobs.items.every((j) => j.enabled)).toBe(true);
  });

  it("writes history that covers every end state", async () => {
    await seedDemoData(pool);
    const page = await listRuns(pool, { jobId: null, state: null, limit: 100, cursor: null });
    const states = new Set(page.items.map((r) => r.state));
    expect(states).toEqual(new Set(["succeeded", "dead"]));

    const kinds = new Set(page.items.map((r) => r.errorKind).filter((k) => k !== null));
    expect(kinds).toEqual(new Set(["http_5xx", "timeout"]));

    // Attempts are recorded as they would have happened, not normalised to 1.
    expect(page.items.some((r) => r.attempt === 3)).toBe(true);
    expect(page.items.some((r) => r.httpStatus === 503)).toBe(true);
    expect(page.items.some((r) => r.httpStatus === null)).toBe(true);
  });

  it("is idempotent: a second run adds nothing", async () => {
    await seedDemoData(pool);
    const second = await seedDemoData(pool);
    expect(second).toEqual({ jobsCreated: 0, runsCreated: 0, skipped: true });

    const jobs = await listJobs(pool, { limit: 10, cursor: null });
    expect(jobs.items).toHaveLength(3);
    const runs = await listRuns(pool, { jobId: null, state: null, limit: 100, cursor: null });
    expect(runs.items).toHaveLength(14);
  });

  it("does not duplicate when only some of the jobs already exist", async () => {
    const { createJob } = await import("../db/jobs.js");
    const { DEMO_JOBS } = await import("../seed/demo.js");
    await createJob(pool, {
      name: DEMO_JOBS[0]!.name,
      targetUrl: "https://example.com/mine",
      method: "GET",
      headers: {},
      body: null,
      scheduleType: "cron",
      cronExpression: DEMO_JOBS[0]!.cronExpression,
      timezone: "UTC",
      runAt: null,
      timeoutMs: 30_000,
      maxAttempts: 5,
      backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" },
      concurrencyLimit: 1,
      enabled: true,
    });

    // A job with a demo name already exists, so the seed must not touch anything:
    // the operator may have edited that job since.
    const result = await seedDemoData(pool);
    expect(result.skipped).toBe(true);

    const jobs = await listJobs(pool, { limit: 10, cursor: null });
    expect(jobs.items).toHaveLength(1);
    expect(jobs.items[0]!.targetUrl).toBe("https://example.com/mine");
  });
});

describe("job templates", () => {
  it("offers the three personal automations the project was built against", () => {
    expect(JOB_TEMPLATES.map((t) => t.id)).toEqual([
      "keep-alive",
      "job-board-alerts",
      "dsa-revision",
    ]);
  });

  it("each carries a complete, valid job payload", () => {
    for (const template of JOB_TEMPLATES) {
      expect(template.job.name).not.toBe("");
      expect(template.job.cronExpression).toMatch(/\S/);
      expect(template.job.targetUrl.startsWith("/")).toBe(true);
      expect(template.job.maxAttempts).toBeGreaterThan(0);
      expect(template.job.timeoutMs).toBeGreaterThan(0);
    }
  });

  it("looks up by id and reports a miss as undefined", () => {
    expect(findTemplate("keep-alive")?.name).toBe("Keep-alive pinger");
    expect(findTemplate("nope")).toBeUndefined();
  });
});