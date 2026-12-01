import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource } from "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { ReplayButton } from "../../components.js";
import { CopyButton } from "../../../components/copy-button";
import {
  Alert,
  ButtonLink,
  PageHeader,
  Panel,
  RunStateBadge,
} from "../../../components/ui";
import type { Run } from "../../../lib/api.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatTimestamp,
} from "../../../lib/format.js";

/**
 * Run detail — the audit trail for one execution.
 *
 * What was sent, what came back, how long it took, and why it failed. These are
 * the four things an operator needs when a job misbehaves, and they are read
 * straight off the row rather than reconstructed from the job's current config.
 * The request was fixed when the run was created, so a job edited since does not
 * change what an earlier attempt sent.
 *
 * JSON is parsed with `JSON.parse` and rendered as text, never injected as HTML.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().runs.map((id) => ({ id }));
}

export const dynamic = "force-dynamic";

/** Render a structured value as indented text, or a readable fallback. */
function pretty(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * A stored response preview, pretty-printed when the target sent JSON.
 *
 * The preview is capped at a configured byte limit, so text is final: there is
 * no re-fetch behind it to complete a truncated body.
 */
function formatPreview(preview: string | null): string {
  if (preview === null) return "No response recorded.";
  try {
    return JSON.stringify(JSON.parse(preview), null, 2);
  } catch {
    return preview;
  }
}

export default async function RunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const api = createDataSource();

  let run: Run;
  try {
    run = await api.getRun(id);
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[run detail] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  const snapshot =
    typeof run.requestSnapshot === "object" && run.requestSnapshot !== null
      ? (run.requestSnapshot as Record<string, unknown>)
      : null;
  const target = snapshot && typeof snapshot.targetUrl === "string" ? snapshot.targetUrl : null;
  const method = snapshot && typeof snapshot.method === "string" ? snapshot.method : null;
  const headers = snapshot ? snapshot.headers : null;
  const body = snapshot ? snapshot.body : null;

  const requestText = target === null && method === null && headers === null && body === null
    ? "No snapshot recorded for this run."
    : [
        `${method ?? "—"} ${target ?? "—"}`,
        "",
        `Headers: ${pretty(headers)}`,
        "",
        `Body: ${pretty(body)}`,
      ].join("\n");

  const responseText = formatPreview(run.responsePreview);

  return (
    <section className="space-y-6">
      <PageHeader
        breadcrumbs={
          <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
            <Link href="/runs" className="hover:text-ink">
              Runs
            </Link>
            <span className="px-2">/</span>
            <span className="text-ink">
              {run.maxAttempts === null || run.maxAttempts === undefined
                ? `Attempt ${run.attempt}`
                : `Attempt ${run.attempt} of ${run.maxAttempts}`}
            </span>
          </nav>
        }
        title={
          run.maxAttempts === null || run.maxAttempts === undefined
            ? `Attempt ${run.attempt}`
            : `Attempt ${run.attempt} of ${run.maxAttempts}`
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <RunStateBadge state={run.state} />
            <span className="font-mono text-xs">
              scheduled {formatTimestamp(run.scheduledFor)}
            </span>
          </span>
        }
        actions={
          <>
            {run.state === "dead" ? <ReplayButton runId={run.id} /> : null}
            <ButtonLink href={`/jobs/${run.jobId}`} variant="secondary">
              Open job
            </ButtonLink>
          </>
        }
      />

      <Panel
        title="Summary"
        actions={
          <span className="font-mono text-xs text-ink-muted">
            {formatDuration(run.durationMs)}
          </span>
        }
      >
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Attempt</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">
              {attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">HTTP status</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">
              {run.httpStatus === null ? "—" : run.httpStatus}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Started</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{formatTimestamp(run.startedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Finished</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{formatTimestamp(run.finishedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Lease expires</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{formatTimestamp(run.leaseExpiresAt)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Locked by</dt>
            <dd className="mt-0.5 font-mono text-xs text-ink">{run.lockedBy ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-ink-muted">Job</dt>
            <dd className="mt-0.5 text-xs text-ink">
              {run.jobName === null || run.jobName === undefined ? (
                <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                  {run.jobId.slice(0, 8)}…
                </Link>
              ) : (
                <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                  {run.jobName}
                </Link>
              )}
            </dd>
          </div>
        </dl>
      </Panel>

      {run.errorKind !== null || run.errorMessage !== null ? (
        <Alert tone="bad">
          <p className="font-medium">{errorLabel(run.errorKind)}</p>
          {run.errorMessage === null ? null : (
            <p className="mt-1 font-mono text-xs text-ink-muted">{run.errorMessage}</p>
          )}
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Request sent"
          actions={<CopyButton value={requestText} label="Copy request" />}
        >
          <pre className="font-mono text-xs whitespace-pre-wrap break-all text-ink">
            {requestText}
          </pre>
        </Panel>

        <Panel
          title="Response received"
          actions={<CopyButton value={responseText} label="Copy response" />}
        >
          <pre className="font-mono text-xs whitespace-pre-wrap break-all text-ink">
            {responseText}
          </pre>
          {run.responsePreview !== null && run.responsePreview.length > 1900 ? (
            <p className="mt-2 text-xs text-ink-muted">
              Preview capped at the configured byte limit — the full response is not stored.
            </p>
          ) : null}
        </Panel>
      </div>
    </section>
  );
}