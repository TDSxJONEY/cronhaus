/**
 * Boots the containers the integration suites need, so `npm test` works on a clean
 * machine without anyone remembering to start Postgres by hand.
 *
 * This is what the "real Postgres" rule is for: race and lease behaviour exists in
 * the database, not in a mock. The previous approach required exporting
 * CRONHAUS_TEST_DATABASE_URL and manually starting a container — which means a fresh
 * clone silently ran with the integration suites skipped, and everyone's CI passed
 * while the race tests never ran.
 *
 * Two deliberate properties:
 *   - If Docker is not available, this leaves the URLs unset and the integration
 *     suites skip. A contributor without Docker can still run the unit tests, which
 *     is better than a suite that cannot start at all.
 *   - An explicitly provided URL always wins. Pointing the suites at an existing
 *     database (CI, or a long-lived local one) must keep working.
 */

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";

const IMAGE = process.env.TESTCONTAINERS_POSTGRES_IMAGE ?? "postgres:16-alpine";
const REDIS_IMAGE = process.env.TESTCONTAINERS_REDIS_IMAGE ?? "redis:7-alpine";

export default async function setup(): Promise<void> {
  if (process.env.CRONHAUS_TEST_DATABASE_URL) {
    console.log("[test] using CRONHAUS_TEST_DATABASE_URL from the environment");
  } else {
    try {
      const postgres: StartedPostgreSqlContainer = await new PostgreSqlContainer(IMAGE)
        .withDatabase("cronhaus_test")
        .withUsername("cronhaus")
        .withPassword("cronhaus")
        .start();
      process.env.CRONHAUS_TEST_DATABASE_URL = postgres.getConnectionUri();
      console.log(`[test] started Postgres ${IMAGE}`);
      // The container must outlive this function: teardown is registered on the
      // process it was started against, exactly as Testcontainers documents.
      markForTeardown(postgres, "Postgres");
    } catch (error) {
      console.warn(
        `[test] could not start Postgres (${error instanceof Error ? error.message : String(error)}); integration suites will skip`,
      );
    }
  }

  if (process.env.CRONHAUS_TEST_REDIS_URL) {
    return;
  }
  try {
    const redis: StartedRedisContainer = await new RedisContainer(REDIS_IMAGE).start();
    process.env.CRONHAUS_TEST_REDIS_URL = redis.getConnectionUrl();
    console.log(`[test] started Redis ${REDIS_IMAGE}`);
    markForTeardown(redis, "Redis");
  } catch (error) {
    // Redis suites skip on their own; the rest of the run is unaffected.
    console.warn(
      `[test] could not start Redis (${error instanceof Error ? error.message : String(error)}); Redis suites will skip`,
    );
  }
}

interface Stoppable {
  stop(): Promise<void>;
}

function markForTeardown(container: Stoppable, label: string): void {
  // Global setup's teardown is the return value of this module's default export in
  // some versions and a registered hook in others; the widely supported path is a
  // process exit hook, which always runs.
  const stop = async (): Promise<void> => {
    await container.stop().catch(() => undefined);
  };
  process.once("beforeExit", () => {
    void stop();
    console.log(`[test] stopped ${label}`);
  });
  process.once("exit", () => {
    void stop();
  });
}