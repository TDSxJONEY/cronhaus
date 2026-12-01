import Link from "next/link";
import { DEMO_MODE, createDataSource } from "../../lib/data-source.js";
import { FIXTURE_AS_OF } from "../../lib/fixtures.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
} from "../../lib/format.js";
import { hasActiveFilters, parseRunFilters, toSearchParams } from "../../lib/filters.js";
import { LoadFailure } from "../../lib/states.js";
import {
  Button,
  ButtonLink,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Panel,
  Pagination,
  RunStateBadge,
  Select,
  Table,
  Td,
  Th,
} from "../../components/ui";

/**
 * Global run log — the investigation surface.
 *
 * Filters live in the URL so a filtered view is linkable and survives a reload,
 * which is what makes "show me what failed for this job" something you can send a
 * colleague rather than reproduce by hand.
 *
 * Job names come back with each run. The previous page joined one page of
 * `/v1/jobs` on its own, so every job past that page read as "deleted".
 */

export const dynamic = "force-dynamic";

/** Every job, for the filter list. Jobs are bounded by design, and a truncated
 *  filter list would hide runs behind a job the operator can still see. */
async function loadJobs(api: ReturnType<typeof createDataSource>) {
  const items: Awaited<ReturnType<typeof api.listJobs>>["items"][number][] = [];
  for (let cursor: string | null = null; ; ) {
    const page = await api.listJobs(cursor, 100);
    items.push(...page.items);
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return items;
}

export default async function RunsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // A static export has no request to read query parameters from, so the demo
  // renders the fixture log rather than pretending a filter works.
  const params = DEMO_MODE ? {} : await searchParams;
  const filters = parseRunFilters(params);
  const api = createDataSource();
  const active = hasActiveFilters(filters);

  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let page: Awaited<ReturnType<typeof api.listRuns>>;
  try {
    const [allJobs, runs] = await Promise.all([
      loadJobs(api),
      api.listRuns({
        jobId: filters.jobId,
        state: filters.state,
        cursor: filters.cursor,
        limit: filters.limit,
        q: filters.q,
      }),
    ]);
    jobs = allJobs;
    page = runs;
  } catch (error) {
    console.error("[runs] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  if (page.items.length === 0) {
    return (
      <section className="space-y-6">
        <PageHeader
          title="Runs"
          description="Every attempt, newest first. Retries climb the attempt counter on the same run rather than appending rows."
        />
        <EmptyState
          title={active ? "No runs match these filters" : "No runs yet"}
          description={
            active ? (
              <>
                Nothing in the log matches {describeFilters(filters)}. Clear the filters to see
                every run, or open a job to check its own trail.
              </>
            ) : (
              <>
                Nothing has been recorded yet. Once a job fires, every attempt appears here with
                what was sent, what came back, and how long it took.
              </>
            )
          }
          action={
            active ? (
              <ButtonLink href="/runs" variant="secondary">
                Clear filters
              </ButtonLink>
            ) : (
              <ButtonLink href="/jobs" variant="primary">
                Go to jobs
              </ButtonLink>
            )
          }
        />
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Runs"
        description="Every attempt, newest first. Retries climb the attempt counter on the same run rather than appending rows."
      />

      {DEMO_MODE ? (
        <Panel>
          <p className="text-xs text-ink-muted">
            Job, state, and text filters need a live stack — a static export has no request to
            read them from. Every run in the sample trail is listed below.
          </p>
        </Panel>
      ) : (
        <Panel title="Filters">
          <form action="/runs" method="get" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Job" htmlFor="jobId">
              <Select id="jobId" name="jobId" defaultValue={filters.jobId ?? ""}>
                <option value="">All jobs</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="State" htmlFor="state">
              <Select id="state" name="state" defaultValue={filters.state ?? ""}>
                <option value="">Any state</option>
                {(["pending", "running", "succeeded", "dead"] as const).map((state) => (
                  <option key={state} value={state}>
                    {state}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Search failures" htmlFor="q">
              <Input
                id="q"
                name="q"
                defaultValue={filters.q ?? ""}
                placeholder="timeout, 503, refused…"
              />
            </Field>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="primary" size="md">
                Apply
              </Button>
              {active ? (
                <ButtonLink href="/runs" variant="secondary" size="md">
                  Clear
                </ButtonLink>
              ) : null}
            </div>
          </form>
          {active ? (
            <p className="mt-3 text-xs text-ink-muted">Filtering by {describeFilters(filters)}.</p>
          ) : null}
        </Panel>
      )}

      <Table caption="Run log, newest first" className="hidden md:block">
        <thead>
          <tr>
            <Th>Job</Th>
            <Th>State</Th>
            <Th>Attempt</Th>
            <Th>HTTP</Th>
            <Th>Duration</Th>
            <Th>Error</Th>
            <Th>Scheduled</Th>
          </tr>
        </thead>
        <tbody>
          {page.items.map((run) => (
            <tr key={run.id} className="border-b border-hairline hover:bg-white/2 last:border-0">
              <Td className="px-4">
                <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                  {run.jobName ?? "unknown job"}
                </Link>
              </Td>
              <Td>
                <Link href={`/runs/${run.id}`} className="hover:text-accent">
                  <RunStateBadge state={run.state} />
                </Link>
              </Td>
              <Td className="font-mono text-xs text-ink-muted">
                {attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)}
              </Td>
              <Td className="font-mono text-xs text-ink-muted">{run.httpStatus ?? "—"}</Td>
              <Td className="font-mono text-xs text-ink-muted">{formatDuration(run.durationMs)}</Td>
              <Td className="text-xs">
                {run.errorKind === null ? (
                  <span className="text-ink-muted">—</span>
                ) : (
                  <span className="text-bad">{errorLabel(run.errorKind)}</span>
                )}
              </Td>
              <Td className="font-mono text-xs text-ink-muted">{formatTimestamp(run.scheduledFor)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>

      <ul className="space-y-3 md:hidden">
        {page.items.map((run) => (
          <li key={run.id} className="rounded-lg border border-hairline bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/jobs/${run.jobId}`} className="font-medium hover:text-accent">
                {run.jobName ?? "unknown job"}
              </Link>
              <Link href={`/runs/${run.id}`} className="hover:text-accent">
                <RunStateBadge state={run.state} />
              </Link>
            </div>
            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Attempt</dt>
                <dd className="font-mono text-ink">
                  {attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">HTTP</dt>
                <dd className="font-mono text-ink">{run.httpStatus ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Duration</dt>
                <dd className="font-mono text-ink">{formatDuration(run.durationMs)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Error</dt>
                <dd className={run.errorKind === null ? "text-ink-muted" : "text-bad"}>
                  {run.errorKind === null ? "—" : errorLabel(run.errorKind)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Scheduled</dt>
                <dd className="font-mono text-ink">{formatTimestamp(run.scheduledFor)}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <Pagination
          newerHref={filters.cursor === null ? null : `/runs?${toSearchParams({ ...filters, cursor: null }).toString()}`}
          olderHref={
            page.nextCursor === null
              ? null
              : `/runs?${toSearchParams({ ...filters, cursor: page.nextCursor }).toString()}`
          }
        />
        <Panel>
          <p className="text-xs text-ink-muted">
            {page.items.length} run{page.items.length === 1 ? "" : "s"} on this page
            {filters.q === null ? "" : ` · matching "${filters.q}"`} ·{" "}
            {DEMO_MODE ? (
              <>
                fixed sample data as of {formatTimestamp(FIXTURE_AS_OF)} · this demo does not
                schedule anything
              </>
            ) : (
              <>
                read at {formatTimestamp(new Date().toISOString())} · next due{" "}
                {formatRelative(jobs[0]?.nextRunAt ?? null)}
              </>
            )}
          </p>
        </Panel>
      </div>
    </section>
  );
}

/** A sentence for the empty state and the filter summary. */
function describeFilters(filters: ReturnType<typeof parseRunFilters>): string {
  const parts: string[] = [];
  if (filters.jobId !== null) parts.push("this job");
  if (filters.state !== null) parts.push(`state=${filters.state}`);
  if (filters.q !== null) parts.push(`"${filters.q}"`);
  return parts.length === 0 ? "these filters" : parts.join(" and ");
}