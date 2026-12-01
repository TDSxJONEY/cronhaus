import Link from "next/link";
import { createDataSource, demoNow } from "../lib/data-source.js";
import type { Stats } from "../lib/api.js";
import { LoadFailure } from "../lib/states.js";
import { formatDuration, formatRelative, formatTimestamp, runStateMeta } from "../lib/format.js";
import { RunsChart } from "../components/runs-chart";
import {
  Alert,
  Badge,
  ButtonLink,
  EmptyState,
  PageHeader,
  Panel,
  RunStateBadge,
  StatCard,
} from "../components/ui";

/**
 * Overview — the operator's first screen.
 *
 * It answers "what needs my attention" before it answers "how much traffic was
 * there". A dead-letter depth above zero is the only number on this page that
 * requires an action, so it gets the banner and the largest share of attention;
 * the rest is context.
 *
 * Everything is read in one request and rendered on the server, so the first
 * paint is the real state of the queue rather than a skeleton that fills in later.
 */

export const dynamic = "force-dynamic";

export default async function Home() {
  const api = createDataSource();
  let stats: Stats | null = null;
  let failure: unknown = null;
  try {
    const body = await api.getStats();
    stats = body.stats;
  } catch (error) {
    failure = error;
    console.error("[overview] stats request failed", error);
  }

  if (stats === null) {
    return <LoadFailure error={failure} baseUrl={api.baseUrl} />;
  }

  const successText = stats.successRate === null ? "—" : `${Math.round(stats.successRate * 100)}%`;
  const deadCount = stats.deadLetterDepth;
  const hasAttention = deadCount > 0;
  const now = demoNow() ?? new Date();

  return (
    <section className="space-y-6">
      <PageHeader
        title="Overview"
        description="Every job runs with proof, or lands in the dead-letter queue."
        actions={
          <ButtonLink href="/jobs/new" variant="primary">
            New job
          </ButtonLink>
        }
      />

      {hasAttention ? (
        <Alert tone="bad" role="status">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">
                {deadCount} run{deadCount === 1 ? "" : "s"} exhausted retries and await replay
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                Replaying inserts a new run; the dead row stays as the audit trail of what went
                wrong.
              </p>
            </div>
            <ButtonLink href="/dead-letter" variant="primary">
              Review dead letter
            </ButtonLink>
          </div>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active jobs"
          value={String(stats.activeJobs)}
          hint="enabled schedules"
        />
        <StatCard label="Runs (24h)" value={String(stats.runs24h)} hint="attempts recorded" />
        <StatCard
          label="Success rate"
          value={successText}
          hint={
            stats.terminal24h === 0
              ? "no finished runs yet"
              : `${stats.succeeded24h} of ${stats.terminal24h} succeeded`
          }
          tone={
            stats.successRate === null || stats.successRate >= 0.99
              ? "ink"
              : stats.successRate >= 0.9
                ? "warn"
                : "bad"
          }
        />
        <StatCard
          label="Dead letter"
          value={String(stats.deadLetterDepth)}
          hint={deadCount === 0 ? "nothing awaiting replay" : "awaiting replay"}
          tone={deadCount === 0 ? "ink" : "bad"}
        />
      </div>

      <RunsChart buckets={stats.buckets} now={now} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Next runs">
          {stats.nextRuns.length === 0 ? (
            <EmptyState
              title="No scheduled runs"
              description={
                <>
                  Nothing is due. Create a job and it will appear here with its fire time.
                </>
              }
              action={
                <ButtonLink href="/jobs/new" variant="primary">
                  Create job
                </ButtonLink>
              }
            />
          ) : (
            <ul className="space-y-2">
              {stats.nextRuns.map((run) => (
                <li key={run.id} className="flex items-baseline justify-between gap-3 text-sm">
                  <Link href={`/jobs/${run.id}`} className="hover:text-accent">
                    {run.name}
                  </Link>
                  <span className="font-mono text-xs text-ink-muted">
                    {formatRelative(run.nextRunAt, demoNow())}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent runs">
          {stats.recentRuns.length === 0 ? (
            <EmptyState
              title="No runs recorded yet"
              description="Once a job fires, every attempt appears here with its outcome."
            />
          ) : (
            <ul className="space-y-2">
              {stats.recentRuns.map((run) => {
                const meta = runStateMeta(run.state);
                const tone = meta.tone === "muted" ? "muted" : meta.tone;
                return (
                  <li key={run.id} className="flex items-center justify-between gap-3 text-sm">
                    <Link href={`/runs/${run.id}`} className="truncate hover:text-accent">
                      {run.jobName}
                    </Link>
                    <span className="flex items-center gap-2 font-mono text-xs text-ink-muted">
                      {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
                      <Badge tone={tone}>{meta.label}</Badge>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      <p className="text-xs text-ink-muted">Read at {formatTimestamp(now.toISOString())}.</p>
    </section>
  );
}