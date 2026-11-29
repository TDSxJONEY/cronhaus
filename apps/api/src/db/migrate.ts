/**
 * Forward-only migration runner.
 *
 * Applies `migrations/*.sql` in filename order, one transaction per file, and
 * records every applied file in a `schema_migrations` ledger. The ledger exists
 * before any migration can be applied, so it is created by the runner itself —
 * it is bookkeeping, not app schema, and therefore not a migration file.
 *
 * Files are never edited once merged (AGENT_RULES §4): a changed checksum on an
 * already-applied file is drift, and drift stops the boot rather than silently
 * skipping or reapplying anything.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Pool } from "pg";

export interface MigrationFile {
  readonly name: string;
  readonly sql: string;
}

export interface AppliedMigration {
  readonly name: string;
  readonly checksum: string;
}

export interface MigrationPlan {
  /** Files not yet applied, in filename order. */
  readonly pending: readonly MigrationFile[];
  /** Files already recorded in the ledger. */
  readonly applied: readonly AppliedMigration[];
  /** Human-readable drift reasons; non-empty means the boot must stop. */
  readonly drifted: readonly string[];
}

export class MigrationError extends Error {
  constructor(
    readonly migration: string,
    cause: unknown,
  ) {
    super(`migration ${migration} failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "MigrationError";
    this.cause = cause;
  }
}

export class MigrationDriftError extends Error {
  constructor(readonly reasons: readonly string[]) {
    super(`migration drift detected:\n- ${reasons.join("\n- ")}`);
    this.name = "MigrationDriftError";
  }
}

/** Deterministic content identity for a migration file. */
export function checksum(sql: string): string {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

/**
 * Read every `*.sql` file in the directory, sorted by filename.
 * Escaped names sort as written, so zero-padded numeric prefixes apply in order.
 */
export async function readMigrations(directory: string): Promise<readonly MigrationFile[]> {
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch (cause) {
    throw new Error(`migrations directory unreadable: ${directory}`, { cause });
  }
  const names = entries.filter((name) => name.endsWith(".sql")).sort((a, b) => a.localeCompare(b));
  const files: MigrationFile[] = [];
  for (const name of names) {
    const sql = await readFile(join(directory, name), "utf8");
    files.push({ name, sql });
  }
  return files;
}

/** Reconcile the files on disk against the ledger. */
export function planMigrations(
  files: readonly MigrationFile[],
  applied: readonly AppliedMigration[],
): MigrationPlan {
  const drifted: string[] = [];
  const appliedByName = new Map(applied.map((row) => [row.name, row.checksum]));
  const fileNames = new Set(files.map((file) => file.name));

  for (const file of files) {
    const recordedChecksum = appliedByName.get(file.name);
    if (recordedChecksum === undefined) continue;
    if (recordedChecksum !== checksum(file.sql)) {
      drifted.push(
        `${file.name} changed after it was applied (add a new migration instead of editing it)`,
      );
    }
  }
  for (const row of applied) {
    if (!fileNames.has(row.name)) {
      drifted.push(`${row.name} is recorded as applied but no longer exists on disk`);
    }
  }

  const pending = files.filter((file) => !appliedByName.has(file.name));
  return { pending, applied, drifted };
}

/** Files currently recorded in the ledger, ordered by application time. */
export async function readApplied(pool: Pool): Promise<readonly AppliedMigration[]> {
  const { rows } = await pool.query<{ name: string; checksum: string }>(
    "select name, checksum from schema_migrations order by applied_at, name",
  );
  return rows;
}

const LEDGER = `
  create table if not exists schema_migrations (
    name       text primary key,
    checksum   text not null,
    applied_at timestamptz not null default now()
  )
`;

/**
 * Locate the migrations directory without hard-coding a layout.
 *
 * The API can be started from the repo root (`npm start -w @cronhaus/api`), from
 * `apps/api` itself, or from `dist/` after a build — all three see the same
 * `migrations/` folder at different relative depths.
 */
export function resolveMigrationsDir(candidates: readonly string[]): string | null {
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Apply every pending migration and return the ones applied this call.
 * An empty result means the database was already up to date.
 */
export async function migrateDb(
  pool: Pool,
  directory: string,
): Promise<readonly MigrationFile[]> {
  const [files, applied] = await Promise.all([readMigrations(directory), readAppliedSafe(pool)]);
  const plan = planMigrations(files, applied);
  if (plan.drifted.length > 0) {
    throw new MigrationDriftError(plan.drifted);
  }
  if (plan.pending.length === 0) {
    return [];
  }

  const client = await pool.connect();
  const appliedNow: MigrationFile[] = [];
  try {
    await client.query(LEDGER);
    for (const migration of plan.pending) {
      await client.query("begin");
      try {
        await client.query(migration.sql);
        await client.query("insert into schema_migrations (name, checksum) values ($1, $2)", [
          migration.name,
          checksum(migration.sql),
        ]);
        await client.query("commit");
        appliedNow.push(migration);
      } catch (cause) {
        await client.query("rollback");
        throw new MigrationError(migration.name, cause);
      }
    }
  } finally {
    client.release();
  }
  return appliedNow;
}

/** The ledger may legitimately not exist yet on a fresh database. */
async function readAppliedSafe(pool: Pool): Promise<readonly AppliedMigration[]> {
  try {
    return await readApplied(pool);
  } catch {
    return [];
  }
}