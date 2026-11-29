import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The Postgres-backed suites share one database and reset the schema between
    // tests. Running files in parallel would make each one's reset drop another
    // file's tables mid-test, so files run sequentially here.
    fileParallelism: false,
    include: ["src/**/*.test.ts"],
  },
});