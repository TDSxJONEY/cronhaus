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
import { templatesRoutes } from "./http/routes/templates.js";
import { hooksRoutes } from "./http/routes/hooks.js";
import { apiKeysRoutes } from "./http/routes/api-keys.js";
import { statsRoutes } from "./http/routes/stats.js";
import { testSinkRoutes } from "./http/routes/test-sink.js";
import { registerAuth } from "./auth/hook.js";

export interface BuildServerOptions {
  readonly config: AppConfig;
  readonly pool: Pool;
  readonly logger?: FastifyServerOptions["logger"];
  /** Injected randomness for the test-sink's failure dial (test seam). */
  readonly testSinkRandom?: () => number;
  /** Audit log for key use. Defaults to the server logger. */
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
}

export function buildServer(options: BuildServerOptions): FastifyInstance {
  // pino-pretty is a devDependency: production runs structured JSON logs and never
  // loads it, which is why the missing module could only bite a local dev boot.
  const logger: FastifyServerOptions["logger"] =
    options.config.nodeEnv === "production"
      ? { level: options.config.logLevel }
      : { level: options.config.logLevel, transport: { target: "pino-pretty", options: { colorize: true } } };

  const app = Fastify({
    logger: options.logger ?? logger,
    bodyLimit: 1024 * 1024,
  });

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  // Auth is installed before any route so it also guards the routes registered
  // below; when no keys exist it is a no-op and the API answers open, which is the
  // locked contract for a self-hosted instance on a laptop.
  registerAuth(app, {
    pool: options.pool,
    enabled: options.config.apiKeys.length > 0,
    onAuthenticated: (digest) =>
      options.log?.("api key used", { scope: "auth", digest: digest.slice(0, 8) }),
  });

  app.get("/v1/health", async () => ({ status: "ok", uptime: process.uptime() }));

  app.register(jobsRoutes, { pool: options.pool });
  app.register(runsRoutes, { pool: options.pool });

  // The built-in dummy target (ADR-008) needs no pool: it is a stateless echo.
  app.register(testSinkRoutes, {
    ...(options.testSinkRandom === undefined ? {} : { random: options.testSinkRandom }),
  });

  app.register(templatesRoutes, { baseUrl: options.config.appBaseUrl });

  // Inbound webhooks need no config beyond the pool: the token in the URL is the
  // authentication, so there is no key to configure.
  app.register(hooksRoutes, { pool: options.pool });

  // Key management, behind auth like every other /v1 route.
  app.register(apiKeysRoutes, { pool: options.pool });

  // Overview aggregates — one route, four questions, no new state.
  app.register(statsRoutes, { pool: options.pool });

  return app;
}