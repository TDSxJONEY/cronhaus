/**
 * Failure alerts.
 *
 * A run that exhausts its attempts is the one signal worth interrupting someone
 * for: the job is broken, not merely unlucky. Everything else — a single 503, a
 * timeout that then succeeded — is visible in the queue and does not deserve a push
 * notification at 3am.
 *
 * The URL is operator-supplied and channel-agnostic on purpose: Discord reads
 * `content` and Telegram reads `text`, so the payload carries both and neither
 * service has to be known about. Telegram's chat id lives in the URL the operator
 * pastes, which is why no credential is ever stored here.
 *
 * Delivery is best-effort by design. An alert that fails is logged and dropped: a
 * dead run must never become un-recorded because a webhook was down, so the send
 * is never allowed to throw back into the worker.
 */

import type { Pool } from "pg";
import type { RunRow } from "@cronhaus/core";
import type { JobRow } from "../db/jobs.js";

/** Per-job cooldown: a job that dies every minute must not alert every minute. */
export const DEFAULT_ALERT_COOLDOWN_MS = 15 * 60 * 1000;

export interface AlertMessage {
  readonly run: RunRow;
  readonly job: JobRow;
  readonly jobUrl?: string | undefined;
}

export interface AlertPayload {
  readonly content: string;
  readonly text: string;
  readonly runId: string;
  readonly jobId: string;
  readonly errorKind: string | null;
}

export function buildAlertPayload(message: AlertMessage): AlertPayload {
  const { run, job } = message;
  const reason = run.errorKind === null ? "the run failed" : `error_kind=${run.errorKind}`;
  const detail = run.errorMessage === null ? "" : ` (${run.errorMessage})`;
  const text = [
    `Cronhaus: job "${job.name}" is dead after ${run.attempt} attempt(s).`,
    `Reason: ${reason}${detail}.`,
    `Target: ${job.method} ${job.targetUrl}`,
    run.httpStatus === null ? "" : `HTTP status: ${run.httpStatus}`,
    message.jobUrl === undefined ? "" : `Job: ${message.jobUrl}`,
  ]
    .filter((line) => line !== "")
    .join("\n");

  // `content` for Discord, `text` for Telegram — one payload, both readers.
  return { content: text, text, runId: run.id, jobId: job.id, errorKind: run.errorKind };
}

/** The URL that should be notified for this job, if any. */
export function alertUrlFor(job: JobRow, defaultUrl: string | null): string | null {
  const perJob = job.alertWebhookUrl?.trim();
  if (perJob !== undefined && perJob !== "") return perJob;
  const fallback = defaultUrl?.trim();
  return fallback === undefined || fallback === "" ? null : fallback;
}

export interface SendAlertOptions {
  readonly url: string;
  readonly payload: AlertPayload;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
}

/**
 * POST the alert. Never throws: the caller has already recorded the run, and an
 * alert must not be able to un-record it.
 */
export async function sendAlert(options: SendAlertOptions): Promise<boolean> {
  try {
    const response = await (options.fetchImpl ?? fetch)(options.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(options.payload),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Whether another run for this job already died recently.
 *
 * The current run is excluded, and any OTHER death inside the window suppresses
 * this alert. Counting the current run as one of them would be off by one: after
 * one suppression the count never falls back, so the third death would be
 * silenced by a second that had itself already been silenced.
 *
 * Counted from the runs table rather than held in memory, so it survives a restart
 * and is visible to every worker: an in-memory cooldown resets on deploy and
 * re-spams immediately.
 */
export async function isInCooldown(
  pool: Pool,
  jobId: string,
  options: {
    cooldownMs?: number | undefined;
    now?: Date | undefined;
    excludeRunId?: string | undefined;
  } = {},
): Promise<boolean> {
  const cooldownMs = options.cooldownMs ?? DEFAULT_ALERT_COOLDOWN_MS;
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - cooldownMs);
  const { rows } = await pool.query<{ count: string }>(
    `select count(*) from runs
      where job_id = $1 and state = 'dead' and finished_at > $2
        and ($3::uuid is null or id <> $3)`,
    [jobId, since, options.excludeRunId ?? null],
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

export interface AlertDeps {
  readonly pool: Pool;
  /** Instance-level default when a job carries no URL of its own. */
  readonly defaultUrl: string | null;
  readonly cooldownMs?: number;
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
  readonly fetchImpl?: typeof fetch | undefined;
}

/**
 * Alert on a finished run if it died, the job asks for it, and the cooldown allows.
 * Returns whether an alert was sent. Never throws.
 */
export async function alertOnRun(
  deps: AlertDeps,
  input: { run: RunRow; job: JobRow; jobUrl?: string },
): Promise<boolean> {
  const { run, job } = input;
  if (run.state !== "dead") return false;

  const url = alertUrlFor(job, deps.defaultUrl);
  if (url === null) return false;

  try {
    if (
      await isInCooldown(deps.pool, job.id, {
        cooldownMs: deps.cooldownMs,
        excludeRunId: run.id,
      })
    ) {
      deps.log?.("alert suppressed by cooldown", { run: run.id, jobId: job.id });
      return false;
    }
  } catch (error) {
    // A cooldown we cannot read is a cooldown we cannot honour, but it is not a
    // reason to swallow an alert either: send it.
    deps.log?.("alert cooldown check failed", { err: String(error), run: run.id });
  }

  const payload = buildAlertPayload({ run, job, jobUrl: input.jobUrl });
  const sent = await sendAlert({
    url,
    payload,
    fetchImpl: deps.fetchImpl,
  });
  deps.log?.(sent ? "alert delivered" : "alert delivery failed", {
    run: run.id,
    jobId: job.id,
    url,
  });
  return sent;
}