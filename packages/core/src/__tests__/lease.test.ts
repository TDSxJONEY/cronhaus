import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEASE_MS,
  hasActiveLease,
  isClaimable,
  isLeaseExpired,
  leaseExpiresAt,
} from "../lease.js";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const EXPIRY = new Date("2026-01-01T00:05:00.000Z");

describe("lease math", () => {
  it("expires 5 minutes out by default", () => {
    expect(leaseExpiresAt(NOW).toISOString()).toBe(EXPIRY.toISOString());
    expect(DEFAULT_LEASE_MS).toBe(300_000);
  });

  it("treats the expiry instant as expired", () => {
    expect(isLeaseExpired(EXPIRY, NOW)).toBe(false);
    expect(isLeaseExpired(EXPIRY, EXPIRY)).toBe(true);
    expect(isLeaseExpired(EXPIRY, new Date("2026-01-01T00:05:00.001Z"))).toBe(true);
  });

  it("claims pending runs and orphaned running runs only", () => {
    expect(isClaimable({ state: "pending", leaseExpiresAt: null }, NOW)).toBe(true);
    expect(isClaimable({ state: "running", leaseExpiresAt: EXPIRY }, NOW)).toBe(false);
    expect(isClaimable({ state: "running", leaseExpiresAt: EXPIRY }, EXPIRY)).toBe(true);
    expect(isClaimable({ state: "running", leaseExpiresAt: null }, NOW)).toBe(false);
    expect(isClaimable({ state: "succeeded", leaseExpiresAt: null }, NOW)).toBe(false);
    expect(isClaimable({ state: "dead", leaseExpiresAt: null }, NOW)).toBe(false);
  });

  it("knows who owns a run right now", () => {
    expect(hasActiveLease({ state: "running", leaseExpiresAt: EXPIRY }, NOW)).toBe(true);
    expect(hasActiveLease({ state: "running", leaseExpiresAt: EXPIRY }, EXPIRY)).toBe(false);
    expect(hasActiveLease({ state: "pending", leaseExpiresAt: EXPIRY }, NOW)).toBe(false);
  });
});