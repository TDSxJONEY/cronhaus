/**
 * Shared harness for the Postgres-backed tests.
 *
 * Integration tests run only when CRONHAUS_TEST_DATABASE_URL is set (CI provides
 * a Postgres service); the pure suites always run.
 */

import type { Pool } from "pg";
import { createPool } from "../db/pool.js";
import { migrateDb } from "../db/migrate.js";
import { enqueueRun } from "../db/runs.js";
import { createJob } from "../db/jobs.js";
import { fileURLToPath } from "node:url";

export const TEST_DATABASE_URL = process.env.CRONHAUS_TEST_DATABASE_URL;
export const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../../migrations/", import.meta.url),
);

/** Drop every table in `public`, then rebuild from the migration files. */
export async function resetSchema(pool: Pool): Promise<void> {
  await pool.query(`
    do $$
    declare target record;
    begin
      for target in (select tablename from pg_tables where schemaname = 'public') loop
        execute format('drop table if exists %I cascade', target.tablename);
      end loop;
    end $$;
  `);
  await migrateDb(pool, MIGRATIONS_DIR);
}

export async function makePool(): Promise<Pool> {
  const pool = createPool(TEST_DATABASE_URL!);
  await resetSchema(pool);
  return pool;
}

export const cronJobInput = {
  name: "test job",
  targetUrl: "http://127.0.0.1:9/hook",
  scheduleType: "cron" as const,
  cronExpression: "*/5 * * * *",
  method: "POST" as const,
  headers: {},
  body: null,
  timezone: "UTC",
  runAt: null,
  timeoutMs: 5000,
  maxAttempts: 5,
  backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const },
  concurrencyLimit: 1,
  enabled: true,
  rateLimitPerSecond: null,  alertWebhookUrl: null,
};

export async function makeJob(pool: Pool): Promise<string> {
  const job = await createJob(pool, cronJobInput);
  return job.id;
}

export async function makeRun(
  pool: Pool,
  options: { scheduledFor?: Date; jobId?: string } = {},
) {
  const jobId = options.jobId ?? (await makeJob(pool));
  return enqueueRun(pool, {
    jobId,
    scheduledFor: options.scheduledFor ?? new Date(),
    requestSnapshot: { targetUrl: "http://127.0.0.1:9/hook" },
  });
}

/** Force the scheduler cursor — the UI never sets this, the scheduler owns it. */
export async function setNextRunAt(pool: Pool, id: string, when: Date | null): Promise<void> {
  await pool.query("update jobs set next_run_at = $2 where id = $1", [id, when]);
}

export { createPool };
