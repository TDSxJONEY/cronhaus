"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteJobAction, runJobNow, setJobEnabled } from "../../app/actions.js";
import { DEMO_MODE } from "../../lib/data-source.js";
import type { Job } from "../../lib/api.js";
import { formatRelative } from "../../lib/format.js";
import {
  AlertIcon,
  FilterIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  Settings2Icon,
  XIcon,
  ZapIcon,
} from "../icons";
import { useV0Toast } from "./toast";

/**
 * v0 Jobs workspace.
 *
 * The reference layout is a dense table with a search/filter toolbar and inline
 * row actions. This port keeps that structure and wires every row action to the
 * real server actions — run now, pause/resume, and delete — so the dashboard
 * mutates through the same server-side API client the rest of the product uses.
 *
 * Filtering is client-side over the jobs this page already loaded. That is a
 * deliberate scope decision: `/v1/jobs` has no text-search parameter, and
 * faking one server-side would require either a new endpoint or pretending.
 */

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`pill pill-${tone}`}>
      <i />
      {children}
    </span>
  );
}

function ConfirmDialog({ title, message, onCancel, onConfirm }: { title: string; message: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="search-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <section className="search-dialog" aria-label={title} role="dialog" aria-modal="true">
        <div className="search-dialog-input">
          <AlertIcon />
          <span style={{ flex: 1, fontSize: 11, fontWeight: 600 }}>{title}</span>
          <button type="button" onClick={onCancel}>
            ESC
          </button>
        </div>
        <p style={{ padding: "14px 8px 6px", fontSize: 10, lineHeight: 1.6, color: "var(--muted)" }}>{message}</p>
        <div className="form-actions">
          <button className="button" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="button button-primary" type="button" onClick={onConfirm}>
            Confirm
          </button>
        </div>
      </section>
    </div>
  );
}

export function JobsView({
  jobs,
  nextCursor,
  cursor,
}: {
  jobs: readonly Job[];
  nextCursor: string | null;
  cursor: string | null;
}) {
  const router = useRouter();
  const { notify } = useV0Toast();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"All" | "Live" | "Paused">("All");
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const [confirmingJob, setConfirmingJob] = useState<Job | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filter === "Live" && !job.enabled) return false;
      if (filter === "Paused" && job.enabled) return false;
      if (needle === "") return true;
      return `${job.name} ${job.targetUrl} ${job.cronExpression ?? ""}`.toLowerCase().includes(needle);
    });
  }, [jobs, query, filter]);

  async function runNow(job: Job): Promise<void> {
    setPendingJobId(job.id);
    try {
      const result = await runJobNow(job.id);
      notify(result.ok ? `Run queued for ${job.name}` : result.message);
      if (result.ok) router.refresh();
    } finally {
      setPendingJobId(null);
    }
  }

  async function toggle(job: Job): Promise<void> {
    setPendingJobId(job.id);
    try {
      const result = await setJobEnabled(job.id, !job.enabled);
      notify(result.ok ? (job.enabled ? `${job.name} paused` : `${job.name} resumed`) : result.message);
      if (result.ok) router.refresh();
    } finally {
      setPendingJobId(null);
    }
  }

  async function remove(job: Job): Promise<void> {
    setConfirmingJob(null);
    setPendingJobId(job.id);
    try {
      const result = await deleteJobAction(job.id);
      notify(result.ok ? `${job.name} deleted` : result.message);
      if (result.ok) router.refresh();
    } finally {
      setPendingJobId(null);
    }
  }

  if (jobs.length === 0) {
    return (
      <>
        <div className="page-top">
          <div>
            <div className="eyebrow">SCHEDULER / JOBS</div>
            <h1>Jobs</h1>
            <p>Nothing scheduled yet.</p>
          </div>
          <Link className="button button-primary" href="/jobs/new">
            <PlusIcon />
            New job
          </Link>
        </div>
        <div className="queue-summary">
          <AlertIcon />
          <span>
            <b>No jobs configured</b>
            <small>Create one — a keep-alive ping against the built-in test sink is a good first.</small>
          </span>
        </div>
      </>
    );
  }

  const live = jobs.filter((job) => job.enabled).length;

  return (
    <>
      <div className="page-top">
        <div>
          <div className="eyebrow">SCHEDULER / JOBS</div>
          <h1>Jobs</h1>
          <p>
            {jobs.length} configured · {live} live · {jobs.length - live} paused
          </p>
        </div>
        <Link className="button button-primary" href="/jobs/new">
          <PlusIcon />
          New job
        </Link>
      </div>

      <div className="list-toolbar">
        <label className="search-field">
          <SearchIcon />
          <input
            aria-label="Search jobs"
            placeholder="Search jobs..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd>⌘K</kbd>
        </label>
        <div className="filter-chips">
          {(["All", "Live", "Paused"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={filter === option ? "active" : ""}
              onClick={() => setFilter(option)}
            >
              {option}
              {option === "All" ? <span>{jobs.length}</span> : null}
            </button>
          ))}
        </div>
        <button className="button filter-button" type="button" disabled title="Advanced filters need a backend query parameter">
          <FilterIcon />
          Filters
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="queue-summary">
          <SearchIcon />
          <span>
            <b>No jobs match this search</b>
            <small>Clear the search box or switch back to All.</small>
          </span>
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>JOB</th>
                  <th>STATUS</th>
                  <th>SCHEDULE / NEXT RUN</th>
                  <th>TARGET</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <Link className="table-job" href={`/jobs/${job.id}`}>
                        {job.name}
                      </Link>
                      <small>
                        {job.id.slice(0, 8)} · <code>{job.method}</code>
                      </small>
                    </td>
                    <td>
                      <Pill tone={job.enabled ? "live" : "paused"}>{job.enabled ? "Live" : "Paused"}</Pill>
                    </td>
                    <td>
                      <code>{job.scheduleType === "cron" ? job.cronExpression : job.scheduleType}</code>
                      <small>
                        {job.enabled ? `Next ${formatRelative(job.nextRunAt)}` : "No upcoming run"}
                      </small>
                    </td>
                    <td>
                      <code className="target-cell">{job.targetUrl}</code>
                    </td>
                    <td>
                      <div className="table-actions">
                        <Link href={`/jobs/${job.id}/edit`} title="Edit" aria-label={`Edit ${job.name}`}>
                          <Settings2Icon />
                        </Link>
                        <button
                          title={job.enabled ? "Pause" : "Resume"}
                          aria-label={job.enabled ? `Pause ${job.name}` : `Resume ${job.name}`}
                          disabled={DEMO_MODE || pendingJobId === job.id}
                          onClick={() => toggle(job)}
                        >
                          {job.enabled ? <PauseIcon /> : <PlayIcon />}
                        </button>
                        <button
                          title="Run now"
                          aria-label={`Run ${job.name} now`}
                          disabled={DEMO_MODE || pendingJobId === job.id}
                          onClick={() => runNow(job)}
                        >
                          <ZapIcon />
                        </button>
                        <button
                          title="Delete"
                          aria-label={`Delete ${job.name}`}
                          disabled={DEMO_MODE || pendingJobId === job.id}
                          onClick={() => setConfirmingJob(job)}
                        >
                          <XIcon />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mobile-job-list" style={{ display: "none", gap: 10, listStyle: "none", padding: 0, margin: "14px 0 0" }}>
            {filtered.map((job) => (
              <li key={job.id} className="queue-summary" style={{ marginBottom: 0, alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Link href={`/jobs/${job.id}`} style={{ fontSize: 11, fontWeight: 600, color: "var(--text)" }}>
                    {job.name}
                  </Link>
                  <div className="num" style={{ marginTop: 4, fontSize: 9, color: "var(--muted)" }}>
                    {job.scheduleType === "cron" ? job.cronExpression : job.scheduleType} ·{" "}
                    {job.enabled ? `next ${formatRelative(job.nextRunAt)}` : "paused"}
                  </div>
                  <div className="num" style={{ marginTop: 4, fontSize: 9, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {job.method} {job.targetUrl}
                  </div>
                  <div className="table-actions" style={{ marginTop: 8 }}>
                    <button title={job.enabled ? "Pause" : "Resume"} aria-label={job.enabled ? `Pause ${job.name}` : `Resume ${job.name}`} disabled={DEMO_MODE || pendingJobId === job.id} onClick={() => toggle(job)}>
                      {job.enabled ? <PauseIcon /> : <PlayIcon />}
                    </button>
                    <button title="Run now" aria-label={`Run ${job.name} now`} disabled={DEMO_MODE || pendingJobId === job.id} onClick={() => runNow(job)}>
                      <ZapIcon />
                    </button>
                    <button title="Delete" aria-label={`Delete ${job.name}`} disabled={DEMO_MODE || pendingJobId === job.id} onClick={() => setConfirmingJob(job)}>
                      <XIcon />
                    </button>
                  </div>
                </div>
                <Pill tone={job.enabled ? "live" : "paused"}>{job.enabled ? "Live" : "Paused"}</Pill>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="list-toolbar" style={{ marginTop: 14, justifyContent: "space-between" }}>
        <span style={{ fontSize: 10, color: "var(--muted)" }}>
          {filtered.length} of {jobs.length} shown on this page
        </span>
        <span style={{ display: "flex", gap: 6 }}>
          <Link className="button" href={cursor === null ? "/jobs" : "/jobs"} aria-disabled={cursor === null}>
            ← Newer
          </Link>
          <Link className="button" href={nextCursor === null ? "/jobs" : `/jobs?cursor=${encodeURIComponent(nextCursor)}`} aria-disabled={nextCursor === null}>
            Older →
          </Link>
        </span>
      </div>

      {confirmingJob === null ? null : (
        <ConfirmDialog
          title={`Delete ${confirmingJob.name}?`}
          message="This deletes the job and every run it has ever made, including its dead-letter history. This cannot be undone."
          onCancel={() => setConfirmingJob(null)}
          onConfirm={() => void remove(confirmingJob)}
        />
      )}
    </>
  );
}