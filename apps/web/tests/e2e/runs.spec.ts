import { expect, test } from "@playwright/test";

/**
 * The run log and run detail.
 *
 * The assertions are deliberately about trust: a filtered result must show the
 * filter it is using, a job name must not read as "deleted" because of a partial
 * client-side join, and an unknown id must be reported as not found rather than
 * as an API outage.
 */

test("filters the run log by state and opens a run", async ({ page, viewport }) => {
  await page.goto("/runs?state=dead");

  // The seeded demo stack always has dead runs; a filter that silently returns
  // everything would fail here rather than pass by showing an empty table.
  const mobile = (viewport?.width ?? 1280) <= 500;
  const rows = mobile
    ? page.getByRole("list").locator("> li")
    : page.getByRole("table", { name: "Run log, newest first" }).locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().getByText("dead").first()).toBeVisible();
  await expect(page.getByText("state=dead")).toBeVisible();

  // A deleted job is a claim about the database, not about a partial job page.
  await expect(page.getByText("unknown job")).toHaveCount(0);

  // The state badge is the run link; the job name is a different destination.
  // Read the href rather than clicking through the router: a click on a row that
  // the suite has just re-rendered is the flakiest part of a smoke test, and the
  // href is the contract that matters here.
  const runHref = await rows.first().locator('a[href^="/runs/"]').first().getAttribute("href");
  expect(runHref).toMatch(/^\/runs\/[0-9a-f-]{36}$/);
  await page.goto(runHref!);
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}$/);
  // Run detail leads with the attempt budget itself (`2/5`), not the word
  // "Attempt" — the numbers are the operator's first question.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d+\/\d+$/);
});

test("reports a missing run as not found, not as an outage", async ({ page }) => {
  await page.goto("/runs/00000000-0000-0000-0000-000000000000");

  await expect(
    page.getByRole("heading", { level: 1, name: "This job or run does not exist" }),
  ).toBeVisible();
  await expect(page.getByText("deleted", { exact: false }).first()).toBeVisible();
});

test("does not overflow horizontally at a phone width", async ({ page, viewport }) => {
  test.skip(viewport === null || viewport.width > 500, "phone-width assertion");

  for (const path of ["/", "/jobs", "/runs", "/dead-letter", "/jobs/new"]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${path} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1);
  }
});