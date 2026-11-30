/**
 * The run detail read.
 *
 * It exists so one run can be inspected in full, so the assertions are about
 * completeness rather than rendering: every field the page shows is present, and
 * the shape is the camelCase row the rest of the API returns rather than the raw
 * row it used to be.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { claimRuns, enqueueRun, finishRun, getRun } from "../db/runs.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import type { RequestSnapshot } from "@cronhaus/core";
import { cronJobInput, makePool } from "./test-db.js";

const BACKOFF = { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const };
const SNAPSHOT: RequestSnapshot = {
  targetUrl: "https://example.com/webhook",
  method: "POST",
  headers: { "content-type": "application/json" },
  body: { event: "payment.succeeded", id: 7 },
};

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("run detail", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });

  async function finishedRun() {
    const job = await createJob(pool, { ...cronJobInput, name: "inspected" });
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: SNAPSHOT,
    });
    const [claimed] = await claimRuns(pool, { workerId: "w1", limit: 1, leaseMs: 60_000 });
    return finishRun(pool, {
      runId: claimed!.id,
      workerId: "w1",
      outcome: "final",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 42,
      httpStatus: 500,
      responsePreview: '{"error":"upstream"}',
      errorKind: "http_5xx",
      errorMessage: "target responded 500",
      maxAttempts: 1,
      backoff: BACKOFF,
    });
  }

  it("reads back every field the detail page shows", async () => {
    const run = (await finishedRun())!;
    const read = (await getRun(pool, run.id))!;

    expect(read.requestSnapshot).toEqual(SNAPSHOT);
    expect(read.responsePreview).toBe('{"error":"upstream"}');
    expect(read.httpStatus).toBe(500);
    expect(read.durationMs).toBe(42);
    expect(read.errorKind).toBe("http_5xx");
    expect(read.errorMessage).toBe("target responded 500");
    expect(read.finishedAt).toBeInstanceOf(Date);
    expect(read.lockedBy).toBeNull();
  });

  it("serves camelCase over the API, like every other route", async () => {
    const run = (await finishedRun())!;
    const response = await buildServer({ config, pool, logger: false }).inject({
      method: "GET",
      url: `/v1/runs/${run.id}`,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json().run;
    expect(body.requestSnapshot).toEqual(SNAPSHOT);
    expect(body.errorKind).toBe("http_5xx");
    expect(body.jobId).toBeTypeOf("string");
    // The raw row's snake_case must not leak through.
    expect(body.error_kind).toBeUndefined();
  });

  it("404s an unknown run", async () => {
    const response = await buildServer({ config, pool, logger: false }).inject({
      method: "GET",
      url: "/v1/runs/00000000-0000-0000-0000-000000000000",
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("not_found");
  });
});