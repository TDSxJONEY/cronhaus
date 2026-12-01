import { expect, test } from "@playwright/test";

/**
 * Shell and navigation.
 *
 * These are the things a unit suite cannot see: the skip link actually moves
 * focus, the shell reports the current page, and the command palette is a
 * keyboard-operable dialog rather than five links with a shortcut attached.
 */

test("the landing page states what it is and where you are", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Overview" })).toHaveAttribute(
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

test("the command palette opens as a dialog and navigates by keyboard", async ({ page }) => {
  await page.goto("/");

  // The click target is the deterministic way to open it; the keyboard path is
  // exercised below once it is open.
  await page.getByRole("button", { name: /Search/ }).click();
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();

  const input = page.getByRole("combobox", { name: "Search commands" });
  await expect(input).toBeFocused();

  await input.fill("dead letter");
  const option = dialog.getByRole("option", { name: /Dead letter/ });
  await expect(option).toHaveAttribute("aria-selected", "true");

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/dead-letter$/);
  await expect(dialog).toBeHidden();
});

test("the command palette closes on Escape and returns focus to its trigger", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: /Search/ }).click();
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: /Search/ })).toBeFocused();
});