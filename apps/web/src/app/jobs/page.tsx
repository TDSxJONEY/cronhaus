import Link from "next/link";
import { notFound } from "next/navigation";
import { DEMO_MODE } from "../../lib/data-source.js";
import { isNotFoundError } from "../../lib/api.js";
import { createDataSource, demoNow } from "../../lib/data-source.js";
import { formatRelative, formatTimestamp, truncateTarget } from "../../lib/format.js";
import { LoadFailure } from "../../lib/states.js";
import { JobActions, RunNowButton } from "../components.js";
import {
  ButtonLink,
  EmptyState,
  JobStateBadge,
  PageHeader,
  Pagination,
  Panel,
  Table,
  Td,
  Th,
} from "../../components/ui";

/**
 * Jobs — the management workspace.
 *
 * It answers three questions per row: what is scheduled, where does it call,
 * and what can I do to it right now. The schedule and target are technical
 * facts and therefore mono; the state and next run are operational and
 * therefore human; the actions stay on the row so no job is more than one click
 * from pause, resume, run, or delete.
 *
 * Pagination pages both ways. Only the newest page was reachable before, which
 * on a stack with more than one page of jobs was a silent truncation.
 */

export const dynamic = "force-dynamic";

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const api = createDataSource();
  // A static export has no request to read a cursor from; it renders the
  // fixture list once. Awaiting searchParams unconditionally would make the
  // demo build impossible, which is how this was caught.
  const params = DEMO_MODE ? {} : await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;

  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let nextCursor: string | null = null;
  try {
    const page = await api.listJobs(cursor);
    jobs = page.items;
    nextCursor = page.nextCursor;
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[jobs] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  if (jobs.length === 0) {
    return (
      <section className="space-y-6">
        <PageHeader
          eyebrow="Jobs"
          title="No schedules yet"
          description="Create one — a keep-alive ping against the built-in test sink is a good first."
        />
        <EmptyState
          title="Start with a job that has somewhere to go"
          description="A job is an HTTP call plus a schedule. It fires with proof, retries with backoff, and lands in the dead-letter queue if the target never answers."
          action={
            <ButtonLink href="/jobs/new" variant="primary" size="sm">
              Create job
            </ButtonLink>
          }
        />
      </section>
    );
  }

  const live = jobs.filter((job) => job.enabled).length;

  return (
    <section className="space-y-5">
      <PageHeader
        eyebrow="Jobs"
        title="Schedules"
        description={`${jobs.length} on this page · ${live} live · ${jobs.length - live} paused.`}
      />

      <Table caption="Jobs, newest first" className="hidden md:block">
        <thead>
          <tr>
            <Th>Name</Th>
            <Th>State</Th>
            <Th>Schedule</Th>
            <Th>Target</Th>
            <Th>Next run</Th>
            <Th className="text-right">Actions</Th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className="border-b border-hairline transition-colors last:border-0 hover:bg-white/[0.025]">
              <Td className="px-4">
                <div className="flex flex-col">
                  <Link href={`/jobs/${job.id}`} className="truncate text-sm font-medium text-ink hover:text-accent">
                    {job.name}
                  </Link>
                  <span className="num text-xs text-ink-faint">up to {job.maxAttempts} attempts</span>
                </div>
              </Td>
              <Td>
                <JobStateBadge enabled={job.enabled} />
              </Td>
              <Td className="num text-xs text-ink-muted">
                {job.scheduleType === "cron" ? job.cronExpression : job.scheduleType}
                {job.scheduleType === "cron" ? (
                  <span className="ml-1 text-ink-faint">{job.timezone}</span>
                ) : null}
              </Td>
              <Td className="num max-w-[22rem] text-xs text-ink-muted">
                <div className="truncate" title={job.targetUrl}>
                  <span className="text-ink-faint">{job.method}</span> {truncateTarget(job.targetUrl, 56)}
                </div>
              </Td>
              <Td className="num text-xs text-ink-muted">
                {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}
              </Td>
              <Td>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <RunNowButton jobId={job.id} />
                  <JobActions job={job} />
                </div>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>

      <ul className="space-y-3 md:hidden">
        {jobs.map((job) => (
          <li key={job.id} className="rounded-lg border border-hairline bg-surface p-4 shadow-panel">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/jobs/${job.id}`} className="min-w-0 text-sm font-medium text-ink hover:text-accent">
                <span className="block truncate">{job.name}</span>
                <span className="num mt-0.5 block text-xs text-ink-faint">up to {job.maxAttempts} attempts</span>
              </Link>
              <JobStateBadge enabled={job.enabled} />
            </div>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-faint">Schedule</dt>
                <dd className="num text-right text-ink">
                  {job.scheduleType === "cron" ? `${job.cronExpression} · ${job.timezone}` : job.scheduleType}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-faint">Target</dt>
                <dd className="num truncate text-ink" title={job.targetUrl}>
                  {job.method} {truncateTarget(job.targetUrl, 30)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-faint">Next run</dt>
                <dd className="num text-ink">{job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <RunNowButton jobId={job.id} />
              <JobActions job={job} />
            </div>
          </li>
        ))}
      </ul>

      <div className="space-y-4">
        <Pagination
          newerHref={cursor === null ? null : "/jobs"}
          olderHref={nextCursor === null ? null : `/jobs?cursor=${encodeURIComponent(nextCursor)}`}
        />
        <Panel>
          <p className="text-xs text-ink-faint">
            {jobs.length} job{jobs.length === 1 ? "" : "s"} on this page · read at{" "}
            {formatTimestamp(new Date().toISOString())} — reload to re-read the queue.
          </p>
        </Panel>
      </div>
    </section>
  );
}