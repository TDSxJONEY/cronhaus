/**
 * API keys and the auth hook.
 *
 * What matters here is the contract, not the plumbing: auth is off until a key
 * exists, the routes that must stay reachable stay reachable, a key is only ever
 * stored as a digest, and a revoked key stops working immediately. Each of those
 * is an assertion below rather than a comment.
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { createJob } from "../db/jobs.js";
import { listRuns } from "../db/runs.js";
import { createWorkerDeps } from "../worker/deps.js";
import { generateApiKey, hashApiKey, keyPrefix } from "../auth/keys.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { cronJobInput, makePool } from "./test-db.js";

const openConfig = loadConfig({
  DATABASE_URL: "postgres://u:p@localhost:5432/x",
  NODE_ENV: "test",
});
const lockedConfig = loadConfig({
  DATABASE_URL: "postgres://u:p@localhost:5432/x",
  NODE_ENV: "test",
  API_KEYS: "chk_seeded_key_for_tests",
});

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("api keys", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  /** Boot with boot-time seeding, the way start.ts does it. */
  async function seedEnvKeys(): Promise<void> {
    const { createApiKey } = await import("../auth/keys.js");
    for (const key of lockedConfig.apiKeys) {
      await createApiKey(pool, { name: "from API_KEYS", key });
    }
  }

  const openServer = () => buildServer({ config: openConfig, pool, logger: false });
  const lockedServer = () => buildServer({ config: lockedConfig, pool, logger: false });

  it("generates a key that is prefixed and long enough to be unguessable", () => {
    const key = generateApiKey();
    expect(key.startsWith("chk_")).toBe(true);
    expect(key.length).toBeGreaterThanOrEqual(40);
    expect(generateApiKey()).not.toBe(generateApiKey());
  });

  it("stores only a digest, and the digest is not the key", async () => {
    const { createApiKey } = await import("../auth/keys.js");
    const issued = await createApiKey(pool, { name: "mine" });
    const stored = await pool.query<{ key_hash: string; prefix: string }>(
      "select key_hash, prefix from api_keys where id = $1",
      [issued.id],
    );
    expect(stored.rows[0]!.key_hash).toBe(hashApiKey(issued.key));
    expect(stored.rows[0]!.key_hash).not.toContain(issued.key);
    // The prefix is recognisable but cannot be used.
    expect(issued.prefix).toBe(keyPrefix(issued.key));
    expect(issued.key.startsWith(issued.prefix)).toBe(true);
    expect(issued.prefix).not.toBe(issued.key);
  });

  it("is idempotent for the same key, so boot-time seeding cannot duplicate", async () => {
    const { createApiKey } = await import("../auth/keys.js");
    const key = generateApiKey();
    const first = await createApiKey(pool, { name: "a", key });
    const second = await createApiKey(pool, { name: "b", key });
    expect(second.id).toBe(first.id);

    const count = await pool.query<{ count: string }>("select count(*) from api_keys");
    expect(Number(count.rows[0]!.count)).toBe(1);
  });

  it("is open by default: no key configured, no key required", async () => {
    const response = await openServer().inject({ method: "GET", url: "/v1/jobs" });
    expect(response.statusCode).toBe(200);
  });

  it("refuses an unauthenticated request once a key exists", async () => {
    await seedEnvKeys();
    const response = await lockedServer().inject({ method: "GET", url: "/v1/jobs" });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("unauthorized");
  });

  it("accepts a key from either conventional header", async () => {
    await seedEnvKeys();
    const key = lockedConfig.apiKeys[0]!;
    const bearer = await lockedServer().inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { authorization: `Bearer ${key}` },
    });
    expect(bearer.statusCode).toBe(200);

    const plain = await lockedServer().inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { "x-api-key": key },
    });
    expect(plain.statusCode).toBe(200);
  });

  it("refuses a wrong key without saying why it was wrong", async () => {
    await seedEnvKeys();
    const response = await lockedServer().inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { authorization: "Bearer chk_not_the_key" },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.message).not.toContain("hash");
  });

  it("keeps health, webhooks, and the test sink reachable while locked", async () => {
    await seedEnvKeys();
    const server = lockedServer();

    // A health check that cannot authenticate is not a health check.
    expect((await server.inject({ method: "GET", url: "/v1/health" })).statusCode).toBe(200);

    // The token in the URL is the bearer secret for a webhook.
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "hook",
      targetUrl: "http://127.0.0.1:1/x",
      scheduleType: "webhook",
      cronExpression: null,
    });
    const stored = await pool.query<{ webhook_token: string }>(
      "select webhook_token from jobs where id = $1",
      [job.id],
    );
    const hook = await server.inject({
      method: "POST",
      url: `/v1/hooks/${stored.rows[0]!.webhook_token}`,
      payload: { a: 1 },
      headers: { "content-type": "application/json" },
    });
    expect(hook.statusCode).toBe(202);

    // Jobs reach the sink and carry no key of their own.
    const sink = await server.inject({ method: "GET", url: "/api/test-sink?status=200" });
    expect(sink.statusCode).toBe(200);
  });

  it("creates a key through the API only when already authenticated", async () => {
    await seedEnvKeys();
    const server = lockedServer();

    const anonymous = await server.inject({
      method: "POST",
      url: "/v1/api-keys",
      payload: { name: "sneaky" },
      headers: { "content-type": "application/json" },
    });
    // A fresh deploy must not be fillable by whoever reaches it first.
    expect(anonymous.statusCode).toBe(401);

    const created = await server.inject({
      method: "POST",
      url: "/v1/api-keys",
      payload: { name: "second" },
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${lockedConfig.apiKeys[0]}`,
      },
    });
    expect(created.statusCode).toBe(201);
    const issued = created.json().key;
    expect(issued.startsWith("chk_")).toBe(true);
    expect(created.json().warning).toMatch(/not retrievable/);

    // The new key works immediately.
    const withNew = await server.inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { authorization: `Bearer ${issued}` },
    });
    expect(withNew.statusCode).toBe(200);
  });

  it("lists keys without exposing a single one of them", async () => {
    await seedEnvKeys();
    const { createApiKey } = await import("../auth/keys.js");
    await createApiKey(pool, { name: "listed" });

    const response = await lockedServer().inject({
      method: "GET",
      url: "/v1/api-keys",
      headers: { authorization: `Bearer ${lockedConfig.apiKeys[0]}` },
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.stringify(response.json());
    for (const key of lockedConfig.apiKeys) {
      expect(body).not.toContain(key);
    }
    expect(response.json().keys.length).toBeGreaterThan(0);
  });

  it("stops accepting a revoked key on the very next request", async () => {
    await seedEnvKeys();
    const { createApiKey } = await import("../auth/keys.js");
    const issued = await createApiKey(pool, { name: "temporary" });
    const server = lockedServer();

    const before = await server.inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { authorization: `Bearer ${issued.key}` },
    });
    expect(before.statusCode).toBe(200);

    const revoked = await server.inject({
      method: "DELETE",
      url: `/v1/api-keys/${issued.id}`,
      headers: { authorization: `Bearer ${lockedConfig.apiKeys[0]}` },
    });
    expect(revoked.statusCode).toBe(200);

    const after = await server.inject({
      method: "GET",
      url: "/v1/jobs",
      headers: { authorization: `Bearer ${issued.key}` },
    });
    expect(after.statusCode).toBe(401);

    // Revoking twice is a 404, not a second revocation of the same key.
    const again = await server.inject({
      method: "DELETE",
      url: `/v1/api-keys/${issued.id}`,
      headers: { authorization: `Bearer ${lockedConfig.apiKeys[0]}` },
    });
    expect(again.statusCode).toBe(404);
  });

  it("does not let auth break execution: a job still runs while locked", async () => {
    await seedEnvKeys();
    const target = createServer((_req, res) => res.writeHead(200).end("ok"));
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const address = target.address();
    if (address === null || typeof address === "string") throw new Error("no address");

    const job = await createJob(pool, {
      ...cronJobInput,
      name: "still runs",
      targetUrl: `http://127.0.0.1:${address.port}`,
    });
    const { enqueueRun } = await import("../db/runs.js");
    await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(Date.now() - 1000),
      requestSnapshot: { targetUrl: `http://127.0.0.1:${address.port}`, method: "GET" as const, headers: {}, body: null },
    });

    const deps = createWorkerDeps({ pool, workerId: "w1", leaseMs: 60_000, runPreviewBytes: 2048 });
    const [run] = await deps.claim(1);
    const loaded = await deps.loadJob(run!);
    const result = await deps.execute(loaded, new AbortController().signal);
    await deps.finish(run!, loaded, result);
    expect(result.outcome).toBe("succeeded");

    await new Promise<void>((resolve) => target.close(() => resolve()));
  });
});
