/**
 * Process entry point — the only place that owns a lifecycle.
 *
 * Boot order is deliberate: migrate first (a schema that is behind must never
 * serve traffic), then listen, then start the engine. Shutdown is the mirror
 * image: stop claiming, drain in-flight executions, close the server, close the
 * pool (AGENT_RULES §5 — never abandon mid-flight work).
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { migrateDb, resolveMigrationsDir } from "./db/migrate.js";
import { seedDemoData } from "./seed/demo.js";
import { buildServer } from "./server.js";
import { Scheduler, fireJob, selectDueJobs } from "./scheduler/scheduler.js";
import { Worker, createWorkerId } from "./worker/worker.js";
import { createWorkerDeps } from "./worker/deps.js";
import { createRateLimiter } from "./rate-limit/redis.js";
import { createApiKey } from "./auth/keys.js";
import { alertOnRun } from "./alerts/dispatcher.js";
import type { AppConfig } from "./config.js";

/** How long a draining shutdown waits for in-flight executions. */
const DRAIN_TIMEOUT_MS = 10_000;

function migrationsDirectory(): string {
  const fromEnv = process.env.MIGRATIONS_DIR;
  if (fromEnv !== undefined && fromEnv.trim() !== "") return resolve(fromEnv);
  const here = fileURLToPath(new URL(".", import.meta.url));
  const found = resolveMigrationsDir([
    resolve(here, "../../../migrations"),
    resolve(process.cwd(), "migrations"),
  ]);
  if (found === null) {
    throw new Error("migrations directory not found (set MIGRATIONS_DIR to override)");
  }
  return found;
}

export async function run(config: AppConfig = loadConfig()): Promise<void> {
  const pool = createPool(config.databaseUrl);

  const applied = await migrateDb(pool, migrationsDirectory());
  const server = buildServer({ config, pool });
  if (applied.length > 0) {
    server.log.info(
      { migrations: applied.map((m) => m.name) },
      "schema migrations applied",
    );
  }

  // Seeding happens before the engine starts, so the first scheduler tick already
  // has real jobs to consider rather than racing a half-written demo.
  if (process.env.SEED_DEMO === "true") {
    const seeded = await seedDemoData(pool, { baseUrl: config.appBaseUrl });
    server.log.info(
      { ...seeded },
      seeded.skipped ? "demo seed already present" : "demo seed applied",
    );
  }

  // Keys from the environment are seeded here so they live hashed. Without this, a
  // key given in the environment would have to be stored in plaintext to be
  // comparable — which is the one thing a key store must never do.
  if (config.apiKeys.length > 0) {
    for (const key of config.apiKeys) {
      await createApiKey(pool, { name: "from API_KEYS", key });
    }
    server.log.info(
      { keys: config.apiKeys.length },
      "api keys from the environment are seeded (hashed at rest)",
    );
  }

  await server.listen({ host: config.host, port: config.port });

  const scheduler = new Scheduler(
    {
      dueJobs: (now, limit) => selectDueJobs(pool, now, limit),
      fire: (job, now) => fireJob(pool, job, now),
      log: (message, meta) => server.log.info({ ...meta, scope: "scheduler" }, message),
    },
    { tickMs: config.schedulerTickMs },
  );

  // Built before the engine starts: a limiter that cannot reach Redis falls back to
  // in-process buckets, which is the degraded mode ADR-004 asks for rather than a
  // reason to refuse to boot.
  const rateLimiter = await createRateLimiter(config.redisUrl);
  server.log.info({ mode: rateLimiter.mode }, "rate limiter ready");

  const worker = new Worker(
    { id: createWorkerId(), concurrency: config.workerConcurrency },
    createWorkerDeps({
      pool,
      workerId: createWorkerId(),
      leaseMs: config.leaseMs,
      runPreviewBytes: config.runPreviewBytes,
      rateLimiter,
      log: (message, meta) => server.log.info({ ...meta, scope: "worker" }, message),
      alerter: async (input) => {
        await alertOnRun(
          {
            pool,
            defaultUrl: config.alertWebhookUrl,
            log: (message, meta) => server.log.info({ ...meta, scope: "alerts" }, message),
          },
          input,
        );
      },
    }),
  );

  scheduler.start();
  worker.start();
  console.log(
    `cronhaus api listening on http://${config.host}:${config.port} (worker ${worker.id}, concurrency ${config.workerConcurrency})`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received: draining`);
    scheduler.stop();
    await worker.stop(DRAIN_TIMEOUT_MS);
    await rateLimiter.close().catch(() => undefined);
    await server.close();
    await pool.end();
    console.log("shutdown complete");
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Only auto-boot when executed directly, so tests can import `run` safely.
const invokedDirectly =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
  void run().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}