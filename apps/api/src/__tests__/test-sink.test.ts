/**
 * The built-in dummy target. Its whole job is to be predictable, so the tests
 * assert the dial rather than a screenshot of it — including that a deterministic
 * dial is deterministic, because a flaky sink would make every reliability test
 * above it flaky too.
 */

import { describe, expect, it } from "vitest";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { resolveTestSinkStatus, testSinkRoutes } from "../http/routes/test-sink.js";
import { testSinkQuerySchema } from "../http/schemas.js";

const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });

/** A pool the server never queries: the sink has no database surface. */
const pool = createPool(config.databaseUrl);

/**
 * The sink registered with a deterministic random, so a probabilistic dial becomes
 * a reproducible one. Without this, every test above the sink would inherit its
 * coin flips.
 */
function server(random: () => number = () => 1) {
  return buildServer({ config, pool, logger: false, testSinkRandom: random });
}

describe("testSinkQuerySchema", () => {
  it("defaults to a plain 200 with no delay", () => {
    expect(testSinkQuerySchema.parse({})).toEqual({ delayMs: 0 });
  });

  it("accepts the documented ranges", () => {
    expect(testSinkQuerySchema.parse({ status: "503", failRate: "0.5", delayMs: "120" })).toEqual({
      status: 503,
      failRate: 0.5,
      delayMs: 120,
    });
  });

  it("rejects values outside the contract", () => {
    expect(testSinkQuerySchema.safeParse({ status: "99" }).success).toBe(false);
    expect(testSinkQuerySchema.safeParse({ failRate: "1.5" }).success).toBe(false);
    expect(testSinkQuerySchema.safeParse({ delayMs: "60000" }).success).toBe(false);
    expect(testSinkQuerySchema.safeParse({ status: "abc" }).success).toBe(false);
  });
});

describe("resolveTestSinkStatus", () => {
  it("returns 200 by default", () => {
    expect(resolveTestSinkStatus({ delayMs: 0 }, () => 0)).toBe(200);
  });

  it("honours an explicit status", () => {
    expect(resolveTestSinkStatus({ status: 500, delayMs: 0 }, () => 0)).toBe(500);
  });

  it("fails probabilistically when failRate is set", () => {
    const query = { failRate: 0.5, status: 200, delayMs: 0 };
    expect(resolveTestSinkStatus(query, () => 0.1)).toBe(503);
    expect(resolveTestSinkStatus(query, () => 0.9)).toBe(200);
  });

  it("treats a zero failRate as never failing", () => {
    const query = { failRate: 0, status: 200, delayMs: 0 };
    for (const roll of [0, 0.25, 0.5, 0.99]) {
      expect(resolveTestSinkStatus(query, () => roll)).toBe(200);
    }
  });

  it("makes a failure rate of 1 fail deterministically", () => {
    expect(resolveTestSinkStatus({ failRate: 1, status: 200, delayMs: 0 }, () => 0)).toBe(503);
  });
});

describe("sink http surface", () => {
  it("echoes the request it was sent", async () => {
    const response = await server().inject({
      method: "POST",
      url: "/api/test-sink",
      payload: { ping: true },
      headers: { "x-token": "abc" },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.echoed.method).toBe("POST");
    expect(body.echoed.body).toEqual({ ping: true });
    expect(body.echoed.headers["x-token"]).toBe("abc");
    expect(response.headers["x-cronhaus-sink"]).toBe("1");
  });

  it("answers a 503 when asked to", async () => {
    const response = await server().inject({ method: "GET", url: "/api/test-sink?status=503" });
    expect(response.statusCode).toBe(503);
    expect(response.json().ok).toBe(false);
  });

  it("fails every request with failRate=1, deterministically", async () => {
    const failing = server(() => 0);
    const response = await failing.inject({ method: "GET", url: "/api/test-sink?failRate=1" });
    expect(response.statusCode).toBe(503);
    const again = await failing.inject({ method: "GET", url: "/api/test-sink?failRate=1" });
    expect(again.statusCode).toBe(503);
  });

  it("never fails with the default random pinned above the dial", async () => {
    for (const url of ["/api/test-sink?failRate=0.5", "/api/test-sink"]) {
      const response = await server().inject({ method: "GET", url });
      expect(response.statusCode).toBe(200);
    }
  });

  it("serves every method the dial is advertised for", async () => {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      const response = await server().inject({ method, url: "/api/test-sink" });
      expect(response.statusCode).toBe(200);
    }
  });

  it("caps the echoed body so a chatty sink cannot become a huge run row", async () => {
    const response = await server().inject({
      method: "POST",
      url: "/api/test-sink",
      payload: { blob: "x".repeat(10_000) },
    });
    expect(response.rawPayload.length).toBeLessThanOrEqual(2048);
  });

  it("delays when asked, and only then", async () => {
    const started = Date.now();
    await server().inject({ method: "GET", url: "/api/test-sink?delayMs=120" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);

    const quick = Date.now();
    await server().inject({ method: "GET", url: "/api/test-sink" });
    expect(Date.now() - quick).toBeLessThan(100);
  });
});
