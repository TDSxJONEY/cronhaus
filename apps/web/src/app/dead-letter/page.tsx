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
  Pagination,
  Panel,
  Table,
  Td,
  Th,
} from "../../components/ui";
import { ArrowRightIcon, ReplayIcon } from "../../components/icons";

/**
 * Dead-letter queue — the failure recovery workspace.
 *
 * Every row here is a run that failed through its whole attempt budget, and every
 * row has a Replay button that inserts a new run rather than mutating the dead
 * one. The dead row is never touched, so the queue stays an audit trail of what
 * actually went wrong.
 *
 * The page is organised around the three questions an operator asks: what failed,
 * why did it fail, and what does replaying do? Job names travel with each run
 * rather than being joined from a partial job page, so a long queue does not
 * start calling its own jobs "deleted".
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
          eyebrow="Recovery"
          title="Nothing is waiting to be replayed"
          description="Runs that exhausted their attempts land here. Replaying one inserts a new run — the original is never modified."
        />
        <EmptyState
          title="The dead-letter queue is empty"
          description={
            <>
              Point a job at <code className="font-mono text-ink">/api/test-sink?status=503</code> to
              watch a run retry, exhaust its attempts, and land here.
            </>
          }
          action={
            <ButtonLink href="/jobs/new" variant="primary" size="sm">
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
        eyebrow="Recovery"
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
            <tr key={run.id} className="border-b border-hairline transition-colors last:border-0 hover:bg-white/[0.025]">
              <Td className="px-4">
                <div className="flex flex-col">
                  {run.jobName === null || run.jobName === undefined ? (
                    <span className="text-sm text-ink">unknown job</span>
                  ) : (
                    <Link href={`/jobs/${run.jobId}`} className="truncate text-sm text-ink hover:text-accent">
                      {run.jobName}
                    </Link>
                  )}
                  <span className="num text-xs text-ink-faint">{targetFrom(run.requestSnapshot)}</span>
                </div>
              </Td>
              <Td className="num text-xs text-ink">
                {run.maxAttempts === null || run.maxAttempts === undefined
                  ? run.attempt
                  : attemptLabel(run.attempt, run.maxAttempts)}
              </Td>
              <Td>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-bad">{errorLabel(run.errorKind)}</span>
                  {run.errorMessage === null ? null : (
                    <div className="text-xs text-ink-muted">{run.errorMessage}</div>
                  )}
                  <div className="num text-xs text-ink-faint">
                    HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
                  </div>
                </div>
              </Td>
              <Td className="num text-xs text-ink-muted">{formatTimestamp(run.finishedAt ?? run.scheduledFor)}</Td>
              <Td>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <ButtonLink
                    href={`/runs/${run.id}`}
                    variant="secondary"
                    size="sm"
                    icon={<ArrowRightIcon className="h-3.5 w-3.5" />}
                  >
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
          <li key={run.id} className="rounded-lg border border-hairline bg-surface p-4 shadow-panel">
            <div className="flex items-start justify-between gap-3">
              {run.jobName === null || run.jobName === undefined ? (
                <span className="text-sm text-ink">unknown job</span>
              ) : (
                <Link href={`/jobs/${run.jobId}`} className="min-w-0 text-sm text-ink hover:text-accent">
                  <span className="block truncate">{run.jobName}</span>
                  <span className="num mt-0.5 block text-xs text-ink-faint">
                    {targetFrom(run.requestSnapshot)}
                  </span>
                </Link>
              )}
              <span className="num text-xs text-ink-faint">
                {formatTimestamp(run.finishedAt ?? run.scheduledFor)}
              </span>
            </div>
            <p className="mt-2 text-xs font-medium text-bad">{errorLabel(run.errorKind)}</p>
            {run.errorMessage === null ? null : (
              <p className="mt-1 font-mono text-xs text-ink-muted">{run.errorMessage}</p>
            )}
            <p className="num mt-2 text-xs text-ink-faint">
              HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <ButtonLink
                href={`/runs/${run.id}`}
                variant="secondary"
                size="sm"
                icon={<ArrowRightIcon className="h-3.5 w-3.5" />}
              >
                View run
              </ButtonLink>
              <ReplayButton runId={run.id} />
            </div>
          </li>
        ))}
      </ul>

      <div className="space-y-4">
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
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-xs text-ink-faint">
              {dead.items.length} run{dead.items.length === 1 ? "" : "s"} awaiting replay · replay
              inserts a new run; nothing here is modified.
            </p>
            <ButtonLink href="/runs?state=dead" variant="secondary" size="sm" icon={<ReplayIcon className="h-3.5 w-3.5" />}>
              Open in run log
            </ButtonLink>
          </div>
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