import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright smoke suite.
 *
 * Small and permanent: it exists to catch the regressions the unit suites
 * cannot see — client routing, focus, responsive overflow, and the shape of a
 * page after the design system changed. It runs against a real stack rather
 * than mocks, because the dashboard's correctness is a property of the whole
 * system, not of one component.
 *
 * It is not a substitute for the API/integration suites; it is the gate that
 * says "the thing a user clicks still works".
 */

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 7_000 },
  // One `use` block only. Two of them is a silent footgun: the second wins and
  // the timeouts in the first vanish with no error.
  use: {
    baseURL,
    // A live dashboard on a laptop is not always fast; the default 5s action
    // timeout turns a loaded machine into a flaky core workflow.
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  // Serial, not parallel: these tests run against one live stack and the core
  // workflow creates and deletes real jobs. Parallel workers racing on the same
  // dashboard turn a passing create into a flaky stay-on-/jobs/new.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["line"], ["html", { open: "never" }]] : [["list"]],
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } } },
    // One narrow project, because a page that passes at 1280 and clips at 360
    // is not responsive — and tables are exactly where that hides.
    { name: "mobile-360", use: { ...devices["Desktop Chrome"], viewport: { width: 360, height: 780 } } },
  ],
});