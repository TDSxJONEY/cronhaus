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
import { PlusIcon } from "../../../components/icons";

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
  return "30s, then ×4 up to 1h with full jitter";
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
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const cronValid = scheduleType !== "cron" || isValidCron(cronExpression, timezone);
  const preview =
    scheduleType === "cron" && cronValid ? nextRunTimes(cronExpression, timezone, 5) : [];

  const runAtDate = new Date(runAt);
  const runAtValid =
    scheduleType !== "once" ||
    (runAt !== "" && !Number.isNaN(runAtDate.getTime()) && runAtDate.getTime() > Date.now());
  const targetValid = /^https?:\/\//.test(targetUrl.trim());
  const nameValid = name.trim() !== "";
  const canSubmit = nameValid && targetValid && cronValid && runAtValid && !submitting;

  /** A required field should not accuse the operator before they touch it. */
  const targetError = fieldErrors.targetUrl ?? (touched.targetUrl && !targetValid ? "Must be an http(s) URL." : null);
  const cronError =
    fieldErrors.cronExpression ??
    (touched.cronExpression && !cronValid ? "Not a valid cron expression for this timezone." : null);
  const runAtError =
    fieldErrors.runAt ??
    (touched.runAt && !runAtValid ? "Pick a time in the future." : null);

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
        <Panel bordered>
          <p className="text-sm text-ink">This is the static demo, so it is read-only.</p>
          <p className="mt-2 text-sm text-ink-muted">
            Run the real stack to schedule your own. One command boots the API, the dashboard,
            Postgres, and Redis, with the seed data this demo shows.
          </p>
        </Panel>
        <ButtonLink
          href="https://github.com/TDSxJONEY/cronhaus#run-it"
          variant="primary"
          size="sm"
          icon={<PlusIcon className="h-3.5 w-3.5" />}
        >
          docker compose up
        </ButtonLink>
      </section>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-4xl space-y-6">
      <PageHeader
        eyebrow="New job"
        title="Schedule an HTTP call"
        description="Name it, point it at a target, choose when it fires, and decide how hard it should retry."
        actions={
          <>
            <ButtonLink href="/jobs" variant="secondary" size="sm">
              Cancel
            </ButtonLink>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={!canSubmit}
              icon={<PlusIcon className="h-3.5 w-3.5" />}
            >
              {submitting ? "Creating…" : "Create job"}
            </Button>
          </>
        }
      />

      {error === null ? null : <Alert tone="bad">{error}</Alert>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Job" description="The identity you will recognise in the run log." className="lg:col-span-1" bordered>
          <div className="p-4">
            <Field label="Name" htmlFor="name" error={fieldErrors.name}>
              <Input
                id="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="keep-alive ping"
                aria-invalid={nameValid ? undefined : true}
              />
            </Field>
            <p className="mt-3 text-xs text-ink-faint">
              The name has no effect on the request — it is only what you read later.
            </p>
          </div>
        </Panel>

        <Panel title="Target" description="What gets called when the job fires." className="lg:col-span-2" bordered>
          <div className="grid gap-4 p-4 sm:grid-cols-[1fr_auto]">
            <Field
              label="Target URL"
              htmlFor="targetUrl"
              error={targetError}
            >
              <Input
                id="targetUrl"
                className="num"
                value={targetUrl}
                onChange={(event) => {
                  setTargetUrl(event.target.value);
                  setTouched((current) => ({ ...current, targetUrl: true }));
                }}
                onBlur={() => setTouched((current) => ({ ...current, targetUrl: true }))}
                placeholder="https://example.com/health"
                aria-invalid={targetError === null ? undefined : true}
              />
            </Field>
            <Field label="Method" htmlFor="method">
              <Select id="method" value={method} onChange={(event) => setMethod(event.target.value)}>
                {METHODS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
            The request is snapshotted when a run is created, so later edits to the job never change
            what an earlier attempt sent.
          </p>
        </Panel>
      </div>

      <Panel
        title="Schedule"
        description="Cron for recurring work, one-off for a single future fire."
        bordered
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
        <div className="grid gap-4 p-4">
          {scheduleType === "cron" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
                <Field
                  label="Cron expression"
                  htmlFor="cron"
                  error={cronError}
                >
                  <Input
                    id="cron"
                    className="num"
                    value={cronExpression}
                    onChange={(event) => {
                      setCronExpression(event.target.value);
                      setTouched((current) => ({ ...current, cronExpression: true }));
                    }}
                    aria-invalid={cronError === null ? undefined : true}
                  />
                </Field>
                <Field label="Timezone" htmlFor="timezone" error={fieldErrors.timezone}>
                  <Input
                    id="timezone"
                    className="num"
                    value={timezone}
                    onChange={(event) => setTimezone(event.target.value)}
                  />
                </Field>
              </div>
              {cronValid ? (
                <div className="rounded-md border border-hairline bg-surface-2 p-3">
                  <div className="text-2xs font-medium uppercase tracking-[0.14em] text-ink-faint">
                    Next 5 runs
                  </div>
                  <ul className="mt-2 space-y-1">
                    {preview.map((time) => (
                      <li key={time.toISOString()} className="num text-xs text-ink">
                        {formatTimestamp(time.toISOString())}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : (
            <Field
              label="Run at"
              htmlFor="runAt"
              error={runAtError}
            >
              <Input
                id="runAt"
                type="datetime-local"
                value={runAt}
                onChange={(event) => {
                  setRunAt(event.target.value);
                  setTouched((current) => ({ ...current, runAt: true }));
                }}
                aria-invalid={runAtError === null ? undefined : true}
              />
            </Field>
          )}
        </div>
      </Panel>

      <Panel title="Reliability" description="How hard the job tries before it lands in the dead-letter queue." bordered>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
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
        <p className="border-t border-hairline px-4 py-3 text-xs text-ink-faint">
          Retries wait {backoffSummary()}. Replay from the dead-letter queue starts a new run from
          the same request.
        </p>
      </Panel>
    </form>
  );
}