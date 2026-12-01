"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { isValidCron } from "@cronhaus/core/browser";
import { createJobAction, updateJobAction } from "../../app/actions.js";
import { DEMO_MODE } from "../../lib/data-source.js";
import type { Job } from "../../lib/api.js";
import { formatTimestamp } from "../../lib/format.js";
import { bodyMethodProblem, initialBodyText } from "../../lib/job-form-defaults.js";
import { useV0Toast } from "./toast";

/**
 * v0 create/edit job form.
 *
 * Ported from the reference, with one deliberate difference: the schedule
 * section supports the three real Cronhaus schedule types (cron, one-off,
 * webhook) rather than silently dropping webhook jobs, because those are a
 * first-class feature of the product. Validation uses the same croner core the
 * API uses, and the API remains the trust boundary.
 */

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
const DEFAULT_HEADERS = '{\n  "content-type": "application/json"\n}';

interface JobFormProps {
  job?: Job;
  onDone?: () => void;
}

function parseJsonObject(text: string): { value: Record<string, string> | null; error: string | null } {
  if (text.trim() === "") return { value: {}, error: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { value: null, error: "Headers must be valid JSON." };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { value: null, error: "Headers must be a JSON object." };
  }
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== "string") {
      return { value: null, error: `Header "${key}" must be a string.` };
    }
  }
  return { value: parsed as Record<string, string>, error: null };
}

function parseJsonBody(text: string): { value: unknown; error: string | null } {
  if (text.trim() === "") return { value: null, error: null };
  try {
    return { value: JSON.parse(text), error: null };
  } catch {
    return { value: null, error: "Request body must be valid JSON." };
  }
}

export function JobForm({ job, onDone }: JobFormProps) {
  const router = useRouter();
  const { notify } = useV0Toast();

  const [name, setName] = useState(job?.name ?? "");
  const [url, setUrl] = useState(job?.targetUrl ?? "");
  const [method, setMethod] = useState<string>(job?.method ?? "GET");
  const [scheduleType, setScheduleType] = useState<"cron" | "once" | "webhook">(job?.scheduleType ?? "cron");
  const [schedule, setSchedule] = useState(job?.cronExpression ?? "*/5 * * * *");
  const [timezone, setTimezone] = useState(job?.timezone ?? "UTC");
  const [runAt, setRunAt] = useState(
    job?.runAt === null || job?.runAt === undefined ? "" : new Date(job.runAt).toISOString().slice(0, 16),
  );
  const [attempts, setAttempts] = useState(String(job?.maxAttempts ?? 3));
  const [timeout, setTimeoutMs] = useState(String(job?.timeoutMs ?? 30000));
  const [headersText, setHeadersText] = useState(() => {
    if (job === undefined || Object.keys(job.headers).length === 0) return DEFAULT_HEADERS;
    return JSON.stringify(job.headers, null, 2);
  });
  const [bodyText, setBodyText] = useState(() => initialBodyText(job));

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const cronValid = scheduleType !== "cron" || isValidCron(schedule, timezone);

  async function onSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});

    const headers = parseJsonObject(headersText);
    if (headers.error !== null) {
      setFieldErrors({ headers: headers.error });
      return;
    }
    const body = parseJsonBody(bodyText);
    if (body.error !== null) {
      setFieldErrors({ body: body.error });
      return;
    }
    const bodyProblem = bodyMethodProblem(method, bodyText);
    if (bodyProblem !== null) {
      setFieldErrors({ body: bodyProblem });
      return;
    }
    if (scheduleType === "cron" && !cronValid) {
      setFieldErrors({ schedule: "Not a valid cron expression for this timezone." });
      return;
    }

    const input = {
      name,
      targetUrl: url,
      method,
      headers: headers.value ?? {},
      body: body.value,
      scheduleType,
      cronExpression: scheduleType === "cron" ? schedule : null,
      timezone,
      runAt: scheduleType === "once" ? new Date(runAt).toISOString() : null,
      timeoutMs: Number(timeout),
      maxAttempts: Number(attempts),
    };

    setSubmitting(true);
    try {
      const result = job === undefined ? await createJobAction(input) : await updateJobAction(job.id, input);
      if (result.ok) {
        notify(job === undefined ? "Job created" : "Job saved");
        const target = job === undefined ? result.jobId : job.id;
        if (onDone !== undefined) onDone();
        if (target !== undefined) router.push(`/jobs/${target}`);
        return;
      }
      setError(result.message);
      const fields: Record<string, string> = {};
      for (const field of result.fields) fields[field] = "Check this field.";
      setFieldErrors(fields);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="job-form" onSubmit={onSubmit} noValidate={DEMO_MODE}>
      {error === null ? null : (
        <div className="inline-alert" role="alert">
          <span>
            <b>Could not save</b>
            <small>{error}</small>
          </span>
        </div>
      )}

      <label>
        Job name
        <input required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Daily report" />
        {fieldErrors.name === undefined ? null : <small>{fieldErrors.name}</small>}
      </label>

      <label>
        HTTP method
        <select value={method} onChange={(event) => setMethod(event.target.value)}>
          {METHODS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>

      <label>
        Request URL
        <input
          required
          type="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://api.example.com/endpoint"
        />
        {fieldErrors.targetUrl === undefined ? null : <small>{fieldErrors.targetUrl}</small>}
      </label>

      <label>
        Schedule type
        <select value={scheduleType} onChange={(event) => setScheduleType(event.target.value as typeof scheduleType)}>
          <option value="cron">Cron</option>
          <option value="once">One-off</option>
          <option value="webhook">Webhook</option>
        </select>
        <small>
          {scheduleType === "webhook"
            ? "A webhook job is addressed by its own secret URL; no cron schedule applies."
            : scheduleType === "once"
              ? "Runs once at the time below, then disables itself."
              : "CRON · evaluated in the timezone below."}
        </small>
      </label>

      {scheduleType === "cron" ? (
        <label>
          Schedule
          <small>CRON · {timezone}</small>
          <input
            required
            value={schedule}
            onChange={(event) => setSchedule(event.target.value)}
            aria-invalid={scheduleType === "cron" && !cronValid}
          />
          {fieldErrors.cronExpression === undefined && cronValid ? null : (
            <small>{fieldErrors.cronExpression ?? "Not a valid cron expression for this timezone."}</small>
          )}
        </label>
      ) : null}

      {scheduleType === "once" ? (
        <label>
          Run at
          <input required type="datetime-local" value={runAt} onChange={(event) => setRunAt(event.target.value)} />
          {job?.runAt === null || job?.runAt === undefined ? null : <small>Currently {formatTimestamp(job.runAt)}</small>}
        </label>
      ) : null}

      <label>
        Timezone
        <input value={timezone} onChange={(event) => setTimezone(event.target.value)} />
      </label>

      <label>
        Headers
        <textarea rows={3} value={headersText} onChange={(event) => setHeadersText(event.target.value)} />
        {fieldErrors.headers === undefined ? null : <small>{fieldErrors.headers}</small>}
      </label>

      <label>
        Request body
        <textarea rows={3} value={bodyText} onChange={(event) => setBodyText(event.target.value)} />
        {bodyMethodProblem(method, bodyText) === null ? null : (
          <small>The API will refuse a body on this method.</small>
        )}
        {fieldErrors.body === undefined ? null : <small>{fieldErrors.body}</small>}
      </label>

      <fieldset>
        <legend>Reliability</legend>
        <label>
          Max attempts
          <input
            type="number"
            min={1}
            max={20}
            value={attempts}
            onChange={(event) => setAttempts(event.target.value)}
          />
          {fieldErrors.maxAttempts === undefined ? null : <small>{fieldErrors.maxAttempts}</small>}
        </label>
        <label>
          Timeout
          <input
            type="number"
            min={100}
            max={600000}
            step={100}
            value={timeout}
            onChange={(event) => setTimeoutMs(event.target.value)}
          />
          <small>milliseconds</small>
          {fieldErrors.timeoutMs === undefined ? null : <small>{fieldErrors.timeoutMs}</small>}
        </label>
        <label>
          Backoff
          <select defaultValue="Exponential" disabled title="Backoff policy is set by the API defaults">
            <option>Exponential</option>
            <option>Fixed</option>
          </select>
          <small>API-managed: 30s ×4, capped at 1h, with full jitter</small>
        </label>
      </fieldset>

      <div className="form-actions">
        <button className="button" type="button" onClick={() => router.back()}>
          Cancel
        </button>
        <button className="button button-primary" type="submit" disabled={submitting}>
          {submitting ? "Saving…" : job === undefined ? "Create job" : "Save changes"}
        </button>
      </div>
    </form>
  );
}