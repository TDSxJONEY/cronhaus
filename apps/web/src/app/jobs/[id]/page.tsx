import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource, demoNow } from  "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { RunNowButton } from "../../components.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
  truncateTarget,
} from "../../../lib/format.js";

/**
 * Job detail: configuration, the next fire times, and the run trail.
 *
 * The attempt trail is the point of the page — one run row per job firing, whose
 * attempt counter climbs as it retries, so the operator reads what was sent, what
 * came back, and how long each attempt took without leaving the screen.
 */
/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().jobs.map((id) => ({ id }));
}

const TONE_CLASS: Record<string, string> = {
  pending: "text-ink-muted border-hairline-strong",
  running: "text-warn border-warn/30",
  succeeded: "text-ok border-ok/30",
  dead: "text-bad border-bad/30",
};

export const dynamic = "force-dynamic";

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const api = createDataSource();

  let job;
  try {
    job = await api.getJob(id);
  } catch (error) {
    // Only a 404 is a missing job. An API that is down, or one that answered
    // with something unexpected, must not be reported as "this job is gone".
    if (isNotFoundError(error)) notFound();
    console.error("[job detail] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  let runs;
  try {
    runs = await api.listRuns({ jobId: id });
  } catch (error) {
    console.error("[job detail] run history failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  return (
    <section className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <Link href="/jobs" className="hover:text-ink">
              Jobs
            </Link>
            <span>/</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{job.name}</h1>
          <p className="mt-1 font-mono text-xs text-ink-muted">
            {job.method} {truncateTarget(job.targetUrl, 64)}
          </p>
        </div>
        <RunNowButton jobId={job.id} />
        <span
          className={`rounded-full border px-3 py-1 font-mono text-xs ${TONE_CLASS[job.enabled ? "running" : "pending"]}`}
        >
          {job.enabled ? "live" : "paused"}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border border-hairline bg-panel p-4 text-sm sm:grid-cols-4">
        {[
          {
            label: "Schedule",
            value:
              job.scheduleType === "cron"
                ? `${job.cronExpression} · ${job.timezone}`
                : job.scheduleType === "once"
                  ? formatTimestamp(job.runAt)
                  : "webhook",
          },
          { label: "Next run", value: job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—" },
          { label: "Attempts", value: `up to ${job.maxAttempts}` },
          { label: "Timeout", value: formatDuration(job.timeoutMs) },
          {
            label: "Backoff",
            value: `${job.backoff.baseMs / 1000}s ×${job.backoff.factor}, cap ${job.backoff.maxMs / 60000}m`,
          },
          { label: "Concurrency", value: `${job.concurrencyLimit} at a time` },
          { label: "Version", value: `v${job.version}` },
          { label: "Created", value: formatTimestamp(job.createdAt) },
        ].map((row) => (
          <div key={row.label}>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">{row.label}</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>

      {job.scheduleType === "webhook" && job.webhookToken !== null ? (
        <div className="rounded-lg border border-hairline bg-panel p-4">
          <div className="text-xs uppercase tracking-wide text-ink-muted">Webhook URL</div>
          <p className="mt-2 font-mono text-xs break-all text-ink">
            POST {api.baseUrl}/v1/hooks/{job.webhookToken}
          </p>
          <p className="mt-2 text-xs text-ink-muted">
            Anyone holding this URL can start a run, so treat it as a password. To make the body
            tamper-proof as well, sign it and send{" "}
            <code className="font-mono">X-Cronhaus-Signature: sha256=…</code> where the value is
            the HMAC-SHA256 of the raw body, keyed with this same token.
          </p>
        </div>
      ) : null}

      {job.alertWebhookUrl !== null ? (
        <div className="rounded-lg border border-hairline bg-panel p-4">
          <div className="text-xs uppercase tracking-wide text-ink-muted">Failure alerts</div>
          <p className="mt-2 text-xs text-ink">
            A run that exhausts its attempts is reported here:
          </p>
          <p className="mt-1 font-mono text-xs break-all text-ink">{job.alertWebhookUrl}</p>
          <p className="mt-2 text-xs text-ink-muted">
            At most once every 15 minutes while the job keeps dying. Set it with{" "}
            <code className="font-mono">PATCH /v1/jobs/{"<id>"}</code> or the environment variable{" "}
            <code className="font-mono">ALERT_WEBHOOK_URL</code>.
          </p>
        </div>
      ) : null}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Runs</h2>
        {runs.items.length === 0 ? (
          <p className="rounded-lg border border-hairline bg-panel p-6 text-sm text-ink-muted">
            No runs yet — the next fire will appear here with its full attempt trail.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-hairline bg-panel">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-hairline text-left text-xs uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-2 font-medium">State</th>
                  <th className="px-4 py-2 font-medium">Attempt</th>
                  <th className="px-4 py-2 font-medium">HTTP</th>
                  <th className="px-4 py-2 font-medium">Duration</th>
                  <th className="px-4 py-2 font-medium">Error</th>
                  <th className="px-4 py-2 font-medium">Scheduled</th>
                </tr>
              </thead>
              <tbody>
                {runs.items.map((run) => (
                  <tr key={run.id} className="row-36 border-b border-hairline last:border-0">
                    <td className="px-4">
                      <Link href={`/runs/${run.id}`} className="hover:text-accent">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-xs ${TONE_CLASS[run.state]}`}
                        >
                          {run.state}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 font-mono text-xs text-ink">
                      {attemptLabel(run.attempt, job.maxAttempts)}
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {run.httpStatus ?? "—"}
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {formatDuration(run.durationMs)}
                    </td>
                    <td className="px-4 text-xs text-ink-muted">
                      {run.errorKind === null ? (
                        "—"
                      ) : (
                        <span className="text-bad">{errorLabel(run.errorKind)}</span>
                      )}
                    </td>
                    <td className="px-4 font-mono text-xs text-ink-muted">
                      {formatTimestamp(run.scheduledFor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}