"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isValidCron, nextRunTimes } from "@cronhaus/core/browser";
import { createJobAction } from "../../../app/actions.js";
import { DEMO_MODE } from "../../../lib/data-source.js";
import type { JobCreateInput } from "../../../lib/api.js";
import { formatTimestamp } from "../../../lib/format.js";
import { useToast } from "../../../components/toast";
import {
  Alert,
  Button,
  ButtonLink,
  Field,
  Input,
  PageHeader,
  Panel,
  Select,
} from "../../../components/ui";

/**
 * Create a job.
 *
 * The form is ordered by what an operator answers first: what is it, where does
 * it call, when should it fire, and how hard should it try. Reliability comes
 * last because it is configuration, not the decision.
 *
 * Validation happens in the browser with the same croner logic the API uses, so
 * an invalid schedule never becomes a round trip; the API still re-validates
 * because the browser is not a trust boundary.
 */

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_ATTEMPTS = 5;

/** What the current reliability settings mean, in words rather than fields. */
function backoffSummary(): string {
  return "30s, then ×4 up to 1h (full jitter)";
}

export default function NewJobPage() {
  const router = useRouter();
  const toast = useToast();

  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [method, setMethod] = useState<string>("GET");
  const [scheduleType, setScheduleType] = useState<"cron" | "once">("cron");
  const [cronExpression, setCronExpression] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [runAt, setRunAt] = useState("");
  const [maxAttempts, setMaxAttempts] = useState(DEFAULT_ATTEMPTS);
  const [timeoutMs, setTimeoutMs] = useState(DEFAULT_TIMEOUT_MS);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const cronValid = scheduleType !== "cron" || isValidCron(cronExpression, timezone);
  const preview =
    scheduleType === "cron" && cronValid ? nextRunTimes(cronExpression, timezone, 5) : [];

  const runAtDate = new Date(runAt);
  const runAtValid =
    scheduleType !== "once" || (runAt !== "" && !Number.isNaN(runAtDate.getTime()) && runAtDate.getTime() > Date.now());
  const targetValid = /^https?:\/\//.test(targetUrl.trim());
  const nameValid = name.trim() !== "";
  const canSubmit = nameValid && targetValid && cronValid && runAtValid && !submitting;

  async function onSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!canSubmit) return;

    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    const input: JobCreateInput = {
      name: name.trim(),
      targetUrl: targetUrl.trim(),
      method,
      scheduleType,
      cronExpression: scheduleType === "cron" ? cronExpression : null,
      timezone,
      runAt: scheduleType === "once" ? new Date(runAt).toISOString() : null,
      timeoutMs,
      maxAttempts,
    };

    try {
      const result = await createJobAction(input);
      if (result.ok && result.jobId !== undefined) {
        toast.push("Job created", "ok");
        router.push(`/jobs/${result.jobId}`);
        return;
      }
      setError(result.message);
      // Zod's details arrive as field paths; surface them against the fields
      // rather than as one paragraph the operator has to map by hand.
      const fieldMessages: Record<string, string> = {};
      for (const field of result.fields) fieldMessages[field] = "Check this field.";
      setFieldErrors(fieldMessages);
    } catch {
      setError("Could not create the job.");
    } finally {
      setSubmitting(false);
    }
  }

  // A static export has no server behind it, so a form here could only fail.
  // Saying so is more useful than offering a button that refuses politely.
  if (DEMO_MODE) {
    return (
      <section className="max-w-3xl space-y-4">
        <PageHeader title="New job" description="The static demo cannot create jobs." />
        <Panel>
          <p className="text-sm text-ink">
            This is the static demo, so it is read-only — nothing here can create a job.
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            Run the real stack to schedule your own. One command boots the API, the dashboard,
            Postgres, and Redis, with the seed data this demo shows.
          </p>
        </Panel>
        <ButtonLink
          href="https://github.com/TDSxJONEY/cronhaus#run-it"
          variant="primary"
          className="w-auto"
        >
          docker compose up
        </ButtonLink>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-3xl space-y-6">
      <PageHeader
        title="Create job"
        description="An HTTP call, a schedule, and the guarantees that go with it."
        actions={
          <>
            <ButtonLink href="/jobs" variant="secondary">
              Cancel
            </ButtonLink>
            <Button type="submit" variant="primary" disabled={!canSubmit}>
              {submitting ? "Creating…" : "Create job"}
            </Button>
          </>
        }
      />

      {error === null ? null : <Alert tone="bad">{error}</Alert>}

      <Panel title="Job">
        <div className="space-y-4">
          <Field label="Name" htmlFor="name" error={fieldErrors.name}>
            <Input
              id="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="keep-alive ping"
              aria-invalid={nameValid ? undefined : true}
            />
          </Field>
          <p className="text-xs text-ink-muted">
            What you will recognise it by in the run log. It has no effect on the request.
          </p>
        </div>
      </Panel>

      <Panel title="Target">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <Field
            label="Target URL"
            htmlFor="targetUrl"
            error={fieldErrors.targetUrl ?? (targetValid ? null : "Must be an http(s) URL.")}
          >
            <Input
              id="targetUrl"
              className="font-mono"
              value={targetUrl}
              onChange={(event) => setTargetUrl(event.target.value)}
              placeholder="https://example.com/health"
              aria-invalid={targetValid ? undefined : true}
            />
          </Field>
          <Field label="Method" htmlFor="method">
            <Select
              id="method"
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {METHODS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          The URL is snapshotted when a run is created, so later edits to the job never change
          what an earlier attempt sent.
        </p>
      </Panel>

      <Panel
        title="Schedule"
        actions={
          <div className="flex gap-2" role="group" aria-label="Schedule type">
            <Button
              size="sm"
              variant={scheduleType === "cron" ? "primary" : "secondary"}
              onClick={() => setScheduleType("cron")}
              aria-pressed={scheduleType === "cron"}
            >
              Cron
            </Button>
            <Button
              size="sm"
              variant={scheduleType === "once" ? "primary" : "secondary"}
              onClick={() => setScheduleType("once")}
              aria-pressed={scheduleType === "once"}
            >
              One-off
            </Button>
          </div>
        }
      >
        {scheduleType === "cron" ? (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
              <Field
                label="Cron expression"
                htmlFor="cron"
                error={fieldErrors.cronExpression ?? (cronValid ? null : "Not a valid cron expression for this timezone.")}
              >
                <Input
                  id="cron"
                  className="font-mono"
                  value={cronExpression}
                  onChange={(event) => setCronExpression(event.target.value)}
                  aria-invalid={cronValid ? undefined : true}
                />
              </Field>
              <Field label="Timezone" htmlFor="timezone" error={fieldErrors.timezone}>
                <Input
                  id="timezone"
                  className="font-mono"
                  value={timezone}
                  onChange={(event) => setTimezone(event.target.value)}
                />
              </Field>
            </div>
            {cronValid ? (
              <div className="rounded-md border border-hairline bg-surface p-3">
                <div className="text-xs uppercase tracking-wide text-ink-muted">Next 5 runs</div>
                <ul className="mt-2 space-y-1 font-mono text-xs text-ink">
                  {preview.map((time) => (
                    <li key={time.toISOString()}>{formatTimestamp(time.toISOString())}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <Field
            label="Run at"
            htmlFor="runAt"
            error={fieldErrors.runAt ?? (runAtValid ? null : "Pick a time in the future.")}
          >
            <Input
              id="runAt"
              type="datetime-local"
              value={runAt}
              onChange={(event) => setRunAt(event.target.value)}
              aria-invalid={runAtValid ? undefined : true}
            />
          </Field>
        )}
      </Panel>

      <Panel title="Reliability">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Max attempts" htmlFor="maxAttempts" error={fieldErrors.maxAttempts}>
            <Input
              id="maxAttempts"
              type="number"
              min={1}
              max={20}
              value={maxAttempts}
              onChange={(event) => setMaxAttempts(Number(event.target.value))}
            />
          </Field>
          <Field label="Timeout (ms)" htmlFor="timeoutMs" error={fieldErrors.timeoutMs}>
            <Input
              id="timeoutMs"
              type="number"
              min={100}
              max={600000}
              value={timeoutMs}
              onChange={(event) => setTimeoutMs(Number(event.target.value))}
            />
          </Field>
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          Retries wait {backoffSummary()}. A run that exhausts its attempts lands in the
          dead-letter queue, where it can be replayed as a new run.
        </p>
      </Panel>
    </form>
  );
}