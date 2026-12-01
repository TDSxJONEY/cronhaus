import Link from "next/link";
import { notFound } from "next/navigation";
import { DEMO_MODE } from "../../lib/data-source.js";
import { isNotFoundError } from "../../lib/api.js";
import { createDataSource, demoNow } from "../../lib/data-source.js";
import { formatRelative, formatTimestamp, truncateTarget } from "../../lib/format.js";
import { LoadFailure } from "../../lib/states.js";
import { JobActions } from "../components.js";
import {
  Badge,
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
 * Jobs — the primary operational index.
 *
 * It answers "what schedules exist and which of them are live?" and offers the
 * next action without hunting: open a job, run it now, pause it, or delete it.
 * The desktop table is the dense reading surface; phones get the same columns
 * as stacked cards rather than a squeezed table.
 *
 * Pagination is explicit and pages both ways. Only the newest page was
 * reachable before, which on a stack with more than one page of jobs was a
 * silent truncation.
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
          title="Jobs"
          description="Every schedule is durable: it fires with proof or it lands in the dead-letter queue."
          actions={
            <ButtonLink href="/jobs/new" variant="primary">
              New job
            </ButtonLink>
          }
        />
        <EmptyState
          title="No jobs yet"
          description="Create one — a keep-alive ping against the built-in test sink is a good first. It fires on a cron schedule, records every attempt, and lands in the dead-letter queue if the target never answers."
          action={
            <ButtonLink href="/jobs/new" variant="primary">
              Create job
            </ButtonLink>
          }
        />
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Jobs"
        description="Every schedule is durable: it fires with proof or it lands in the dead-letter queue."
        actions={
          <ButtonLink href="/jobs/new" variant="primary">
            New job
          </ButtonLink>
        }
      />

      <Table caption="Jobs, newest first">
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
        <tbody className="md:table-row-group">
          {jobs.map((job) => (
            <tr key={job.id} className="border-b border-hairline hover:bg-white/2 last:border-0">
              <Td className="px-4">
                <Link href={`/jobs/${job.id}`} className="hover:text-accent">
                  {job.name}
                </Link>
              </Td>
              <Td>
                <JobStateBadge enabled={job.enabled} />
              </Td>
              <Td className="font-mono text-xs text-ink-muted">
                {job.scheduleType === "cron" ? job.cronExpression : job.scheduleType}
                {job.scheduleType === "cron" ? (
                  <span className="ml-1 text-ink-muted/60">{job.timezone}</span>
                ) : null}
              </Td>
              <Td className="font-mono text-xs text-ink-muted">
                {job.method} {truncateTarget(job.targetUrl, 40)}
              </Td>
              <Td className="font-mono text-xs text-ink-muted">
                {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}
              </Td>
              <Td>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <JobActions job={job} />
                </div>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>

      {/* Mobile: the same fields as cards, because a six-column table clipped
          into 360px is unreadable rather than responsive. */}
      <ul className="space-y-3 md:hidden">
        {jobs.map((job) => (
          <li key={job.id} className="rounded-lg border border-hairline bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/jobs/${job.id}`} className="font-medium hover:text-accent">
                {job.name}
              </Link>
              <JobStateBadge enabled={job.enabled} />
            </div>
            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Schedule</dt>
                <dd className="font-mono text-ink">
                  {job.scheduleType === "cron" ? `${job.cronExpression} · ${job.timezone}` : job.scheduleType}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Target</dt>
                <dd className="truncate font-mono text-ink">
                  {job.method} {truncateTarget(job.targetUrl, 28)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Next run</dt>
                <dd className="font-mono text-ink">
                  {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}
                </dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <JobActions job={job} />
            </div>
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <Pagination
          newerHref={cursor === null ? null : "/jobs"}
          olderHref={nextCursor === null ? null : `/jobs?cursor=${encodeURIComponent(nextCursor)}`}
        />
        <Panel>
          <p className="text-xs text-ink-muted">
            {jobs.length} job{jobs.length === 1 ? "" : "s"} on this page · read at{" "}
            {formatTimestamp(new Date().toISOString())} — reload to re-read the queue.
          </p>
        </Panel>
      </div>
    </section>
  );
}