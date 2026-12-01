"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Job, Run } from "../../lib/api.js";
import { attemptLabel, errorLabel, formatDuration, formatTimestamp } from "../../lib/format.js";
import { ArrowDownIcon, SearchIcon } from "../icons";
import { RunInspector } from "./run-inspector";

/**
 * v0 Runs log.
 *
 * The reference layout is a table with a filter toolbar and a slide-over
 * inspector. The inspector is opened by URL (`?run=<id>`) rather than component
 * state alone, so an inspected run is linkable and survives a reload — the same
 * property the reference's client-only state did not have.
 */

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`pill pill-${tone}`}>
      <i />
      {children}
    </span>
  );
}

const STATES = ["All", "Running", "Succeeded", "Dead"] as const;

function toneFor(state: Run["state"]): string {
  if (state === "dead") return "dead";
  if (state === "succeeded") return "succeeded";
  return "running";
}

export function RunsView({
  runs,
  jobs,
  selectedRunId,
  nextCursor,
  cursor,
}: {
  runs: readonly Run[];
  jobs: readonly Job[];
  selectedRunId: string | null;
  nextCursor: string | null;
  cursor: string | null;
}) {
  const [filter, setFilter] = useState<(typeof STATES)[number]>("All");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(selectedRunId);

  const jobNames = useMemo(() => new Map(jobs.map((job) => [job.id, job.name])), [jobs]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return runs.filter((run) => {
      if (filter === "Succeeded" && run.state !== "succeeded") return false;
      if (filter === "Dead" && run.state !== "dead") return false;
      if (filter === "Running" && run.state !== "running" && run.state !== "pending") return false;
      if (needle === "") return true;
      const name = run.jobName ?? jobNames.get(run.jobId) ?? "";
      return `${name} ${run.id} ${run.errorKind ?? ""} ${run.errorMessage ?? ""}`.toLowerCase().includes(needle);
    });
  }, [runs, filter, query, jobNames]);

  const selected = selectedId === null ? null : runs.find((run) => run.id === selectedId) ?? null;

  function closeInspector(): void {
    setSelectedId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("run");
    window.history.replaceState(null, "", url.toString());
  }

  function openInspector(id: string): void {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("run", id);
    window.history.replaceState(null, "", url.toString());
  }

  return (
    <>
      <div className="page-top">
        <div>
          <div className="eyebrow">EXECUTIONS</div>
          <h1>Run history</h1>
          <p>Every attempt, newest first. Select a run to inspect its trace.</p>
        </div>
        <button className="button" type="button" disabled title="Sorting is fixed newest-first by the API">
          <ArrowDownIcon />
          Newest first
        </button>
      </div>

      <div className="list-toolbar">
        <label className="search-field">
          <SearchIcon />
          <input
            aria-label="Search runs"
            placeholder="Search runs, job name..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="filter-chips">
          {STATES.map((state) => (
            <button key={state} type="button" className={filter === state ? "active" : ""} onClick={() => setFilter(state)}>
              {state}
            </button>
          ))}
        </div>
        <button className="button filter-button" type="button" disabled title="Advanced filters need a backend query parameter">
          Filters
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="queue-summary">
          <SearchIcon />
          <span>
            <b>No runs match this view</b>
            <small>Clear the search or switch back to All to see every recorded attempt.</small>
          </span>
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table run-table">
            <thead>
              <tr>
                <th>JOB / RUN ID</th>
                <th>STATUS</th>
                <th>ATTEMPT</th>
                <th>HTTP</th>
                <th>DURATION</th>
                <th>STARTED</th>
                <th>TARGET</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((run) => {
                const name = run.jobName ?? jobNames.get(run.jobId) ?? "unknown job";
                return (
                  <tr key={run.id}>
                    <td>
                      <button className="table-job" type="button" onClick={() => openInspector(run.id)}>
                        {name}
                      </button>
                      <small>
                        <code>{run.id}</code>
                      </small>
                    </td>
                    <td>
                      <Pill tone={toneFor(run.state)}>{run.state}</Pill>
                    </td>
                    <td>
                      <code>{attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)}</code>
                    </td>
                    <td>
                      <code className={run.state === "dead" ? "error-code" : "success-code"}>{run.httpStatus ?? "—"}</code>
                    </td>
                    <td>{formatDuration(run.durationMs)}</td>
                    <td>{run.finishedAt === null ? "in progress" : formatTimestamp(run.finishedAt)}</td>
                    <td>
                      <code className="target-cell">
                        {typeof run.requestSnapshot === "object" && run.requestSnapshot !== null && "targetUrl" in run.requestSnapshot && typeof (run.requestSnapshot as { targetUrl?: unknown }).targetUrl === "string"
                          ? (run.requestSnapshot as { targetUrl: string }).targetUrl
                          : "—"}
                      </code>
                    </td>
                    <td>
                      {run.state === "dead" ? (
                        <button className="small-action" type="button" onClick={() => openInspector(run.id)}>
                          Inspect
                        </button>
                      ) : (
                        <Link className="small-action" href={`/runs/${run.id}`}>
                          Detail
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Mobile: the run log as cards, because the six-column table is
              unreadable at 360px. Each card opens the same inspector. */}
          <ul className="mobile-runs-list" style={{ display: "none", gap: 10, listStyle: "none", padding: 0, margin: "14px 0 0" }}>
            {filtered.map((run) => {
              const name = run.jobName ?? jobNames.get(run.jobId) ?? "unknown job";
              return (
                <li key={run.id} className="queue-summary" style={{ marginBottom: 0, alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <button type="button" style={{ border: 0, background: "none", padding: 0, color: "var(--text)", fontSize: 11, fontWeight: 600, textAlign: "left" }} onClick={() => openInspector(run.id)}>
                      {name}
                    </button>
                    <div className="num" style={{ marginTop: 4, fontSize: 9, color: "var(--muted)" }}>
                      {attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)} · HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}
                    </div>
                    <div className="num" style={{ marginTop: 4, fontSize: 9, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {typeof run.requestSnapshot === "object" && run.requestSnapshot !== null && "targetUrl" in run.requestSnapshot && typeof (run.requestSnapshot as { targetUrl?: unknown }).targetUrl === "string" ? (run.requestSnapshot as { targetUrl: string }).targetUrl : "—"}
                    </div>
                  </div>
                  <Pill tone={toneFor(run.state)}>{run.state}</Pill>
                </li>
              );
            })}
          </ul>
        </div>
        </>
      )}

      <div className="list-toolbar" style={{ marginTop: 14, justifyContent: "space-between" }}>
        <span style={{ fontSize: 10, color: "var(--muted)" }}>
          {filtered.length} of {runs.length} shown on this page
        </span>
        <span style={{ display: "flex", gap: 6 }}>
          <Link className="button" href={cursor === null ? "/runs" : "/runs"} aria-disabled={cursor === null}>
            ← Newer
          </Link>
          <Link className="button" href={nextCursor === null ? "/runs" : `/runs?cursor=${encodeURIComponent(nextCursor)}`} aria-disabled={nextCursor === null}>
            Older →
          </Link>
        </span>
      </div>

      {selected === null ? null : (
        <RunInspector
          run={selected}
          jobName={selected.jobName ?? jobNames.get(selected.jobId) ?? null}
          onClose={closeInspector}
          onReplay={closeInspector}
        />
      )}
    </>
  );
}