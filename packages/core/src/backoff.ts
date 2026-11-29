/**
 * Exponential backoff with optional full jitter. Pure and injectable so the
 * retry schedule is deterministically testable (no wall-clock, no randomness).
 */

export interface BackoffPolicy {
  readonly baseMs: number;
  readonly factor: number;
  readonly maxMs: number;
  readonly jitter: "none" | "full";
}

/** 30s, 2m, 8m, 32m, then a 1h cap — matches the product story. */
export const DEFAULT_BACKOFF_POLICY: BackoffPolicy = {
  baseMs: 30_000,
  factor: 4,
  maxMs: 3_600_000,
  jitter: "full",
};

export function isBackoffPolicy(value: unknown): value is BackoffPolicy {
  if (typeof value !== "object" || value === null) return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.baseMs === "number" &&
    typeof p.factor === "number" &&
    typeof p.maxMs === "number" &&
    typeof p.jitter === "string" &&
    (p.jitter === "none" || p.jitter === "full")
  );
}

/**
 * Delay before the NEXT attempt.
 * @param attempt 1-based: attempt 1 failed -> delay before attempt 2.
 */
export function backoffDelayMs(
  attempt: number,
  policy: BackoffPolicy = DEFAULT_BACKOFF_POLICY,
  random: () => number = Math.random,
): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError("attempt must be a positive integer");
  }
  const exponential = policy.baseMs * policy.factor ** (attempt - 1);
  const capped = Math.min(policy.maxMs, exponential);
  return policy.jitter === "full" ? Math.floor(random() * capped) : Math.floor(capped);
}

/** Should attempt N be retried, given the job's budget? */
export function shouldRetry(attempt: number, maxAttempts: number): boolean {
  return attempt < maxAttempts;
}

/** When the next attempt should become claimable, given when an attempt failed. */
export function nextAttemptAt(
  attempt: number,
  failedAt: Date,
  policy: BackoffPolicy = DEFAULT_BACKOFF_POLICY,
  random: () => number = Math.random,
): Date {
  return new Date(failedAt.getTime() + backoffDelayMs(attempt, policy, random));
}