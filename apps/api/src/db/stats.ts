/**
 * Overview aggregations.
 *
 * The dashboard's first screen answers four questions — how many jobs are live,
 * what happened recently, how often it worked, and how deep the dead-letter queue
 * is. Those are aggregates over the same tables, not new state, so they are read
 * fresh each time rather than cached: a stale counter is worse than a slow query
 * on a table this size.
 */

import type { Pool } from "pg";

export interface RunHourBucket {
  readonly hour: Date;
  readonly succeeded: number;
  readonly dead: number;
  readonly inFlight: number;
}

export interface OverviewStats {
  readonly activeJobs: number;
  readonly runs24h: number;
  readonly succeeded24h: number;
  readonly terminal24h: number;
  /** Null while nothing has finished in the window — a rate over zero runs is a lie. */
  readonly successRate: number | null;
  readonly deadLetterDepth: number;
  readonly buckets: readonly RunHourBucket[];
  readonly nextRuns: readonly { id: string; name: string; nextRunAt: Date }[];
  readonly recentRuns: readonly {
    id: string;
    jobId: string;
    jobName: string;
    state: string;
    httpStatus: number | null;
    errorKind: string | null;
    durationMs: number | null;
    finishedAt: Date | null;
  }[];
}

const WINDOW = "24 hours";

export async function readOverviewStats(pool: Pool): Promise<OverviewStats> {
  const [activeJobs, runs24h, terminal, deadLetter, buckets, nextRuns, recentRuns] =
    await Promise.all([
      pool.query<{ count: string }>("select count(*) from jobs where enabled"),
      pool.query<{ count: string }>(
        "select count(*) from runs where created_at > now() - $1::interval",
        [WINDOW],
      ),
      pool.query<{ succeeded: string; dead: string }>(
        `select count(*) filter (where state = 'succeeded') as succeeded,
                count(*) filter (where state = 'dead') as dead
           from runs
          where created_at > now() - $1::interval
            and state in ('succeeded', 'dead')`,
        [WINDOW],
      ),
      pool.query<{ count: string }>("select count(*) from runs where state = 'dead'"),
      pool.query<{ hour: Date; succeeded: string; dead: string; in_flight: string }>(
        `select date_trunc('hour', created_at) as hour,
                count(*) filter (where state = 'succeeded') as succeeded,
                count(*) filter (where state = 'dead') as dead,
                count(*) filter (where state in ('pending', 'running')) as in_flight
           from runs
          where created_at > now() - $1::interval
          group by 1
          order by 1`,
        [WINDOW],
      ),
      pool.query<{ id: string; name: string; next_run_at: Date }>(
        `select id, name, next_run_at
           from jobs
          where enabled and next_run_at is not null
          order by next_run_at
          limit 5`,
      ),
      pool.query<{
        id: string;
        job_id: string;
        job_name: string;
        state: string;
        http_status: number | null;
        error_kind: string | null;
        duration_ms: number | null;
        finished_at: Date | null;
      }>(
        `select r.id, r.job_id, j.name as job_name, r.state, r.http_status,
                r.error_kind, r.duration_ms, r.finished_at
           from runs r
           join jobs j on j.id = r.job_id
          order by r.created_at desc
          limit 8`,
      ),
    ]);

  const succeeded24h = Number(terminal.rows[0]?.succeeded ?? 0);
  const dead24h = Number(terminal.rows[0]?.dead ?? 0);
  const terminal24h = succeeded24h + dead24h;

  return {
    activeJobs: Number(activeJobs.rows[0]?.count ?? 0),
    runs24h: Number(runs24h.rows[0]?.count ?? 0),
    succeeded24h,
    terminal24h,
    successRate: terminal24h === 0 ? null : succeeded24h / terminal24h,
    deadLetterDepth: Number(deadLetter.rows[0]?.count ?? 0),
    buckets: buckets.rows.map((row) => ({
      hour: new Date(row.hour),
      succeeded: Number(row.succeeded),
      dead: Number(row.dead),
      inFlight: Number(row.in_flight),
    })),
    nextRuns: nextRuns.rows.map((row) => ({
      id: row.id,
      name: row.name,
      nextRunAt: new Date(row.next_run_at),
    })),
    recentRuns: recentRuns.rows.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      jobName: row.job_name,
      state: row.state,
      httpStatus: row.http_status === null ? null : Number(row.http_status),
      errorKind: row.error_kind,
      durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
      finishedAt: row.finished_at === null ? null : new Date(row.finished_at),
    })),
  };
}