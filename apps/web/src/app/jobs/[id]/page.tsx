import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource, demoNow } from "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { JobActions, RunNowButton } from "../../components.js";
import { CopyButton } from "../../../components/copy-button";
import {
  Badge,
  ButtonLink,
  EmptyState,
  JobStateBadge,
  PageHeader,
  Panel,
  RunStateBadge,
  Table,
  Td,
  Th,
} from "../../../components/ui";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
  truncateTarget,
} from "../../../lib/format.js";

/**
 * Job detail — the configuration and the evidence in one place.
 *
 * The page answers three questions in order: what is this job, can I act on it,
 * and what has it actually done. The request each run sent is snapshotted at
 * fire time, so editing a job later never rewrites history — which is why the
 * run trail is shown next to the live configuration rather than merged into it.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().jobs.map((id) => ({ id }));
}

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

  const scheduleValue =
    job.scheduleType === "cron"
      ? `${job.cronExpression} · ${job.timezone}`
      : job.scheduleType === "once"
        ? formatTimestamp(job.runAt)
        : "inbound webhook";

  return (
    <section className="space-y-6">
      <PageHeader
        breadcrumbs={
          <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
            <Link href="/jobs" className="hover:text-ink">
              Jobs
            </Link>
            <span className="px-2">/</span>
            <span className="text-ink">{job.name}</span>
          </nav>
        }
        title={job.name}
        description={
          <span className="font-mono text-xs">
            {job.method} {truncateTarget(job.targetUrl, 64)}
          </span>
        }
        actions={
          <>
            <RunNowButton jobId={job.id} />
            <JobActions job={job} />
          </>
        }
      />

      <Panel>
        <div className="flex flex-wrap items-center gap-3">
          <JobStateBadge enabled={job.enabled} />
          <span className="text-sm text-ink-muted">
            {job.enabled ? "This job fires on its schedule." : "This job is paused and will not fire."}
          </span>
        </div>
      </Panel>

      <Panel title="Configuration">
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Schedule</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{scheduleValue}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Next run</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">
              {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Attempts</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">up to {job.maxAttempts}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Timeout</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{formatDuration(job.timeoutMs)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Backoff</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">
              {job.backoff.baseMs / 1000}s ×{job.backoff.factor}, cap {job.backoff.maxMs / 60000}m
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Concurrency</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{job.concurrencyLimit} at a time</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Version</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">v{job.version}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Created</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{formatTimestamp(job.createdAt)}</dd>
          </div>
        </dl>
      </Panel>

      {job.scheduleType === "webhook" && job.webhookToken !== null ? (
        <Panel
          title="Inbound webhook"
          actions={<CopyButton value={`${api.baseUrl}/v1/hooks/${job.webhookToken}`} />}
        >
          <p className="font-mono text-xs break-all text-ink">
            POST {api.baseUrl}/v1/hooks/{job.webhookToken}
          </p>
          <p className="mt-2 text-xs text-ink-muted">
            Anyone holding this URL can start a run, so treat it as a password. To make the
            body tamper-proof as well, sign it and send{" "}
            <code className="font-mono">X-Cronhaus-Signature: sha256=…</code> where the value is
            the HMAC-SHA256 of the raw body, keyed with this same token.
          </p>
        </Panel>
      ) : null}

      {job.alertWebhookUrl !== null ? (
        <Panel title="Failure alerts">
          <p className="text-xs text-ink">A run that exhausts its attempts is reported here:</p>
          <p className="mt-1 font-mono text-xs break-all text-ink">{job.alertWebhookUrl}</p>
          <p className="mt-2 text-xs text-ink-muted">
            At most once every 15 minutes while the job keeps dying. Set it with{" "}
            <code className="font-mono">PATCH /v1/jobs/{"<id>"}</code> or the environment variable{" "}
            <code className="font-mono">ALERT_WEBHOOK_URL</code>.
          </p>
        </Panel>
      ) : null}

      <div className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Runs</h2>
        {runs.items.length === 0 ? (
          <EmptyState
            title="No runs yet"
            description="The next fire will appear here with its full attempt trail: what was sent, what came back, how long it took, and why it failed if it did."
            action={<RunNowButton jobId={job.id} />}
          />
        ) : (
          <Table caption={`Run history for ${job.name}`}>
            <thead>
              <tr>
                <Th>State</Th>
                <Th>Attempt</Th>
                <Th>HTTP</Th>
                <Th>Duration</Th>
                <Th>Error</Th>
                <Th>Scheduled</Th>
              </tr>
            </thead>
            <tbody>
              {runs.items.map((run) => (
                <tr key={run.id} className="border-b border-hairline hover:bg-white/2 last:border-0">
                  <Td>
                    <Link href={`/runs/${run.id}`} className="hover:text-accent">
                      <RunStateBadge state={run.state} />
                    </Link>
                  </Td>
                  <Td className="font-mono text-xs text-ink">
                    {attemptLabel(run.attempt, run.maxAttempts ?? job.maxAttempts)}
                  </Td>
                  <Td className="font-mono text-xs text-ink-muted">{run.httpStatus ?? "—"}</Td>
                  <Td className="font-mono text-xs text-ink-muted">
                    {formatDuration(run.durationMs)}
                  </Td>
                  <Td className="text-xs">
                    {run.errorKind === null ? (
                      <span className="text-ink-muted">—</span>
                    ) : (
                      <span className="text-bad">{errorLabel(run.errorKind)}</span>
                    )}
                  </Td>
                  <Td className="font-mono text-xs text-ink-muted">
                    {formatTimestamp(run.scheduledFor)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </section>
  );
}