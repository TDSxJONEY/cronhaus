import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Global setup starts a Postgres and a Redis container so the integration
    // suites run against real ones rather than being skipped.
    globalSetup: ["./vitest.global-setup.ts"],
    // The Postgres-backed suites share one database and reset the schema between
    // tests. Running files in parallel would make each one's reset drop another
    // file's tables mid-test.
    fileParallelism: false,
  },
});