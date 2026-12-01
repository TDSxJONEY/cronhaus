import Link from "next/link";
import { DEMO_MODE, createDataSource } from  "../../lib/data-source.js";
import { FIXTURE_AS_OF } from "../../lib/fixtures.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
  runStateMeta,
} from "../../lib/format.js";
import { hasActiveFilters, parseRunFilters, toSearchParams } from "../../lib/filters.js";
import { LoadFailure } from "../../lib/states.js";

/**
 * Global run log â€” the operator's search surface.
 *
 * Filters live in the URL so a filtered view is linkable and survives a reload,
 * which is what makes "show me what failed for this job" something you can send a
 * colleague rather than reproduce by hand.
 */
/** A static export has no API to revalidate against, so it renders as-is. */

const TONE_CLASS: Record<string, string> = {
  pending: "text-ink-muted border-hairline-strong",
  running: "text-warn border-warn/30",
  succeeded: "text-ok border-ok/30",
  dead: "text-bad border-bad/30",
};

export const dynamic = "force-dynamic";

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

  let result: {
    jobs: Awaited<ReturnType<typeof api.listJobs>>;
    page: Awaited<ReturnType<typeof api.listRuns>>;
  };
  try {
    const [jobs, page] = await Promise.all([
      api.listJobs(),
      api.listRuns({
        jobId: filters.jobId,
        state: filters.state,
        cursor: filters.cursor,
        limit: filters.limit,
        q: filters.q,
      }),
    ]);
    result = { jobs, page };
  } catch (error) {
    console.error("[runs] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  const { jobs, page } = result;

  // Names arrive with the run: joining one page of /v1/jobs here used to label
  // every job past that page "deleted", which is a bug, not a fallback.
  const jobNames = new Map(jobs.items.map((job) => [job.id, job]));

  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Runs</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Every attempt, newest first. Retries climb the attempt counter on the same
          run rather than appending rows.
        </p>
      </div>

      {DEMO_MODE ? (
        <p className="rounded-lg border border-hairline bg-panel p-3 text-xs text-ink-muted">
          Job, state, and text filters need a live stack — a static export has no
          request to read them from. Every run in the sample trail is listed below.
        </p>
      ) : (
      <form className="flex flex-wrap items-end gap-3" action="/runs" method="get">
        <div className="space-y-1">
          <label htmlFor="jobId" className="block text-xs uppercase tracking-wide text-ink-muted">
            Job
          </label>
          <select
            id="jobId"
            name="jobId"
            defaultValue={filters.jobId ?? ""}
            className="rounded-md border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink"
          >
            <option value="">All jobs</option>
            {jobs.items.map((job) => (
              <option key={job.id} value={job.id}>
                {job.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="state" className="block text-xs uppercase tracking-wide text-ink-muted">
            State
          </label>
          <select
            id="state"
            name="state"
            defaultValue={filters.state ?? ""}
            className="rounded-md border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink"
          >
            <option value="">Any state</option>
            {(["pending", "running", "succeeded", "dead"] as const).map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="q" className="block text-xs uppercase tracking-wide text-ink-muted">
            Search
          </label>
          <input
            id="q"
            name="q"
            defaultValue={filters.q ?? ""}
            placeholder="timeout, 503, refusedâ€¦"
            className="w-56 rounded-md border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60"
          />
        </div>
        <button
          type="submit"
          className="rounded-md border border-hairline-strong px-3 py-2 text-sm text-ink hover:border-accent hover:text-accent"
        >
          Apply
        </button>
        {hasActiveFilters(filters) ? (
          <Link href="/runs" className="px-2 py-2 text-sm text-ink-muted hover:text-ink">
            Clear
          </Link>
        ) : null}
      </form>
      )}

      {page.items.length === 0 ? (
        <p className="rounded-lg border border-hairline bg-panel p-6 text-sm text-ink-muted">
          No runs match these filters.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-hairline bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">State</th>
                <th className="px-4 py-2 font-medium">Attempt</th>
                <th className="px-4 py-2 font-medium">HTTP</th>
                <th className="px-4 py-2 font-medium">Duration</th>
                <th className="px-4 py-2 font-medium">Error</th>
                <th className="px-4 py-2 font-medium">Scheduled</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((run) => {
                const job = jobNames.get(run.jobId);
                return (
                  <tr key={run.id} className="row-36 border-b border-hairline last:border-0">
                    <td className="px-4">
                      {jobNames.get(run.jobId) === undefined && run.jobName == null ? (
                        <span className="font-mono text-xs text-ink-muted">unknown job</span>
                      ) : (
                        <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                          {jobNames.get(run.jobId)?.name ?? run.jobName ?? "unknown job"}
                        </Link>
                      )}
                    </td>
                    <td className="px-4">
                      <Link href={`/runs/${run.id}`} className="hover:text-accent">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-xs ${TONE_CLASS[run.state]}`}
                        >
                          {runStateMeta(run.state).label}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {job === undefined ? run.attempt : attemptLabel(run.attempt, job.maxAttempts)}
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">{run.httpStatus ?? "â€”"}</td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {formatDuration(run.durationMs)}
                    </td>
                    <td className="px-4 text-xs">
                      {run.errorKind === null ? (
                        <span className="text-ink-muted">â€”</span>
                      ) : (
                        <span className="text-bad">{errorLabel(run.errorKind)}</span>
                      )}
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {formatTimestamp(run.scheduledFor)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-ink-muted">
        <span>
          {page.items.length} run{page.items.length === 1 ? "" : "s"}
          {filters.state === null ? "" : ` Â· state=${filters.state}`}
          {filters.q === null ? "" : ` Â· matching "${filters.q}"`}
        </span>
        <div className="flex items-center gap-3">
          {filters.cursor === null ? null : (
            <Link
              href={`/runs?${toSearchParams({ ...filters, cursor: null }).toString()}`}
              className="hover:text-ink"
            >
              ← Newer runs
            </Link>
          )}
          {page.nextCursor === null ? (
            <span>end of log</span>
          ) : (
            <Link
              href={`/runs?${toSearchParams({ ...filters, cursor: page.nextCursor }).toString()}`}
              className="hover:text-ink"
            >
              Older runs →
            </Link>
          )}
        </div>
      </div>
      <p className="text-xs text-ink-muted">
        {DEMO_MODE ? (
          <>
            Fixed sample data as of {formatTimestamp(FIXTURE_AS_OF)} · this demo does
            not schedule anything
          </>
        ) : (
          <>
            Read at {formatTimestamp(new Date().toISOString())} · next due{" "}
            {formatRelative(jobs.items[0]?.nextRunAt ?? null)}
          </>
        )}
      </p>
    </section>
  );
}
