"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { runJobNow, setJobEnabled } from "../../app/actions.js";
import { DEMO_MODE } from "../../lib/data-source.js";
import type { Job, Run } from "../../lib/api.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
  runStateMeta,
} from "../../lib/format.js";
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DatabaseIcon,
  PauseIcon,
  PlayIcon,
  Settings2Icon,
} from "../icons";
import { useV0Toast } from "./toast";

/**
 * v0 Job Detail.
 *
 * Configuration and evidence are split into tabs the way the reference does, but
 * every field shown is a real Cronhaus field. Where the v0 model has concepts
 * Cronhaus does not track (owner, environment, region, pages-on-call destination),
 * they are omitted instead of invented.
 */

const TABS = ["Overview", "Runs", "Settings"] as const;

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`pill pill-${tone}`}>
      <i />
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="detail-section">
      <div className="detail-section-title">
        <span>{title}</span>
      </div>
      {children}
    </section>
  );
}

function CronGrid({ expression }: { expression: string | null }) {
  const parts = (expression ?? "").trim().split(/\\s+/).filter(Boolean);
  const labels = ["Minute", "Hour", "Day", "Month", "Weekday"];
  if (parts.length < 5) {
    return (
      <div className="cron-grid">
        <div>
          <span>Expression</span>
          <code>{expression ?? "—"}</code>
        </div>
      </div>
    );
  }
  return (
    <div className="cron-grid">
      {labels.map((label, index) => (
        <div key={label}>
          <span>{label}</span>
          <code>{parts[index]}</code>
        </div>
      ))}
    </div>
  );
}

export function JobDetailActions({ job }: { job: Job }) {
  const router = useRouter();
  const { notify } = useV0Toast();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function runNow(): Promise<void> {
    setPending(true);
    setFailure(null);
    try {
      const result = await runJobNow(job.id);
      if (result.ok) {
        notify("A run has been queued");
        router.refresh();
        return;
      }
      setFailure(result.message);
    } finally {
      setPending(false);
    }
  }

  async function toggle(): Promise<void> {
    setPending(true);
    setFailure(null);
    try {
      const result = await setJobEnabled(job.id, !job.enabled);
      if (result.ok) {
        notify(job.enabled ? "Job paused" : "Job resumed");
        router.refresh();
        return;
      }
      setFailure(result.message);
    } finally {
      setPending(false);
    }
  }

  // A static bundle has no server to run these writes against, so the buttons
  // are not merely disabled — they are not built.
  if (DEMO_MODE) return null;

  return (
    <div className="detail-actions">
      <button className="button button-primary" type="button" disabled={pending} onClick={runNow}>
        <PlayIcon />
        Run Now
      </button>
      <button className="button" type="button" disabled={pending} onClick={toggle}>
        {job.enabled ? <PauseIcon /> : <PlayIcon />}
        {job.enabled ? "Pause" : "Resume"}
      </button>
      <button className="button button-quiet edit-job" type="button" disabled title="Job editing arrives in the next stage">
        <Settings2Icon />
        Edit settings
      </button>
      {failure === null ? null : <span className="text-bad">{failure}</span>}
    </div>
  );
}

export function JobDetailView({
  job,
  runs,
  nextRuns,
  index,
  total,
  prevHref,
  nextHref,
}: {
  job: Job;
  runs: readonly Run[];
  nextRuns: readonly Date[];
  index: number;
  total: number;
  prevHref: string | null;
  nextHref: string | null;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [copied, setCopied] = useState(false);
  const latest = runs[0];
  const jobRuns = runs.filter((run) => run.jobId === job.id);

  const scheduleLabel =
    job.scheduleType === "cron"
      ? `${job.cronExpression ?? "cron"} · ${job.timezone}`
      : job.scheduleType === "once"
        ? `one-off · ${job.runAt === null ? "—" : formatTimestamp(job.runAt)}`
        : "inbound webhook";

  return (
    <div className="detail-card">
      <div className="detail-head">
        <div className="detail-identity">
          <div className="job-id">
            {job.id}
            <button
              type="button"
              title="Copy job ID"
              onClick={() => {
                void navigator.clipboard?.writeText(job.id);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
              }}
            >
              {copied ? <CopyIcon /> : <CopyIcon />}
            </button>
          </div>
          <div className="detail-title">
            <h1>{job.name}</h1>
            <Pill tone={job.enabled ? "live" : "paused"}>{job.enabled ? "Live" : "Paused"}</Pill>
          </div>
          <div className="detail-meta">
            <code>{job.scheduleType}</code>
            <span>•</span>
            <span>{scheduleLabel}</span>
            <span>•</span>
            <span>
              <DatabaseIcon />
              {job.method}
            </span>
          </div>
        </div>
        <div className="detail-controls">
          <div className="stepper">
            {prevHref === null ? (
              <button type="button" aria-label="Previous job" disabled>
                <ChevronLeftIcon />
              </button>
            ) : (
              <Link href={prevHref} aria-label="Previous job">
                <ChevronLeftIcon />
              </Link>
            )}
            <span>
              {index + 1} of {total}
            </span>
            {nextHref === null ? (
              <button type="button" aria-label="Next job" disabled>
                <ChevronRightIcon />
              </button>
            ) : (
              <Link href={nextHref} aria-label="Next job">
                <ChevronRightIcon />
              </Link>
            )}
          </div>
          <Link className="icon-button close-detail" href="/jobs" aria-label="Back to jobs">
            ×
          </Link>
        </div>
        <div className="detail-actions-slot">
          <JobDetailActions job={job} />
        </div>
      </div>

      <nav className="detail-tabs" aria-label="Job detail sections">
        {TABS.map((item) => (
          <button
            key={item}
            type="button"
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
          >
            {item}
            {item === "Runs" ? <span>{jobRuns.length}</span> : null}
          </button>
        ))}
      </nav>

      {tab === "Overview" ? (
        <div className="detail-content">
          {latest?.state === "dead" ? (
            <div className="failure-alert" role="status">
              <AlertIcon />
              <div>
                <b>Latest attempt failed</b>
                <span>
                  {latest.httpStatus ?? "no HTTP status"} · {errorLabel(latest.errorKind)} ·{" "}
                  {latest.errorMessage ?? "no recorded detail"}
                </span>
              </div>
              <Link className="button" href={`/runs/${latest.id}`}>
                View run
              </Link>
            </div>
          ) : null}

          <Section title="Schedule">
            <CronGrid expression={job.cronExpression} />
          </Section>

          <Section title="Details">
            <dl className="detail-spec">
              <dt>Type</dt>
              <dd>{job.scheduleType}</dd>
              <dt>Next Run</dt>
              <dd>
                {job.enabled ? formatRelative(job.nextRunAt) : "Paused"}
              </dd>
              <dt>Timeout</dt>
              <dd>{formatDuration(job.timeoutMs)}</dd>
              <dt>Retries</dt>
              <dd>up to {job.maxAttempts}</dd>
              <dt>Backoff</dt>
              <dd>
                {job.backoff.baseMs / 1000}s ×{job.backoff.factor}, cap {job.backoff.maxMs / 60000}m
              </dd>
              <dt>Concurrency</dt>
              <dd>{job.concurrencyLimit} at a time</dd>
              <dt>Rate limit</dt>
              <dd>
                {job.rateLimitPerSecond === null ? "unpaced" : `${job.rateLimitPerSecond} req/s`}
              </dd>
              <dt>Alerts</dt>
              <dd>{job.alertWebhookUrl ?? "Not configured"}</dd>
              <dt>Target</dt>
              <dd className="spec-target">
                <DatabaseIcon />
                {job.method} {job.targetUrl}
              </dd>
            </dl>
          </Section>

          <Section title="Next 5 Runs">
            {job.enabled && nextRuns.length > 0 ? (
              <div className="upcoming-list">
                {nextRuns.map((when) => (
                  <div key={when.toISOString()}>
                    <span>{formatTimestamp(when.toISOString())}</span>
                    <small>{formatRelative(when.toISOString())}</small>
                  </div>
                ))}
              </div>
            ) : (
              <div className="upcoming-list">
                <div>
                  <span>No upcoming runs</span>
                  <small>This job is paused or has no schedule.</small>
                </div>
              </div>
            )}
          </Section>
        </div>
      ) : null}

      {tab === "Runs" ? (
        <div className="detail-content">
          {jobRuns.length === 0 ? (
            <div className="upcoming-list">
              <div>
                <span>No runs recorded yet.</span>
                <small>The next fire will appear here with its full attempt trail.</small>
              </div>
            </div>
          ) : (
            <div className="recent-runs">
              {jobRuns.map((run) => {
                const meta = runStateMeta(run.state);
                const tone = run.state === "dead" ? "dead" : run.state === "running" || run.state === "pending" ? "running" : "succeeded";
                return (
                  <Link className="recent-run" key={run.id} href={`/runs/${run.id}`}>
                    <span className="recent-name">
                      <b>{attemptLabel(run.attempt, run.maxAttempts ?? job.maxAttempts)}</b>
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
          )}
        </div>
      ) : null}

      {tab === "Settings" ? (
        <div className="detail-content">
          <Section title="Read-only settings">
            <dl className="detail-spec">
              <dt>Method</dt>
              <dd>{job.method}</dd>
              <dt>Target URL</dt>
              <dd className="spec-target">{job.targetUrl}</dd>
              <dt>Version</dt>
              <dd>v{job.version}</dd>
              <dt>Created</dt>
              <dd>{formatTimestamp(job.createdAt)}</dd>
              <dt>Updated</dt>
              <dd>{formatTimestamp(job.updatedAt)}</dd>
            </dl>
            <p className="upcoming-list">
              <span>
                Headers, request body, and full reliability editing are not exposed by the dashboard
                yet; the API supports them via <code>{`PATCH /v1/jobs/${job.id}`}</code>.
              </span>
            </p>
          </Section>
        </div>
      ) : null}
    </div>
  );
}