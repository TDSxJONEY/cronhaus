import { expect, test } from "@playwright/test";

/**
 * The core workflow: create a job, pause it, delete it.
 *
 * This exercises the form's real submit path, the server action behind it, the
 * confirm dialog, and the navigation in between — the journey the whole product
 * exists for. The job is disposable and removed by the test, so a smoke run
 * leaves no debris.
 */

test("creates, pauses, and deletes a job through the dashboard", async ({ page }) => {
  const name = `playwright smoke ${Date.now()}`;
  await page.goto("/jobs/new");

  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Target URL").fill("http://app:4000/api/test-sink?status=200");
  await page.getByRole("button", { name: "Create job" }).click();

  // Creating navigates to the new job rather than a dead-end success screen.
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("This job fires on its schedule.")).toBeVisible();

  // Pause is a partial update; the schedule text stays as configured.
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByText("This job is paused and will not fire.")).toBeVisible();

  // Delete is destructive, so it must be confirmed rather than immediate.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: `Delete ${name}?` });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete job" }).click();

  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByRole("link", { name })).toBeHidden();
});