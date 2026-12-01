"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Job, Stats } from "../../lib/api.js";
import { formatDuration, formatTimestamp, runStateMeta } from "../../lib/format.js";
import { AlertIcon, ArrowRightIcon } from "../icons";

/**
 * v0 Overview, wired to `/v1/stats` and `/v1/jobs`.
 *
 * The analytics panel is the one place where the reference shows demo-only
 * ranges, so this port is explicit rather than pretending: the chart uses the
 * real 24h run buckets, while 1h/7d/30d and the latency series stay disabled.
 * Those require a range parameter on the stats endpoint, and a static trend
 * arrow would be a fabricated number.
 */

const RANGES = ["1h", "24h", "7d", "30d"] as const;
const METRICS = ["Run Volume & Errors", "Success Rate", "Latency p95"] as const;
const METRIC = METRICS[0];

function hourKey(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours());
}

function hourLabel(date: Date): string {
  const day = date.toLocaleDateString("en-US", { month: "short", day: "2-digit", timeZone: "UTC" });
  const hh = String(date.getUTCHours()).padStart(2, "0");
  return `${day} · ${hh}:00 UTC`;
}

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`pill pill-${tone}`}>
      <i />
      {children}
    </span>
  );
}

function Chart({ stats }: { stats: Stats }) {
  const [hover, setHover] = useState<number | null>(null);

  // 24 real hourly slots, including the empty ones. The stats endpoint returns
  // only non-empty hours, and a line chart that skips gaps visually claims
  // activity that did not happen.
  const slots = useMemo(() => {
    const end = hourKey(new Date());
    const buckets = new Map(stats.buckets.map((bucket) => [Date.parse(bucket.hour), bucket]));
    return Array.from({ length: 24 }, (_unused, index) => {
      const hour = new Date(end - (23 - index) * 3_600_000);
      const bucket = buckets.get(hour.getTime());
      const succeeded = bucket?.succeeded ?? 0;
      const dead = bucket?.dead ?? 0;
      const inFlight = bucket?.inFlight ?? 0;
      return { hour, succeeded, dead, inFlight, total: succeeded + dead + inFlight };
    });
  }, [stats.buckets]);

  const max = Math.max(1, ...slots.map((slot) => slot.total));
  const top = Math.max(10, Math.ceil(max / 10) * 10);
  const mid = top / 2;
  const active = slots[hover ?? slots.length - 1]!;
  const points = slots
    .map((slot, index) => `${(index / (slots.length - 1)) * 100},${100 - (slot.total / top) * 100}`)
    .join(" ");

  return (
    <div className="chart-area" onMouseLeave={() => setHover(null)}>
      <div className="chart-y">
        <span>{top}</span>
        <span>{mid}</span>
        <span>0</span>
      </div>
      <div
        className="chart-plot"
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(0, Math.min(slots.length - 1, Math.round(((event.clientX - rect.left) / rect.width) * (slots.length - 1)))),
          );
        }}
      >
        <div className="chart-grid">
          <i />
          <i />
          <i />
          <i />
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Run volume over the last 24 hours" role="img">
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity=".15" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,100 ${points} 100,100`} fill="url(#area)" />
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth=".7" vectorEffect="non-scaling-stroke" />
        </svg>
        {hover !== null ? (
          <>
            <div className="crosshair" style={{ left: `${(hover / (slots.length - 1)) * 100}%` }} />
            <div
              className="chart-tooltip"
              style={{ left: `${Math.max(13, Math.min(85, (hover / (slots.length - 1)) * 100))}%` }}
            >
              <b>{hourLabel(active.hour)}</b>
              <span>
                {active.total} total runs · {active.succeeded} succeeded
              </span>
              <small>
                {active.dead} dead · {active.inFlight} in flight
              </small>
            </div>
          </>
        ) : null}
      </div>
      <div className="chart-x">
        <span>24h ago</span>
        <span>18h</span>
        <span>12h</span>
        <span>6h</span>
        <span>now</span>
      </div>
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: string | undefined }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <b className={tone ?? ""}>{value}</b>
      <small>{note}</small>
    </div>
  );
}

export function OverviewView({ stats, jobs }: { stats: Stats; jobs: readonly Job[] }) {
  const dead = stats.deadLetterDepth;
  const successRate = stats.successRate === null ? "—" : `${Math.round(stats.successRate * 100)}%`;
  const now = new Date();
  const jobById = new Map(jobs.map((job) => [job.id, job]));
  const today = `${now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "2-digit", timeZone: "UTC" })} ${now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" })} UTC`;

  return (
    <>
      <div className="page-top">
        <div>
          <div className="eyebrow">WORKSPACE / COMMAND CENTER</div>
          <h1>Overview</h1>
          <p>Execution health across your scheduled jobs.</p>
        </div>
        <div className="today-label">
          {today}
          <span>{now.toISOString().slice(11, 16)} UTC</span>
        </div>
      </div>

      {dead > 0 ? (
        <div className="inline-alert" role="status">
          <AlertIcon />
          <span>
            <b>{dead} runs exhausted retries</b>
            <small>Review failed executions and replay them as new runs.</small>
          </span>
          <Link href="/dead-letter">
            Review dead letter <ArrowRightIcon />
          </Link>
        </div>
      ) : null}

      <section className="stats-strip">
        <Stat label="Active jobs" value={String(stats.activeJobs)} note="enabled schedules" />
        <Stat label="Runs · 24h" value={String(stats.runs24h)} note="attempts recorded" />
        <Stat
          label="Success rate"
          value={successRate}
          note={stats.terminal24h === 0 ? "no finished runs yet" : `${stats.succeeded24h} of ${stats.terminal24h} succeeded`}
          tone={stats.successRate !== null && stats.successRate < 0.9 ? "danger" : undefined}
        />
        <Stat label="Dead letter" value={String(dead)} note="awaiting replay" tone={dead > 0 ? "danger" : undefined} />
      </section>

      <section className="analytics-panel">
        <div className="analytics-head">
          <div>
            <div className="eyebrow">ANALYTICS</div>
            <h2>Execution performance</h2>
          </div>
          <div className="segmented" role="group" aria-label="Time range">
            {RANGES.map((range) => (
              <button
                key={range}
                type="button"
                className={range === "24h" ? "selected" : ""}
                aria-pressed={range === "24h"}
                disabled={range !== "24h"}
                title={range === "24h" ? undefined : "Range aggregation is not yet exposed by /v1/stats"}
              >
                {range}
              </button>
            ))}
          </div>
        </div>

        <div className="metric-tabs" role="group" aria-label="Metric">
          {METRICS.map((metric) => (
            <button
              key={metric}
              type="button"
              className={metric === METRIC ? "active" : ""}
              aria-pressed={metric === METRIC}
              disabled={metric !== METRIC}
              title={metric === METRIC ? undefined : "Metric series is not yet exposed by /v1/stats"}
            >
              {metric}
            </button>
          ))}
        </div>

        <div className="chart-summary">
          <b>{stats.runs24h}</b>
          <small>runs in the last 24 hours · previous-period comparison needs a stats range parameter</small>
          <span className="chart-legend">
            <i />
            total runs
          </span>
        </div>
        <Chart stats={stats} />
      </section>

      <div className="overview-lists">
        <section className="compact-section">
          <div className="list-heading">
            <div>
              <div className="eyebrow">NEXT RUNS</div>
              <h3>Coming up</h3>
            </div>
            <Link className="link-button" href="/jobs">
              All jobs <ArrowRightIcon />
            </Link>
          </div>
          {stats.nextRuns.map((run) => {
            const job = jobById.get(run.id);
            const when = new Date(run.nextRunAt);
            return (
              <div className="next-run" key={run.id}>
                <span className="next-time">
                  {when.toISOString().slice(11, 16)}
                  <small>UTC</small>
                </span>
                <span>
                  <Link href={`/jobs/${run.id}`}>
                    <b>{run.name}</b>
                  </Link>
                  <small>
                    <code>{job?.cronExpression ?? "scheduled"}</code>
                    {job?.scheduleType === "cron" ? ` · ${job.timezone}` : ""}
                  </small>
                </span>
                {job ? <Pill tone={job.enabled ? "live" : "paused"}>{job.enabled ? "Live" : "Paused"}</Pill> : null}
              </div>
            );
          })}
        </section>

        <section className="compact-section">
          <div className="list-heading">
            <div>
              <div className="eyebrow">RECENT RUNS</div>
              <h3>Latest activity</h3>
            </div>
            <Link className="link-button" href="/runs">
              View all <ArrowRightIcon />
            </Link>
          </div>
          <div className="recent-runs">
            {stats.recentRuns.map((run) => {
              const meta = runStateMeta(run.state);
              const tone = run.state === "dead" ? "dead" : run.state === "running" || run.state === "pending" ? "running" : "succeeded";
              return (
                <Link className="recent-run" key={run.id} href={`/runs/${run.id}`}>
                  <span className="recent-name">
                    <b>{run.jobName}</b>
                    <small>
                      {run.finishedAt === null ? "in progress" : formatTimestamp(run.finishedAt)} ·{" "}
                      {formatDuration(run.durationMs)}
                    </small>
                  </span>
                  <Pill tone={tone}>{meta.label}</Pill>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}