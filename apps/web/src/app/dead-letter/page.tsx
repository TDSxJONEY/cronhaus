import Link from "next/link";
import { DEMO_MODE, createDataSource } from "../../lib/data-source.js";
import { DEFAULT_PAGE_SIZE } from "../../lib/api.js";
import { attemptLabel, errorLabel, formatDuration, formatTimestamp } from "../../lib/format.js";
import { LoadFailure } from "../../lib/states.js";
import { ReplayButton } from "../components.js";
import {
  ButtonLink,
  EmptyState,
  PageHeader,
  Panel,
  Pagination,
  Table,
  Td,
  Th,
} from "../../components/ui";

/**
 * Dead-letter queue — the screen that makes the whole product legible.
 *
 * Every row here is a run that failed through its whole attempt budget, and every
 * row has a Replay button that inserts a new run rather than mutating the dead
 * one. The dead row is never touched, so the queue stays an audit trail of what
 * actually went wrong.
 *
 * Job names travel with each run rather than being joined from a partial job
 * page, so a long queue does not start calling its own jobs "deleted".
 */

export const dynamic = "force-dynamic";

export default async function DeadLetterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const api = createDataSource();
  const params = DEMO_MODE ? {} : await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;

  let dead: Awaited<ReturnType<typeof api.listRuns>> = { items: [], nextCursor: null };
  try {
    dead = await api.listRuns({ state: "dead", cursor, limit: DEFAULT_PAGE_SIZE });
  } catch (error) {
    console.error("[dead-letter] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  if (dead.items.length === 0) {
    return (
      <section className="space-y-6">
        <PageHeader
          title="Dead letter"
          description="Runs that exhausted their attempts. Replaying one inserts a new run — the original is never modified."
        />
        <EmptyState
          title="Nothing in the dead-letter queue"
          description={
            <>
              Point a job at <code className="font-mono text-ink">/api/test-sink?status=503</code> to
              watch a run retry, exhaust its attempts, and land here. Replay then starts a new run
              from the same request.
            </>
          }
          action={
            <ButtonLink href="/jobs/new" variant="primary">
              Create a job
            </ButtonLink>
          }
        />
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <PageHeader
        title="Dead letter"
        description="Runs that exhausted their attempts. Replaying one inserts a new run — the original is never modified."
      />

      <Table caption="Dead-letter queue" className="hidden md:block">
        <thead>
          <tr>
            <Th>Job</Th>
            <Th>Attempts</Th>
            <Th>Failure</Th>
            <Th>Last seen</Th>
            <Th className="text-right">Actions</Th>
          </tr>
        </thead>
        <tbody>
          {dead.items.map((run) => (
            <tr key={run.id} className="border-b border-hairline hover:bg-white/2 last:border-0">
              <Td className="px-4">
                {run.jobName === null || run.jobName === undefined ? (
                  <span className="font-mono text-xs text-ink-muted">unknown job</span>
                ) : (
                  <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
                    {run.jobName}
                  </Link>
                )}
                <div className="font-mono text-xs text-ink-muted">
                  {targetFrom(run.requestSnapshot)}
                </div>
              </Td>
              <Td className="font-mono text-xs text-ink">
                {run.maxAttempts === null || run.maxAttempts === undefined
                  ? run.attempt
                  : attemptLabel(run.attempt, run.maxAttempts)}
              </Td>
              <Td>
                <span className="font-mono text-xs text-bad">{errorLabel(run.errorKind)}</span>
                {run.errorMessage === null ? null : (
                  <div className="text-xs text-ink-muted">{run.errorMessage}</div>
                )}
                <div className="font-mono text-xs text-ink-muted">
                  HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
                </div>
              </Td>
              <Td className="font-mono text-xs text-ink-muted">
                {formatTimestamp(run.finishedAt ?? run.scheduledFor)}
              </Td>
              <Td>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <ButtonLink href={`/runs/${run.id}`} variant="secondary" size="sm">
                    View run
                  </ButtonLink>
                  <ReplayButton runId={run.id} />
                </div>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>

      <ul className="space-y-3 md:hidden">
        {dead.items.map((run) => (
          <li key={run.id} className="rounded-lg border border-hairline bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              {run.jobName === null || run.jobName === undefined ? (
                <span className="font-mono text-xs text-ink-muted">unknown job</span>
              ) : (
                <Link href={`/jobs/${run.jobId}`} className="font-medium hover:text-accent">
                  {run.jobName}
                </Link>
              )}
              <span className="font-mono text-xs text-ink-muted">
                {formatTimestamp(run.finishedAt ?? run.scheduledFor)}
              </span>
            </div>
            <p className="mt-2 text-xs text-bad">{errorLabel(run.errorKind)}</p>
            {run.errorMessage === null ? null : (
              <p className="mt-1 font-mono text-xs text-ink-muted">{run.errorMessage}</p>
            )}
            <p className="mt-2 font-mono text-xs text-ink-muted">
              HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <ButtonLink href={`/runs/${run.id}`} variant="secondary" size="sm">
                View run
              </ButtonLink>
              <ReplayButton runId={run.id} />
            </div>
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <Pagination
          newerHref={cursor === null ? null : "/dead-letter"}
          olderHref={
            dead.nextCursor === null
              ? null
              : `/dead-letter?cursor=${encodeURIComponent(dead.nextCursor)}`
          }
          endLabel="end of queue"
        />
        <Panel>
          <p className="text-xs text-ink-muted">
            {dead.items.length} run{dead.items.length === 1 ? "" : "s"} awaiting replay · replay
            inserts a new run; nothing here is modified.
          </p>
        </Panel>
      </div>
    </section>
  );
}

/** The target the run actually sent, read from its snapshot rather than the job. */
function targetFrom(snapshot: unknown): string {
  if (typeof snapshot !== "object" || snapshot === null) return "";
  const target = (snapshot as { targetUrl?: unknown }).targetUrl;
  return typeof target === "string" ? target : "";
}