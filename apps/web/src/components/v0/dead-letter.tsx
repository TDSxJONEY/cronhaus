"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { replayDeadRun } from "../../app/actions.js";
import { DEMO_MODE } from "../../lib/data-source.js";
import type { Job, Run } from "../../lib/api.js";
import { attemptLabel, errorLabel, formatDuration, formatTimestamp } from "../../lib/format.js";
import { PlayIcon, ShieldAlertIcon } from "../icons";
import { useV0Toast } from "./toast";

/**
 * v0 Dead Letter recovery workspace.
 *
 * The reference has replay-selected and replay-all controls. This port keeps the
 * per-row replay — which is a real endpoint — and deliberately omits bulk replay:
 * there is no batch replay endpoint, and firing N sequential requests from one
 * button would look like a batch feature while behaving very differently under
 * failure. One row, one replay, one clear result.
 */

export function DeadLetterView({
  runs,
  jobs,
  nextCursor,
  cursor,
}: {
  runs: readonly Run[];
  jobs: readonly Job[];
  nextCursor: string | null;
  cursor: string | null;
}) {
  const { notify } = useV0Toast();
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);

  const jobNames = useMemo(() => new Map(jobs.map((job) => [job.id, job.name])), [jobs]);

  async function replay(run: Run): Promise<void> {
    setPendingRunId(run.id);
    try {
      const result = await replayDeadRun(run.id);
      notify(result.ok ? `Replayed ${result.message.toLowerCase()}` : result.message);
    } finally {
      setPendingRunId(null);
    }
  }

  return (
    <>
      <div className="page-top">
        <div>
          <div className="eyebrow">EXECUTIONS / RETRY EXHAUSTED</div>
          <h1>Dead-letter queue</h1>
          <p>Replaying creates a fresh run and preserves this audit trail.</p>
        </div>
      </div>

      <div className="queue-summary">
        <ShieldAlertIcon />
        <span>
          <b>{runs.length} runs need attention</b>
          <small>These runs exhausted their configured retry attempts and will not run again automatically.</small>
        </span>
      </div>

      {runs.length === 0 ? (
        <div className="queue-summary" style={{ background: "var(--surface-2)" }}>
          <span>
            <b>Nothing is waiting to be replayed</b>
            <small>When a job exhausts its attempts it will appear here with its full failure record.</small>
          </span>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table queue-table">
            <thead>
              <tr>
                <th>JOB / RUN ID</th>
                <th>FAILURE REASON</th>
                <th>ATTEMPTS</th>
                <th>LAST FAILED</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const name = run.jobName ?? jobNames.get(run.jobId) ?? "unknown job";
                return (
                  <tr key={run.id}>
                    <td>
                      <Link className="table-job" href={`/runs/${run.id}`}>
                        {name}
                      </Link>
                      <small>
                        <code>{run.id}</code>
                      </small>
                    </td>
                    <td>
                      <span className="reason-text">{errorLabel(run.errorKind)}</span>
                      <small>{run.errorMessage ?? "No recorded detail."}</small>
                    </td>
                    <td>
                      <code>{attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)}</code>
                      <small>HTTP {run.httpStatus ?? "—"} · {formatDuration(run.durationMs)}</small>
                    </td>
                    <td>
                      {formatTimestamp(run.finishedAt ?? run.scheduledFor)}
                    </td>
                    <td>
                      <button
                        className="small-action"
                        type="button"
                        disabled={DEMO_MODE || pendingRunId === run.id}
                        onClick={() => replay(run)}
                      >
                        <PlayIcon style={{ width: 10, height: 10, marginRight: 4 }} />
                        Replay
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="list-toolbar" style={{ marginTop: 14, justifyContent: "space-between" }}>
        <span style={{ fontSize: 10, color: "var(--muted)" }}>
          {runs.length} run{runs.length === 1 ? "" : "s"} on this page
        </span>
        <span style={{ display: "flex", gap: 6 }}>
          <Link className="button" href={cursor === null ? "/dead-letter" : "/dead-letter"} aria-disabled={cursor === null}>
            ← Newer
          </Link>
          <Link className="button" href={nextCursor === null ? "/dead-letter" : `/dead-letter?cursor=${encodeURIComponent(nextCursor)}`} aria-disabled={nextCursor === null}>
            Older →
          </Link>
        </span>
      </div>
    </>
  );
}