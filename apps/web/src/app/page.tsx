import Link from "next/link";
import { createDataSource, demoNow } from  "../lib/data-source.js";
import type { Stats } from "../lib/api.js";
import { formatDuration, formatRelative, formatTimestamp, runStateMeta } from "../lib/format.js";

/**
 * Overview â€” the operator's first screen.
 *
 * Everything here is read in one request and rendered on the server, so the first
 * paint is the real state of the queue rather than a skeleton that fills in later.
 */

/** A static export has no API to revalidate against, so it renders as-is. */

const TONE_CLASS: Record<string, string> = {
  ok: "text-ok border-ok/30",
  warn: "text-warn border-warn/30",
  bad: "text-bad border-bad/30",
  muted: "text-ink-muted border-hairline-strong",
};

function StatCard({
  label,
  value,
  hint,
  tone = "ink",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "ink" | "ok" | "warn" | "bad";
}) {
  return (
    <div className="rounded-lg border border-hairline bg-panel p-4">
      <div className="text-xs uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={`mt-2 font-mono text-2xl ${tone === "ink" ? "text-ink" : TONE_CLASS[tone]}`}>
        {value}
      </div>
      <div className="mt-1 text-xs text-ink-muted">{hint}</div>
    </div>
  );
}

/** "10:00 UTC" â€” an hour bucket is a clock time, not a timestamp. */
function hourLabel(hour: string): string {
  const date = new Date(hour);
  const hh = String(date.getUTCHours()).padStart(2, "0");
  return `${hh}:00 UTC`;
}

/**
 * Runs per hour over the last day, as stacked bars.
 *
 * Drawn as plain SVG rather than a charting library: three series, one axis, and
 * no dependency worth its weight. The axis is labelled at both ends so the bars
 * can be read without a hover.
 */
function RunsChart({ buckets }: { buckets: Stats["buckets"] }) {
  const width = 680;
  const height = 160;
  const barWidth = Math.max(2, Math.floor((width - 40) / Math.max(buckets.length, 1)) - 2);
  const max = Math.max(1, ...buckets.map((b) => b.succeeded + b.dead + b.inFlight));

  return (
    <div className="rounded-lg border border-hairline bg-panel p-4">
      <div className="flex items-baseline justify-between">
        <div className="text-xs uppercase tracking-wide text-ink-muted">Runs per hour Â· 24h</div>
        <div className="flex gap-3 text-xs text-ink-muted">
          <span className="text-ok">â–  succeeded</span>
          <span className="text-bad">â–  dead</span>
          <span className="text-warn">â–  in flight</span>
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 w-full" role="img"
        aria-label="Runs per hour over the last 24 hours">
        {buckets.map((bucket, index) => {
          const total = bucket.succeeded + bucket.dead + bucket.inFlight;
          const x = 20 + index * (barWidth + 2);
          const scale = (height - 30) / max;
          let y = height - 20;
          const segments = [
            { value: bucket.succeeded, fill: "var(--color-ok)" },
            { value: bucket.dead, fill: "var(--color-bad)" },
            { value: bucket.inFlight, fill: "var(--color-warn)" },
          ];
          return (
            <g key={bucket.hour}>
              {segments.map((segment) => {
                if (segment.value === 0) return null;
                const segmentHeight = segment.value * scale;
                y -= segmentHeight;
                return (
                  <rect
                    key={segment.fill}
                    x={x}
                    y={y}
                    width={barWidth}
                    height={segmentHeight}
                    fill={segment.fill}
                    rx={1}
                  />
                );
              })}
              <title>{`${hourLabel(bucket.hour)} â€” ${total} run${total === 1 ? "" : "s"}`}</title>
            </g>
          );
        })}
      </svg>
      {buckets.length === 0 ? (
        <p className="mt-3 text-sm text-ink-muted">No runs recorded in the last 24 hours.</p>
      ) : null}
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function Home() {
  const api = createDataSource();
  let stats: Stats | null = null;
  try {
    const body = await api.getStats();
    stats = body.stats;
  } catch (error) {
    console.error("[overview] stats request failed", error);
  }

  if (stats === null) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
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

  const successText =
    stats.successRate === null ? "â€”" : `${Math.round(stats.successRate * 100)}%`;

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Every job runs with proof, or lands in the dead-letter queue.
        </p>
      </div>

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
          hint="awaiting replay"
          tone={stats.deadLetterDepth === 0 ? "ink" : "bad"}
        />
      </div>

      <RunsChart buckets={stats.buckets} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-hairline bg-panel p-4">
          <div className="text-xs uppercase tracking-wide text-ink-muted">Next runs</div>
          {stats.nextRuns.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">
              No scheduled runs. <Link href="/jobs/new" className="text-accent hover:underline">Create a job</Link>.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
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
        </div>

        <div className="rounded-lg border border-hairline bg-panel p-4">
          <div className="text-xs uppercase tracking-wide text-ink-muted">Recent runs</div>
          {stats.recentRuns.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">No runs recorded yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {stats.recentRuns.map((run) => {
                const meta = runStateMeta(run.state);
                return (
                  <li key={run.id} className="flex items-center justify-between gap-3 text-sm">
                    <Link href={`/jobs/${run.jobId}`} className="truncate hover:text-accent">
                      {run.jobName}
                    </Link>
                    <span className="flex items-center gap-2 font-mono text-xs text-ink-muted">
                      {run.httpStatus ?? "â€”"} Â· {formatDuration(run.durationMs)}
                      <span className={`rounded-full border px-2 py-0.5 ${TONE_CLASS[meta.tone]}`}>
                        {meta.label}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <p className="text-xs text-ink-muted">
        Read at {formatTimestamp(new Date().toISOString())}.
      </p>
    </section>
  );
}
