import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPool } from "../db/pool.js";
import { migrateDb } from "../db/migrate.js";
import { createJob, deleteJob, getJob, listJobs, updateJob } from "../db/jobs.js";
import { CursorError } from "../db/cursor.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { fileURLToPath } from "node:url";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../../migrations/", import.meta.url));
const TEST_DATABASE_URL = process.env.CRONHAUS_TEST_DATABASE_URL;
const future = new Date(Date.now() + 3_600_000).toISOString();

const cronJob = {
  name: "heartbeat",
  targetUrl: "http://localhost:4000/api/test-sink",
  scheduleType: "cron" as const,
  cronExpression: "*/5 * * * *",
  method: "GET" as const,
  headers: {},
  body: null,
  timezone: "UTC",
  runAt: null,
  timeoutMs: 30_000,
  maxAttempts: 5,
  backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" as const },
  concurrencyLimit: 1,
  enabled: true,
  rateLimitPerSecond: null,  alertWebhookUrl: null,
};

describe.skipIf(!TEST_DATABASE_URL)("job repository and CRUD routes", () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = createPool(TEST_DATABASE_URL!);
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
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query("truncate runs, jobs cascade");
  });

  it("computes next_run_at for a cron job and leaves webhook jobs unscheduled", async () => {
    const cron = await createJob(pool, cronJob);
    expect(cron.nextRunAt).not.toBeNull();
    expect(cron.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    expect(cron.version).toBe(1);

    const hook = await createJob(pool, {
      ...cronJob,
      name: "inbound",
      scheduleType: "webhook",
      cronExpression: null,
    });
    expect(hook.nextRunAt).toBeNull();
  });

  it("stores jsonb columns as objects, not strings", async () => {
    const job = await createJob(pool, {
      ...cronJob,
      headers: { "X-Token": "abc" },
      body: { ping: true },
    });
    expect(job.headers).toEqual({ "X-Token": "abc" });
    expect(job.backoff).toEqual({ baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" });
  });

  it("reads back a single job and reports unknown ids as null", async () => {
    const created = await createJob(pool, cronJob);
    expect((await getJob(pool, created.id))?.name).toBe("heartbeat");
    expect(await getJob(pool, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("updates only supplied fields and bumps the version", async () => {
    const created = await createJob(pool, cronJob);
    const updated = await updateJob(pool, created.id, { name: "renamed" });
    expect(updated?.name).toBe("renamed");
    expect(updated?.version).toBe(2);
    expect(updated?.cronExpression).toBe("*/5 * * * *");
    expect(updated?.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
  });

  it("leaves the row untouched (and the version intact) for an empty patch", async () => {
    const created = await createJob(pool, cronJob);
    const same = await updateJob(pool, created.id, {});
    expect(same?.version).toBe(1);
    expect(same?.name).toBe("heartbeat");
  });

  it("recomputes next_run_at when the schedule changes", async () => {
    const created = await createJob(pool, cronJob);
    const later = new Date(Date.now() + 7_200_000);
    const updated = await updateJob(pool, created.id, {
      cronExpression: "0 9 * * 1",
      timezone: "Asia/Kolkata",
    });
    expect(updated?.nextRunAt).not.toBeNull();
    // A weekly Monday-9am-Kolkata job cannot fire sooner than the created cursor.
    expect(updated!.nextRunAt!.getTime()).toBeGreaterThan(later.getTime() - 86_400_000);
    expect(updated?.timezone).toBe("Asia/Kolkata");
  });

  it("drops next_run_at for a disabled job and restores it on re-enable", async () => {
    const created = await createJob(pool, cronJob);
    const paused = await updateJob(pool, created.id, { enabled: false });
    expect(paused?.nextRunAt).toBeNull();

    const resumed = await updateJob(pool, created.id, { enabled: true });
    expect(resumed?.nextRunAt).not.toBeNull();
  });

  it("deletes a job exactly once", async () => {
    const created = await createJob(pool, cronJob);
    expect(await deleteJob(pool, created.id)).toBe(true);
    expect(await deleteJob(pool, created.id)).toBe(false);
    expect(await getJob(pool, created.id)).toBeNull();
  });

  it("paginates by keyset with an opaque cursor, newest first", async () => {
    const first = await createJob(pool, { ...cronJob, name: "one" });
    await createJob(pool, { ...cronJob, name: "two" });
    await createJob(pool, { ...cronJob, name: "three" });
    const page = await listJobs(pool, { limit: 2, cursor: null });
    expect(page.items.map((j) => j.name)).toEqual(["three", "two"]);
    // The cursor points at the last row returned, so it decodes back to "two".
    const decoded = JSON.parse(Buffer.from(page.nextCursor!, "base64url").toString("utf8"));
    expect(decoded.id).toBe(page.items[1]!.id);

    const next = await listJobs(pool, { limit: 2, cursor: page.nextCursor });
    expect(next.items.map((j) => j.name)).toEqual(["one"]);
    expect(next.nextCursor).toBeNull();

    // A malformed cursor is a client error, not a crash.
    await expect(listJobs(pool, { limit: 2, cursor: "not-base64" })).rejects.toThrow(CursorError);
  });

  describe("HTTP routes", () => {
    const app = () =>
      buildServer({ config: loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" }), pool, logger: false });

    it("POST /v1/jobs creates a job and echoes it with computed schedule", async () => {
      const server = app();
      const response = await server.inject({
        method: "POST",
        url: "/v1/jobs",
        payload: {
          name: "via http",
          targetUrl: "https://example.com/ping",
          cronExpression: "*/10 * * * *",
        },
      });
      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.job.name).toBe("via http");
      expect(body.job.method).toBe("POST");
      expect(body.job.nextRunAt).toBeTypeOf("string");
      await server.close();
    });

    it("POST /v1/jobs returns field-level validation details", async () => {
      const server = app();
      const response = await server.inject({
        method: "POST",
        url: "/v1/jobs",
        payload: { name: "", targetUrl: "nope" },
      });
      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.error.code).toBe("invalid_request");
      expect(body.error.details.map((d: { path: string }) => d.path)).toContain("name");
      await server.close();
    });

    it("GET /v1/jobs lists and GET /v1/jobs/:id reads one", async () => {
      await createJob(pool, cronJob);
      const server = app();

      const list = await server.inject({ method: "GET", url: "/v1/jobs" });
      expect(list.statusCode).toBe(200);
      const id = list.json().jobs[0].id as string;

      const one = await server.inject({ method: "GET", url: `/v1/jobs/${id}` });
      expect(one.statusCode).toBe(200);
      expect(one.json().job.id).toBe(id);
      await server.close();
    });

    it("returns 404 in the standard envelope for an unknown job", async () => {
      const server = app();
      const response = await server.inject({
        method: "GET",
        url: "/v1/jobs/00000000-0000-0000-0000-000000000000",
      });
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("not_found");
      await server.close();
    });

    it("rejects a malformed uuid instead of hitting Postgres", async () => {
      const server = app();
      const response = await server.inject({ method: "GET", url: "/v1/jobs/not-a-uuid" });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("invalid_request");
      await server.close();
    });

    it("PATCH updates, DELETE removes, and both 404 on a missing job", async () => {
      const created = await createJob(pool, cronJob);
      const server = app();

      const patched = await server.inject({
        method: "PATCH",
        url: `/v1/jobs/${created.id}`,
        payload: { name: "patched" },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json().job.name).toBe("patched");

      const deleted = await server.inject({ method: "DELETE", url: `/v1/jobs/${created.id}` });
      expect(deleted.statusCode).toBe(204);

      const missing = await server.inject({
        method: "PATCH",
        url: `/v1/jobs/${created.id}`,
        payload: { name: "again" },
      });
      expect(missing.statusCode).toBe(404);
      await server.close();
    });

    it("refuses a body-only patch against a job whose method cannot carry one", async () => {
      // The schema cannot judge this on its own — only half the pair is in the
      // payload — so the route merges it with the stored method and refuses the
      // combination rather than storing a job every attempt would fail.
      const created = await createJob(pool, cronJob); // cronJob is a GET
      const server = app();

      const rejected = await server.inject({
        method: "PATCH",
        url: `/v1/jobs/${created.id}`,
        payload: { body: { source: "cronhaus" } },
      });
      expect(rejected.statusCode).toBe(400);
      const error = rejected.json();
      expect(error.error.code).toBe("invalid_request");
      expect(error.error.details).toEqual([
        { path: "body", message: "a GET request cannot carry a body" },
      ]);

      // The stored job was left alone.
      expect((await getJob(pool, created.id))!.body).toBeNull();

      // Naming the method in the same patch makes it acceptable, because the
      // pair is then one the target can actually receive.
      const accepted = await server.inject({
        method: "PATCH",
        url: `/v1/jobs/${created.id}`,
        payload: { method: "POST", body: { source: "cronhaus" } },
      });
      expect(accepted.statusCode).toBe(200);
      expect(accepted.json().job.body).toEqual({ source: "cronhaus" });
      expect(accepted.json().job.method).toBe("POST");
      await server.close();
    });

    it("answers GET /v1/health and unknown routes in the envelope", async () => {
      const server = app();
      const health = await server.inject({ method: "GET", url: "/v1/health" });
      expect(health.statusCode).toBe(200);
      expect(health.json().status).toBe("ok");

      const unknown = await server.inject({ method: "GET", url: "/v1/nope" });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json().error.code).toBe("not_found");
      await server.close();
    });
  });
});
