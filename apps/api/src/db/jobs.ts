/**
 * Job repository — every SQL statement that touches the `jobs` table.
 *
 * The repository is deliberately thin: no HTTP types, no framework objects, just
 * rows in and rows out. Schedule math is delegated to @cronhaus/core.
 */

import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { nextRunAt } from "@cronhaus/core";
import type { BackoffPolicy, HttpMethod, ScheduleType } from "@cronhaus/core";
import type { JobCreateInput, JobUpdateInput } from "../http/schemas.js";
import { decodeCursor, encodeCursor } from "./cursor.js";

export interface JobRow {
  id: string;
  name: string;
  targetUrl: string;
  method: HttpMethod;
  headers: Record<string, string>;
  body: unknown;
  scheduleType: ScheduleType;
  cronExpression: string | null;
  timezone: string;
  runAt: Date | null;
  nextRunAt: Date | null;
  enabled: boolean;
  timeoutMs: number;
  maxAttempts: number;
  backoff: BackoffPolicy;
  concurrencyLimit: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  rateLimitPerSecond: number | null;
  /** The secret URL segment for inbound webhooks. Null for every other job. */
  webhookToken: string | null;
  /** Where to POST a failure alert. Null means no alert (ADR-016). */
  alertWebhookUrl: string | null;
}

interface RawJobRow {
  id: string;
  name: string;
  target_url: string;
  method: string;
  headers: Record<string, string> | null;
  body: unknown;
  schedule_type: string;
  cron_expression: string | null;
  timezone: string;
  run_at: Date | null;
  next_run_at: Date | null;
  enabled: boolean;
  timeout_ms: number;
  max_attempts: number;
  backoff: BackoffPolicy;
  concurrency_limit: number;
  version: number;
  created_at: Date;
  updated_at: Date;
  rate_limit_per_second: string | number | null;
  webhook_token: string | null;
  alert_webhook_url: string | null;
}

export function toJobRow(row: RawJobRow): JobRow {
  return {
    id: row.id,
    name: row.name,
    targetUrl: row.target_url,
    method: row.method as HttpMethod,
    headers: row.headers ?? {},
    body: row.body ?? null,
    scheduleType: row.schedule_type as ScheduleType,
    cronExpression: row.cron_expression,
    timezone: row.timezone,
    runAt: row.run_at === null ? null : new Date(row.run_at),
    nextRunAt: row.next_run_at === null ? null : new Date(row.next_run_at),
    enabled: row.enabled,
    timeoutMs: row.timeout_ms,
    maxAttempts: row.max_attempts,
    backoff: row.backoff,
    concurrencyLimit: row.concurrency_limit,
    rateLimitPerSecond: row.rate_limit_per_second === null ? null : Number(row.rate_limit_per_second),
    webhookToken: row.webhook_token,
    alertWebhookUrl: row.alert_webhook_url,
    version: row.version,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

/**
 * The scheduler's cursor for a job. Webhook-only jobs never fire on a schedule,
 * so they carry no next fire. A disabled job keeps its cursor but is filtered
 * out of the scan, and recomputes when re-enabled.
 */
export function computeNextRunAt(input: {
  scheduleType: ScheduleType;
  cronExpression: string | null;
  timezone: string;
  runAt: Date | null;
  enabled: boolean;
}, now: Date = new Date()): Date | null {
  if (!input.enabled) return null;
  switch (input.scheduleType) {
    case "cron":
      return input.cronExpression === null ? null : nextRunAt(input.cronExpression, input.timezone, now);
    case "once":
      return input.runAt === null ? null : new Date(input.runAt);
    case "webhook":
      return null;
  }
}

const INSERT_COLUMNS = [
  "name",
  "target_url",
  "method",
  "headers",
  "body",
  "schedule_type",
  "cron_expression",
  "timezone",
  "run_at",
  "next_run_at",
  "enabled",
  "timeout_ms",
  "max_attempts",
  "backoff",
  "concurrency_limit",
  "rate_limit_per_second",
  "webhook_token",
  "alert_webhook_url",
] as const;

export async function createJob(pool: Pool, input: JobCreateInput): Promise<JobRow> {
  // A webhook job is addressed by its token, so it gets one whether or not the
  // caller thought to ask. It is URL-safe by construction: it becomes part of a
  // public URL, and a token containing a slash would be a route nobody can
  // address.
  const webhookToken =
    input.scheduleType === "webhook" ? randomBytes(18).toString("base64url") : null;
  const runAt = input.runAt === null ? null : new Date(input.runAt);
  const nextRunAtValue = computeNextRunAt({
    scheduleType: input.scheduleType,
    cronExpression: input.cronExpression,
    timezone: input.timezone,
    runAt,
    enabled: input.enabled,
  });

  const values = [
    input.name,
    input.targetUrl,
    input.method,
    JSON.stringify(input.headers),
    input.body === undefined ? null : input.body,
    input.scheduleType,
    input.cronExpression,
    input.timezone,
    runAt,
    nextRunAtValue,
    input.enabled,
    input.timeoutMs,
    input.maxAttempts,
    JSON.stringify(input.backoff),
    input.concurrencyLimit,
    input.rateLimitPerSecond ?? null,
    webhookToken,
    input.alertWebhookUrl ?? null,
  ];
  const placeholders = values.map((_, index) => `$${index + 1}`).join(", ");
  const { rows } = await pool.query<RawJobRow>(
    `insert into jobs (${INSERT_COLUMNS.join(", ")}) values (${placeholders}) returning *`,
    values,
  );
  return toJobRow(rows[0]!);
}

export async function getJob(pool: Pool, id: string): Promise<JobRow | null> {
  const { rows } = await pool.query<RawJobRow>("select * from jobs where id = $1", [id]);
  return rows[0] === undefined ? null : toJobRow(rows[0]);
}

export interface ListJobsResult {
  readonly items: readonly JobRow[];
  readonly nextCursor: string | null;
}

/**
 * Keyset pagination, newest first — no offset scan as the table grows.
 * See db/cursor.ts for why the cursor is not the id.
 */
export async function listJobs(
  pool: Pool,
  options: { limit: number; cursor: string | null },
): Promise<ListJobsResult> {
  const decoded = options.cursor === null ? null : decodeCursor(options.cursor);
  const { rows } = await pool.query<RawJobRow>(
    `select * from jobs
      where ($1::timestamptz is null or (created_at, id) < ($1::timestamptz, $2::uuid))
      order by created_at desc, id desc
      limit $3`,
    [decoded?.createdAt ?? null, decoded?.id ?? null, options.limit],
  );
  const items = rows.map(toJobRow);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length === options.limit && last !== undefined
      ? encodeCursor({ createdAt: last.createdAt, id: last.id })
      : null;
  return { items, nextCursor };
}

/** Field mapping for updates: camelCase input -> snake_case columns. */
const UPDATE_COLUMNS: Record<keyof Omit<JobUpdateInput, "id">, string> = {
  name: "name",
  targetUrl: "target_url",
  method: "method",
  headers: "headers",
  body: "body",
  scheduleType: "schedule_type",
  cronExpression: "cron_expression",
  timezone: "timezone",
  runAt: "run_at",
  timeoutMs: "timeout_ms",
  maxAttempts: "max_attempts",
  backoff: "backoff",
  concurrencyLimit: "concurrency_limit",
  enabled: "enabled",
  rateLimitPerSecond: "rate_limit_per_second",
  alertWebhookUrl: "alert_webhook_url",
};

const JSON_COLUMNS = new Set(["headers", "backoff"]);
const TIMESTAMP_COLUMNS = new Set(["run_at"]);

/**
 * Partial update. Only supplied fields are written; every write bumps `version`
 * and `updated_at`, which is what lets the scheduler detect a concurrent edit
 * to the job it is about to fire (optimistic concurrency, see `advanceNextRunAt`).
 */
export async function updateJob(
  pool: Pool,
  id: string,
  input: JobUpdateInput,
): Promise<JobRow | null> {
  const sets: string[] = [];
  const values: unknown[] = [];

  for (const [key, column] of Object.entries(UPDATE_COLUMNS) as [
    keyof typeof UPDATE_COLUMNS,
    string,
  ][]) {
    const value = input[key];
    if (value === undefined) continue;
    if (JSON_COLUMNS.has(column)) {
      values.push(JSON.stringify(value));
    } else if (TIMESTAMP_COLUMNS.has(column)) {
      values.push(value === null ? null : new Date(value as string));
    } else {
      values.push(value);
    }
    sets.push(`${column} = $${values.length}`);
  }

  if (sets.length === 0) {
    // Nothing to write: an empty PATCH must not burn a version.
    return getJob(pool, id);
  }

  sets.push("version = version + 1", "updated_at = now()");

  const { rows } = await pool.query<RawJobRow>(
    `update jobs set ${sets.join(", ")} where id = $${values.length + 1} returning *`,
    [...values, id],
  );
  if (rows[0] === undefined) return null;

  const updated = toJobRow(rows[0]);
  // A schedule edit (or re-enabling) invalidates the cursor, so recompute it.
  if (
    input.scheduleType !== undefined ||
    input.cronExpression !== undefined ||
    input.timezone !== undefined ||
    input.runAt !== undefined ||
    input.enabled !== undefined
  ) {
    return recomputeNextRunAt(pool, updated);
  }
  return updated;
}

export async function recomputeNextRunAt(pool: Pool, job: JobRow): Promise<JobRow> {
  const next = computeNextRunAt({
    scheduleType: job.scheduleType,
    cronExpression: job.cronExpression,
    timezone: job.timezone,
    runAt: job.runAt,
    enabled: job.enabled,
  });
  const { rows } = await pool.query<RawJobRow>(
    "update jobs set next_run_at = $1 where id = $2 returning *",
    [next, job.id],
  );
  return toJobRow(rows[0]!);
}

export async function deleteJob(pool: Pool, id: string): Promise<boolean> {
  const { rowCount } = await pool.query("delete from jobs where id = $1", [id]);
  return (rowCount ?? 0) > 0;
}