import Link from "next/link";
import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../lib/api.js";
import { createDataSource } from  "../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../lib/fixtures.js";
import { LoadFailure } from "../../../lib/states.js";
import type { Run } from "../../../lib/api.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatTimestamp,
} from "../../../lib/format.js";

/**
 * Run detail — the audit trail for one execution.
 *
 * What was sent, what came back, how long it took, and why it failed. These are
 * the four things an operator needs when a job misbehaves, and they are read
 * straight off the row rather than reconstructed from the job's current config.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().runs.map((id) => ({ id }));
}

const TONE_CLASS: Record<string, string> = {
  pending: "text-ink-muted border-hairline-strong",
  running: "text-warn border-warn/30",
  succeeded: "text-ok border-ok/30",
  dead: "text-bad border-bad/30",
};

function Panel({
  title,
  children,
  mono = false,
}: {
  title: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="rounded-lg border border-hairline bg-panel p-4">
      <div className="text-xs uppercase tracking-wide text-ink-muted">{title}</div>
      <div className={`mt-2 text-sm ${mono ? "font-mono text-xs whitespace-pre-wrap break-all" : ""}`}>
        {children}
      </div>
    </div>
  );
}

function pretty(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className="font-mono text-xs text-ink">{value}</span>
    </div>
  );
}

export const dynamic = "force-dynamic";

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
  const headers = snapshot && typeof snapshot.headers === "object" ? snapshot.headers : null;
  const body = snapshot ? snapshot.body : null;

  return (
    <section className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm text-ink-muted">
            <Link href="/runs" className="hover:text-ink">
              Runs
            </Link>
            <span>/</span>
            <span className="font-mono text-xs">{run.id.slice(0, 8)}…</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            {run.maxAttempts === null || run.maxAttempts === undefined
              ? `Attempt ${run.attempt}`
              : `Attempt ${run.attempt} of ${run.maxAttempts}`}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            for{" "}
            <Link href={`/jobs/${run.jobId}`} className="hover:text-accent">
              this job
            </Link>
          </p>
        </div>
        <span className={`rounded-full border px-3 py-1 font-mono text-xs ${TONE_CLASS[run.state]}`}>
          {run.state}
        </span>
      </div>

      <Panel title="Summary">
        <div className="space-y-1.5">
          <Row label="Job" value={run.jobId.slice(0, 8) + "…"} />
          <Row label="Attempt" value={attemptLabel(run.attempt, run.maxAttempts ?? run.attempt)} />
          <Row label="HTTP status" value={run.httpStatus === null ? "—" : String(run.httpStatus)} />
          <Row label="Duration" value={formatDuration(run.durationMs)} />
          <Row label="Scheduled" value={formatTimestamp(run.scheduledFor)} />
          <Row label="Started" value={formatTimestamp(run.startedAt)} />
          <Row label="Finished" value={formatTimestamp(run.finishedAt)} />
          <Row label="Lease" value={formatTimestamp(run.leaseExpiresAt)} />
          <Row label="Locked by" value={run.lockedBy ?? "—"} />
        </div>
      </Panel>

      {run.errorKind !== null || run.errorMessage !== null ? (
        <Panel title="Failure">
          <p className="text-sm text-bad">{errorLabel(run.errorKind)}</p>
          {run.errorMessage === null ? null : (
            <p className="mt-1 font-mono text-xs text-ink-muted">{run.errorMessage}</p>
          )}
        </Panel>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Request sent" mono>
          {target === null && method === null && headers === null && body === null
            ? "No snapshot recorded for this run."
            : [
                `${method ?? "—"} ${target ?? "—"}`,
                "",
                `Headers: ${pretty(headers)}`,
                "",
                `Body: ${pretty(body)}`,
              ].join("\n")}
        </Panel>

        <Panel title="Response received" mono>
          {run.responsePreview === null
            ? "No response recorded."
            : run.responsePreview}
        </Panel>
      </div>

      {run.responsePreview !== null && run.responsePreview.length > 1900 ? (
        <p className="text-xs text-ink-muted">
          Preview capped at the configured byte limit — the full response is not
          stored.
        </p>
      ) : null}
    </section>
  );
}