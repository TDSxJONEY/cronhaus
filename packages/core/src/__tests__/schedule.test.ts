import { describe, expect, it } from "vitest";
import { isValidCron, nextRunAt, nextRunTimes } from "../schedule.js";

const UTC = "UTC";
const KOLKATA = "Asia/Kolkata";

describe("cron scheduling", () => {
  it("finds the next fire time", () => {
    expect(nextRunAt("*/5 * * * *", UTC, new Date("2026-01-01T00:02:00.000Z")).toISOString()).toBe(
      "2026-01-01T00:05:00.000Z",
    );
  });

  it("lists the next N fire times for the schedule preview", () => {
    const times = nextRunTimes("0 */6 * * *", UTC, 4, new Date("2026-01-01T00:30:00.000Z"));
    expect(times.map((d) => d.toISOString())).toEqual([
      "2026-01-01T06:00:00.000Z",
      "2026-01-01T12:00:00.000Z",
      "2026-01-01T18:00:00.000Z",
      "2026-01-02T00:00:00.000Z",
    ]);
  });

  it("resolves times in the job's timezone (IST is UTC+5:30)", () => {
    // 03:30 IST on Jan 2 == 22:00 UTC on Jan 1
    expect(nextRunAt("30 3 * * *", KOLKATA, new Date("2026-01-01T00:00:00.000Z")).toISOString()).toBe(
      "2026-01-01T22:00:00.000Z",
    );
  });

  it("validates expressions and timezones by computing a run", () => {
    expect(isValidCron("0 9 * * 1-5")).toBe(true);
    expect(isValidCron("not a cron")).toBe(false);
    expect(isValidCron("0 9 * * *", "Not/A_Zone")).toBe(false);
  });
});