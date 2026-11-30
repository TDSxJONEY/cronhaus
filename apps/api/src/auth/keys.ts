/**
 * API keys.
 *
 * A key is a bearer secret, so the only thing stored is its digest: the plaintext
 * exists at creation, in the response, and nowhere else. sha256 rather than a
 * password hash on purpose — those exist to slow guessing against a low-entropy
 * secret, and a 256-bit random key has nothing to guess, so the cost would only
 * make every request slower.
 *
 * The digest is hex and constant-length, so a lookup is an index scan rather than
 * a scan-and-hash over every row.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";

/** Prefix marks a key as ours in logs, the way `ghp_` or `sk_live_` does. */
export const KEY_PREFIX = "chk_";
const KEY_BYTES = 32;

export interface ApiKey {
  readonly id: string;
  readonly name: string;
  /** Enough of the key to recognise it, never enough to use it. */
  readonly prefix: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface IssuedApiKey extends ApiKey {
  /** Shown once. The row holds only the digest. */
  readonly key: string;
}

export function hashApiKey(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** The part of a key that is safe to display: the prefix and nothing after it. */
export function keyPrefix(key: string): string {
  return key.slice(0, KEY_PREFIX.length + 6);
}

export function generateApiKey(): string {
  return KEY_PREFIX + randomBytes(KEY_BYTES).toString("base64url");
}

/** Constant-time comparison of two digests; length is compared first. */
export function digestsMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/**
 * Every key that is currently valid, as digests.
 *
 * Deliberately a full read rather than a lookup by digest: there are a handful of
 * keys, not a million rows, and this runs once at boot rather than per request.
 */
export async function loadValidKeyHashes(pool: Pool): Promise<Set<string>> {
  const { rows } = await pool.query<{ key_hash: string }>(
    "select key_hash from api_keys where revoked_at is null",
  );
  return new Set(rows.map((row) => row.key_hash));
}

/**
 * Store a key, returning the plaintext exactly once.
 *
 * The insert is idempotent on the digest, which is what lets boot-time seeding from
 * the environment run on every start without duplicating a key the operator
 * already has.
 */
export async function createApiKey(
  pool: Pool,
  input: { name: string; key?: string },
): Promise<IssuedApiKey> {
  const key = input.key ?? generateApiKey();
  const digest = hashApiKey(key);
  const prefix = keyPrefix(key);

  const { rows } = await pool.query<{
    id: string;
    name: string;
    prefix: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    `insert into api_keys (name, key_hash, prefix)
     values ($1, $2, $3)
     on conflict (key_hash) do update set name = excluded.name
     returning id, name, prefix, created_at, last_used_at, revoked_at`,
    [input.name, digest, prefix],
  );
  const row = rows[0]!;
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: new Date(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at),
    revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at),
    key,
  };
}

export async function listApiKeys(pool: Pool): Promise<readonly ApiKey[]> {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    prefix: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
  }>(
    `select id, name, prefix, created_at, last_used_at, revoked_at
       from api_keys
      order by created_at desc`,
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: new Date(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at),
    revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at),
  }));
}

/**
 * Revoke a key. Revoking is a timestamp rather than a delete, so a key that was
 * valid a minute ago stays explainable in a log line long after it stops working.
 */
export async function revokeApiKey(pool: Pool, id: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    "update api_keys set revoked_at = now() where id = $1 and revoked_at is null",
    [id],
  );
  return (rowCount ?? 0) > 0;
}

/** Record use for the audit trail. Fire-and-forget: a failed write must not fail a request. */
export async function touchApiKey(pool: Pool, digest: string, now: Date): Promise<void> {
  await pool
    .query("update api_keys set last_used_at = $1 where key_hash = $2 and revoked_at is null", [
      now,
      digest,
    ])
    .catch(() => undefined);
}