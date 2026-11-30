import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../config.js";

const valid: Record<string, string | undefined> = {
  DATABASE_URL: "postgres://cronhaus:cronhaus@localhost:5432/cronhaus",
};

describe("loadConfig", () => {
  it("applies documented defaults", () => {
    const config = loadConfig(valid);
    expect(config).toEqual({
      nodeEnv: "development",
      host: "0.0.0.0",
      port: 4000,
      logLevel: "info",
      databaseUrl: "postgres://cronhaus:cronhaus@localhost:5432/cronhaus",
      workerConcurrency: 4,
      schedulerTickMs: 1000,
      leaseMs: 300000,
      runPreviewBytes: 2048,
      redisUrl: null,
      appBaseUrl: "http://localhost:4000",
      apiKeys: [],      alertWebhookUrl: null,
    });
  });

  it("derives appBaseUrl from the port it was not told about", () => {
    expect(loadConfig({ ...valid, PORT: "4100" }).appBaseUrl).toBe("http://localhost:4100");
  });

  it("accepts an explicit appBaseUrl and rejects a non-http one", () => {
    expect(loadConfig({ ...valid, APP_BASE_URL: "http://app:4000" }).appBaseUrl).toBe(
      "http://app:4000",
    );
    expect(() => loadConfig({ ...valid, APP_BASE_URL: "app:4000" })).toThrow(/APP_BASE_URL/);
    expect(() => loadConfig({ ...valid, APP_BASE_URL: "ftp://app" })).toThrow(/APP_BASE_URL/);
  });

  it("reads explicit values and trims them", () => {
    const config = loadConfig({
      DATABASE_URL: "postgresql://u:p@db:5432/x",
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: "4100",
      LOG_LEVEL: "debug",
      WORKER_CONCURRENCY: "8",
      SCHEDULER_TICK_MS: "250",
      LEASE_MS: "60000",
      RUN_PREVIEW_BYTES: "512",
    });
    expect(config.port).toBe(4100);
    expect(config.host).toBe("127.0.0.1");
    expect(config.logLevel).toBe("debug");
    expect(config.workerConcurrency).toBe(8);
    expect(config.schedulerTickMs).toBe(250);
    expect(config.leaseMs).toBe(60000);
    expect(config.runPreviewBytes).toBe(512);
    expect(config.databaseUrl).toBe("postgresql://u:p@db:5432/x");
  });

  it("treats an empty REDIS_URL as disabled and keeps a configured one", () => {
    expect(loadConfig({ ...valid, REDIS_URL: "  " }).redisUrl).toBeNull();
    expect(loadConfig({ ...valid, REDIS_URL: "redis://cache:6379" }).redisUrl).toBe(
      "redis://cache:6379",
    );
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL: "   " })).toThrow(/DATABASE_URL is required/);
  });

  it("rejects a non-postgres DATABASE_URL", () => {
    expect(() => loadConfig({ DATABASE_URL: "mysql://localhost/x" })).toThrow(
      /postgres:\/\/ or postgresql:\/\//,
    );
  });

  it("rejects an out-of-range port instead of clamping it", () => {
    expect(() => loadConfig({ ...valid, PORT: "0" })).toThrow(/PORT must be an integer/);
    expect(() => loadConfig({ ...valid, PORT: "70000" })).toThrow(/PORT must be an integer/);
    expect(() => loadConfig({ ...valid, PORT: "not-a-number" })).toThrow(/PORT must be an integer/);
  });

  it("rejects an unknown log level", () => {
    expect(() => loadConfig({ ...valid, LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL must be one of/);
  });

  it("refuses impossible engine bounds", () => {
    expect(() => loadConfig({ ...valid, WORKER_CONCURRENCY: "0" })).toThrow(/WORKER_CONCURRENCY/);
    expect(() => loadConfig({ ...valid, LEASE_MS: "10" })).toThrow(/LEASE_MS/);
  });
});
