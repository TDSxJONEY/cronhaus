/**
 * Replay semantics: a dead run is copied, never resurrected (ADR-003).
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob, getJob } from "../db/jobs.js";
import { claimRuns, finishRun, listRuns, replayRun, RunNotReplayableError } from "../db/runs.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { cronJobInput, makePool, makeRun } from "./test-db.js";

const BACKOFF = { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const };

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("replay", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  /** Drive a run all the way to the dead-letter queue. */
  async function deadRun(): Promise<{ run: Awaited<ReturnType<typeof makeRun>>; jobId: string }> {
    const run = await makeRun(pool);
    const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
    await finishRun(pool, {
      runId: claimed!.id,
      workerId: "w",
      outcome: "final",
      finishedAt: new Date(),
      attempt: 5,
      durationMs: 4,
      httpStatus: 500,
      responsePreview: "boom",
      errorKind: "http_5xx",
      errorMessage: "target responded 500",
      maxAttempts: 5,
      backoff: BACKOFF,
    });
    return { run, jobId: run.jobId };
  }

  it("inserts a fresh pending run carrying the original request snapshot", async () => {
    const { run, jobId } = await deadRun();

    const replayed = (await replayRun(pool, run.id))!;
    expect(replayed.id).not.toBe(run.id);
    expect(replayed.state).toBe("pending");
    expect(replayed.attempt).toBe(0);
    expect(replayed.jobId).toBe(jobId);
    expect(replayed.requestSnapshot).toEqual(run.requestSnapshot);
    expect(replayed.scheduledFor.getTime()).toBeGreaterThanOrEqual(run.createdAt.getTime());
    expect(replayed.errorKind).toBeNull();
  });

  it("never mutates the dead row", async () => {
    const { run } = await deadRun();
    await replayRun(pool, run.id);

    const page = await listRuns(pool, { jobId: null, state: null, limit: 10, cursor: null });
    const original = page.items.find((r) => r.id === run.id)!;
    expect(original.state).toBe("dead");
    expect(original.attempt).toBe(1);
    expect(original.errorKind).toBe("http_5xx");
    expect(original.errorMessage).toBe("target responded 500");
    expect(original.httpStatus).toBe(500);
    expect(original.responsePreview).toBe("boom");
    expect(original.lockedBy).toBeNull();
  });

  it("can be replayed repeatedly, each time as a new run", async () => {
    const { run } = await deadRun();
    const first = (await replayRun(pool, run.id))!;
    const second = (await replayRun(pool, run.id))!;
    expect(first.id).not.toBe(second.id);

    const page = await listRuns(pool, { jobId: null, state: null, limit: 10, cursor: null });
    expect(page.items.filter((r) => r.state === "pending")).toHaveLength(2);
    expect(page.items.filter((r) => r.state === "dead")).toHaveLength(1);
  });

  it("replays a run whose job no longer exists as null or a copy", async () => {
    const { run, jobId } = await deadRun();
    await getJob(pool, jobId);
    const job = await createJob(pool, { ...cronJobInput, name: "doomed" });
    const orphan = await makeRun(pool, { jobId: job.id });
    const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
    expect(claimed!.id).toBe(orphan.id);
    // The job row is deleted: the cascade removes its runs, so the replay has
    // nothing to copy.
    await pool.query("delete from jobs where id = $1", [job.id]);
    expect(await replayRun(pool, orphan.id)).toBeNull();
  });

  it("refuses to replay a run that is not dead", async () => {
    const pending = await makeRun(pool);
    await expect(replayRun(pool, pending.id)).rejects.toThrow(RunNotReplayableError);

    // Claim by asking for one run and reading the row it actually leased, rather
    // than assuming the claim took the row this test just inserted.
    const succeeded = await makeRun(pool);
    const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
    const finished = (await finishRun(pool, {
      runId: claimed!.id,
      workerId: "w",
      outcome: "succeeded",
      finishedAt: new Date(),
      attempt: claimed!.attempt,
      durationMs: 2,
      httpStatus: 200,
      responsePreview: "ok",
      errorKind: null,
      errorMessage: null,
      maxAttempts: 5,
      backoff: BACKOFF,
    }))!;
    expect(finished.state).toBe("succeeded");
    await expect(replayRun(pool, finished.id)).rejects.toThrow(/only dead runs can be replayed/);

    // A run that is running under an active lease is owned by its worker, so a
    // replay request for it must be refused rather than duplicate the work.
    await makeRun(pool);
    const [leased] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
    expect(leased!.state).toBe("running");
    await expect(replayRun(pool, leased!.id)).rejects.toThrow(RunNotReplayableError);
  });

  it("returns null for an unknown run", async () => {
    expect(await replayRun(pool, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  describe("HTTP route", () => {
    const server = () =>
      buildServer({
        config: loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" }),
        pool,
        logger: false,
      });

    it("returns 201 with the new run", async () => {
      const { run } = await deadRun();
      const app = server();
      const response = await app.inject({ method: "POST", url: `/v1/runs/${run.id}/replay` });
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.run.state).toBe("pending");
      expect(body.run.id).not.toBe(run.id);
      expect(body.run.requestSnapshot).toMatchObject({ targetUrl: cronJobInput.targetUrl });
      await app.close();
    });

    it("returns 409 for a run that is not in the DLQ", async () => {
      const pending = await makeRun(pool);
      const app = server();
      const response = await app.inject({ method: "POST", url: `/v1/runs/${pending.id}/replay` });
      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe("conflict");
      await app.close();
    });

    it("returns 404 for an unknown run and 400 for a malformed id", async () => {
      const app = server();
      const missing = await app.inject({
        method: "POST",
        url: "/v1/runs/00000000-0000-0000-0000-000000000000/replay",
      });
      expect(missing.statusCode).toBe(404);

      const malformed = await app.inject({ method: "POST", url: "/v1/runs/nope/replay" });
      expect(malformed.statusCode).toBe(400);
      await app.close();
    });
  });
});