/**
 * Rate limiting for outbound job execution.
 *
 * The pacing decision is made here, once, for both backends: a Redis-backed
 * bucket when one is configured (so several processes share a limit), and an
 * in-process bucket otherwise. That split is the whole of ADR-004 — Redis is an
 * optimisation for scale, never a correctness dependency — and it is why this
 * module exposes an interface rather than a Redis client.
 *
 * What it does NOT do is hold a distributed lock. Under the single-node
 * assumption (ADR-015) the database already provides the queue's locking, and a
 * Redis lock on top would be ceremony without a second node to arbitrate.
 */

import {
  initialState,
  tokensAvailable,
  tryConsume,
  type BucketConfig,
  type BucketState,
} from "@cronhaus/core";

export interface RateLimitDecision {
  readonly allowed: boolean;
  /** Milliseconds until the next attempt would be allowed. */
  readonly retryAfterMs: number;
  /** True when the wait will never be short enough (cost exceeds capacity). */
  readonly never: boolean;
}

export interface RateLimiter {
  /** How the limiter was constructed, for logs and the health endpoint. */
  readonly mode: "redis" | "memory";
  /** Try to take one token for `key` at `now`. */
  tryConsume(
    key: string,
    config: BucketConfig,
    now: number,
  ): Promise<RateLimitDecision>;
  close(): Promise<void>;
}

/**
 * In-process token buckets, one per key.
 *
 * Correct for a single process, which is exactly what v0.1 and the default
 * deployment are. If the API is ever run with several processes against one Redis,
 * this limiter would let each process spend the full budget — which is why the
 * Redis limiter exists and why this one is chosen only when no Redis is configured.
 */
export class InMemoryRateLimiter implements RateLimiter {
  readonly mode = "memory" as const;
  private readonly buckets = new Map<string, BucketState>();

  async tryConsume(key: string, config: BucketConfig, now: number): Promise<RateLimitDecision> {
    const existing = this.buckets.get(key);
    const state = existing ?? initialState(config, now);
    const result = tryConsume(config, state, now);
    // Only an allowed attempt writes: a refusal must not advance the refill clock
    // for an attempt that never happened.
    if (result.allowed) this.buckets.set(key, result.state);
    return {
      allowed: result.allowed,
      retryAfterMs: result.retryAfterMs,
      never: !Number.isFinite(result.retryAfterMs) && !result.allowed,
    };
  }

  /** Snapshot of a bucket's current fill, for tests and diagnostics. */
  peek(key: string, config: BucketConfig, now: number): number {
    const state = this.buckets.get(key) ?? initialState(config, now);
    return tokensAvailable(config, state, now);
  }

  async close(): Promise<void> {
    this.buckets.clear();
  }
}