/**
 * Shared domain types — the vocabulary the API, worker, and dashboard all speak.
 * Validation lives at the edges (Zod in apps/api); these types stay pure.
 */

import type { BackoffPolicy } from "./backoff.js";
import type { RunState } from "./run-state.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
export type ScheduleType = "cron" | "once" | "webhook";

export type ErrorKind =
  | "timeout"
  | "dns"
  | "network"
  | "http_5xx"
  | "http_4xx"
  | "aborted"
  | "unknown";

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
}