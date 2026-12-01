import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource } from "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { JobDetailView } from "../../../components/v0/job-detail";
import { nextRunAt } from "@cronhaus/core";
import type { Job, Run } from "../../../lib/api.js";

/**
 * Job detail server page.
 *
 * The page fetches the job and its run history, plus enough of the job list to
 * drive the v0 stepper. The next-five list is computed with the same core
 * scheduler the API uses, so it is not a separate guess about when a job fires.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().jobs.map((id) => ({ id }));
}

export const dynamic = "force-dynamic";

function upcomingRuns(job: Job, count = 5): Date[] {
  if (!job.enabled || job.scheduleType !== "cron" || job.cronExpression === null) return [];
  const from = new Date();
  const runs: Date[] = [];
  let cursor = from;
  for (let index = 0; index < count; index += 1) {
    const next = nextRunAt(job.cronExpression, job.timezone, cursor);
    runs.push(next);
    cursor = next;
  }
  return runs;
}

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const api = createDataSource();

  let job: Job;
  try {
    job = await api.getJob(id);
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[job detail] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  let runs: readonly Run[] = [];
  let jobs: readonly Job[] = [];
  try {
    const [runPage, jobPage] = await Promise.all([
      api.listRuns({ jobId: id }),
      api.listJobs(null, 100),
    ]);
    runs = runPage.items;
    jobs = jobPage.items;
  } catch (error) {
    console.error("[job detail] related data failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  const index = jobs.findIndex((candidate) => candidate.id === id);
  const prevHref = index > 0 ? `/jobs/${jobs[index - 1]!.id}` : null;
  const nextHref = index >= 0 && index < jobs.length - 1 ? `/jobs/${jobs[index + 1]!.id}` : null;

  return (
    <JobDetailView
      job={job}
      runs={runs}
      nextRuns={upcomingRuns(job)}
      index={Math.max(0, index)}
      total={Math.max(jobs.length, 1)}
      prevHref={prevHref}
      nextHref={nextHref}
    />
  );
}