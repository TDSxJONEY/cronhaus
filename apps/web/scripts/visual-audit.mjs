import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Capture the real operator surface at the three supported widths.
 *
 * This is deliberately a browser audit, not a component test: layout and copy
 * defects are visible in the rendered application, so the screenshots and the
 * layout measurements are the artifacts to review.
 */

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const output = process.argv[2] ?? "test-results/visual-audit";
const viewports = [
  { name: "desktop-1440", width: 1440, height: 1000 },
  { name: "tablet-820", width: 820, height: 1000 },
  { name: "mobile-360", width: 360, height: 780 },
];

async function json(pathname) {
  const response = await fetch(`http://localhost:4000${pathname}`);
  if (!response.ok) throw new Error(`${pathname}: ${response.status}`);
  return response.json();
}

await mkdir(output, { recursive: true });
const jobsPage = await json("/v1/jobs?limit=50");
const runsPage = await json("/v1/runs?limit=1");
const deadPage = await json("/v1/runs?state=dead&limit=1");
const jobId = jobsPage.jobs[0]?.id;
const runId = runsPage.runs[0]?.id;
const deadRunId = deadPage.runs[0]?.id;
if (!jobId || !runId || !deadRunId) throw new Error("The audit needs a job, a run, and a dead run in the stack.");

const views = [
  { name: "overview", path: "/" },
  { name: "jobs", path: "/jobs" },
  { name: "create-job", path: "/jobs/new" },
  { name: "job-detail", path: `/jobs/${jobId}` },
  { name: "edit-job", path: `/jobs/${jobId}/edit` },
  { name: "runs", path: "/runs" },
  { name: "run-inspector", path: `/runs?run=${deadRunId}` },
  { name: "dead-letter", path: "/dead-letter" },
  { name: "search", path: "/jobs", action: async (page, width) => {
    const trigger = width <= 640
      ? page.getByRole("banner").getByRole("button", { name: "Search jobs" })
      : page.getByRole("complementary").getByRole("button", { name: /^Search jobs/ });
    await trigger.click();
  } },
  { name: "delete-dialog", path: "/jobs", action: async (page, width) => {
    const row = width <= 640
      ? page.locator(".mobile-job-list li").first()
      : page.locator(".data-table tbody tr").first();
    await row.getByRole("button", { name: /^Delete / }).click();
  } },
];

const report = [];
const browser = await chromium.launch({ headless: true });
try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      colorScheme: "light",
      locale: "en-US",
      timezoneId: "UTC",
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));

    for (const view of views) {
      await page.goto(`${baseURL}${view.path}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      if (view.action) await view.action(page, viewport.width);
      await page.waitForTimeout(250);
      const name = `${viewport.name}--${view.name}.png`;
      await page.screenshot({ path: path.join(output, name), fullPage: true });
      const metrics = await page.evaluate(() => {
        const root = document.documentElement;
        const body = document.body;
        const overflowing = [...document.querySelectorAll("body *")]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && (rect.right > window.innerWidth + 1 || rect.left < -1);
          })
          .slice(0, 12)
          .map((element) => ({
            tag: element.tagName,
            className: typeof element.className === "string" ? element.className.slice(0, 100) : "",
            left: Math.round(element.getBoundingClientRect().left),
            right: Math.round(element.getBoundingClientRect().right),
          }));
        return {
          viewport: window.innerWidth,
          documentWidth: Math.max(root.scrollWidth, body.scrollWidth),
          overflowing,
        };
      });
      report.push({ viewport: viewport.name, view: view.name, screenshot: name, ...metrics, consoleErrors: [...consoleErrors] });
      consoleErrors.length = 0;
    }
    await context.close();
  }
} finally {
  await browser.close();
}

await writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
console.log(`Captured ${report.length} screenshots in ${output}`);
for (const item of report) {
  const overflow = item.documentWidth > item.viewport ? ` OVERFLOW ${item.documentWidth}px` : "";
  const errors = item.consoleErrors.length ? ` CONSOLE ${item.consoleErrors.length}` : "";
  console.log(`${item.viewport} ${item.view}${overflow}${errors}`);
}
