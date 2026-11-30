/**
 * Scheduler tests. The no-double-fire guarantee is the one property in this
 * system that cannot be verified by reading the code, so it is driven directly:
 * the same job fired twice from two racing cursors must produce exactly one run.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob, getJob, type JobRow } from "../db/jobs.js";
import { listRuns } from "../db/runs.js";
import { Scheduler, fireJob, nextCursorFor, selectDueJobs, snapshotFor } from "../scheduler/scheduler.js";
import { cronJobInput, makeJob, makePool, setNextRunAt } from "./test-db.js";

const past = new Date(Date.now() - 60_000);

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("scheduler", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  describe("fireJob", () => {
    it("inserts a run and advances the cursor in one transaction", async () => {
      const jobId = await makeJob(pool);
      const job = (await getJob(pool, jobId))!;
      const originalCursor = job.nextRunAt!;

      const fired = await fireJob(pool, job, new Date());
      expect(fired).toBe(true);

      const runs = await listRuns(pool, { jobId, state: null, limit: 10, cursor: null });
      expect(runs.items).toHaveLength(1);
      expect(runs.items[0]!.state).toBe("pending");
      expect(runs.items[0]!.requestSnapshot).toMatchObject({ targetUrl: job.targetUrl });

      const advanced = (await getJob(pool, jobId))!;
      expect(advanced.nextRunAt!.getTime()).toBeGreaterThan(originalCursor.getTime());
      expect(advanced.version).toBe(job.version + 1);
    });

    it("never double-fires: a second fire with the stale cursor is refused", async () => {
      const jobId = await makeJob(pool);
      const job = (await getJob(pool, jobId))!;

      // Two racing schedulers read the same cursor value before either writes.
      const [first, second] = await Promise.all([
        fireJob(pool, job, new Date(Date.now() - 1000)),
        fireJob(pool, job, new Date(Date.now() - 1000)),
      ]);

      const fired = [first, second].filter(Boolean);
      expect(fired).toHaveLength(1);

      const runs = await listRuns(pool, { jobId, state: null, limit: 10, cursor: null });
      expect(runs.items).toHaveLength(1);
    });

    it("also refuses a fire when the job is already past its new cursor", async () => {
      const jobId = await makeJob(pool);
      const job = (await getJob(pool, jobId))!;
      await fireJob(pool, job, new Date());

      // A restart replays the tick with the cursor it had before the first fire.
      expect(await fireJob(pool, job, new Date())).toBe(false);
      const runs = await listRuns(pool, { jobId, state: null, limit: 10, cursor: null });
      expect(runs.items).toHaveLength(1);
    });

    it("consumes a one-off job: it fires once and disables itself", async () => {
      const job = await createJob(pool, {
        ...cronJobInput,
        name: "one-shot",
        scheduleType: "once",
        cronExpression: null,
        runAt: past.toISOString(),
      });

      expect(await fireJob(pool, job, new Date())).toBe(true);

      const after = (await getJob(pool, job.id))!;
      expect(after.enabled).toBe(false);
      expect(after.nextRunAt).toBeNull();

      const runs = await listRuns(pool, { jobId: job.id, state: null, limit: 10, cursor: null });
      expect(runs.items).toHaveLength(1);
    });

    it("returns false when there is nothing to fire", async () => {
      const jobId = await makeJob(pool);
      const job = (await getJob(pool, jobId))!;
      expect(await fireJob(pool, { ...job, nextRunAt: null }, new Date())).toBe(false);
    });

    it("fires a job whose cursor was written by Postgres, not by this scheduler", async () => {
      // A cursor written by `now()` carries microseconds. The scheduler reads it back
      // as a JavaScript Date, which cannot represent them, so a naive equality guard
      // matches nothing and the job silently never fires again.
      const jobId = await makeJob(pool);
      await pool.query("update jobs set next_run_at = now() - interval '2 minutes' where id = $1", [
        jobId,
      ]);

      const stored = await pool.query<{ microseconds: string }>(
        "select date_part('microseconds', next_run_at) as microseconds from jobs where id = $1",
        [jobId],
      );
      // Proven, not assumed: the stored value really does have sub-millisecond
      // precision (asked of Postgres, because pg's parser hands back a Date).
      expect(Number(stored.rows[0]!.microseconds) % 1000).not.toBe(0);

      const job = (await getJob(pool, jobId))!;
      expect(await fireJob(pool, job, new Date())).toBe(true);
      const runs = await listRuns(pool, { jobId, state: null, limit: 10, cursor: null });
      expect(runs.items).toHaveLength(1);
    });
  });

  describe("selectDueJobs", () => {
    it("returns only enabled jobs whose fire time has arrived, oldest first", async () => {
      const soon = await createJob(pool, { ...cronJobInput, name: "soon" });
      await setNextRunAt(pool, soon.id, new Date(Date.now() + 60_000));

      const due = await createJob(pool, { ...cronJobInput, name: "due" });
      await setNextRunAt(pool, due.id, past);

      const paused = await createJob(pool, { ...cronJobInput, name: "paused", enabled: false });
      await setNextRunAt(pool, paused.id, past);

      const jobs = await selectDueJobs(pool, new Date(), 10);
      expect(jobs.map((j) => j.id)).toEqual([due.id]);
      expect(jobs.map((j) => j.name)).not.toContain(soon.name);
      expect(jobs.map((j) => j.id)).not.toContain(paused.id);
    });

    it("locks the rows it returns, so a second scan skips them", async () => {
      const due = await createJob(pool, { ...cronJobInput });
      await setNextRunAt(pool, due.id, past);
      const client = await pool.connect();
      try {
        await client.query("begin");
        const mine = await selectDueJobs(client, new Date(), 10);
        expect(mine).toHaveLength(1);

        // A second scheduler in its own transaction must not see the locked row.
        const theirs = await selectDueJobs(pool, new Date(), 10);
        expect(theirs).toHaveLength(0);

        await client.query("commit");
      } finally {
        client.release();
      }
    });
  });

  describe("snapshot and cursor math", () => {
    it("snapshots the request at fire time", () => {
      const job = {
        id: "j",
        targetUrl: "https://example.com/x",
        method: "POST",
        headers: { "X-A": "1" },
        body: { a: 1 },
      } as unknown as JobRow;
      // The snapshot is the request itself, and carries no jobId: the run already has
      // the job's id, and duplicating it here would let the two disagree.
      expect(snapshotFor(job)).toEqual({
        targetUrl: "https://example.com/x",
        method: "POST",
        headers: { "X-A": "1" },
        body: { a: 1 },
      });
    });

    it("moves a cron cursor forward and clears a one-off", () => {
      const now = new Date();
      const cronJob = {
        scheduleType: "cron",
        cronExpression: "0 * * * *",
        timezone: "UTC",
      } as unknown as JobRow;
      expect(nextCursorFor(cronJob, now)!.getTime()).toBeGreaterThan(now.getTime());

      expect(nextCursorFor({ ...cronJob, scheduleType: "once" } as JobRow, now)).toBeNull();
      expect(nextCursorFor({ ...cronJob, scheduleType: "webhook" } as JobRow, now)).toBeNull();
      expect(nextCursorFor({ ...cronJob, cronExpression: null } as JobRow, now)).toBeNull();
    });
  });

  describe("Scheduler loop", () => {
    it("counts ticks and reports what it fired", async () => {
      const dueJobs = async () => []; // nothing due
      const scheduler = new Scheduler(
        { dueJobs, fire: async () => true, log: () => undefined },
        { tickMs: 10_000, batchSize: 10 },
      );

      expect(await scheduler.tick()).toBe(0);
      expect(scheduler.tickCount).toBe(1);

      scheduler.stop();
      scheduler.start();
      expect(scheduler.isRunning).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 30));
      scheduler.stop();
      expect(scheduler.tickCount).toBeGreaterThan(1);
    });

    it("keeps ticking after a failed pass instead of dying", async () => {
      let attempts = 0;
      const scheduler = new Scheduler(
        {
          dueJobs: async () => {
            attempts += 1;
            if (attempts === 1) throw new Error("transient db blip");
            return [];
          },
          fire: async () => true,
          log: () => undefined,
        },
        { tickMs: 5, batchSize: 10 },
      );
      scheduler.start();
      await new Promise((resolve) => setTimeout(resolve, 40));
      scheduler.stop();
      expect(attempts).toBeGreaterThan(1);
    });
  });
});
