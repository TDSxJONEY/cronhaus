/**
 * Inbound webhooks.
 *
 * The point of the feature is the unification (ADR-007): a webhook POST and a
 * scheduled fire produce the same run, through the same queue. So the tests that
 * matter are the ones that drive a POST all the way through the worker to a real
 * target, and assert that the body the target received is the body that was posted
 * — nothing else about this endpoint is new.
 */

import { createServer, type Server } from "node:http";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJob } from "../db/jobs.js";
import { listRuns } from "../db/runs.js";
import { createWorkerDeps } from "../worker/deps.js";
import { signBody } from "@cronhaus/core";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { cronJobInput, makePool } from "./test-db.js";

describe.skipIf(!process.env.CRONHAUS_TEST_DATABASE_URL)("inbound webhooks", () => {
  let pool: Pool;
  let target: Server;
  let targetUrl: string;
  let calls: { method?: string | undefined; body: string; headers: Record<string, string> }[];

  beforeAll(async () => {
    calls = [];
    target = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        calls.push({
          method: req.method,
          body: Buffer.concat(chunks).toString(),
          headers: req.headers as Record<string, string>,
        });
        res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
    const address = target.address();
    if (address === null || typeof address === "string") throw new Error("no address");
    targetUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => target.close(() => resolve()));
  });

  beforeEach(async () => {
    pool = await makePool();
    calls = [];
  });

  afterEach(async () => {
    await pool.end();
  });

  const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });
  const app = () => buildServer({ config, pool, logger: false });

  /** A webhook POST, with the content type Fastify's JSON parser requires. */
  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
    app().inject({
      method: "POST",
      url,
      payload: typeof payload === "string" ? payload : JSON.stringify(payload),
      headers: { "content-type": "application/json", ...headers },
    });

  const hookUrl = (token: string): string => `/v1/hooks/${token}`;

  /** Drain whatever runs are pending, as the real worker would. */
  async function executePending(): Promise<void> {
    const deps = createWorkerDeps({
      pool,
      workerId: "w1",
      leaseMs: 60_000,
      runPreviewBytes: 2048,
    });
    for (let round = 0; round < 3; round += 1) {
      const claimed = await deps.claim(5);
      if (claimed.length === 0) return;
      for (const run of claimed) {
        const job = await deps.loadJob(run);
        const result = await deps.execute(job, new AbortController().signal);
        await deps.finish(run, job, result);
      }
    }
  }

  async function webhookJob(): Promise<{ id: string; token: string }> {
    const job = await createJob(pool, {
      ...cronJobInput,
      name: "inbound",
      targetUrl,
      method: "POST",
      scheduleType: "webhook",
      cronExpression: null,
    });
    const stored = await pool.query<{ webhook_token: string }>(
      "select webhook_token from jobs where id = $1",
      [job.id],
    );
    return { id: job.id, token: stored.rows[0]!.webhook_token };
  }

  const runsFor = async (jobId: string) =>
    (
      await listRuns(pool, {
        jobId,
        state: null,
        limit: 10,
        cursor: null,
        q: null,
      })
    ).items;

  it("gives a webhook job a token at creation", async () => {
    const job = await webhookJob();
    expect(job.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    // A slash would make a URL nobody can address.
    expect(job.token).not.toContain("/");
  });

  it("enqueues a run carrying the posted body, and delivers exactly that", async () => {
    const job = await webhookJob();
    const payload = { event: "payment.succeeded", amount: 4200 };

    const response = await post(hookUrl(job.token), payload);
    expect(response.statusCode).toBe(202);
    expect(response.json().run.state).toBe("pending");

    await executePending();

    // The target received the posted body, not the job's configured body — which
    // is what snapshot-driven execution buys.
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body)).toEqual(payload);

    expect((await runsFor(job.id))[0]!.state).toBe("succeeded");
  });

  it("accepts a signed body and rejects one that was modified", async () => {
    const job = await webhookJob();
    const payload = JSON.stringify({ event: "a" });
    const good = signBody(job.token, payload);

    const accepted = await post(hookUrl(job.token), payload, {
      "x-cronhaus-signature": good,
    });
    expect(accepted.statusCode).toBe(202);

    const tampered = await post(
      hookUrl(job.token),
      { event: "b" },
      { "x-cronhaus-signature": good },
    );
    // Signed for {"event":"a"} but delivered {"event":"b"}.
    expect(tampered.statusCode).toBe(401);
    expect(tampered.json().error.code).toBe("invalid_signature");

    // Nothing was enqueued by the rejected request.
    expect(await runsFor(job.id)).toHaveLength(1);
  });

  it("rejects a signature that used a scheme it did not pin", async () => {
    const job = await webhookJob();
    const payload = JSON.stringify({ event: "a" });
    const response = await post(
      hookUrl(job.token),
      payload,
      { "x-cronhaus-signature": signBody(job.token, payload).replace("sha256=", "sha1=") },
    );
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("invalid_signature");
  });

  it("forwards a non-JSON body rather than rejecting it", async () => {
    const job = await webhookJob();
    const text = "plain text from a sender who does not speak JSON";
    const response = await post(hookUrl(job.token), text, { "content-type": "text/plain" });
    expect(response.statusCode).toBe(202);

    await executePending();
    expect(calls[0]!.body).toBe(text);
  });

  it("rejects an unknown token without saying whether the job exists", async () => {
    const unknown = await post("/v1/hooks/not-a-real-token", { a: 1 });
    expect(unknown.statusCode).toBe(404);

    // A token-shaped value that names a cron job is the same answer.
    const cron = await createJob(pool, { ...cronJobInput, name: "cron only", targetUrl });
    const wrongShape = await post(hookUrl(cron.id), { a: 1 });
    expect(wrongShape.statusCode).toBe(404);
    expect(wrongShape.json().error.code).toBe(unknown.json().error.code);
  });

  it("refuses a paused webhook without enqueuing", async () => {
    const job = await webhookJob();
    await pool.query("update jobs set enabled = false where id = $1", [job.id]);
    const response = await post(hookUrl(job.token), { a: 1 });
    expect(response.statusCode).toBe(409);
    expect(await runsFor(job.id)).toHaveLength(0);
  });

  it("rejects a body over the cap rather than storing it", async () => {
    const job = await webhookJob();
    const response = await post(hookUrl(job.token), { blob: "x".repeat(300 * 1024) });
    expect(response.statusCode).toBe(413);
    expect(await runsFor(job.id)).toHaveLength(0);
  });

  it("queues the payload as the run's body without touching the job's", async () => {
    const job = await webhookJob();
    await post(hookUrl(job.token), { from: "webhook" });

    const runs = await runsFor(job.id);
    expect((runs[0]!.requestSnapshot as { body: unknown }).body).toEqual({ from: "webhook" });

    // The job's own body is untouched: the run carries this delivery, not a
    // rewritten default.
    const stored = await pool.query<{ body: unknown }>("select body from jobs where id = $1", [
      job.id,
    ]);
    expect(stored.rows[0]!.body).toBeNull();
  });
});
