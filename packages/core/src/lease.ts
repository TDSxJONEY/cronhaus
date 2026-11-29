/**
 * Lease math. The crash-recovery contract (AGENT_RULES §5) is expressed here:
 * a run is only owned while its lease is active, so a crashed worker's run is
 * reclaimable by anyone the moment the lease lapses.
 */

import type { RunState } from "./run-state.js";

export const DEFAULT_LEASE_MS = 5 * 60_000; // 5 minutes

export function leaseExpiresAt(now: Date, leaseMs: number = DEFAULT_LEASE_MS): Date {
  return new Date(now.getTime() + leaseMs);
}

/** Expiry is inclusive: at exactly the expiry instant the lease is dead. */
export function isLeaseExpired(leaseExpiresAt: Date, now: Date): boolean {
  return now.getTime() >= leaseExpiresAt.getTime();
}

export interface LeaseView {
  readonly state: RunState;
  readonly leaseExpiresAt: Date | null;
}

/** A run can be claimed if pending, or running with an expired lease. */
export function isClaimable(run: LeaseView, now: Date): boolean {
  if (run.state === "pending") return true;
  if (run.state === "running") {
    return run.leaseExpiresAt !== null && isLeaseExpired(run.leaseExpiresAt, now);
  }
  return false;
}

/** True while the current holder still owns the run. */
export function hasActiveLease(run: LeaseView, now: Date): boolean {
  return (
    run.state === "running" &&
    run.leaseExpiresAt !== null &&
    !isLeaseExpired(run.leaseExpiresAt, now)
  );
}