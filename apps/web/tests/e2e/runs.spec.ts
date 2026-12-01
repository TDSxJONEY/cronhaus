import { expect, test } from "@playwright/test";

/**
 * The run log and the run inspector.
 *
 * The assertions are deliberately about trust: the inspector actually opens, the
 * inspected run is linkable and survives a reload, a real target response is
 * preserved rather than fabricated, and an unknown id is reported as not found
 * rather than as an API outage.
 */

test("opens the run inspector from the table and keeps it linkable", async ({ page, viewport }) => {
  await page.goto("/runs");

  // At phone widths the run log is a card list rather than the hidden table.
  const mobile = (viewport?.width ?? 1280) <= 500;
  const firstJob = mobile
    ? page.locator(".mobile-runs-list button").first()
    : page.locator(".data-table .table-job").first();
  await expect(firstJob).toBeVisible();
  await firstJob.click();

  const inspector = page.locator(".inspector");
  await expect(inspector).toBeVisible();

  // The four sections an investigation needs are all present. Scoped by section
  // rather than loose text, because "REQUEST" also appears inside the drawer's
  // copy buttons and a strict-mode violation there would be a false failure.
  await expect(inspector.locator(".inspector-status")).toBeVisible();
  await expect(inspector.locator(".timeline-item").first()).toBeVisible();
  await expect(inspector.locator(".inspector-section-head").filter({ hasText: "REQUEST" })).toBeVisible();
  await expect(inspector.locator(".inspector-section-head").filter({ hasText: "RESPONSE BODY" })).toBeVisible();

  // The inspector is opened by URL, so a reload restores it — that is what makes
  // a failing run something an operator can paste into a ticket.
  await expect(page).toHaveURL(/run=[0-9a-f-]{36}/);
  await page.reload();
  await expect(page.locator(".inspector")).toBeVisible();
});

test("preserves a real target response instead of fabricating one", async ({ page, viewport }) => {
  await page.goto("/runs?state=dead");

  // Open the run whose job targets the local failing endpoint — the seeded 404
  // whose response body is a real string the inspector must preserve verbatim,
  // not a plausible-looking JSON error it invented.
  const mobile = (viewport?.width ?? 1280) <= 500;
  const row = mobile
    ? page.locator(".mobile-runs-list li").filter({ hasText: "notes - app" }).first()
    : page.locator(".data-table tbody tr").filter({ hasText: "notes - app" }).first();
  const hasRow = (await row.count()) > 0;
  test.skip(!hasRow, "the seeded 404 job is not present in this stack");

  await row.locator(mobile ? "button" : ".table-job").first().click();
  const inspector = page.locator(".inspector");
  await expect(inspector).toBeVisible();
  await expect(inspector.getByText("Cannot GET /")).toBeVisible();
});

test("reports a missing run as not found, not as an outage", async ({ page }) => {
  await page.goto("/runs/00000000-0000-0000-0000-000000000000");

  await expect(
    page.getByRole("heading", { level: 1, name: "This job or run does not exist" }),
  ).toBeVisible();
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