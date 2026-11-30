/**
 * Where the dashboard reads from.
 *
 * `DEMO_MODE=true` builds a static, read-only export that renders from fixtures
 * instead of an API. That is the whole point of the mode: it can be deployed to a
 * CDN with nothing behind it to attack, and a recruiter clicking a link sees the
 * same story every time — so the numbers have to be fixed, not live.
 *
 * Everything else reads the API. The switch is one function, so no page has to
 * know which mode it is in.
 */

import { createApi, type CronhausApi, type Job, type Page, type Run, type Stats } from "./api.js";
import { FIXTURE_JOBS, FIXTURE_RUNS, FIXTURE_STATS } from "./fixtures.js";

export const DEMO_MODE = process.env.DEMO_MODE === "true";

/** `force-dynamic` is incompatible with a static export, so it is opt-in. */
export const dynamic = DEMO_MODE ? undefined : ("force-dynamic" as const);

/** Exported for the fixture tests: the same paging the API routes use. */
export function paginate<T extends { id: string }>(
  items: readonly T[],
  cursor: string | null,
  limit: number,
): Page<T> {
  // The fixture set is small and fixed, so a cursor over an already-sorted slice
  // is enough; there is nothing to page through in practice.
  const start = cursor === null ? 0 : Math.max(0, items.findIndex((item) => (item as { id: string }).id === cursor) + 1);
  const page = items.slice(start, start + limit);
  const last = page[page.length - 1];
  return {
    items: page,
    nextCursor:
      start + limit < items.length && last !== undefined ? (last as { id: string }).id : null,
  };
}

/**
 * A read-only API over the fixtures, matching the real client's shape so pages
 * need no branching. Writes are refused rather than silently ignored: a demo that
 * swallows a button press teaches the wrong thing.
 */
const fixtureApi: CronhausApi = {
  baseUrl: "https://demo.cronhaus.invalid",
  async listJobs(cursor = null) {
    return paginate(FIXTURE_JOBS, cursor, 100);
  },
  async getJob(id) {
    const job = FIXTURE_JOBS.find((candidate) => candidate.id === id);
    if (job === undefined) throw new Error(`job ${id} not found`);
    return job;
  },
  async createJob() {
    throw new Error("the static demo is read-only — start a real stack to create jobs");
  },
  async updateJob() {
    throw new Error("the static demo is read-only — start a real stack to edit jobs");
  },
  async deleteJob() {
    throw new Error("the static demo is read-only — start a real stack to delete jobs");
  },
  async listRuns(filter = {}) {
    const jobs = FIXTURE_RUNS.filter(
      (run) =>
        (filter.jobId === undefined || run.jobId === filter.jobId) &&
        (filter.state === undefined || run.state === filter.state),
    );
    return paginate(jobs, filter.cursor ?? null, 100);
  },
  async getRun(id) {
    const run = FIXTURE_RUNS.find((candidate) => candidate.id === id);
    if (run === undefined) throw new Error(`run ${id} not found`);
    return run;
  },
  async getStats() {
    return { stats: FIXTURE_STATS };
  },
  async runJobNow() {
    throw new Error("the static demo is read-only — start a real stack to run jobs");
  },
  async replayRun() {
    throw new Error("the static demo is read-only — start a real stack to replay runs");
  },
};

export function createDataSource(): CronhausApi {
  return DEMO_MODE ? fixtureApi : createApi();
}

export type { Job, Page, Run, Stats, CronhausApi };