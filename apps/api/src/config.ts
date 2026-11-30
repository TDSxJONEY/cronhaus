/**
 * Environment surface for the API process.
 *
 * ADR-010 caps the user-facing knobs at SEED_DEMO / DEMO_MODE / API_KEYS;
 * everything below is engine tuning with a documented default. loadConfig is
 * pure — it reads only the object it is handed — so the whole surface can be
 * unit tested without a live server.
 */

export type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace";

const LOG_LEVELS: readonly LogLevel[] = ["fatal", "error", "warn", "info", "debug", "trace"];

export interface AppConfig {
  readonly nodeEnv: string;
  readonly host: string;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
  readonly workerConcurrency: number;
  readonly schedulerTickMs: number;
  readonly leaseMs: number;
  readonly runPreviewBytes: number;
  /** Empty string in the environment means "disabled" (v0.1 ships without Redis). */
  readonly redisUrl: string | null;
  /**
   * The API's own externally-reachable base URL.
   *
   * Anything that stores a target URL — the demo seed, the template catalogue —
   * must store an absolute one, because a relative path is not a URL the worker can
   * fetch. Which host that is depends on where the API runs: `localhost:4000` for a
   * native run, the compose service name inside Docker.
   */
  readonly appBaseUrl: string;
  /**
   * Keys presented on startup, seeded into the database so they live hashed.
   *
   * This is the bootstrap: the first way a key gets into a fresh instance. It is
   * also the switch — auth is off while this is empty, which is the locked
   * contract for a self-hosted instance on a laptop.
   */
  readonly apiKeys: readonly string[];
  /** Instance-level default for failure alerts when a job carries no URL of its own. */
  readonly alertWebhookUrl: string | null;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Parse a required positive integer with an explicit range, or a default. */
function readInt(
  raw: string | undefined,
  key: string,
  bounds: { min: number; max: number },
  fallback: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < bounds.min || value > bounds.max) {
    throw new ConfigError(`${key} must be an integer between ${bounds.min} and ${bounds.max}`);
  }
  return value;
}

function readString(raw: string | undefined, key: string, fallback: string): string {
  if (raw === undefined || raw.trim() === "") return fallback;
  return raw.trim();
}

/** Load and validate the process environment. Throws ConfigError on bad input. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const databaseUrl = readString(env.DATABASE_URL, "DATABASE_URL", "");
  if (databaseUrl === "") {
    throw new ConfigError("DATABASE_URL is required (see .env.example)");
  }
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new ConfigError("DATABASE_URL must be a postgres:// or postgresql:// URL");
  }

  const redisUrl = env.REDIS_URL?.trim() ?? "";

  const logLevelRaw = readString(env.LOG_LEVEL, "LOG_LEVEL", "info");
  if (!(LOG_LEVELS as readonly string[]).includes(logLevelRaw)) {
    throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
  }

  const port = readInt(env.PORT, "PORT", { min: 1, max: 65535 }, 4000);
  const appBaseUrl = readString(env.APP_BASE_URL, "APP_BASE_URL", `http://localhost:${port}`);
  if (!/^https?:\/\//.test(appBaseUrl)) {
    throw new ConfigError("APP_BASE_URL must be an http(s) URL (it is used to build target URLs)");
  }

  const apiKeys = (env.API_KEYS ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key !== "");

  const alertWebhookUrl = env.ALERT_WEBHOOK_URL?.trim() ?? "";

  return {
    nodeEnv: readString(env.NODE_ENV, "NODE_ENV", "development"),
    host: readString(env.HOST, "HOST", "0.0.0.0"),
    port: readInt(env.PORT, "PORT", { min: 1, max: 65535 }, 4000),
    logLevel: logLevelRaw as LogLevel,
    databaseUrl,
    workerConcurrency: readInt(env.WORKER_CONCURRENCY, "WORKER_CONCURRENCY", { min: 1, max: 512 }, 4),
    schedulerTickMs: readInt(env.SCHEDULER_TICK_MS, "SCHEDULER_TICK_MS", { min: 100, max: 600000 }, 1000),
    leaseMs: readInt(env.LEASE_MS, "LEASE_MS", { min: 1000, max: 3600000 }, 300000),
    runPreviewBytes: readInt(env.RUN_PREVIEW_BYTES, "RUN_PREVIEW_BYTES", { min: 0, max: 1048576 }, 2048),
    redisUrl: redisUrl === "" ? null : redisUrl,
    appBaseUrl,
    apiKeys,
    alertWebhookUrl: alertWebhookUrl === "" ? null : alertWebhookUrl,
  };
}