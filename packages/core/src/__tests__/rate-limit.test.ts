import { describe, expect, it } from "vitest";
import {
  initialState,
  isBucketConfig,
  tokensAvailable,
  tryConsume,
  waitForTokens,
  type BucketConfig,
  type BucketState,
} from "../rate-limit.js";

/** 2 tokens/second, burst of 4 — the numbers make the arithmetic checkable. */
const CONFIG: BucketConfig = { refillPerSecond: 2, capacity: 4 };
const T0 = 1_700_000_000_000;
const full: BucketState = { tokens: 4, refilledAt: T0 };

describe("tokensAvailable", () => {
  it("refills continuously and caps at capacity", () => {
    const spent: BucketState = { tokens: 0, refilledAt: T0 };
    expect(tokensAvailable(CONFIG, spent, T0 + 500)).toBeCloseTo(1, 5);
    expect(tokensAvailable(CONFIG, spent, T0 + 2000)).toBeCloseTo(4, 5);
    // Capped: idling for an hour does not bank tokens beyond the burst.
    expect(tokensAvailable(CONFIG, spent, T0 + 3_600_000)).toBe(4);
  });

  it("never goes backwards when the clock moves backwards", () => {
    const state: BucketState = { tokens: 1, refilledAt: T0 };
    expect(tokensAvailable(CONFIG, state, T0 - 5000)).toBe(1);
  });

  it("starts full", () => {
    expect(initialState(CONFIG, T0).tokens).toBe(4);
  });
});

describe("tryConsume", () => {
  it("takes a token and advances the refill clock", () => {
    const result = tryConsume(CONFIG, full, T0 + 1000);
    expect(result.allowed).toBe(true);
    // 4 + 2s of refill, capped at 4, minus the one taken.
    expect(result.state.tokens).toBe(3);
    expect(result.state.refilledAt).toBe(T0 + 1000);
    expect(result.retryAfterMs).toBe(0);
  });

  it("refuses when the bucket is empty and says how long to wait", () => {
    const empty: BucketState = { tokens: 0, refilledAt: T0 };
    const result = tryConsume(CONFIG, empty, T0 + 100);
    expect(result.allowed).toBe(false);
    // 0.8 of a token missing at 2/s -> 400ms.
    expect(result.retryAfterMs).toBe(400);
    // Refusal must not persist a state: the next attempt is measured from the
    // same clock, not from a write that never happened.
    expect(result.state).toBe(empty);
  });

  it("drains a burst exactly and then paces", () => {
    let state = initialState(CONFIG, T0);
    const allowed: boolean[] = [];
    for (let i = 0; i < 6; i += 1) {
      const result = tryConsume(CONFIG, state, T0);
      allowed.push(result.allowed);
      state = result.state;
    }
    expect(allowed).toEqual([true, true, true, true, false, false]);
  });

  it("refuses a cost larger than the capacity, however long you wait", () => {
    const result = tryConsume({ refillPerSecond: 2, capacity: 2 }, full, T0 + 60_000, 3);
    expect(result.allowed).toBe(false);
    // Even fully refilled it cannot fit, so the wait is infinite rather than large.
    expect(result.retryAfterMs).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("waitForTokens", () => {
  it("is zero when nothing is owed, otherwise the shortfall", () => {
    expect(waitForTokens(CONFIG, full, T0, 1)).toBe(0);
    const empty: BucketState = { tokens: 0, refilledAt: T0 };
    expect(waitForTokens(CONFIG, empty, T0, 2)).toBe(1000);
  });
});

describe("isBucketConfig", () => {
  it("accepts a usable bucket and rejects a nonsensical one", () => {
    expect(isBucketConfig({ refillPerSecond: 2, capacity: 1 })).toBe(true);
    expect(isBucketConfig({ refillPerSecond: 0, capacity: 1 })).toBe(false);
    expect(isBucketConfig({ refillPerSecond: -1, capacity: 1 })).toBe(false);
    expect(isBucketConfig({ refillPerSecond: 2, capacity: 0.5 })).toBe(false);
    expect(isBucketConfig({ refillPerSecond: Infinity, capacity: 1 })).toBe(false);
    expect(isBucketConfig(null)).toBe(false);
    expect(isBucketConfig("bucket")).toBe(false);
  });
});