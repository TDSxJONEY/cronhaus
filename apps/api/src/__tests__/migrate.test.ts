import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../db/pool.js";
import {
  MigrationDriftError,
  MigrationError,
  checksum,
  migrateDb,
  planMigrations,
  readMigrations,
} from "../db/migrate.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../../migrations/", import.meta.url));
const TEST_DATABASE_URL = process.env.CRONHAUS_TEST_DATABASE_URL;

describe("checksum", () => {
  it("is stable for identical content and differs on any byte change", () => {
    const a = checksum("create table t (id int);");
    expect(checksum("create table t (id int);")).toBe(a);
    expect(checksum("create table t (id bigint);")).not.toBe(a);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("readMigrations", () => {
  it("returns .sql files in filename order with their contents", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cronhaus-migrations-"));
    try {
      await mkdir(join(dir, "sub"), { recursive: true });
      await writeFile(join(dir, "002_runs.sql"), "-- 002");
      await writeFile(join(dir, "001_jobs.sql"), "-- 001");
      await writeFile(join(dir, "notes.md"), "not a migration");
      await writeFile(join(dir, "sub", "003_nested.sql"), "should be ignored");

      const files = await readMigrations(dir);
      expect(files.map((f) => f.name)).toEqual(["001_jobs.sql", "002_runs.sql"]);
      expect(files[0]?.sql).toBe("-- 001");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("fails loudly on an unreadable directory", async () => {
    await expect(readMigrations(join(tmpdir(), "cronhaus-does-not-exist"))).rejects.toThrow(
      /migrations directory unreadable/,
    );
  });
});

describe("planMigrations", () => {
  const files = [
    { name: "001_jobs.sql", sql: "create table jobs (id int);" },
    { name: "002_runs.sql", sql: "create table runs (id int);" },
  ];

  it("reports every file as pending on a fresh database", () => {
    const plan = planMigrations(files, []);
    expect(plan.pending.map((f) => f.name)).toEqual(["001_jobs.sql", "002_runs.sql"]);
    expect(plan.drifted).toEqual([]);
  });

  it("skips applied files and preserves order", () => {
    const plan = planMigrations(files, [
      { name: "001_jobs.sql", checksum: checksum(files[0]!.sql) },
    ]);
    expect(plan.pending.map((f) => f.name)).toEqual(["002_runs.sql"]);
    expect(plan.drifted).toEqual([]);
  });

  it("treats an edited file as drift", () => {
    const plan = planMigrations(files, [
      { name: "001_jobs.sql", checksum: "deadbeef" },
    ]);
    expect(plan.pending.map((f) => f.name)).toEqual(["002_runs.sql"]);
    expect(plan.drifted).toHaveLength(1);
    expect(plan.drifted[0]).toMatch(/001_jobs.sql changed after it was applied/);
  });

  it("treats a deleted file as drift", () => {
    const plan = planMigrations(files, [
      { name: "001_jobs.sql", checksum: checksum(files[0]!.sql) },
      { name: "000_gone.sql", checksum: "abc" },
    ]);
    expect(plan.drifted).toHaveLength(1);
    expect(plan.drifted[0]).toMatch(/000_gone\.sql is recorded as applied but no longer exists/);
  });
});

// Integration tests need a real Postgres: set CRONHAUS_TEST_DATABASE_URL.
// CI provides one as a service container (see .github/workflows/ci.yml).
describe.skipIf(!TEST_DATABASE_URL)("migrateDb against Postgres", () => {
  let pool: Pool;

  beforeAll(() => {
    pool = createPool(TEST_DATABASE_URL!);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    // Reset the whole public schema: a leftover table from an earlier fixture
    // (the scratch tables below) must not make the run's assertions order-dependent.
    await pool.query(`
      do $$
      declare target record;
      begin
        for target in (select tablename from pg_tables where schemaname = 'public') loop
          execute format('drop table if exists %I cascade', target.tablename);
        end loop;
      end $$;
    `);
  });

  it("applies every migration in order and records the ledger", async () => {
    const applied = await migrateDb(pool, MIGRATIONS_DIR);
    expect(applied.map((m) => m.name)).toEqual([
      "001_jobs.sql",
      "002_runs.sql",
      "003_runs_error_kind_invalid_url.sql",
      "004_jobs_rate_limit.sql",
      "005_jobs_webhook_token.sql",
      "006_api_keys.sql",
"007_idempotency_keys.sql",
      "008_jobs_alert_webhook.sql",
    ]);

    const ledger = await pool.query("select name, checksum from schema_migrations order by name");
    expect(ledger.rows).toHaveLength(8);
    expect(ledger.rows.map((r) => r.name as string)).toEqual([
      "001_jobs.sql",
      "002_runs.sql",
      "003_runs_error_kind_invalid_url.sql",
      "004_jobs_rate_limit.sql",
      "005_jobs_webhook_token.sql",
      "006_api_keys.sql",
"007_idempotency_keys.sql",
      "008_jobs_alert_webhook.sql",
    ]);

    const tables = await pool.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    expect(tables.rows.map((r) => r.table_name).sort()).toEqual(
      ["api_keys", "idempotency_keys", "jobs", "runs", "schema_migrations"].sort(),
    );
  });

  it("accepts the invalid_url error kind a misconfigured job produces", async () => {
    await migrateDb(pool, MIGRATIONS_DIR);
    await pool.query(
      `insert into jobs (name, target_url, method, schedule_type, cron_expression, timezone)
       values ('constraint probe', 'https://example.com', 'GET', 'cron', '* * * * *', 'UTC')`,
    );

    // The constraint is the reason this kind exists: without it the insert below
    // would fail and a misconfigured job could never be recorded terminal.
    const inserted = await pool.query(
      `insert into runs (job_id, state, attempt, scheduled_for, error_kind)
       select id, 'dead', 1, now(), 'invalid_url' from jobs order by created_at desc limit 1
       returning id`,
    );
    expect(inserted.rows).toHaveLength(1);

    const allowed = await pool.query<{ check: string }>(
      "select pg_get_constraintdef(oid) as check from pg_constraint where conname = 'runs_error_kind_check'",
    );
    expect(allowed.rows[0]?.check).toContain("invalid_url");
  });

  it("is a no-op the second time", async () => {
    await migrateDb(pool, MIGRATIONS_DIR);
    await expect(migrateDb(pool, MIGRATIONS_DIR)).resolves.toEqual([]);
  });

  it("refuses to run when a merged migration was edited", async () => {
    await migrateDb(pool, MIGRATIONS_DIR);
    await pool.query("update schema_migrations set checksum = $1 where name = '001_jobs.sql'", [
      checksum("tampered"),
    ]);
    await expect(migrateDb(pool, MIGRATIONS_DIR)).rejects.toThrow(MigrationDriftError);
  });

  it("rolls the failed file back but keeps earlier ones applied", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cronhaus-broken-"));
    try {
      await writeFile(join(dir, "001_ok.sql"), "create table scratch_ok (id int primary key);");
      await writeFile(join(dir, "002_bad.sql"), "this is not valid sql;");

      await expect(migrateDb(pool, dir)).rejects.toThrow(MigrationError);

      const ledger = await pool.query("select name from schema_migrations");
      expect(ledger.rows.map((r) => r.name as string)).toEqual(["001_ok.sql"]);
      const scratch = await pool.query("select to_regclass($1) as exists", ["public.scratch_ok"]);
      expect(scratch.rows[0]?.exists).toBeTruthy();

      // Fixing the file lets the run continue past the point of failure.
      await writeFile(join(dir, "002_bad.sql"), "create table scratch_ok2 (id int primary key);");
      await expect(migrateDb(pool, dir)).resolves.toEqual([
        { name: "002_bad.sql", sql: "create table scratch_ok2 (id int primary key);" },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
