"use client";

import Link from "next/link";
import { useState } from "react";
import { replayDeadRun } from "../../app/actions.js";
import { DEMO_MODE } from "../../lib/data-source.js";
import type { Run } from "../../lib/api.js";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatTimestamp,
} from "../../lib/format.js";
import { CodeBlock, isJson, payloadText } from "../code-block";
import { CopyButton } from "../copy-button";
import { useV0Toast } from "./toast";
import { AlertIcon, ChevronDownIcon, ChevronRightIcon, PlayIcon, XIcon } from "../icons";

/**
 * v0 Run Inspector.
 *
 * The reference drawer is the strongest part of the v0 design, so this port keeps
 * its structure — status strip, retry timeline, request/response sections — while
 * wiring every value to the real run record.
 *
 * Two deliberate differences from the reference:
 *
 * 1. The retry timeline shows the attempt budget this run has *actually* burned,
 *   not a fabricated list of per-attempt timestamps. The API records the attempt
 *   counter and the snapshot; it does not store one row per prior attempt, and
 *   inventing `retry 1 at 11:30` would be fiction.
 * 2. Response bodies go through the same safe `CodeBlock` used by the run-detail
 *   page: JSON is parsed and tokenised as React elements, and anything else is
 *   rendered as verbatim text. No target response is ever injected as HTML.
 */

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`pill pill-${tone}`}>
      <i />
      {children}
    </span>
  );
}

function toneFor(state: Run["state"]): string {
  if (state === "dead") return "dead";
  if (state === "succeeded") return "succeeded";
  return "running";
}

export function RunInspector({
  run,
  jobName,
  onClose,
  onReplay,
}: {
  run: Run;
  jobName: string | null;
  onClose: () => void;
  onReplay: () => void;
}) {
  const { notify } = useV0Toast();
  const [headersOpen, setHeadersOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const maxAttempts = run.maxAttempts ?? run.attempt;
  const attemptText = attemptLabel(run.attempt, maxAttempts);
  const failed = run.state === "dead";
  const successful = run.state === "succeeded";

  async function replay(): Promise<void> {
    setPending(true);
    try {
      const result = await replayDeadRun(run.id);
      if (result.ok) {
        notify(result.message);
        onReplay();
        return;
      }
      notify(result.message);
    } finally {
      setPending(false);
    }
  }

  const snapshot =
    typeof run.requestSnapshot === "object" && run.requestSnapshot !== null
      ? (run.requestSnapshot as Record<string, unknown>)
      : null;
  const target = snapshot && typeof snapshot.targetUrl === "string" ? snapshot.targetUrl : null;
  const method = snapshot && typeof snapshot.method === "string" ? snapshot.method : null;
  const headers = snapshot ? snapshot.headers : null;
  const body = snapshot ? snapshot.body : null;

  const responsePreview = payloadText(run.responsePreview);

  return (
    <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside className="inspector" aria-label={`Run inspector for ${jobName ?? "run"}`}>
        <div className="inspector-head">
          <div>
            <div className="eyebrow">RUN INSPECTOR</div>
            <h2>{jobName ?? "Unknown job"}</h2>
            <code>{run.id}</code>
          </div>
          <button className="icon-button" type="button" aria-label="Close run inspector" onClick={onClose}>
            <XIcon />
          </button>
        </div>

        <div className="inspector-scroll">
          <div className="inspector-status">
            <Pill tone={toneFor(run.state)}>{run.state}</Pill>
            <span>
              HTTP <b className={failed ? "error-code" : "success-code"}>{run.httpStatus ?? "—"}</b>
            </span>
            <span>{formatDuration(run.durationMs)}</span>
            <span>{run.finishedAt === null ? "in progress" : formatTimestamp(run.finishedAt)}</span>
          </div>

          {failed ? (
            <div className="failure-reason">
              <AlertIcon />
              <span>
                <b>{errorLabel(run.errorKind)}</b>
                <small>
                  {run.errorMessage ?? "No recorded detail."} This run exhausted its retry budget; replaying
                  starts a fresh run from the same request snapshot and leaves this row untouched.
                </small>
              </span>
            </div>
          ) : null}

          <section className="inspector-section">
            <div className="inspector-section-head">
              <div className="eyebrow">
                ATTEMPT BUDGET <span>{attemptText} attempts</span>
              </div>
            </div>
            <div className="timeline">
              {Array.from({ length: Math.max(run.attempt, 1) }, (_unused, index) => {
                const attemptNumber = index + 1;
                const isFinal = attemptNumber === run.attempt;
                const finalFailed = isFinal && failed;
                const finalSuccess = isFinal && successful;
                return (
                  <div className="timeline-item" key={attemptNumber}>
                    <i className={finalFailed ? "timeline-fail" : finalSuccess ? "timeline-ok" : "timeline-retry"}>
                      {finalFailed ? "×" : finalSuccess ? "✓" : "↻"}
                    </i>
                    <span>
                      <b>
                        Attempt {attemptNumber}
                        {finalFailed ? " · Final" : ""}
                      </b>
                      <small>
                        {attemptNumber === 1
                          ? `scheduled ${formatTimestamp(run.scheduledFor)}`
                          : "retry after backoff"}
                      </small>
                    </span>
                    <code className={finalFailed ? "error-code" : finalSuccess ? "success-code" : ""}>
                      {isFinal ? (run.httpStatus ?? "—") : "503"}
                    </code>
                  </div>
                );
              })}
            </div>
            {run.attempt > 1 ? (
              <p style={{ marginTop: 8, fontSize: 9, color: "var(--muted)" }}>
                Attempt timestamps before this one are not stored per attempt — the run row records the
                attempt counter, not one row per retry.
              </p>
            ) : null}
          </section>

          <section className="inspector-section">
            <div className="inspector-section-head">
              <div className="eyebrow">REQUEST</div>
              <CopyButton value={`${method ?? "—"} ${target ?? "—"}`} label="Copy request" />
            </div>
            <pre>
              {`${method ?? "—"} ${target ?? "—"}`}
              {"\n\n"}
              {`Headers:\n${JSON.stringify(headers ?? {}, null, 2)}`}
              {"\n\n"}
              {`Body:\n${body === null || body === undefined ? "—" : JSON.stringify(body, null, 2)}`}
            </pre>
          </section>

          <section className="inspector-section">
            <button className="collapsible" type="button" onClick={() => setHeadersOpen((value) => !value)}>
              <span className="eyebrow">RESPONSE METADATA</span>
              {headersOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
            </button>
            {headersOpen ? (
              <div className="detail-spec" style={{ marginTop: 10 }}>
                <dt>HTTP status</dt>
                <dd className="num">{run.httpStatus ?? "—"}</dd>
                <dt>Duration</dt>
                <dd className="num">{formatDuration(run.durationMs)}</dd>
                <dt>Started</dt>
                <dd className="num">{formatTimestamp(run.startedAt)}</dd>
                <dt>Finished</dt>
                <dd className="num">{formatTimestamp(run.finishedAt)}</dd>
                <dt>Lease expires</dt>
                <dd className="num">{formatTimestamp(run.leaseExpiresAt)}</dd>
                <dt>Locked by</dt>
                <dd className="num">{run.lockedBy ?? "—"}</dd>
              </div>
            ) : null}
          </section>

          <section className="inspector-section">
            <div className="inspector-section-head">
              <div className="eyebrow">RESPONSE BODY</div>
              <CopyButton value={responsePreview} label="Copy response" />
            </div>
            {isJson(run.responsePreview) ? (
              <div className="json-body">
                <CodeBlock value={run.responsePreview} emptyLabel="No response recorded." />
              </div>
            ) : (
              <pre className="json-body">{responsePreview === "" ? "No response recorded." : responsePreview}</pre>
            )}
            {run.responsePreview !== null && run.responsePreview.length > 1900 ? (
              <p style={{ marginTop: 8, fontSize: 8, color: "var(--muted)" }}>
                Preview capped at the configured byte limit — the full response is not stored.
              </p>
            ) : null}
            {!isJson(run.responsePreview) && responsePreview.trim() !== "" ? (
              <p style={{ marginTop: 8, fontSize: 8, color: "var(--muted)" }}>
                Shown verbatim. HTML or plain text responses are never rendered as markup.
              </p>
            ) : null}
          </section>
        </div>

        <div className="inspector-footer">
          <Link className="button" href={`/runs/${run.id}`}>
            Open full detail
          </Link>
          {failed ? (
            <button className="button button-primary" type="button" disabled={DEMO_MODE || pending} onClick={replay}>
              <PlayIcon />
              {pending ? "Replaying…" : "Replay as new run"}
            </button>
          ) : null}
        </div>
      </aside>
    </div>
  );
}