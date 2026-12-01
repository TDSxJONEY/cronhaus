import { expect, test } from "@playwright/test";

/**
 * The core workflow: create a job, pause it, delete it.
 *
 * This exercises the form's real submit path, the server action behind it, the
 * confirmation dialog, and the navigation in between — the journey the whole
 * product exists for. The job is disposable and removed by the test, so a smoke
 * run leaves no debris.
 */

test("creates, pauses, and deletes a job through the dashboard", async ({ page }) => {
  const name = `playwright smoke ${Date.now()}`;
  await page.goto("/jobs/new");

  // The default a new job starts from must be sendable: prefilling a body while
  // the default method is GET produced jobs whose every attempt failed with
  // "Request with GET/HEAD method cannot have body" and landed in the DLQ.
  await expect(page.getByLabel("Request body")).toHaveValue("");

  await page.getByLabel("Job name").fill(name);
  await page.getByLabel("Request URL").fill("http://app:4000/api/test-sink?status=200");
  await page.getByRole("button", { name: "Create job" }).click();

  // Creating navigates to the new job rather than a dead-end success screen.
  await expect(page).toHaveURL(/\/jobs\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  // The v0 detail header carries state as a pill, and the schedule is echoed as
  // the real cron expression — not prose.
  await expect(page.locator(".detail-title .pill")).toHaveText(/Live/i);
  await expect(page.locator(".cron-grid code").first()).toHaveText("*/5 * * * *");

  // Pause is a partial update; the state pill is what flips.
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.locator(".detail-title .pill")).toHaveText(/Paused/i);
  await expect(page.locator(".detail-spec dd").filter({ hasText: "Paused" }).first()).toBeVisible();

  // Delete lives on the jobs list, not the detail header, and it must be
  // confirmed rather than immediate — the dialog names the job and says the
  // run history goes with it.
  await page.goto("/jobs");
  const mobile = (page.viewportSize()?.width ?? 1280) <= 500;
  // The mobile list is a separate card list, not the hidden table.
  const row = mobile
    ? page.locator(".mobile-job-list li").filter({ hasText: name })
    : page.locator(".data-table tbody tr").filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: `Delete ${name}` }).click();
  const confirm = page.getByRole("dialog", { name: `Delete ${name}?` });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText("every run it has ever made")).toBeVisible();
  await confirm.getByRole("button", { name: "Confirm" }).click();

  await expect(row).toHaveCount(0);
});