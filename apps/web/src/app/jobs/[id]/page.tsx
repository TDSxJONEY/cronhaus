import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource, demoNow } from "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { JobActions, RunNowButton } from "../../components.js";
import { CopyButton } from "../../../components/copy-button";
import {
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
 * Job detail — configuration and evidence in one place.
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

  const backoff = `${job.backoff.baseMs / 1000}s ×${job.backoff.factor}, cap ${job.backoff.maxMs / 60000}m`;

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
        eyebrow="Job"
        title={job.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="num text-xs text-ink-muted">
              {job.method} {truncateTarget(job.targetUrl, 72)}
            </span>
            <CopyButton value={job.targetUrl} label="Copy target" />
          </span>
        }
        actions={
          <>
            <RunNowButton jobId={job.id} />
            <JobActions job={job} />
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">State</div>
            <div className="mt-2">
              <JobStateBadge enabled={job.enabled} />
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              {job.enabled ? "This job fires on its schedule." : "This job is paused and will not fire."}
            </p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Next run</div>
            <div className="num mt-2 text-xl text-ink">
              {job.enabled ? formatRelative(job.nextRunAt, demoNow()) : "—"}
            </div>
            <p className="mt-2 text-xs text-ink-muted">The scheduler cursor, recomputed on changes.</p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Attempts</div>
            <div className="num mt-2 text-xl text-ink">up to {job.maxAttempts}</div>
            <p className="mt-2 text-xs text-ink-muted">Retries wait {backoff}.</p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Timeout</div>
            <div className="num mt-2 text-xl text-ink">{formatDuration(job.timeoutMs)}</div>
            <p className="mt-2 text-xs text-ink-muted">Per attempt, including DNS and TLS.</p>
          </div>
        </Panel>
      </div>

      <Panel title="Configuration" description="How this job fires and how hard it tries.">
        <dl className="grid gap-x-8 gap-y-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Schedule</dt>
            <dd className="num mt-1 text-sm text-ink">{scheduleValue}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Concurrency</dt>
            <dd className="num mt-1 text-sm text-ink">{job.concurrencyLimit} at a time</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Rate limit</dt>
            <dd className="num mt-1 text-sm text-ink">
              {job.rateLimitPerSecond === null ? "unpaced" : `${job.rateLimitPerSecond}/s`}
            </dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Version</dt>
            <dd className="num mt-1 text-sm text-ink">v{job.version}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Created</dt>
            <dd className="num mt-1 text-sm text-ink">{formatTimestamp(job.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Updated</dt>
            <dd className="num mt-1 text-sm text-ink">{formatTimestamp(job.updatedAt)}</dd>
          </div>
        </dl>
      </Panel>

      {job.scheduleType === "webhook" && job.webhookToken !== null ? (
        <Panel
          title="Inbound webhook"
          description="Anyone holding this URL can start a run, so treat it as a password."
          actions={<CopyButton value={`${api.baseUrl}/v1/hooks/${job.webhookToken}`} />}
        >
          <p className="num px-4 py-4 text-xs break-all text-ink">
            POST {api.baseUrl}/v1/hooks/{job.webhookToken}
          </p>
          <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
            To make the body tamper-proof as well, sign it and send{" "}
            <code className="font-mono">X-Cronhaus-Signature: sha256=…</code> where the value is the
            HMAC-SHA256 of the raw body, keyed with this same token.
          </p>
        </Panel>
      ) : null}

      {job.alertWebhookUrl !== null ? (
        <Panel title="Failure alerts" description="Where a dead run is reported.">
          <p className="num px-4 py-4 text-xs break-all text-ink">{job.alertWebhookUrl}</p>
          <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
            At most once every 15 minutes while the job keeps dying. Set it with{" "}
            <code className="font-mono">PATCH /v1/jobs/{"<id>"}</code> or the environment variable{" "}
            <code className="font-mono">ALERT_WEBHOOK_URL</code>.
          </p>
        </Panel>
      ) : null}

      <div className="space-y-3">
        <PageHeader
          title="Run history"
          description="Every recorded attempt, newest first. Retries climb the attempt counter on the same run."
          actions={
            <ButtonLink href="/runs" variant="secondary" size="sm">
              All runs
            </ButtonLink>
          }
        />

        {runs.items.length === 0 ? (
          <EmptyState
            title="No runs yet"
            description="The next fire will appear here with its full attempt trail: what was sent, what came back, how long it took, and why it failed if it did."
            action={<RunNowButton jobId={job.id} />}
          />
        ) : (
          <>
            <Table caption={`Run history for ${job.name}`} className="hidden md:block">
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
                  <tr key={run.id} className="border-b border-hairline transition-colors last:border-0 hover:bg-white/[0.025]">
                    <Td>
                      <Link href={`/runs/${run.id}`} className="hover:text-accent">
                        <RunStateBadge state={run.state} />
                      </Link>
                    </Td>
                    <Td className="num text-xs text-ink">
                      {attemptLabel(run.attempt, run.maxAttempts ?? job.maxAttempts)}
                    </Td>
                    <Td className="num text-xs text-ink-muted">{run.httpStatus ?? "—"}</Td>
                    <Td className="num text-xs text-ink-muted">{formatDuration(run.durationMs)}</Td>
                    <Td className="text-xs">
                      {run.errorKind === null ? (
                        <span className="text-ink-faint">—</span>
                      ) : (
                        <span className="text-bad">{errorLabel(run.errorKind)}</span>
                      )}
                    </Td>
                    <Td className="num text-xs text-ink-muted">{formatTimestamp(run.scheduledFor)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>

            <ul className="space-y-3 md:hidden">
              {runs.items.map((run) => (
                <li key={run.id} className="rounded-lg border border-hairline bg-surface p-4 shadow-panel">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/runs/${run.id}`} className="hover:text-accent">
                      <RunStateBadge state={run.state} />
                    </Link>
                    <span className="num text-xs text-ink-faint">{formatTimestamp(run.scheduledFor)}</span>
                  </div>
                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-faint">Attempt</dt>
                      <dd className="num text-ink">
                        {attemptLabel(run.attempt, run.maxAttempts ?? job.maxAttempts)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-faint">HTTP</dt>
                      <dd className="num text-ink">{run.httpStatus ?? "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-faint">Duration</dt>
                      <dd className="num text-ink">{formatDuration(run.durationMs)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ink-faint">Error</dt>
                      <dd className={run.errorKind === null ? "text-ink-faint" : "text-bad"}>
                        {run.errorKind === null ? "—" : errorLabel(run.errorKind)}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}