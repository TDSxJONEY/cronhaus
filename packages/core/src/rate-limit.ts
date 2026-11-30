/**
 * Token bucket, as pure arithmetic.
 *
 * Rate limiting is the one part of this system that must behave identically
 * wherever it runs: the same bucket has to be enforced in a single Node process
 * (the single-node default, ADR-015) and across several (when Redis is added,
 * ADR-004). Keeping the math here — no timers, no I/O, no clock to read — is what
 * makes both implementations share one definition of "allowed" and lets the tricky
 * parts (partial tokens, elapsed-time refill, the wait before the next call) be
 * tested deterministically.
 */

export interface BucketConfig {
  /** Sustained refill rate, in tokens per second. */
  readonly refillPerSecond: number;
  /** Largest burst the bucket may hold. 1 means strictly paced. */
  readonly capacity: number;
}

export interface BucketState {
  /** Tokens available; may be fractional because refill is continuous. */
  tokens: number;
  /** Epoch milliseconds at which `tokens` was last adjusted. */
  refilledAt: number;
}

export function initialState(config: BucketConfig, now: number): BucketState {
  return { tokens: config.capacity, refilledAt: now };
}

/** Tokens available at `now`, refilled continuously and capped at capacity. */
export function tokensAvailable(config: BucketConfig, state: BucketState, now: number): number {
  if (now <= state.refilledAt) return Math.min(config.capacity, state.tokens);
  const elapsedSeconds = (now - state.refilledAt) / 1000;
  return Math.min(config.capacity, state.tokens + elapsedSeconds * config.refillPerSecond);
}

export interface ConsumeResult {
  readonly allowed: boolean;
  /** The state to persist: unchanged when refused, advanced when allowed. */
  readonly state: BucketState;
  /** Milliseconds until a token is expected, when refused. */
  readonly retryAfterMs: number;
}

/**
 * Try to take `cost` tokens at `now`.
 *
 * A refusal leaves the state untouched on purpose: the caller should not write a
 * new `refilledAt` for an attempt that did not happen, or the next request would
 * be computed from a clock that never advanced for it.
 */
export function tryConsume(
  config: BucketConfig,
  state: BucketState,
  now: number,
  cost = 1,
): ConsumeResult {
  const available = tokensAvailable(config, state, now);
  if (available >= cost) {
    return {
      allowed: true,
      state: { tokens: available - cost, refilledAt: now },
      retryAfterMs: 0,
    };
  }
  return { allowed: false, state, retryAfterMs: waitMs(config, available, cost) };
}

/**
 * How long until `count` tokens are available, in milliseconds.
 *
 * A request that costs more than the bucket can ever hold is `Infinity`, not a
 * large number: a caller given a finite wait would keep retrying something that
 * can never succeed. Callers are expected to treat it as "never allowed" and fail
 * the attempt rather than queue it.
 */
function waitMs(config: BucketConfig, available: number, count: number): number {
  if (count > config.capacity) return Number.POSITIVE_INFINITY;
  const missing = Math.max(0, count - available);
  return Math.ceil((missing / config.refillPerSecond) * 1000);
}

/**
 * How long a caller would wait for `count` tokens.
 *
 * Used to decide whether waiting is even sensible: a job with a 3-second timeout
 * and a bucket that refills once a minute should fail fast rather than hold a
 * worker for a minute.
 */
export function waitForTokens(
  config: BucketConfig,
  state: BucketState,
  now: number,
  count = 1,
): number {
  return waitMs(config, tokensAvailable(config, state, now), count);
}

export function isBucketConfig(value: unknown): value is BucketConfig {
  if (typeof value !== "object" || value === null) return false;
  const config = value as { refillPerSecond?: unknown; capacity?: unknown };
  return (
    typeof config.refillPerSecond === "number" &&
    config.refillPerSecond > 0 &&
    Number.isFinite(config.refillPerSecond) &&
    typeof config.capacity === "number" &&
    config.capacity >= 1 &&
    Number.isInteger(config.capacity)
  );
}