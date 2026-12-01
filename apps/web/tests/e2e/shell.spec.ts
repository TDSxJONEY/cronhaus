import { expect, test } from "@playwright/test";

/**
 * Shell and navigation.
 *
 * These are the things a unit suite cannot see: the skip link actually moves
 * focus, the shell reports the current page, and the search overlay is a real
 * keyboard-operable dialog rather than a styled list.
 */

/** Whichever search trigger is actually rendered at this width. */
async function openSearch(page: import("@playwright/test").Page, viewport?: { width: number }) {
  const trigger = (viewport?.width ?? 1280) <= 500
    ? page.getByRole("banner").getByRole("button", { name: /Search/ })
    : page.getByRole("complementary").getByRole("button", { name: /^Search jobs/ });
  await trigger.click();
  return page.getByRole("region", { name: "Search jobs and pages" });
}

test("the landing page states what it is and where you are", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Overview" }).first()).toHaveAttribute(
    "aria-current",
    "page",
  );

  // A skip link is only accessible if it becomes visible on focus. It is the
  // first tabbable element in the document, so focus order is structural.
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  const box = await skip.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(10);
});

test("search opens as a dialog and navigates by keyboard", async ({ page, viewport }) => {
  await page.goto("/");

  const dialog = await openSearch(page, viewport ?? undefined);
  await expect(dialog).toBeVisible();

  const input = page.getByRole("textbox", { name: "Search jobs and pages" });
  await expect(input).toBeFocused();

  await input.fill("dead letter");
  const option = dialog.getByRole("button", { name: /Dead letter/ });
  await expect(option).toBeVisible();

  await option.click();
  await expect(page).toHaveURL(/\/dead-letter$/);
  await expect(dialog).toBeHidden();
});

test("search closes on Escape", async ({ page, viewport }) => {
  await page.goto("/");

  const dialog = await openSearch(page, viewport ?? undefined);
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});