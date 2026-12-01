import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource } from "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import { ReplayButton } from "../../components.js";
import { CopyButton } from "../../../components/copy-button";
import { CodeBlock, isJson, payloadText } from "../../../components/code-block";
import {
  Alert,
  Badge,
  ButtonLink,
  EmptyState,
  PageHeader,
  Panel,
  RunStateBadge,
} from "../../../components/ui";
import { ArrowRightIcon, CheckIcon, ReplayIcon } from "../../../components/icons";
import type { Run } from "../../../lib/api.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatTimestamp,
} from "../../../lib/format.js";

/**
 * Run detail — the execution inspector.
 *
 * This is the page an operator opens when something broke, so it is organised as
 * an investigation rather than a dump: what was attempted, what happened, what
 * was sent, what came back, and what to do about it. Request and response are
 * read from the run's own snapshot, never reconstructed from the job's current
 * configuration — a job edited since does not change what an earlier attempt
 * sent.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().runs.map((id) => ({ id }));
}

export const dynamic = "force-dynamic";

/** A plain-language explanation of why an attempt failed. */
function failureExplanation(run: Run): { title: string; detail: string } {
  const status = run.httpStatus === null ? "—" : String(run.httpStatus);
  switch (run.errorKind) {
    case "timeout":
      return {
        title: "The target did not answer in time",
        detail:
          "The request was sent and the target stayed open until the timeout elapsed. Check whether the endpoint is slow, blocked, or waiting on a dependency.",
      };
    case "dns":
      return {
        title: "The target host could not be resolved",
        detail:
          "DNS lookup failed. The host may be misspelled, private to another network, or no longer published.",
      };
    case "network":
      return {
        title: "The connection to the target failed",
        detail:
          "The request never completed at the network level. The host may be down, refusing connections, or unreachable from this deployment.",
      };
    case "http_5xx":
      return {
        title: `The target failed with ${status}`,
        detail:
          "The target answered, but with a server error. The request reached it; the failure is on the target's side.",
      };
    case "http_4xx":
      return {
        title: `The target rejected the request with ${status}`,
        detail:
          "The target answered and refused the request. A 404 usually means the path is wrong for this method; 401 and 403 mean credentials or permissions.",
      };
    case "invalid_url":
      return {
        title: "The target URL is not fetchable",
        detail:
          "Only absolute http(s) URLs can be fetched. This is a configuration error, not a target failure.",
      };
    case "aborted":
      return {
        title: "The attempt was aborted before it finished",
        detail:
          "The worker stopped while the request was in flight. No outcome was recorded for this attempt.",
      };
    default:
      return {
        title: "The attempt failed",
        detail:
          "The target did not return a usable outcome. The recorded detail below is what the worker observed.",
      };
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

  const maxAttempts = run.maxAttempts ?? run.attempt;
  const attemptText = attemptLabel(run.attempt, maxAttempts);
  const isDead = run.state === "dead";
  const failed = run.errorKind !== null || run.errorMessage !== null || isDead;
  const explanation = failed ? failureExplanation(run) : null;
  const requestText = `${method ?? "—"} ${target ?? "—"}`;
  const responseText = payloadText(run.responsePreview);

  return (
    <section className="space-y-6">
      <PageHeader
        breadcrumbs={
          <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
            <Link href="/runs" className="hover:text-ink">
              Runs
            </Link>
            <span className="px-2">/</span>
            <span className="text-ink">Attempt {run.attempt}</span>
          </nav>
        }
        eyebrow="Run"
        title={attemptText}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <RunStateBadge state={run.state} />
            <span className="num text-xs text-ink-muted">
              {run.httpStatus === null ? "no HTTP status" : `HTTP ${run.httpStatus}`} ·{" "}
              {formatDuration(run.durationMs)}
            </span>
          </span>
        }
        actions={
          <>
            {isDead ? (
              <ReplayButton runId={run.id} />
            ) : null}
            <ButtonLink href={`/jobs/${run.jobId}`} variant="secondary" size="sm" icon={<ArrowRightIcon className="h-3.5 w-3.5" />}>
              Open job
            </ButtonLink>
          </>
        }
      />

      {explanation === null ? null : (
        <Alert
          tone={isDead ? "bad" : "warn"}
          title={explanation.title}
          role={isDead ? "alert" : "status"}
        >
          <div className="space-y-2">
            <p>{explanation.detail}</p>
            {run.errorMessage === null ? null : (
              <p className="num text-xs text-ink-muted">Recorded detail: {run.errorMessage}</p>
            )}
            <p className="text-xs text-ink-faint">
              {isDead
                ? `Attempt ${run.attempt} of ${maxAttempts} exhausted the retry budget. Replaying starts a new run from the same request; this row stays as the audit trail.`
                : `This attempt failed; if ${maxAttempts > 1 ? `up to ${maxAttempts} attempts` : "one attempt"} remain, the backoff schedule decides when it retries.`}
            </p>
          </div>
        </Alert>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Attempt</div>
            <div className="num mt-2 text-xl text-ink">{attemptText}</div>
            <p className="mt-2 text-xs text-ink-muted">
              {isDead ? "Retries exhausted" : run.state === "pending" ? "Waiting to be claimed" : "Attempt recorded"}
            </p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Duration</div>
            <div className="num mt-2 text-xl text-ink">{formatDuration(run.durationMs)}</div>
            <p className="mt-2 text-xs text-ink-muted">From claim to outcome.</p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Scheduled</div>
            <div className="num mt-2 text-sm text-ink">{formatTimestamp(run.scheduledFor)}</div>
            <p className="mt-2 text-xs text-ink-muted">When the run became due.</p>
          </div>
        </Panel>
        <Panel>
          <div className="p-4">
            <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Finished</div>
            <div className="num mt-2 text-sm text-ink">{formatTimestamp(run.finishedAt)}</div>
            <p className="mt-2 text-xs text-ink-muted">
              {run.startedAt === null ? "No start recorded" : `started ${formatTimestamp(run.startedAt)}`}
            </p>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="Request sent"
          description="Captured when the run was created, not read from the job's current config."
          actions={<CopyButton value={requestText} label="Copy request" />}
        >
          <div className="border-b border-hairline px-4 py-3">
            <div className="num text-sm break-all text-ink">
              <span className="text-accent">{method ?? "—"}</span> {target ?? "—"}
            </div>
          </div>
          <div className="grid gap-4 px-4 py-3 sm:grid-cols-2">
            <div>
              <h3 className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Headers</h3>
              <CodeBlock value={headers} emptyLabel="No headers recorded." className="text-xs" />
            </div>
            <div>
              <h3 className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Body</h3>
              <CodeBlock value={body} emptyLabel="No body recorded." className="text-xs" />
            </div>
          </div>
        </Panel>

        <Panel
          title="Response received"
          description="What the target actually returned, up to the configured preview cap."
          actions={<CopyButton value={responseText} label="Copy response" />}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3">
            <Badge tone={run.httpStatus !== null && run.httpStatus >= 400 ? "bad" : "ok"}>
              {run.httpStatus === null ? "no response" : `HTTP ${run.httpStatus}`}
            </Badge>
            <span className="num text-xs text-ink-muted">{formatDuration(run.durationMs)}</span>
          </div>
          <CodeBlock
            value={run.responsePreview}
            emptyLabel="No response recorded."
            className="max-h-[26rem]"
          />
          {run.responsePreview !== null && run.responsePreview.length > 1900 ? (
            <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
              Preview capped at the configured byte limit — the full response is not stored.
            </p>
          ) : null}
          {!isJson(run.responsePreview) && responseText.trim() !== "" ? (
            <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
              Shown verbatim. If the target returned HTML rather than JSON, the run log stores it as
              text and never renders it.
            </p>
          ) : null}
        </Panel>
      </div>

      <Panel title="Execution details" description="Lease and ownership, for diagnosing a stolen or reclaimed run.">
        <dl className="grid gap-x-8 gap-y-4 px-4 py-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Run id</dt>
            <dd className="num mt-1 text-sm text-ink">{run.id}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Job</dt>
            <dd className="mt-1 text-sm text-ink">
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
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Lease expires</dt>
            <dd className="num mt-1 text-sm text-ink">{formatTimestamp(run.leaseExpiresAt)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Locked by</dt>
            <dd className="num mt-1 text-sm text-ink">{run.lockedBy ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Created</dt>
            <dd className="num mt-1 text-sm text-ink">{formatTimestamp(run.createdAt)}</dd>
          </div>
          <div>
            <dt className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">Outcome</dt>
            <dd className="mt-1 text-sm text-ink">
              {failed ? (
                <span className="inline-flex items-center gap-1.5 text-bad">
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                  {errorLabel(run.errorKind)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-ok">
                  <CheckIcon className="h-3.5 w-3.5" />
                  success
                </span>
              )}
            </dd>
          </div>
        </dl>
      </Panel>

      {isDead ? (
        <EmptyState
          title="This run is in the dead-letter queue"
          description="Replay inserts a new run from the same request snapshot. The failed row stays exactly as it is, so the audit trail shows both what went wrong and what was retried."
          action={<ReplayButton runId={run.id} />}
        />
      ) : null}

      <div className="flex justify-end">
        <ButtonLink
          href="/runs"
          variant="secondary"
          size="sm"
          icon={<ReplayIcon className="h-3.5 w-3.5" />}
        >
          Back to all runs
        </ButtonLink>
      </div>
    </section>
  );
}