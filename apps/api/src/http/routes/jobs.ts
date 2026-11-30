/**
 * Job CRUD routes. Zod parses the request, the repository executes the SQL, and
 * every failure comes back in the standard envelope (see ../errors.ts).
 */

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Pool } from "pg";
import {
  createJob,
  deleteJob,
  getJob,
  listJobs,
  updateJob,
} from "../../db/jobs.js";
import { IDEMPOTENCY_HEADER, runNow } from "../../db/run-now.js";
import { CursorError } from "../../db/cursor.js";
import { jobCreateSchema, jobUpdateSchema, uuidSchema } from "../schemas.js";
import { sendApiError } from "../errors.js";

const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).nullish().default(null),
});

export interface JobsRoutesOptions {
  readonly pool: Pool;
}

export const jobsRoutes: FastifyPluginAsync<JobsRoutesOptions> = async (app, options) => {
  const pool = options.pool;

  app.post("/v1/jobs", async (request, reply) => {
    const input = jobCreateSchema.parse(request.body);
    const job = await createJob(pool, input);
    reply.code(201).send({ job });
  });

  app.get("/v1/jobs", async (request, reply) => {
    const query = listQuerySchema.parse(request.query);
    try {
      const page = await listJobs(pool, { limit: query.limit, cursor: query.cursor });
      reply.send({ jobs: page.items, nextCursor: page.nextCursor });
    } catch (error) {
      if (error instanceof CursorError) {
        sendApiError(reply, 400, "invalid_request", error.message);
        return;
      }
      throw error;
    }
  });

  app.get<{ Params: { id: string } }>("/v1/jobs/:id", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const job = await getJob(pool, id);
    if (job === null) {
      sendApiError(reply, 404, "not_found", `job ${id} not found`);
      return;
    }
    reply.send({ job });
  });

  app.patch<{ Params: { id: string } }>("/v1/jobs/:id", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const input = jobUpdateSchema.parse(request.body);
    const job = await updateJob(pool, id, input);
    if (job === null) {
      sendApiError(reply, 404, "not_found", `job ${id} not found`);
      return;
    }
    reply.send({ job });
  });

  app.delete<{ Params: { id: string } }>("/v1/jobs/:id", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const deleted = await deleteJob(pool, id);
    if (!deleted) {
      sendApiError(reply, 404, "not_found", `job ${id} not found`);
      return;
    }
    reply.code(204).send();
  });

  /**
   * Run now, bypassing the schedule.
   *
   * `Idempotency-Key` is what makes this safe to retry: the same key inside 24h
   * returns the run the first attempt created instead of starting a second one,
   * which is the difference between a client that retries and a job that ran twice.
   */
  app.post<{ Params: { id: string } }>("/v1/jobs/:id/run", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const job = await getJob(pool, id);
    if (job === null) {
      sendApiError(reply, 404, "not_found", `job ${id} not found`);
      return;
    }

    const header = request.headers[IDEMPOTENCY_HEADER];
    const bodyKey =
      typeof request.body === "object" && request.body !== null
        ? (request.body as { idempotencyKey?: unknown }).idempotencyKey
        : undefined;
    const key = typeof header === "string" ? header : typeof bodyKey === "string" ? bodyKey : null;

    const result = await runNow(pool, { jobId: id, key, job });
    reply.code(result.deduped ? 200 : 202).send({
      run: result.run,
      deduped: result.deduped,
    });
  });
};