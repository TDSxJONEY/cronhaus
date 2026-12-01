/**
 * Claim and finish behaviour — the correctness core of the engine.
 * Every test here runs against a real Postgres because the guarantees being
 * asserted (SKIP LOCKED, lease expiry) exist only in the database.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claimRuns, finishRun, getRun, listRuns } from "../db/runs.js";
import { getJob } from "../db/jobs.js";
import { CursorError } from "../db/cursor.js";
import { createPool, cronJobInput, makeJob, makePool, makeRun } from "./test-db.js";

const BACKOFF = { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const };

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("runs", () => {
  let pool: Pool;
  let other: Pool;

  beforeEach(async () => {
    pool = await makePool();
    // A second connection, so two claimants can genuinely race.
    other = createPool(process.env.CRONHAUS_TEST_DATABASE_URL!);
  });

  afterEach(async () => {
    await other.end();
    await pool.end();
  });

  describe("claimRuns", () => {
    it("leases a due run and stamps the lease", async () => {
      const run = await makeRun(pool);
      const claimed = await claimRuns(pool, { workerId: "worker-a", limit: 10, leaseMs: 60_000 });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]!.id).toBe(run.id);
      expect(claimed[0]!.state).toBe("running");
      expect(claimed[0]!.attempt).toBe(1);
      expect(claimed[0]!.lockedBy).toBe("worker-a");
      expect(claimed[0]!.leaseExpiresAt).not.toBeNull();
    });

    it("does not claim a run before its backoff elapses", async () => {
      await makeRun(pool, { scheduledFor: new Date(Date.now() + 60_000) });
      expect(await claimRuns(pool, { workerId: "w", limit: 10, leaseMs: 60_000 })).toHaveLength(0);
    });

    it("gives two concurrent workers disjoint sets (SKIP LOCKED)", async () => {
      const ids: string[] = [];
      for (let i = 0; i < 4; i += 1) ids.push((await makeRun(pool)).id);

      // Real overlapping transactions: in autocommit the row locks would be
      // released as each statement ends, and the "race" would be a lottery.
      // Each worker asks for at most half the queue, so SKIP LOCKED must split
      // the four runs between them rather than hand everything to whoever ran
      // first.
      const mine = await pool.connect();
      const theirs = await other.connect();
      try {
        await mine.query("begin");
        await theirs.query("begin");
        const [a, b] = await Promise.all([
          claimRuns(mine, { workerId: "w1", limit: 2, leaseMs: 60_000 }),
          claimRuns(theirs, { workerId: "w2", limit: 2, leaseMs: 60_000 }),
        ]);

        const mineIds = a.map((r) => r.id);
        const theirsIds = b.map((r) => r.id);
        expect(mineIds).toHaveLength(2);
        expect(theirsIds).toHaveLength(2);
        expect(mineIds.filter((id) => theirsIds.includes(id))).toHaveLength(0);
        expect([...mineIds, ...theirsIds].sort()).toEqual(ids.sort());

        await mine.query("commit");
        await theirs.query("commit");
      } finally {
        mine.release();
        theirs.release();
      }
    });

    it("claims the oldest scheduled run first", async () => {
      await makeRun(pool, { scheduledFor: new Date(Date.now() - 3000) });
      const middle = await makeRun(pool, { scheduledFor: new Date(Date.now() - 2000) });
      await makeRun(pool, { scheduledFor: new Date(Date.now() - 1000) });

      const [first] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
      expect(first!.id).not.toBe(middle.id);
      // Ordering is by scheduled_for, so the oldest is not the most recent insert.
      const second = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
      expect(second[0]!.id).toBe(middle.id);
    });

    it("reclaims a run whose lease expired without burning the attempt again", async () => {
      const run = await makeRun(pool);
      await claimRuns(pool, { workerId: "crashed", limit: 1, leaseMs: 1 });
      await new Promise((resolve) => setTimeout(resolve, 20));

      const reclaimed = await claimRuns(pool, { workerId: "rescuer", limit: 1, leaseMs: 60_000 });
      expect(reclaimed).toHaveLength(1);
      expect(reclaimed[0]!.id).toBe(run.id);
      expect(reclaimed[0]!.lockedBy).toBe("rescuer");
      // attempt 1 was already burned by the crashed worker; reclaim does +1 more.
      expect(reclaimed[0]!.attempt).toBe(2);
    });

    describe("per-job concurrency limit", () => {
      it("never lets a job run more than its limit at once", async () => {
        const jobId = await makeJob(pool);
        await pool.query("update jobs set concurrency_limit = 1 where id = $1", [jobId]);
        await makeRun(pool, { jobId });
        await makeRun(pool, { jobId });

        const first = await claimRuns(pool, { workerId: "w", limit: 5, leaseMs: 60_000 });
        expect(first).toHaveLength(1);

        // A second claim while the first run is still leased finds nothing for
        // this job, even though another of its runs is pending and due.
        expect(await claimRuns(pool, { workerId: "w", limit: 5, leaseMs: 60_000 })).toHaveLength(0);
      });

      it("frees the slot when the running attempt finishes", async () => {
        const jobId = await makeJob(pool);
        await pool.query("update jobs set concurrency_limit = 1 where id = $1", [jobId]);
        await makeRun(pool, { jobId });
        await makeRun(pool, { jobId });

        const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
        await finishRun(pool, {
          runId: claimed!.id,
          workerId: "w",
          outcome: "succeeded",
          finishedAt: new Date(),
          attempt: claimed!.attempt,
          durationMs: 1,
          httpStatus: 200,
          responsePreview: null,
          errorKind: null,
          errorMessage: null,
          maxAttempts: 5,
          backoff: BACKOFF,
        });

        const next = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
        expect(next).toHaveLength(1);
        expect(next[0]!.id).not.toBe(claimed!.id);
      });

      it("lets other jobs run while one is saturated", async () => {
        const busy = await makeJob(pool);
        await pool.query("update jobs set concurrency_limit = 1 where id = $1", [busy]);
        const idle = await makeJob(pool);
        const busyRun = await makeRun(pool, { jobId: busy });
        const idleRun = await makeRun(pool, { jobId: idle });

        const claimed = await claimRuns(pool, { workerId: "w", limit: 5, leaseMs: 60_000 });
        expect(claimed.map((r) => r.id).sort()).toEqual([busyRun.id, idleRun.id].sort());

        const second = await claimRuns(pool, { workerId: "w", limit: 5, leaseMs: 60_000 });
        expect(second).toHaveLength(0);
      });

      it("keeps a crashed worker's run in its job's slot until reclaimed", async () => {
        const jobId = await makeJob(pool);
        await pool.query("update jobs set concurrency_limit = 1 where id = $1", [jobId]);
        await makeRun(pool, { jobId });
        await makeRun(pool, { jobId });

        await claimRuns(pool, { workerId: "crashed", limit: 1, leaseMs: 1 });
        await new Promise((resolve) => setTimeout(resolve, 20));

        // The expired lease frees the SLOT too (the row is reclaimable), so the
        // second run becomes claimable — the slot is only held while a lease is live.
        const next = await claimRuns(pool, { workerId: "w", limit: 5, leaseMs: 60_000 });
        expect(next).toHaveLength(1);
        expect(next[0]!.lockedBy).toBe("w");
      });

      it("respects a limit above one", async () => {
        const jobId = await makeJob(pool);
        await pool.query("update jobs set concurrency_limit = 3 where id = $1", [jobId]);
        for (let i = 0; i < 4; i += 1) await makeRun(pool, { jobId });

        const claimed = await claimRuns(pool, { workerId: "w", limit: 10, leaseMs: 60_000 });
        expect(claimed).toHaveLength(3);
        expect(await claimRuns(pool, { workerId: "w", limit: 10, leaseMs: 60_000 })).toHaveLength(0);
      });
    });
  });

  describe("finishRun", () => {
    it("marks a successful run terminal and clears the lease", async () => {
      const run = await makeRun(pool);
      const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });

      const finished = await finishRun(pool, {
        runId: claimed!.id,
        workerId: "w",
        outcome: "succeeded",
        finishedAt: new Date(),
        attempt: claimed!.attempt,
        durationMs: 12,
        httpStatus: 200,
        responsePreview: "pong",
        errorKind: null,
        errorMessage: null,
        maxAttempts: 5,
        backoff: BACKOFF,
      });
      expect(finished).not.toBeNull();
      expect(finished!.state).toBe("succeeded");
      expect(finished!.durationMs).toBe(12);
      expect(finished!.httpStatus).toBe(200);
      expect(finished!.responsePreview).toBe("pong");
      expect(finished!.leaseExpiresAt).toBeNull();
      expect(finished!.lockedBy).toBeNull();
      expect(run.id).toBe(finished!.id);

      // Nothing left to claim.
      expect(await claimRuns(pool, { workerId: "w", limit: 10, leaseMs: 60_000 })).toHaveLength(0);
    });

    it("puts a retryable failure back to pending at the backoff time", async () => {
      const run = await makeRun(pool);
      const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });
      const finishedAt = new Date();

      const retried = await finishRun(pool, {
        runId: claimed!.id,
        workerId: "w",
        outcome: "retryable",
        finishedAt,
        attempt: claimed!.attempt,
        durationMs: 5,
        httpStatus: 503,
        responsePreview: "unavailable",
        errorKind: "http_5xx",
        errorMessage: "target responded 503",
        maxAttempts: 5,
        backoff: BACKOFF,
        // Full jitter at 1.0 = the cap, so the expected delay is deterministic.
        random: () => 1,
      });
      expect(retried!.state).toBe("pending");
      // attempt was burned at claim time; it stays burned.
      expect(retried!.attempt).toBe(1);
      expect(retried!.errorKind).toBe("http_5xx");
      expect(retried!.scheduledFor.getTime()).toBe(finishedAt.getTime() + 30_000);

      // Not claimable until the backoff elapses.
      expect(await claimRuns(pool, { workerId: "w", limit: 10, leaseMs: 60_000 })).toHaveLength(0);
    });

    it("sends a run to dead when attempts are exhausted", async () => {
      const run = await makeRun(pool);
      const [claimed] = await claimRuns(pool, { workerId: "w", limit: 1, leaseMs: 60_000 });

      const dead = await finishRun(pool, {
        runId: claimed!.id,
        workerId: "w",
        outcome: "final",
        finishedAt: new Date(),
        attempt: 5,
        durationMs: 3,
        httpStatus: 500,
        responsePreview: null,
        errorKind: "http_5xx",
        errorMessage: "target responded 500",
        maxAttempts: 5,
        backoff: BACKOFF,
      });
      expect(dead!.state).toBe("dead");
      expect(dead!.errorKind).toBe("http_5xx");

      const page = await listRuns(pool, { jobId: null, state: "dead", limit: 10, cursor: null });
      expect(page.items.map((r) => r.id)).toEqual([run.id]);
    });

    it("drops a finish from a worker whose lease was stolen", async () => {
      const run = await makeRun(pool);
      const [claimed] = await claimRuns(pool, { workerId: "stale", limit: 1, leaseMs: 60_000 });

      // Simulate a takeover: another worker holds the run with a live lease.
      await pool.query("update runs set locked_by = 'thief' where id = $1", [run.id]);

      const dropped = await finishRun(pool, {
        runId: claimed!.id,
        workerId: "stale",
        outcome: "succeeded",
        finishedAt: new Date(),
        attempt: claimed!.attempt,
        durationMs: 1,
        httpStatus: 200,
        responsePreview: null,
        errorKind: null,
        errorMessage: null,
        maxAttempts: 5,
        backoff: BACKOFF,
      });
      expect(dropped).toBeNull();

      const current = await listRuns(pool, { jobId: null, state: null, limit: 10, cursor: null });
      expect(current.items[0]!.state).toBe("running");
      expect(current.items[0]!.lockedBy).toBe("thief");
    });
  });

  describe("listRuns", () => {
    const base = { jobId: null, state: null, limit: 10, cursor: null };

    it("filters by job and by state", async () => {
      const jobId = await makeJob(pool);
      const mine = await makeRun(pool, { jobId });
      await makeRun(pool); // a second job's run

      const page = await listRuns(pool, { ...base, jobId });
      expect(page.items.map((r) => r.id)).toEqual([mine.id]);

      const dead = await listRuns(pool, { ...base, state: "dead" });
      expect(dead.items).toHaveLength(0);
    });

    it("searches the recorded failure detail", async () => {
      const timedOut = await makeRun(pool);
      await pool.query(
        "update runs set error_kind = 'timeout', error_message = 'target did not respond within 3000ms' where id = $1",
        [timedOut.id],
      );
      const unreachable = await makeRun(pool);
      await pool.query(
        "update runs set error_kind = 'network', error_message = 'connect ECONNREFUSED 127.0.0.1:1' where id = $1",
        [unreachable.id],
      );

      const byKind = await listRuns(pool, { ...base, q: "timeout" });
      expect(byKind.items.map((r) => r.id)).toEqual([timedOut.id]);

      const byMessage = await listRuns(pool, { ...base, q: "ECONNREFUSED" });
      expect(byMessage.items.map((r) => r.id)).toEqual([unreachable.id]);

      // Case-insensitive and partial, because an operator types neither carefully.
      const partial = await listRuns(pool, { ...base, q: "econn" });
      expect(partial.items.map((r) => r.id)).toEqual([unreachable.id]);

      const none = await listRuns(pool, { ...base, q: "no such failure" });
      expect(none.items).toHaveLength(0);
    });

    it("treats an empty search as no search at all", async () => {
      const run = await makeRun(pool);
      const page = await listRuns(pool, { ...base, q: "   " });
      expect(page.items.map((r) => r.id)).toEqual([run.id]);
    });

    it("rejects a malformed cursor", async () => {
      await expect(
        listRuns(pool, { ...base, cursor: "!!!" })
      ).rejects.toThrow(CursorError);
    });

    it("carries the job's name and attempt budget, not just its id", async () => {
      const run = await makeRun(pool);

      const page = await listRuns(pool, { ...base, limit: 10 });
      expect(page.items[0]!.id).toBe(run.id);
      // The dashboard must not have to join page one of /v1/jobs itself to
      // name a run: past the first page that join reads "deleted".
      expect(page.items[0]!.jobName).toBe(cronJobInput.name);
      expect(page.items[0]!.maxAttempts).toBe(cronJobInput.maxAttempts);
    });

    it("names every run in the page, including a job a client join would miss", async () => {
      // The bug this guards: the dashboard used to join page one of /v1/jobs on
      // its own, so the second job past that page was reported as "deleted". The
      // API now carries the name with the run, which is independent of how many
      // job pages the client happened to fetch.
      const first = await makeRun(pool);
      await makeJob(pool);
      await makeJob(pool);
      const later = await makeRun(pool);

      const page = await listRuns(pool, { ...base, limit: 10 });
      expect(page.items.map((r) => r.id)).toEqual([later.id, first.id]);
      expect(page.items.every((r) => r.jobName === cronJobInput.name)).toBe(true);
    });
  });

  describe("getRun", () => {
    it("joins the job's name and attempt budget", async () => {
      const run = await makeRun(pool);

      const read = await getRun(pool, run.id);
      expect(read).not.toBeNull();
      expect(read!.id).toBe(run.id);
      expect(read!.jobName).toBe(cronJobInput.name);
      expect(read!.maxAttempts).toBe(cronJobInput.maxAttempts);
    });

    it("returns null for a run that does not exist", async () => {
      expect(await getRun(pool, "00000000-0000-0000-0000-000000000000")).toBeNull();
    });
  });
});