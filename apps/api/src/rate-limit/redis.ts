/**
 * Redis-backed token buckets.
 *
 * The whole limiter is one Lua script because a check-then-write in two round trips
 * is not a limiter: between the GET and the SET another worker spends the same
 * tokens, and the bucket admits more than its rate. Redis runs the script
 * atomically, so the pacing holds across every process pointed at it.
 *
 * Everything the limiter needs is read from the key's JSON payload — there is no
 * WATCH/MULTI, no separate expiry to keep consistent, and nothing to repair after a
 * crash. A missing key means a full bucket, which is what a first request should
 * see.
 */

import { createClient, type RedisClientType } from "redis";
import type { BucketConfig } from "@cronhaus/core";
import { InMemoryRateLimiter, type RateLimiter, type RateLimitDecision } from "./limiter.js";

const KEY_PREFIX = "cronhaus:ratelimit:";

/**
 * Returns: {allowed (0|1), retry_after_ms, tokens}
 *
 * `retry_after_ms` is math.huge when the cost can never be satisfied, so a caller
 * can distinguish "wait a moment" from "this will never fit" without redoing the
 * arithmetic.
 */
const CONSUME_SCRIPT = `
local payload = redis.call('GET', KEYS[1])
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local cost = tonumber(ARGV[4])

local tokens
local refilled_at
if payload then
  local decoded = cjson.decode(payload)
  tokens = tonumber(decoded.tokens)
  refilled_at = tonumber(decoded.refilledAt)
else
  tokens = capacity
  refilled_at = now
end

local available = math.min(capacity, tokens + math.max(0, now - refilled_at) / 1000 * refill)
if available >= cost then
  local next_tokens = available - cost
  redis.call('SET', KEYS[1], cjson.encode({tokens = next_tokens, refilledAt = now}))
  return {1, 0, next_tokens}
end

if cost > capacity then
  return {0, math.huge, available}
end

local missing = cost - available
local wait = math.ceil(missing / refill * 1000)
return {0, wait, available}
`;

export interface RedisRateLimiterOptions {
  readonly url: string;
  readonly keyPrefix?: string;
}

export class RedisRateLimiter implements RateLimiter {
  readonly mode = "redis" as const;
  private readonly client: RedisClientType;
  private readonly prefix: string;

  constructor(options: RedisRateLimiterOptions) {
    this.client = createClient({ url: options.url });
    this.prefix = options.keyPrefix ?? KEY_PREFIX;
  }

  async connect(): Promise<void> {
    if (!this.client.isOpen) {
      await this.client.connect();
    }
  }

  async tryConsume(key: string, config: BucketConfig, now: number): Promise<RateLimitDecision> {
    const result = (await this.client.eval(CONSUME_SCRIPT, {
      keys: [`${this.prefix}${key}`],
      arguments: [
        String(config.capacity),
        String(config.refillPerSecond),
        String(now),
        "1",
      ],
    })) as [number, number, number];

    const [allowed, retryAfterMs] = result;
    return {
      allowed: allowed === 1,
      retryAfterMs,
      never: !allowed && !Number.isFinite(retryAfterMs),
    };
  }

  async close(): Promise<void> {
    if (this.client.isOpen) {
      await this.client.quit();
    }
  }
}

/**
 * Build a limiter for the deployment.
 *
 * Never throws for a bad URL: a Redis that is not there means the in-process
 * limiter, which is the degraded mode ADR-004 asks for. Failing to start because a
 * cache is down would make an optimisation a correctness dependency, which is the
 * one thing it must not be.
 */
export async function createRateLimiter(redisUrl: string | null): Promise<RateLimiter> {
  if (redisUrl === null) return new InMemoryRateLimiter();
  try {
    const limiter = new RedisRateLimiter({ url: redisUrl });
    await limiter.connect();
    return limiter;
  } catch (error) {
    console.warn(
      `[rate-limit] Redis unavailable (${error instanceof Error ? error.message : String(error)}); using in-process buckets`,
    );
    return new InMemoryRateLimiter();
  }
}