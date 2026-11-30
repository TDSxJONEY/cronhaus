/**
 * Overview aggregations, as one route.
 */

import type { FastifyPluginAsync } from "fastify";
import type { Pool } from "pg";
import { readOverviewStats } from "../../db/stats.js";

export const statsRoutes: FastifyPluginAsync<{ pool: Pool }> = async (app, options) => {
  app.get("/v1/stats", async () => ({ stats: await readOverviewStats(options.pool) }));
};