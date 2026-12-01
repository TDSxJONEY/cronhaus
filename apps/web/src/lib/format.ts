/**
 * Presentation helpers — pure, so the formatting rules are testable without a
 * browser. The operator reads these dots and durations all day; they have to be
 * right and they have to be identical everywhere.
 */

export type RunState = "pending" | "running" | "succeeded" | "dead";
export type ErrorKind =
  | "timeout"
  | "dns"
  | "network"
  | "http_5xx"
  | "http_4xx"
  | "aborted"
  | "unknown"
  | "invalid_url";

const STATE_META: Record<RunState, { label: string; tone: "ok" | "warn" | "bad" | "muted"; pulse: boolean }> = {
  pending: { label: "pending", tone: "muted", pulse: false },
  running: { label: "running", tone: "warn", pulse: true },
  succeeded: { label: "succeeded", tone: "ok", pulse: false },
  dead: { label: "dead", tone: "bad", pulse: false },
};

export function runStateMeta(state: string): { label: string; tone: "ok" | "warn" | "bad" | "muted"; pulse: boolean } {
  return STATE_META[(state in STATE_META ? state : "pending") as RunState];
}

const ERROR_LABELS: Record<ErrorKind, string> = {
  timeout: "timed out",
  dns: "dns failure",
  network: "network error",
  http_5xx: "target 5xx",
  http_4xx: "target 4xx",
  aborted: "aborted",
  unknown: "unknown error",
  invalid_url: "invalid target URL",
};

export function errorLabel(kind: string | null): string {
  if (kind === null) return "—";
  return ERROR_LABELS[(kind in ERROR_LABELS ? kind : "unknown") as ErrorKind];
}

/** ms as an operator reads it: 890ms, 1.4s, 2m 03s. */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

/** A countdown when the fire time is ahead, an age once it has passed. */
export function formatRelative(iso: string | null, now: Date = new Date()): string {
  if (iso === null) return "—";
  const then = new Date(iso).getTime();
  const deltaMs = then - now.getTime();
  const ahead = deltaMs > 0;
  const seconds = Math.round(Math.abs(deltaMs) / 1000);
  if (seconds < 45) return ahead ? "in a moment" : "just now";
  if (seconds < 5400) return formatSpan(seconds, ahead);
  return formatSpan(seconds, ahead);
}

function formatSpan(seconds: number, ahead: boolean): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 && days === 0) parts.push(`${minutes}m`);
  const text = parts.length === 0 ? "a few seconds" : parts.slice(0, 2).join(" ");
  return ahead ? `in ${text}` : `${text} ago`;
}

export function formatTimestamp(iso: string | null): string {
  if (iso === null) return "—";
  return new Date(iso).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

/** Truncate a URL for the table but keep the part the operator judges by. */
export function truncateTarget(url: string, max = 48): string {
  const withoutScheme = url.replace(/^https?:\/\//, "");
  if (withoutScheme.length <= max) return withoutScheme;
  return `…${withoutScheme.slice(withoutScheme.length - max + 1)}`;
}

export function attemptLabel(attempt: number, maxAttempts: number): string {
  return `${attempt}/${maxAttempts}`;
}

export type HttpStatusTone = "success" | "warning" | "error" | "muted";

/**
 * The colour an HTTP status earns. Green is reserved for a target that accepted
 * the request, amber for a refusal the operator can fix, and red for the target
 * failing on its side — a state pill and an HTTP code must not disagree.
 */
export function httpStatusTone(status: number | null): HttpStatusTone {
  if (status === null) return "muted";
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  if (status >= 200 && status < 300) return "success";
  return "muted";
}