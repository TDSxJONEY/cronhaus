import Link from "next/link";
import { createDataSource } from  "../../lib/data-source.js";
import { attemptLabel, errorLabel, formatDuration, formatTimestamp, truncateTarget } from "../../lib/format.js";
import { ReplayButton } from "../components.js";

/**
 * Dead-letter queue — the screen that makes the whole product legible.
 *
 * Every row here is a run that failed through its whole attempt budget, and every
 * row has a Replay button that inserts a new run rather than mutating the dead
 * one. The dead row is never touched, so the queue stays an audit trail of what
 * actually went wrong.
 */
export const dynamic = "force-dynamic";

export default async function DeadLetterPage() {
  const api = createDataSource();
  const [jobs, runs] = await Promise.all([api.listJobs(), api.listRuns({ state: "dead" })]);
  const jobNames = new Map(jobs.items.map((job) => [job.id, job]));
  const dead = runs.items.filter((run) => run.state === "dead");

  return (
    <section className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dead letter</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Runs that exhausted their attempts. Replaying one inserts a new run — the
          original is never modified.
        </p>
      </div>

      {dead.length === 0 ? (
        <p className="rounded-lg border border-hairline bg-panel p-6 text-sm text-ink-muted">
          Nothing in the dead-letter queue. Point a job at{" "}
          <code className="font-mono text-ink">/api/test-sink?status=503</code> to see one
          appear.
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-hairline bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-muted">
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Attempts</th>
                <th className="px-4 py-2 font-medium">Failure</th>
                <th className="px-4 py-2 font-medium">Last seen</th>
                <th className="px-4 py-2 font-medium">Replay</th>
              </tr>
            </thead>
            <tbody>
              {dead.map((run) => {
                const job = jobNames.get(run.jobId);
                return (
                  <tr key={run.id} className="border-b border-hairline last:border-0">
                    <td className="px-4">
                      {job === undefined ? (
                        <span className="font-mono text-xs text-ink-muted">{run.jobId}</span>
                      ) : (
                        <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                          {job.name}
                        </Link>
                      )}
                      <div className="font-mono text-xs text-ink-muted">
                        {job === undefined ? "job deleted" : truncateTarget(job.targetUrl, 40)}
                      </div>
                    </td>
                    <td className="px-4 font-mono text-xs text-ink">
                      {job === undefined ? run.attempt : attemptLabel(run.attempt, job.maxAttempts)}
                    </td>
                    <td className="px-4">
                      <span className="font-mono text-xs text-bad">{errorLabel(run.errorKind)}</span>
                      {run.errorMessage === null ? null : (
                        <div className="text-xs text-ink-muted">{run.errorMessage}</div>
                      )}
                      <div className="font-mono text-xs text-ink-muted">
                        HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
                      </div>
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {formatTimestamp(run.finishedAt ?? run.scheduledFor)}
                    </td>
                    <td className="px-4">
                      <ReplayButton runId={run.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}