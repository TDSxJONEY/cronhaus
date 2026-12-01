/**
 * Run repository — the queue half of the engine.
 *
 * `claimRuns` is the heart of Cronhaus: one statement that atomically leases
 * work (`FOR UPDATE SKIP LOCKED`) so two workers never take the same run, and
 * an expired-lease branch so a crashed worker's run is reclaimable instantly.
 * `finishRun` is guarded by the lease holder, which is what makes a stolen run
 * safe: the stale worker's finish is silently dropped instead of corrupting the
 * new owner's attempt.
 */

import { Pool, type PoolClient } from "pg";
import {
  eventForOutcome,
  nextAttemptAt,
  transition,
  type AttemptOutcome,
  type BackoffPolicy,
  type ErrorKind,
  type RunRow,
  type RunState,
} from "@cronhaus/core";
import { decodeCursor, encodeCursor } from "./cursor.js";

interface RawRunRow {
  id: string;
  job_id: string;
  attempt: number;
  state: string;
  scheduled_for: Date;
  started_at: Date | null;
  finished_at: Date | null;
  lease_expires_at: Date | null;
  locked_by: string | null;
  duration_ms: number | null;
  http_status: number | null;
  request_snapshot: unknown;
  response_preview: string | null;
  error_kind: string | null;
  error_message: string | null;
  created_at: Date;
  /** Present only where the caller joins the jobs table for operator context. */
  job_name?: string | null;
  max_attempts?: number | string | null;
}

export function toRunRow(row: RawRunRow): RunRow {
  return {
    id: row.id,
    jobId: row.job_id,
    attempt: row.attempt,
    state: row.state as RunState,
    scheduledFor: new Date(row.scheduled_for),
    startedAt: row.started_at === null ? null : new Date(row.started_at),
    finishedAt: row.finished_at === null ? null : new Date(row.finished_at),
    leaseExpiresAt: row.lease_expires_at === null ? null : new Date(row.lease_expires_at),
    lockedBy: row.locked_by,
    durationMs: row.duration_ms,
    httpStatus: row.http_status,
    requestSnapshot: row.request_snapshot ?? null,
    responsePreview: row.response_preview,
    errorKind: row.error_kind as ErrorKind | null,
    errorMessage: row.error_message,
    createdAt: new Date(row.created_at),
    // Joined in only where the question is about a job, not about the queue —
    // the claim and finish paths never ask for either.
    ...(row.job_name === undefined ? {} : { jobName: row.job_name }),
    ...(row.max_attempts === undefined || row.max_attempts === null
      ? {}
      : { maxAttempts: Number(row.max_attempts) }),
  };
}

/**
 * The run read with its job joined in.
 *
 * `left join` rather than `join`: an orphaned run is still a run, and the
 * dashboard must show one whose job was removed rather than drop the row from
 * history. The callers learn that from `jobName === null`, which is why the API
 * sends the null through instead of substituting an "Unknown" string.
 */
const RUN_WITH_JOB_SELECT = `
  select r.*, j.name as job_name, j.max_attempts
    from runs r
    left join jobs j on j.id = r.job_id
`;

/*
 * Per-job concurrency has to be enforced from inside one statement, which rules
 * out a correlated `count(*)`: the statement's own snapshot cannot see the rows
 * it is currently updating, so a naive check would happily claim a second run of
 * a job it just leased.
 *
 * So the slot count is taken once per job (against committed rows only), each
 * candidate is ranked within its job, and only the first `free` of each are
 * claimable. That makes the cap exact even mid-statement.
 *
 * A run whose lease expired is NOT counted as running — its worker is gone, so it
 * must not hold its job's slot; instead it is a candidate like any other, ranked
 * by age, and the reclaim path gets it first.
 */
/*
 * Claiming is two statements inside one transaction, because the two guarantees
 * pull in different directions:
 *
 *  1. `FOR UPDATE SKIP LOCKED` must be taken on the `runs` rows alone. Writing it
 *     against a CTE that also reads `jobs` makes Postgres lock the jobs rows too,
 *     which serialises the scheduler against the workers.
 *  2. `concurrency_limit` cannot be a correlated count inside the UPDATE: the
 *     statement's snapshot cannot see rows it is itself changing, so a naive
 *     check would claim a second run of the job it just leased.
 *
 * So: lock the due candidates (oldest first, skipping rows another claimant
 * holds), then rank that locked set per job and start only as many as the job
 * has free slots. Slot counts are read from committed rows; a run whose lease
 * expired is not counted as running — its worker is gone, so it must not hold
 * its job's slot. Instead it is a candidate like any other, and being the oldest
 * row of its job it is ranked first, so the reclaim path gets it.
 */
const LOCK_DUE_SQL = `
  select id, job_id, scheduled_for, state, attempt
    from runs
   where (state = 'pending' and scheduled_for <= $1)
      or (state = 'running' and lease_expires_at < $1)
   order by scheduled_for, id
   for update skip locked
   limit $2
`;

const CLAIM_LOCKED_SQL = `
  with locked as (
    select * from unnest($1::uuid[], $2::uuid[], $3::timestamptz[]) as t(id, job_id, scheduled_for)
  ),
  slots as (
    select j.id as job_id,
           greatest(j.concurrency_limit - (
             select count(*)
               from runs active
              where active.job_id = j.id
                and active.state = 'running'
                and active.lease_expires_at >= now()
           ), 0) as free
      from jobs j
     where j.id in (select distinct job_id from locked)
  ),
  ranked as (
    select l.id,
           row_number() over (partition by l.job_id order by l.scheduled_for, l.id) as pos,
           s.free
      from locked l
      join slots s on s.job_id = l.job_id
  )
  update runs
     set state = 'running',
         locked_by = $4,
         attempt = attempt + 1,
         lease_expires_at = now() + ($5::int * interval '1 millisecond')
   where id in (select id from ranked where pos <= free)
   returning *
`;

/**
 * A queryable connection: the pool for normal operation, a checked-out client
 * when the caller is already inside a transaction.
 */
export type Db = Pool | PoolClient;

/**
 * Lease up to `limit` runs for `workerId`.
 *
 * Three properties make this the queue:
 *   - a run is claimable only once its backoff has elapsed, so a run put back in
 *     the queue cannot fire instantly;
 *   - two workers holding a transaction get disjoint sets (skip locked);
 *   - a job never runs more than its `concurrency_limit` at once.
 *
 * When handed a pool this opens its own transaction so the row locks are held
 * across both statements; when handed a checked-out client the caller owns the
 * transaction (that is how the race tests drive two claimants at once).
 */
export async function claimRuns(
  db: Db,
  options: { workerId: string; limit: number; leaseMs: number },
): Promise<readonly RunRow[]> {
  if (db instanceof Pool) {
    const client = await db.connect();
    try {
      await client.query("begin");
      const rows = await claimWithClient(client, options);
      await client.query("commit");
      return rows;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  return claimWithClient(db, options);
}

async function claimWithClient(
  client: PoolClient,
  options: { workerId: string; limit: number; leaseMs: number },
): Promise<readonly RunRow[]> {
  const now = new Date();
  const due = await client.query<{ id: string; job_id: string; scheduled_for: Date }>(
    LOCK_DUE_SQL,
    [now, options.limit],
  );
  if (due.rows.length === 0) return [];

  const ids = due.rows.map((row) => row.id);
  const jobIds = due.rows.map((row) => row.job_id);
  const scheduledFor = due.rows.map((row) => new Date(row.scheduled_for));

  const claimed = await client.query<RawRunRow>(CLAIM_LOCKED_SQL, [
    ids,
    jobIds,
    scheduledFor,
    options.workerId,
    options.leaseMs,
  ]);
  return claimed.rows.map(toRunRow);
}

/** Insert a pending run — the scheduler's output, the worker's input. */
export async function enqueueRun(
  pool: Pool,
  input: { jobId: string; scheduledFor: Date; requestSnapshot: unknown },
): Promise<RunRow> {
  const { rows } = await pool.query<RawRunRow>(
    `insert into runs (job_id, state, scheduled_for, request_snapshot)
     values ($1, 'pending', $2, $3)
     returning *`,
    [input.jobId, input.scheduledFor, JSON.stringify(input.requestSnapshot)],
  );
  return toRunRow(rows[0]!);
}

/**
 * Replay a dead run (ADR-003): insert a NEW pending run carrying the original's
 * request snapshot. The dead row is never touched — attempt counts, timestamps,
 * and the error trail stay exactly as they were, so the audit trail proves both
 * what failed and what was retried.
 *
 * Returns null when the run does not exist. A run that is not `dead` is refused
 * by the caller: replaying a live run would duplicate work that is still owned
 * by its lease.
 */
export async function replayRun(
  pool: Pool,
  runId: string,
  now: Date = new Date(),
): Promise<RunRow | null> {
  const original = await pool.query<RawRunRow>("select * from runs where id = $1", [runId]);
  const source = original.rows[0];
  if (source === undefined) return null;
  if (source.state !== "dead") {
    throw new RunNotReplayableError(source.state);
  }

  const { rows } = await pool.query<RawRunRow>(
    `insert into runs (job_id, state, scheduled_for, request_snapshot)
     values ($1, 'pending', $2, $3)
     returning *`,
    [
      source.job_id,
      now,
      source.request_snapshot === null ? null : JSON.stringify(source.request_snapshot),
    ],
  );
  return toRunRow(rows[0]!);
}

/** A run that is not in the dead-letter queue cannot be replayed. */
export class RunNotReplayableError extends Error {
  constructor(readonly state: string) {
    super(`run is ${state}; only dead runs can be replayed`);
    this.name = "RunNotReplayableError";
  }
}

export interface FinishRunInput {
  readonly runId: string;
  /** The worker that owns the run right now; a mismatch means the lease moved on. */
  readonly workerId: string;
  readonly outcome: AttemptOutcome;
  readonly finishedAt: Date;
  readonly attempt: number;
  readonly durationMs: number;
  readonly httpStatus: number | null;
  readonly responsePreview: string | null;
  readonly errorKind: ErrorKind | null;
  readonly errorMessage: string | null;
  readonly maxAttempts: number;
  readonly backoff: BackoffPolicy;
  readonly random?: () => number;
}

/**
 * Record an attempt outcome. Retry writes the backoff delay into `scheduled_for`
 * so the run becomes claimable again exactly when it should; a burned attempt
 * keeps its incremented count, which is what eventually drives it to `dead`.
 */
export async function finishRun(
  pool: Pool,
  input: FinishRunInput,
): Promise<RunRow | null> {
  const state = transition("running", eventForOutcome(input.outcome));
  const retry = input.outcome === "retryable";
  const scheduledFor = retry
    ? nextAttemptAt(input.attempt, input.finishedAt, input.backoff, input.random)
    : input.finishedAt;

  const { rows } = await pool.query<RawRunRow>(
    `update runs
        set state = $1,
            finished_at = $2,
            duration_ms = $3,
            http_status = $4,
            response_preview = $5,
            error_kind = $6,
            error_message = $7,
            scheduled_for = $8,
            lease_expires_at = null,
            locked_by = null
      where id = $9 and locked_by = $10 and state = 'running'
      returning *`,
    [
      state,
      input.finishedAt,
      input.durationMs,
      input.httpStatus,
      input.responsePreview,
      input.errorKind,
      input.errorMessage,
      scheduledFor,
      input.runId,
      input.workerId,
    ],
  );
  return rows[0] === undefined ? null : toRunRow(rows[0]);
}

export interface ListRunsFilter {
  readonly jobId: string | null;
  readonly state: RunState | null;
  readonly limit: number;
  readonly cursor: string | null;
  /** Optional free-text match over the recorded failure detail. */
  readonly q?: string | null;
}

export interface ListRunsResult {
  readonly items: readonly RunRow[];
  readonly nextCursor: string | null;
}

/** Read one run by id, in the same row shape every list returns. */
export async function getRun(pool: Pool, id: string): Promise<RunRow | null> {
  const { rows } = await pool.query<RawRunRow>(
    `${RUN_WITH_JOB_SELECT} where r.id = $1`,
    [id],
  );
  return rows[0] === undefined ? null : toRunRow(rows[0]);
}

/**
 * Run history, newest first, filtered by job, state, and free text.
 *
 * The text search covers what the operator actually searches for — the error kind
 * and the recorded failure detail — rather than the response preview, so a search
 * for "timeout" finds runs that timed out by kind rather than only those that
 * happened to echo the word back.
 */
export async function listRuns(pool: Pool, filter: ListRunsFilter): Promise<ListRunsResult> {
  const decoded = filter.cursor === null ? null : decodeCursor(filter.cursor);
  const { rows } = await pool.query<RawRunRow>(
    `${RUN_WITH_JOB_SELECT}
      where ($1::uuid is null or r.job_id = $1)
        and ($2::text is null or r.state = $2)
        and ($6::text is null or (
              coalesce(r.error_kind, '') || ' ' || coalesce(r.error_message, '')
            ) ilike '%' || $6 || '%')
        and ($3::timestamptz is null or (r.created_at, r.id) < ($3::timestamptz, $4::uuid))
      order by r.created_at desc, r.id desc
      limit $5`,
    [
      filter.jobId,
      filter.state,
      decoded?.createdAt ?? null,
      decoded?.id ?? null,
      filter.limit,
      filter.q === undefined || filter.q === null || filter.q.trim() === "" ? null : filter.q.trim(),
    ],
  );
  const items = rows.map(toRunRow);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length === filter.limit && last !== undefined
      ? encodeCursor({ createdAt: last.createdAt, id: last.id })
      : null;
  return { items, nextCursor };
}