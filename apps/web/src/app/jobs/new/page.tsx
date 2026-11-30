"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isValidCron, nextRunTimes } from "@cronhaus/core/browser";
import { createJobAction, type CreateJobResult } from "../../../app/actions.js";
import { DEMO_MODE } from "../../../lib/data-source.js";
import type { JobCreateInput } from "../../../lib/api.js";
import { formatTimestamp } from "../../../lib/format.js";

/**
 * Job creation form.
 *
 * The schedule is validated in the browser with the same croner-backed logic the
 * API uses, so an invalid expression is caught before a round trip rather than
 * coming back as a 400. That is the same pure core the scheduler runs on — one
 * implementation, shared by both edges.
 *
 * Submitting goes through a server action rather than calling the API from the
 * browser: the API base URL baked into the client bundle names the compose service
 * (`http://app:4000`), which only resolves from inside the container. Keeping the
 * write on the server also matches how replay works, so there is one pattern rather
 * than two.
 */
export const dynamic = "force-dynamic";

export default function NewJobPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [scheduleType, setScheduleType] = useState<"cron" | "once">("cron");
  const [cronExpression, setCronExpression] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [runAt, setRunAt] = useState("");
  const [method, setMethod] = useState("GET");
  const [maxAttempts, setMaxAttempts] = useState(5);
  const [timeoutMs, setTimeoutMs] = useState(30000);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<CreateJobResult | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const cronValid = scheduleType !== "cron" || isValidCron(cronExpression, timezone);
  const preview =
    scheduleType === "cron" && cronValid ? nextRunTimes(cronExpression, timezone, 5) : [];

  async function onSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const input: JobCreateInput = {
      name,
      targetUrl,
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
        setCreated(result.jobId);
        return;
      }
      setError(result);
    } catch {
      // A thrown action is still a failed create: the form already has a place
      // for that sentence, so there is no reason to let it escape.
      setError({ ok: false, message: "Could not create the job.", fields: [] });
    } finally {
      setSubmitting(false);
    }
  }

  // A static export has no server behind it, so a form here could only fail.
  // Saying so is more useful than offering a button that refuses politely.
  if (DEMO_MODE) {
    return (
      <section className="max-w-2xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">New job</h1>
        <div className="rounded-lg border border-warn/30 bg-panel p-4 text-sm">
          <p className="text-ink">
            This is the static demo, so it is read-only — nothing here can create a job.
          </p>
          <p className="mt-2 text-ink-muted">
            Run the real stack to schedule your own. One command boots the API, the
            dashboard, Postgres, and Redis, with the seed data this demo shows.
          </p>
        </div>
        <a
          href="https://github.com/TDSxJONEY/cronhaus#run-it"
          className="inline-block rounded-md border border-hairline-strong px-3 py-2 text-sm text-ink hover:border-accent hover:text-accent"
        >
          docker compose up
        </a>
      </section>
    );
  }

  if (created !== null) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Job created</h1>
        <p className="text-sm text-ink-muted">
          It is scheduled and durable — it will fire with proof or land in the dead-letter queue.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => router.push(`/jobs/${created}`)}
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-canvas"
          >
            Open the job
          </button>
          <button
            type="button"
            onClick={() => router.push("/jobs")}
            className="rounded-md border border-hairline-strong px-3 py-2 text-sm text-ink"
          >
            Back to jobs
          </button>
        </div>
      </section>
    );
  }

  const fieldClass =
    "w-full rounded-md border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none";

  return (
    <section className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New job</h1>
        <p className="mt-1 text-sm text-ink-muted">
          An HTTP call, a schedule, and the guarantees that go with it.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <label htmlFor="name" className="block text-sm text-ink">
            Name
          </label>
          <input
            id="name"
            className={fieldClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="keep-alive ping"
            required
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <label htmlFor="targetUrl" className="block text-sm text-ink">
              Target URL
            </label>
            <input
              id="targetUrl"
              className={`${fieldClass} font-mono`}
              value={targetUrl}
              onChange={(event) => setTargetUrl(event.target.value)}
              placeholder="https://example.com/health"
              required
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="method" className="block text-sm text-ink">
              Method
            </label>
            <select
              id="method"
              className={fieldClass}
              value={method}
              onChange={(event) => setMethod(event.target.value)}
            >
              {["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-sm text-ink">Schedule</span>
          <div className="flex gap-2">
            {(["cron", "once"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setScheduleType(type)}
                className={`rounded-md border px-3 py-1.5 text-sm ${
                  scheduleType === type
                    ? "border-accent text-accent"
                    : "border-hairline-strong text-ink-muted"
                }`}
              >
                {type === "cron" ? "Cron" : "One-off"}
              </button>
            ))}
          </div>
        </div>

        {scheduleType === "cron" ? (
          <div className="space-y-2">
            <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
              <div className="space-y-2">
                <label htmlFor="cron" className="block text-sm text-ink">
                  Cron expression
                </label>
                <input
                  id="cron"
                  className={`${fieldClass} font-mono ${cronValid ? "" : "border-bad"}`}
                  value={cronExpression}
                  onChange={(event) => setCronExpression(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="tz" className="block text-sm text-ink">
                  Timezone
                </label>
                <input
                  id="tz"
                  className={`${fieldClass} font-mono`}
                  value={timezone}
                  onChange={(event) => setTimezone(event.target.value)}
                />
              </div>
            </div>
            {cronValid ? (
              <div className="rounded-md border border-hairline bg-panel p-3">
                <div className="text-xs uppercase tracking-wide text-ink-muted">Next 5 runs</div>
                <ul className="mt-2 space-y-1 font-mono text-xs text-ink">
                  {preview.map((time) => (
                    <li key={time.toISOString()}>{formatTimestamp(time.toISOString())}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-bad">
                Not a valid cron expression for that timezone.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <label htmlFor="runAt" className="block text-sm text-ink">
              Run at
            </label>
            <input
              id="runAt"
              type="datetime-local"
              className={fieldClass}
              value={runAt}
              onChange={(event) => setRunAt(event.target.value)}
              required
            />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="maxAttempts" className="block text-sm text-ink">
              Max attempts
            </label>
            <input
              id="maxAttempts"
              type="number"
              min={1}
              max={20}
              className={fieldClass}
              value={maxAttempts}
              onChange={(event) => setMaxAttempts(Number(event.target.value))}
            />
            <p className="text-xs text-ink-muted">
              Attempts beyond the first wait 30s, 2m, 8m, 32m, then an hour.
            </p>
          </div>
          <div className="space-y-2">
            <label htmlFor="timeoutMs" className="block text-sm text-ink">
              Timeout (ms)
            </label>
            <input
              id="timeoutMs"
              type="number"
              min={100}
              max={600000}
              className={fieldClass}
              value={timeoutMs}
              onChange={(event) => setTimeoutMs(Number(event.target.value))}
            />
          </div>
        </div>

        {error ? (
          <div className="rounded-md border border-bad/30 bg-panel p-3">
            <p className="text-sm text-bad">{error.message}</p>
            {error.fields.length > 0 ? (
              <p className="mt-1 font-mono text-xs text-bad/80">{error.fields.join(", ")}</p>
            ) : null}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting || (scheduleType === "cron" && !cronValid)}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-canvas disabled:opacity-50"
        >
          {submitting ? "Creating…" : "Create job"}
        </button>
      </form>
    </section>
  );
}
