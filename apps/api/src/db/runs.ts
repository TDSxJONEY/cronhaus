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

import type { Pool, PoolClient } from "pg";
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
  };
}

const CLAIM_SQL = `
  update runs
     set state = 'running',
         locked_by = $1,
         attempt = attempt + 1,
         lease_expires_at = now() + ($2::int * interval '1 millisecond')
   where id in (
     select id from runs
      where (state = 'pending' and scheduled_for <= now())
         or (state = 'running' and lease_expires_at < now())
      order by scheduled_for
      for update skip locked
      limit $3 )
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
 * Two properties make this the queue:
 *   - `scheduled_for <= now()` means a run is claimable only when its retry
 *     backoff has elapsed — a run put back in the queue cannot fire instantly;
 *   - `skip locked` means two concurrent workers holding a transaction get
 *     disjoint sets.
 */
export async function claimRuns(
  db: Db,
  options: { workerId: string; limit: number; leaseMs: number },
): Promise<readonly RunRow[]> {
  const { rows } = await db.query<RawRunRow>(CLAIM_SQL, [
    options.workerId,
    options.leaseMs,
    options.limit,
  ]);
  return rows.map(toRunRow);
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
}

export interface ListRunsResult {
  readonly items: readonly RunRow[];
  readonly nextCursor: string | null;
}

/** Run history, newest first, filtered by job and state — the operator log. */
export async function listRuns(pool: Pool, filter: ListRunsFilter): Promise<ListRunsResult> {
  const decoded = filter.cursor === null ? null : decodeCursor(filter.cursor);
  const { rows } = await pool.query<RawRunRow>(
    `select * from runs
      where ($1::uuid is null or job_id = $1)
        and ($2::text is null or state = $2)
        and ($3::timestamptz is null or (created_at, id) < ($3::timestamptz, $4::uuid))
      order by created_at desc, id desc
      limit $5`,
    [
      filter.jobId,
      filter.state,
      decoded?.createdAt ?? null,
      decoded?.id ?? null,
      filter.limit,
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