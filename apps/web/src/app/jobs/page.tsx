import Link from "next/link";
import { createDataSource, demoNow } from  "../../lib/data-source.js";
import { formatDuration, formatRelative, formatTimestamp, truncateTarget } from "../../lib/format.js";

/**
 * Jobs table â€” the screen an operator lands on.
 *
 * Rendered on the server against the API so the first paint is real data, and
 * refreshable so a queue that is draining can be watched. When the API is not
 * reachable the page says so plainly instead of rendering an empty table, which
 * would read as "no jobs".
 */
/** A static export has no API to revalidate against, so it renders as-is. */

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const api = createDataSource();
  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let unreachable = false;

  try {
    const page = await api.listJobs();
    jobs = page.items;
  } catch (error) {
    unreachable = true;
    console.error("[jobs] api request failed", error);
  }

  if (unreachable) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
        <div className="rounded-lg border border-bad/30 bg-panel p-6">
          <p className="text-sm text-bad">The Cronhaus API is not reachable.</p>
          <p className="mt-2 text-sm text-ink-muted">
            Expected it at <code className="font-mono text-ink">{api.baseUrl}</code>. Start the API
            (or point <code className="font-mono text-ink">NEXT_PUBLIC_API_URL</code> at it) and
            reload.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Every schedule is durable: it fires with proof or it lands in the dead-letter queue.
          </p>
        </div>
        <Link
          href="/jobs/new"
          className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-canvas hover:opacity-90"
        >
          New job
        </Link>
      </div>

      {jobs.length === 0 ? (
        <div className="rounded-lg border border-hairline bg-panel p-10 text-center">
          <p className="text-sm text-ink">No jobs yet.</p>
          <p className="mt-1 text-sm text-ink-muted">
            Create one â€” a keep-alive ping against the built-in test sink is a good first.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-hairline bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Target</th>
                <th className="px-4 py-2 font-medium">Schedule</th>
                <th className="px-4 py-2 font-medium">Next run</th>
                <th className="px-4 py-2 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} className="row-36 border-b border-hairline last:border-0 hover:bg-white/2">
                  <td className="px-4">
                    <Link href={`/jobs/${job.id}`} className="hover:text-accent">
                      {job.name}
                    </Link>
                    {!job.enabled ? (
                      <span className="ml-2 font-mono text-xs text-ink-muted">paused</span>
                    ) : null}
                  </td>
                  <td className="px-4 font-mono text-xs text-ink-muted">
                    {job.method} {truncateTarget(job.targetUrl)}
                  </td>
                  <td className="px-4 font-mono text-xs text-ink-muted">
                    {job.scheduleType === "cron" ? job.cronExpression : job.scheduleType}
                    {job.scheduleType === "cron" ? (
                      <span className="ml-1 text-ink-muted/60">{job.timezone}</span>
                    ) : null}
                  </td>
                  <td className="px-4 font-mono text-xs text-ink-muted">
                    {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "â€”"}
                  </td>
                  <td className="px-4">
                    {/* A job's own state is its schedule being live or paused â€” the run
                        states belong to runs, and reusing them here would tell an
                        operator something about a target that is not true. */}
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-xs ${
                        job.enabled
                          ? "border-hairline-strong text-ink"
                          : "border-hairline-strong text-ink-muted"
                      }`}
                    >
                      {job.enabled ? "live" : "paused"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-ink-muted">
        Read at {formatTimestamp(new Date().toISOString())} â€” reload to re-read the queue.
      </p>
    </section>
  );
}
