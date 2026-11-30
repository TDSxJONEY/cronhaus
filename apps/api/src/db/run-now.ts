/**
 * Run-now with an optional idempotency key.
 *
 * A client that retries a request cannot tell whether the first attempt landed, so
 * the server has to remember it: the same key inside the window returns the run the
 * first attempt created, rather than starting a second one. The window is 24 hours.
 *
 * The whole claim is one transaction. If two requests carrying the same key arrive
 * together, the unique index on (job_id, key) lets exactly one of them insert: the
 * loser deletes the run it had just created and returns the winner's, so a race
 * produces one run instead of two.
 */

import type { Pool, PoolClient } from "pg";
import type { RequestSnapshot, RunRow } from "@cronhaus/core";
import { enqueueRun } from "./runs.js";
import { snapshotFor } from "../scheduler/scheduler.js";
import type { JobRow } from "./jobs.js";

export const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const IDEMPOTENCY_HEADER = "idempotency-key";

export interface RunNowResult {
  readonly run: RunRow;
  /** True when this response returns a run an earlier request created. */
  readonly deduped: boolean;
  /** The run this request created, when it did not dedupe. */
  readonly created: boolean;
}

function windowStart(now: Date): Date {
  return new Date(now.getTime() - IDEMPOTENCY_WINDOW_MS);
}

/**
 * Start a run for `jobId`, honouring `key` when one is given.
 *
 * Without a key there is nothing to remember, so every call starts a run — which is
 * correct for a manual "run now" and wrong for an automated retry, which is why the
 * key exists.
 */
export async function runNow(
  pool: Pool,
  input: { jobId: string; key: string | null; job: JobRow; snapshot?: RequestSnapshot; now?: Date },
): Promise<RunNowResult> {
  const now = input.now ?? new Date();
  const snapshot = input.snapshot ?? snapshotFor(input.job);

  if (input.key === null || input.key.trim() === "") {
    const run = await enqueueRun(pool, {
      jobId: input.jobId,
      scheduledFor: now,
      requestSnapshot: snapshot,
    });
    return { run, deduped: false, created: true };
  }

  const key = input.key.trim();
  const client = await pool.connect();
  try {
    await client.query("begin");

    // A live record for this key wins immediately.
    const existing = await client.query<{ run_id: string }>(
      "select run_id from idempotency_keys where job_id = $1 and key = $2 and created_at > $3",
      [input.jobId, key, windowStart(now)],
    );
    if (existing.rows[0] !== undefined) {
      const run = await readRun(client, existing.rows[0].run_id);
      if (run !== null) {
        await client.query("commit");
        return { run, deduped: true, created: false };
      }
    }

    // A stale record would otherwise block the unique index forever.
    await client.query(
      "delete from idempotency_keys where job_id = $1 and key = $2 and created_at <= $3",
      [input.jobId, key, windowStart(now)],
    );

    const created = await enqueueRun(client as unknown as Pool, {
      jobId: input.jobId,
      scheduledFor: now,
      requestSnapshot: snapshot,
    });

    const claim = await client.query(
      `insert into idempotency_keys (job_id, key, run_id) values ($1, $2, $3)
       on conflict (job_id, key) do nothing`,
      [input.jobId, key, created.id],
    );
    if (claim.rowCount === 0) {
      // Someone else won the race: take their run, discard the duplicate we made.
      await client.query("delete from runs where id = $1", [created.id]);
      const theirs = await client.query<{ run_id: string }>(
        "select run_id from idempotency_keys where job_id = $1 and key = $2",
        [input.jobId, key],
      );
      if (theirs.rows[0] !== undefined) {
        const run = await readRun(client, theirs.rows[0].run_id);
        await client.query("commit");
        if (run !== null) return { run, deduped: true, created: false };
      }
      await client.query("commit");
      return { run: created, deduped: false, created: true };
    }

    await client.query("commit");
    return { run: created, deduped: false, created: true };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function readRun(client: import("pg").PoolClient, id: string): Promise<RunRow | null> {
  const { rows } = await client.query(
    `select id, job_id, attempt, state, scheduled_for, started_at, finished_at, lease_expires_at,
            locked_by, duration_ms, http_status, request_snapshot, response_preview, error_kind,
            error_message, created_at
       from runs where id = $1`,
    [id],
  );
  if (rows[0] === undefined) return null;
  const row = rows[0];
  return {
    id: row.id,
    jobId: row.job_id,
    attempt: Number(row.attempt),
    state: row.state,
    scheduledFor: new Date(row.scheduled_for),
    startedAt: row.started_at === null ? null : new Date(row.started_at),
    finishedAt: row.finished_at === null ? null : new Date(row.finished_at),
    leaseExpiresAt: row.lease_expires_at === null ? null : new Date(row.lease_expires_at),
    lockedBy: row.locked_by,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    httpStatus: row.http_status === null ? null : Number(row.http_status),
    requestSnapshot: row.request_snapshot ?? null,
    responsePreview: row.response_preview,
    errorKind: row.error_kind,
    errorMessage: row.error_message,
    createdAt: new Date(row.created_at),
  };
}