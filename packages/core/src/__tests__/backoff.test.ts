import { describe, expect, it } from "vitest";
import {
  DEFAULT_BACKOFF_POLICY,
  backoffDelayMs,
  isBackoffPolicy,
  nextAttemptAt,
  shouldRetry,
} from "../backoff.js";

const NO_JITTER = {
  baseMs: 30_000,
  factor: 4,
  maxMs: 3_600_000,
  jitter: "none",
} as const;

describe("backoff", () => {
  it("produces the documented 30s/2m/8m/32m ladder without jitter", () => {
    expect(backoffDelayMs(1, NO_JITTER)).toBe(30_000);
    expect(backoffDelayMs(2, NO_JITTER)).toBe(120_000);
    expect(backoffDelayMs(3, NO_JITTER)).toBe(480_000);
    expect(backoffDelayMs(4, NO_JITTER)).toBe(1_920_000);
  });

  it("caps at maxMs", () => {
    expect(backoffDelayMs(5, NO_JITTER)).toBe(3_600_000);
    expect(backoffDelayMs(99, NO_JITTER)).toBe(3_600_000);
  });

  it("full jitter stays within [0, capped)", () => {
    expect(backoffDelayMs(1, DEFAULT_BACKOFF_POLICY, () => 0)).toBe(0);
    expect(backoffDelayMs(1, DEFAULT_BACKOFF_POLICY, () => 0.5)).toBe(15_000);
    expect(backoffDelayMs(3, DEFAULT_BACKOFF_POLICY, () => 0.999999)).toBe(479_999);
  });

  it("rejects non-positive or fractional attempts", () => {
    expect(() => backoffDelayMs(0, NO_JITTER)).toThrow(RangeError);
    expect(() => backoffDelayMs(1.5, NO_JITTER)).toThrow(RangeError);
  });

  it("gates retries on the attempt budget", () => {
    expect(shouldRetry(1, 5)).toBe(true);
    expect(shouldRetry(4, 5)).toBe(true);
    expect(shouldRetry(5, 5)).toBe(false);
  });

  it("schedules the next attempt relative to failure time", () => {
    const failedAt = new Date("2026-01-01T00:00:00.000Z");
    expect(nextAttemptAt(2, failedAt, NO_JITTER).toISOString()).toBe(
      "2026-01-01T00:02:00.000Z",
    );
  });

  it("type-guards policy objects", () => {
    expect(isBackoffPolicy(DEFAULT_BACKOFF_POLICY)).toBe(true);
    expect(isBackoffPolicy({ baseMs: 1, factor: 2, maxMs: 3, jitter: "half" })).toBe(false);
    expect(isBackoffPolicy(null)).toBe(false);
  });
});