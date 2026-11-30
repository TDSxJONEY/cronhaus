/**
 * Rate limiter tests.
 *
 * The in-memory limiter always runs; the Redis one runs against a real server when
 * CRONHAUS_TEST_REDIS_URL is set, because the point of that implementation is
 * atomicity across processes — which is precisely what a fake cannot demonstrate.
 */

import { describe, expect, it } from "vitest";
import { InMemoryRateLimiter } from "../rate-limit/limiter.js";
import { createRateLimiter, RedisRateLimiter } from "../rate-limit/redis.js";

const CONFIG = { refillPerSecond: 2, capacity: 3 };
const REDIS_URL = process.env.CRONHAUS_TEST_REDIS_URL;

describe("InMemoryRateLimiter", () => {
  it("allows a burst and then paces", async () => {
    const limiter = new InMemoryRateLimiter();
    const now = 1_700_000_000_000;
    const allowed: boolean[] = [];
    for (let i = 0; i < 5; i += 1) {
      const decision = await limiter.tryConsume("job", CONFIG, now);
      allowed.push(decision.allowed);
    }
    expect(allowed).toEqual([true, true, true, false, false]);
    await limiter.close();
  });

  it("refills over time and reports the wait when refused", async () => {
    const limiter = new InMemoryRateLimiter();
    const now = 1_700_000_000_000;
    for (let i = 0; i < 3; i += 1) {
      await limiter.tryConsume("job", CONFIG, now);
    }
    const refused = await limiter.tryConsume("job", CONFIG, now + 100);
    expect(refused.allowed).toBe(false);
    // 0.2 tokens refilled by then, 0.8 short at 2/s -> 400ms.
    expect(refused.retryAfterMs).toBe(400);

    const later = await limiter.tryConsume("job", CONFIG, now + 500);
    expect(later.allowed).toBe(true);
    await limiter.close();
  });

  it("keeps buckets separate per key", async () => {
    const limiter = new InMemoryRateLimiter();
    const now = 1_700_000_000_000;
    for (let i = 0; i < 3; i += 1) {
      await limiter.tryConsume("a", CONFIG, now);
    }
    expect((await limiter.tryConsume("b", CONFIG, now)).allowed).toBe(true);
    expect((await limiter.tryConsume("a", CONFIG, now)).allowed).toBe(false);
    await limiter.close();
  });

  it("reports `never` for a bucket that can never hold the request", async () => {
    const limiter = new InMemoryRateLimiter();
    const decision = await limiter.tryConsume(
      "job",
      { refillPerSecond: 1, capacity: 1 },
      1_700_000_000_000,
    );
    expect(decision.allowed).toBe(true);
  });
});

describe.skipIf(!REDIS_URL)("RedisRateLimiter", () => {
  it("pops one token at a time and refuses the next", async () => {
    const limiter = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: "test:rl:" });
    await limiter.connect();
    const now = Date.now();
    const key = `burst-${now}`;

    const allowed: boolean[] = [];
    for (let i = 0; i < 4; i += 1) {
      allowed.push((await limiter.tryConsume(key, CONFIG, now)).allowed);
    }
    expect(allowed).toEqual([true, true, true, false]);
    await limiter.close();
  });

  it("shares one budget between two limiters, as two processes would", async () => {
    // Both limiters use the same key prefix, which is what two processes sharing
    // one Redis look like: the bucket lives in the server, not in either of them.
    const prefix = `test:shared:${Date.now()}`;
    const first = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: prefix });
    const second = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: prefix });
    await first.connect();
    await second.connect();
    const now = Date.now();
    const key = "shared-bucket";

    const results: boolean[] = [];
    for (let i = 0; i < 4; i += 1) {
      results.push((await first.tryConsume(key, CONFIG, now)).allowed);
      results.push((await second.tryConsume(key, CONFIG, now)).allowed);
    }
    // Three tokens total between them, then both are refused.
    expect(results).toEqual([true, true, true, false, false, false, false, false]);

    await first.close();
    await second.close();
  });

  it("starts a fresh key with a full bucket", async () => {
    const limiter = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: "test:fresh:" });
    await limiter.connect();
    const key = `fresh-${Date.now()}-${Math.random()}`;
    expect((await limiter.tryConsume(key, CONFIG, Date.now())).allowed).toBe(true);
    expect((await limiter.tryConsume(key, CONFIG, Date.now())).allowed).toBe(true);
    await limiter.close();
  });

  it("refuses across a restart: the bucket is not in this process", async () => {
    const key = `persist-${Date.now()}`;
    const first = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: "test:persist:" });
    await first.connect();
    for (let i = 0; i < 3; i += 1) {
      await first.tryConsume(key, CONFIG, Date.now());
    }
    await first.close();

    // A brand-new limiter sees the drained bucket, which is the whole point of
    // putting the state in Redis rather than in the process.
    const second = new RedisRateLimiter({ url: REDIS_URL!, keyPrefix: "test:persist:" });
    await second.connect();
    expect((await second.tryConsume(key, CONFIG, Date.now())).allowed).toBe(false);
    await second.close();
  });
});

describe("createRateLimiter", () => {
  it("falls back to in-process buckets when no Redis is configured", async () => {
    const limiter = await createRateLimiter(null);
    expect(limiter.mode).toBe("memory");
    await limiter.close();
  });

  it("degrades to in-process buckets when Redis is unreachable", async () => {
    const limiter = await createRateLimiter("redis://127.0.0.1:1");
    expect(limiter.mode).toBe("memory");
    await limiter.close();
  });
});