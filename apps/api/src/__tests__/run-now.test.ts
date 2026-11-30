/**
 * Run-now and the idempotency window.
 *
 * The point of the key is that a client which retries cannot tell whether the first
 * attempt landed, so the server has to remember it. What matters is therefore not
 * "a second call returns the same thing" — it is "a *retry* returns the same thing,
 * a deliberate second run does not, and two simultaneous retries produce one run".
 */

import type { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { listRuns } from "../db/runs.js";
import { runNow } from "../db/run-now.js";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { cronJobInput, makePool } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("run now", () => {
  let pool: Pool;

  beforeEach(async () => {
    pool = await makePool();
  });

  afterEach(async () => {
    await pool.end();
  });

  const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });
  const app = () => buildServer({ config, pool, logger: false });

  async function job() {
    return createJob(pool, { ...cronJobInput, name: "runnable", targetUrl: "http://127.0.0.1:1/x" });
  }

  const runsFor = async (jobId: string) =>
    (
      await listRuns(pool, {
        jobId,
        state: null,
        limit: 100,
        cursor: null,
        q: null,
      })
    ).items;

  it("starts a run immediately, without waiting for the schedule", async () => {
    const created = await job();
    const stored = (await runsFor(created.id)).length;

    const result = await runNow(pool, { jobId: created.id, key: null, job: created });
    expect(result.deduped).toBe(false);
    expect(result.run.state).toBe("pending");
    expect(result.run.scheduledFor.getTime()).toBeLessThanOrEqual(Date.now() + 50);
    expect(await runsFor(created.id)).toHaveLength(stored + 1);
  });

  it("returns the first run for a repeated key instead of starting another", async () => {
    const created = await job();
    const first = await runNow(pool, { jobId: created.id, key: "retry-1", job: created });
    const second = await runNow(pool, { jobId: created.id, key: "retry-1", job: created });

    expect(second.deduped).toBe(true);
    expect(second.run.id).toBe(first.run.id);
    expect(await runsFor(created.id)).toHaveLength(1);
  });

  it("treats a different key as a different run", async () => {
    const created = await job();
    const first = await runNow(pool, { jobId: created.id, key: "a", job: created });
    const second = await runNow(pool, { jobId: created.id, key: "b", job: created });
    expect(second.run.id).not.toBe(first.run.id);
    expect(second.deduped).toBe(false);
    expect(await runsFor(created.id)).toHaveLength(2);
  });

  it("scopes dedupe to the job: the same key on another job is another run", async () => {
    const first = await job();
    const second = await createJob(pool, { ...cronJobInput, name: "other", targetUrl: "http://127.0.0.1:1/y" });
    const a = await runNow(pool, { jobId: first.id, key: "shared", job: first });
    const b = await runNow(pool, { jobId: second.id, key: "shared", job: second });
    expect(b.run.id).not.toBe(a.run.id);
    expect(b.deduped).toBe(false);
  });

  it("lets a key fire again once the 24h window has passed", async () => {
    const created = await job();
    const first = await runNow(pool, { jobId: created.id, key: "aged", job: created });

    // Age the record past the window rather than waiting a day for it.
    await pool.query("update idempotency_keys set created_at = created_at - interval '30 days'");

    const second = await runNow(pool, { jobId: created.id, key: "aged", job: created });
    expect(second.deduped).toBe(false);
    expect(second.run.id).not.toBe(first.run.id);
    expect(await runsFor(created.id)).toHaveLength(2);
  });

  it("produces one run when two callers present the same key at once", async () => {
    const created = await job();
    // Two requests that overlap: the unique index on (job_id, key) is what makes
    // this a single run rather than two.
    const [a, b] = await Promise.all([
      runNow(pool, { jobId: created.id, key: "race", job: created }),
      runNow(pool, { jobId: created.id, key: "race", job: created }),
    ]);
    const ids = new Set([a.run.id, b.run.id]);
    expect(ids.size).toBe(1);
    expect(await runsFor(created.id)).toHaveLength(1);
  });

  it("exposes the key through the header, and the body as a fallback", async () => {
    const created = await job();

    const byHeader = await app().inject({
      method: "POST",
      url: `/v1/jobs/${created.id}/run`,
      headers: { "idempotency-key": "header-key" },
    });
    expect(byHeader.statusCode).toBe(202);

    const again = await app().inject({
      method: "POST",
      url: `/v1/jobs/${created.id}/run`,
      headers: { "idempotency-key": "header-key" },
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().deduped).toBe(true);
    expect(again.json().run.id).toBe(byHeader.json().run.id);

    const byBody = await app().inject({
      method: "POST",
      url: `/v1/jobs/${created.id}/run`,
      payload: { idempotencyKey: "body-key" },
      headers: { "content-type": "application/json" },
    });
    expect(byBody.statusCode).toBe(202);
    expect(await runsFor(created.id)).toHaveLength(2);
  });

  it("runs each time when no key is given, because a manual click is not a retry", async () => {
    const created = await job();
    await app().inject({ method: "POST", url: `/v1/jobs/${created.id}/run` });
    await app().inject({ method: "POST", url: `/v1/jobs/${created.id}/run` });
    expect(await runsFor(created.id)).toHaveLength(2);
  });

  it("404s an unknown job rather than creating an orphan run", async () => {
    const response = await app().inject({
      method: "POST",
      url: "/v1/jobs/00000000-0000-0000-0000-000000000000/run",
    });
    expect(response.statusCode).toBe(404);
  });
});
