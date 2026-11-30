/**
 * The demo-mode seam.
 *
 * What matters is that a static export tells the same story a live stack does,
 * that it is read-only, and that the fixture set is coherent — the stats agree
 * with the runs they claim to summarise.
 */

import { describe, expect, it } from "vitest";
import {
  DEMO_NOW,
  FIXTURE_AS_OF,
  FIXTURE_JOBS,
  FIXTURE_RUNS,
  FIXTURE_STATS,
  fixtureRouteIds,
} from "../fixtures.js";
import { DEMO_MODE, demoNow, paginate } from "../data-source.js";

describe("demo fixtures", () => {
  it("tells the same three-job story the seed does", () => {
    expect(FIXTURE_JOBS.map((job) => job.name)).toEqual([
      "Heartbeat — keep the demo alive",
      "Flaky endpoint — retries, then the DLQ",
      "Slow endpoint — the timeout killer",
    ]);
    // Every job carries a schedule that matches its type.
    for (const job of FIXTURE_JOBS) {
      expect(job.scheduleType).toBe("cron");
      expect(job.cronExpression).toMatch(/\S/);
    }
  });

  it("has a run trail whose stats agree with it", () => {
    const succeeded = FIXTURE_RUNS.filter((r) => r.state === "succeeded").length;
    const dead = FIXTURE_RUNS.filter((r) => r.state === "dead").length;
    expect(FIXTURE_STATS.succeeded24h).toBe(succeeded);
    expect(FIXTURE_STATS.terminal24h).toBe(succeeded + dead);
    expect(FIXTURE_STATS.successRate).toBeCloseTo(succeeded / (succeeded + dead), 5);
    expect(FIXTURE_STATS.deadLetterDepth).toBe(dead);
    expect(FIXTURE_STATS.runs24h).toBe(FIXTURE_RUNS.length);
    expect(FIXTURE_STATS.activeJobs).toBe(FIXTURE_JOBS.filter((j) => j.enabled).length);
  });

  it("charts the same runs the trail counts", () => {
    // The chart sits above the cards it claims to summarise, so every bucket
    // total has to add up to the trail — not most of them.
    const chartedSucceeded = FIXTURE_STATS.buckets.reduce((sum, b) => sum + b.succeeded, 0);
    const chartedDead = FIXTURE_STATS.buckets.reduce((sum, b) => sum + b.dead, 0);
    expect(chartedSucceeded).toBe(FIXTURE_STATS.succeeded24h);
    expect(chartedDead).toBe(FIXTURE_STATS.deadLetterDepth);
    expect(FIXTURE_STATS.buckets.length).toBeGreaterThan(1);
    // Oldest first, so the bars read left to right the way the live endpoint
    // orders them — the chart has to read the same whichever source it drew from.
    const hours = FIXTURE_STATS.buckets.map((b) => b.hour);
    expect(hours).toEqual([...hours].sort());
  });

  it("lists the trail newest first, like the live log does", () => {
    const times = FIXTURE_RUNS.map((r) => new Date(r.scheduledFor).getTime());
    const sorted = [...times].sort((a, b) => b - a);
    expect(times).toEqual(sorted);
  });

  it("covers every end state an operator looks for", () => {
    const states = new Set(FIXTURE_RUNS.map((r) => r.state));
    expect(states).toEqual(new Set(["succeeded", "dead"]));
    // And both failure kinds the product tells a story about.
    const kinds = new Set(FIXTURE_RUNS.map((r) => r.errorKind).filter((k) => k !== null));
    expect(kinds).toEqual(new Set(["http_5xx", "timeout"]));
  });

  it("routes every job and run it defines, so the export can prerender them", () => {
    const ids = fixtureRouteIds();
    expect(ids.jobs).toEqual(FIXTURE_JOBS.map((j) => j.id));
    expect(ids.runs).toEqual(FIXTURE_RUNS.map((r) => r.id));
    // No duplicates: a static export cannot resolve two pages to one path.
    expect(new Set(ids.jobs).size).toBe(ids.jobs.length);
    expect(new Set(ids.runs).size).toBe(ids.runs.length);
  });

  it("references only jobs that exist, so no detail page 404s mid-demo", () => {
    const jobIds = new Set(FIXTURE_JOBS.map((j) => j.id));
    for (const run of FIXTURE_RUNS) {
      expect(jobIds.has(run.jobId)).toBe(true);
    }
  });

  it("reads coherently against the clock it ships with", () => {
    // Nothing in the log is in the demo's future, or the trail reads as a lie.
    for (const run of FIXTURE_RUNS) {
      expect(new Date(run.finishedAt ?? run.scheduledFor).getTime()).toBeLessThanOrEqual(
        DEMO_NOW.getTime(),
      );
    }
    // And the schedule is genuinely ahead of it, so the countdown is not "just now".
    for (const job of FIXTURE_JOBS.filter((j) => j.enabled)) {
      expect(new Date(job.nextRunAt!).getTime()).toBeGreaterThan(DEMO_NOW.getTime());
    }
  });

  it("declares the instant the sample data is as of", () => {
    expect(FIXTURE_AS_OF).toBe("2026-11-29T12:00:00.000Z");
    expect(DEMO_NOW.getTime()).toBe(Date.parse(FIXTURE_AS_OF));
  });
});

describe("the demo clock", () => {
  it("hands a live stack the real clock, not a fixed one", () => {
    // Under test the mode is off, which is exactly what production looks like
    // outside a static export: formatRelative must see the real now.
    expect(DEMO_MODE).toBe(false);
    expect(demoNow()).toBeUndefined();
  });
});

describe("paginate", () => {
  const items = [1, 2, 3, 4, 5].map((n) => ({ id: String(n) }));

  it("returns the first page and a cursor for the next", () => {
    const page = paginate(items, null, 2);
    expect(page.items.map((i) => i.id)).toEqual(["1", "2"]);
    expect(page.nextCursor).toBe("2");
  });

  it("continues from the cursor", () => {
    const page = paginate(items, "2", 2);
    expect(page.items.map((i) => i.id)).toEqual(["3", "4"]);
    expect(page.nextCursor).toBe("4");
  });

  it("clears the cursor on the last page", () => {
    const page = paginate(items, "4", 2);
    expect(page.items.map((i) => i.id)).toEqual(["5"]);
    expect(page.nextCursor).toBeNull();
  });

  it("ignores a cursor that matches nothing instead of dropping the page", () => {
    const page = paginate(items, "nope", 2);
    expect(page.items.map((i) => i.id)).toEqual(["1", "2"]);
  });
});