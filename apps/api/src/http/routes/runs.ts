/**
 * Run log routes. Read-only: runs are written by the scheduler and workers,
 * never by a client — replay and run-now arrive in v0.2/v0.3.
 */

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Pool } from "pg";
import { isRunState } from "@cronhaus/core";
import { listRuns } from "../../db/runs.js";
import { CursorError } from "../../db/cursor.js";
import { uuidSchema } from "../schemas.js";
import { sendApiError } from "../errors.js";

const listRunsQuerySchema = z.object({
  jobId: uuidSchema.nullish().default(null),
  state: z.string().nullish().default(null).refine(
    (value) => value === null || value === undefined || isRunState(value),
    { message: "state must be one of pending, running, succeeded, dead" },
  ),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(256).nullish().default(null),
});

export interface RunsRoutesOptions {
  readonly pool: Pool;
}

export const runsRoutes: FastifyPluginAsync<RunsRoutesOptions> = async (app, options) => {
  const pool = options.pool;

  app.get("/v1/runs", async (request, reply) => {
    const query = listRunsQuerySchema.parse(request.query);
    try {
      const page = await listRuns(pool, {
        jobId: query.jobId,
        state: query.state as Parameters<typeof listRuns>[1]["state"],
        limit: query.limit,
        cursor: query.cursor,
      });
      reply.send({ runs: page.items, nextCursor: page.nextCursor });
    } catch (error) {
      if (error instanceof CursorError) {
        sendApiError(reply, 400, "invalid_request", error.message);
        return;
      }
      throw error;
    }
  });

  app.get<{ Params: { id: string } }>("/v1/runs/:id", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const { rows } = await pool.query("select * from runs where id = $1", [id]);
    if (rows[0] === undefined) {
      sendApiError(reply, 404, "not_found", `run ${id} not found`);
      return;
    }
    reply.send({ run: rows[0] });
  });
};