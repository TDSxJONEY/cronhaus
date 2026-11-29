/**
 * Scheduler.
 *
 * The scheduler is a loop over persisted `next_run_at`, not an in-memory cron:
 * every firing is one transaction that inserts the run AND advances the cursor,
 * guarded by the cursor value this scheduler read (optimistic concurrency). A
 * restart, a second scheduler instance, or a slow tick can therefore never
 * double-fire — the losing transaction matches zero rows and rolls back.
 */

import type { Pool, PoolClient } from "pg";
import { nextRunAt } from "@cronhaus/core";
import { toJobRow, type JobRow } from "../db/jobs.js";
import type { Db } from "../db/runs.js";

export interface SchedulerDeps {
  /** Lock and return the jobs whose next fire is due. */
  readonly dueJobs: (now: Date, limit: number) => Promise<readonly JobRow[]>;
  /** Fire one job; returns false when the optimistic guard lost. */
  readonly fire: (job: JobRow, now: Date) => Promise<boolean>;
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface SchedulerOptions {
  readonly tickMs: number;
  /** Jobs picked up per tick — a guard against one tick flooding the queue. */
  readonly batchSize?: number;
}

export class Scheduler {
  private running = false;
  private ticks = 0;

  constructor(
    private readonly deps: SchedulerDeps,
    private readonly options: SchedulerOptions,
  ) {}

  get tickCount(): number {
    return this.ticks;
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
  }

  /** One pass. Exposed directly so it can be tested without a timer. */
  async tick(now: Date = new Date()): Promise<number> {
    const jobs = await this.deps.dueJobs(now, this.options.batchSize ?? 50);
    let fired = 0;
    for (const job of jobs) {
      if (await this.deps.fire(job, now)) fired += 1;
    }
    this.ticks += 1;
    return fired;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        await this.tick();
      } catch (error) {
        // A failed tick must not kill the scheduler: the next one retries the
        // same due jobs, because nothing was advanced.
        this.deps.log?.("scheduler tick failed", { err: String(error) });
      }
      await new Promise((resolve) => setTimeout(resolve, this.options.tickMs));
    }
  }
}

/**
 * Lock and read due jobs. `for update skip locked` lets a second scheduler
 * instance work on a disjoint set instead of blocking on this one.
 */
export async function selectDueJobs(
  db: Db,
  now: Date,
  limit: number,
): Promise<readonly JobRow[]> {
  const { rows } = await db.query(
    `select * from jobs
      where enabled and next_run_at is not null and next_run_at <= $1
      order by next_run_at
      for update skip locked
      limit $2`,
    [now, limit],
  );
  return rows.map((row) => toJobRow(row as Parameters<typeof toJobRow>[0]));
}

/** What the worker will send — snapshotted at fire time, not at execution time. */
export function snapshotFor(job: JobRow): Record<string, unknown> {
  return {
    jobId: job.id,
    targetUrl: job.targetUrl,
    method: job.method,
    headers: job.headers,
    body: job.body ?? null,
  };
}

/**
 * The cursor after this fire: strictly later than the cursor being consumed,
 * or nothing at all for a one-off job (a consumed one-off is disabled, so it can
 * never fire twice).
 *
 * Advancing from wall-clock `now` would be a bug: a tick that runs late, or a
 * second scheduler instance firing the same due job, can compute a next time
 * that equals the cursor it just consumed — the optimistic guard would then have
 * nothing to detect, and the double-fire it exists to prevent walks right in.
 * Advancing from the consumed cursor makes the guard bite every time.
 */
export function nextCursorFor(job: JobRow, now: Date): Date | null {
  switch (job.scheduleType) {
    case "cron": {
      if (job.cronExpression === null) return null;
      const cursor = job.nextRunAt ?? null;
      const from = cursor !== null && cursor.getTime() > now.getTime() ? cursor : now;
      return nextRunAt(job.cronExpression, job.timezone, from);
    }
    case "once":
      return null;
    case "webhook":
      return null;
  }
}

/**
 * Insert the run and advance the cursor in ONE transaction, both guarded by the
 * cursor this scheduler read. If another writer advanced it first, the insert's
 * guard matches nothing and the whole transaction rolls back.
 *
 * The guard is evaluated at millisecond precision on both sides. The cursor is
 * read back as a JavaScript Date, which cannot represent the microseconds Postgres
 * stores, so comparing it directly would never match a cursor written by anything
 * other than this scheduler — and the job would silently never fire again.
 */
export async function fireJob(pool: Pool, job: JobRow, now: Date): Promise<boolean> {
  const expectedCursor = job.nextRunAt;
  if (expectedCursor === null) return false;

  const consumed = job.scheduleType === "once";
  const client = await pool.connect();
  try {
    await client.query("begin");

    const inserted = await client.query(
      `insert into runs (job_id, state, scheduled_for, request_snapshot)
       select id, 'pending', $2, $3
         from jobs
        where id = $1
          and date_trunc('milliseconds', next_run_at) = date_trunc('milliseconds', $4::timestamptz)
       returning id`,
      [job.id, now, JSON.stringify(snapshotFor(job)), expectedCursor],
    );
    if (inserted.rowCount === 0) {
      await client.query("rollback");
      return false;
    }

    const advance = await client.query(
      `update jobs
          set next_run_at = $2,
              enabled = $3,
              version = version + 1,
              updated_at = now()
        where id = $1
          and date_trunc('milliseconds', next_run_at) = date_trunc('milliseconds', $4::timestamptz)`,
      [job.id, nextCursorFor(job, now), !consumed, expectedCursor],
    );
    if (advance.rowCount === 0) {
      await client.query("rollback");
      return false;
    }

    await client.query("commit");
    return true;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}