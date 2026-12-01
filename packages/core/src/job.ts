/**
 * Shared domain types — the vocabulary the API, worker, and dashboard all speak.
 * Validation lives at the edges (Zod in apps/api); these types stay pure.
 */

import type { BackoffPolicy } from "./backoff.js";
import type { RunState } from "./run-state.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
export type ScheduleType = "cron" | "once" | "webhook";

/**
 * What went wrong with an attempt, from the worker's point of view.
 *
 * `invalid_url` is deliberately its own kind rather than `unknown`: a target URL
 * that is not http(s) cannot be fetched at all, which is a configuration error the
 * operator can fix, not a mystery.
 */
export type ErrorKind =
  | "timeout"
  | "dns"
  | "network"
  | "http_5xx"
  | "http_4xx"
  | "aborted"
  | "unknown"
  | "invalid_url";

export interface JobConfig {
  name: string;
  targetUrl: string;
  method: HttpMethod;
  headers: Record<string, string>;
  body: unknown;
  scheduleType: ScheduleType;
  cronExpression: string | null;
  timezone: string;
  runAt: Date | null;
  timeoutMs: number;
  maxAttempts: number;
  backoff: BackoffPolicy;
  concurrencyLimit: number;
  enabled: boolean;
  /** Requests per second this job may make. Null means unpaced. */
  rateLimitPerSecond: number | null;
}

/**
 * What a run will send, captured when the run was created.
 *
 * This is the seam that makes a scheduled fire and an inbound webhook the same
 * thing (ADR-007): the scheduler snapshots the job's configured request, and a
 * webhook snapshots the payload it just received. The worker reads one field and
 * does not know which of the two started it. The job row answers *how* to send it
 * (timeout, backoff, attempts, pacing); the snapshot answers *what*.
 */
export interface RequestSnapshot {
  readonly targetUrl: string;
  readonly method: HttpMethod;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

export interface RunRow {
  id: string;
  jobId: string;
  attempt: number;
  state: RunState;
  scheduledFor: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  leaseExpiresAt: Date | null;
  lockedBy: string | null;
  durationMs: number | null;
  httpStatus: number | null;
  requestSnapshot: unknown;
  responsePreview: string | null;
  errorKind: ErrorKind | null;
  errorMessage: string | null;
  createdAt: Date;
  /**
   * The owning job's name, where the query joins it in.
   *
   * A client that joins page one of `/v1/jobs` itself calls every other job
   * "deleted", because absence from that page is not absence from the database.
   * The run record is not authoritative for the job; it is authoritative for
   * *what was sent* (see `RequestSnapshot`), so these two fields are context the
   * operator reads, not state the worker acts on.
   */
  jobName?: string | null;
  /** The job's configured attempt budget. Absent where the job is not joined. */
  maxAttempts?: number | null;
}