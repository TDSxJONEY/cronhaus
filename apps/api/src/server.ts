/**
 * Fastify instance builder.
 *
 * Pure construction — no listen(), no pool.close(), no process wiring. That is
 * what makes the whole HTTP surface testable with app.inject() and lets start.ts
 * own the lifecycle (signals, drain, shutdown).
 */

import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { Pool } from "pg";
import type { AppConfig } from "./config.js";
import { errorHandler, notFoundHandler } from "./http/errors.js";
import { jobsRoutes } from "./http/routes/jobs.js";
import { runsRoutes } from "./http/routes/runs.js";

export interface BuildServerOptions {
  readonly config: AppConfig;
  readonly pool: Pool;
  readonly logger?: FastifyServerOptions["logger"];
}

export function buildServer(options: BuildServerOptions): FastifyInstance {
  const app = Fastify({
    logger:
      options.logger ??
      (options.config.nodeEnv === "production"
        ? { level: options.config.logLevel }
        : { level: options.config.logLevel, transport: { target: "pino-pretty" } }),
    bodyLimit: 1024 * 1024,
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  app.get("/v1/health", async () => ({ status: "ok", uptime: process.uptime() }));

  app.register(jobsRoutes, { pool: options.pool });
  app.register(runsRoutes, { pool: options.pool });

  return app;
}