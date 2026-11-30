/**
 * The demo-mode seam.
 *
 * What matters is that a static export tells the same story a live stack does,
 * that it is read-only, and that the fixture set is coherent — the stats agree
 * with the runs they claim to summarise.
 */

import { describe, expect, it } from "vitest";
import { FIXTURE_JOBS, FIXTURE_RUNS, FIXTURE_STATS, fixtureRouteIds } from "../fixtures.js";
import { paginate } from "../data-source.js";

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