/**
 * Postgres connection pool — the only place the API layer talks to `pg` directly.
 */

import { Pool } from "pg";

/**
 * Create a pool for the given database URL.
 *
 * `max` covers the scheduler + worker pool plus API queries; it is deliberately
 * small because the workload is I/O-bound, not connection-bound.
 */
export function createPool(databaseUrl: string, max = 10): Pool {
  return new Pool({ connectionString: databaseUrl, max });
}