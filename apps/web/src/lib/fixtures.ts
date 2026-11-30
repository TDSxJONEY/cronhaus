/**
 * Deterministic demo data.
 *
 * The static `DEMO_MODE=true` export is read-only and served from a CDN, so it
 * cannot call an API. It reads this instead — which is also what makes it a demo:
 * the numbers are fixed, so a recruiter clicking a link sees the same story every
 * time, and there is nothing behind it to break.
 *
 * The dataset mirrors the seed in apps/api (the heartbeat, the flaky job that
 * reaches the DLQ, and the slow one that times out) so the static demo and a live
 * stack tell the same story.
 */

import type { Job, Run, Stats } from "./api.js";

/** Fixed reference time, so relative dates in a static export never drift. */
const T0 = Date.parse("2026-11-29T12:00:00.000Z");
const minutes = (n: number): string => new Date(T0 + n * 60_000).toISOString();
const minutesAgo = (m: number): string => new Date(T0 - m * 60_000).toISOString();
const hoursAgo = (n: number): string => new Date(T0 - n * 3_600_000).toISOString();

/**
 * "Now" for a static export, and the instant its sample data is as of.
 *
 * A page served from a CDN is written once and read days later, so a countdown
 * rendered against the reader's clock counts down to the build, not to a fire
 * time — the sample schedule would read as perpetually a day overdue. Passing
 * the build-time clock keeps "in 0 min" true against the numbers on screen, and
 * gives the page something honest to say instead of pretending.
 */
export const DEMO_NOW: Date = new Date(T0);
export const FIXTURE_AS_OF: string = DEMO_NOW.toISOString();

export const FIXTURE_JOBS: readonly Job[] = [
  {
    id: "9f1c2d3e-0000-4000-8000-000000000001",
    name: "Heartbeat — keep the demo alive",
    targetUrl: "http://app:4000/api/test-sink?status=200",
    method: "GET",
    headers: {},
    body: null,
    scheduleType: "cron",
    cronExpression: "* * * * *",
    webhookToken: null,
    timezone: "UTC",
    runAt: null,
    // Ahead of DEMO_NOW rather than equal to it: a countdown that reads "just
    // now" looks broken, and the sample is meant to show a schedule that is live.
    nextRunAt: minutes(2),
    enabled: true,
    timeoutMs: 30_000,
    maxAttempts: 5,
    backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" },
    concurrencyLimit: 1,
    rateLimitPerSecond: null,
    version: 21,
    createdAt: hoursAgo(30),
    updatedAt: minutes(0),
    alertWebhookUrl: null,
  },
  {
    id: "9f1c2d3e-0000-4000-8000-000000000002",
    name: "Flaky endpoint — retries, then the DLQ",
    targetUrl: "http://app:4000/api/test-sink?status=503&failRate=0.5",
    method: "POST",
    headers: {},
    body: null,
    scheduleType: "cron",
    cronExpression: "*/2 * * * *",
    webhookToken: null,
    timezone: "UTC",
    runAt: null,
    nextRunAt: minutes(2),
    enabled: true,
    timeoutMs: 30_000,
    maxAttempts: 3,
    backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" },
    concurrencyLimit: 1,
    rateLimitPerSecond: null,
    version: 12,
    createdAt: hoursAgo(30),
    updatedAt: minutes(0),
    alertWebhookUrl: "https://discord.example/webhook",
  },
  {
    id: "9f1c2d3e-0000-4000-8000-000000000003",
    name: "Slow endpoint — the timeout killer",
    targetUrl: "http://app:4000/api/test-sink?status=200&delayMs=8000",
    method: "GET",
    headers: {},
    body: null,
    scheduleType: "cron",
    cronExpression: "*/3 * * * *",
    webhookToken: null,
    timezone: "UTC",
    runAt: null,
    nextRunAt: minutes(2),
    enabled: true,
    timeoutMs: 3_000,
    maxAttempts: 2,
    backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" },
    concurrencyLimit: 1,
    rateLimitPerSecond: null,
    version: 9,
    createdAt: hoursAgo(30),
    updatedAt: minutes(0),
    alertWebhookUrl: null,
  },
];

/**
 * One finished run, `minutesAgo` minutes before DEMO_NOW.
 *
 * Newest first, the way the real list returns them, and entirely in the past:
 * a trail that starts in the future reads as a lie the moment anyone looks at
 * the timestamps.
 */
const run = (
  id: string,
  jobId: string,
  state: Run["state"],
  attempt: number,
  minutesAgoValue: number,
  httpStatus: number | null,
  errorKind: string | null,
  errorMessage: string | null,
  durationMs: number | null,
  preview: string | null,
): Run => ({
  id,
  jobId,
  attempt,
  state,
  scheduledFor: minutesAgo(minutesAgoValue),
  startedAt: minutesAgo(minutesAgoValue),
  finishedAt: minutesAgo(minutesAgoValue),
  leaseExpiresAt: null,
  lockedBy: null,
  durationMs,
  httpStatus,
  requestSnapshot: { targetUrl: "http://app:4000/api/test-sink", method: "GET", headers: {}, body: null },
  responsePreview: preview,
  errorKind,
  errorMessage,
  createdAt: minutesAgo(minutesAgoValue),
});

export const FIXTURE_RUNS: readonly Run[] = [
  run("9f1c2d3e-0000-4000-8000-0000000000f1", FIXTURE_JOBS[0]!.id, "succeeded", 1, 4, 200, null, null, 41, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f2", FIXTURE_JOBS[1]!.id, "dead", 3, 22, 503, "http_5xx", "target responded 503", 22, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f3", FIXTURE_JOBS[2]!.id, "dead", 2, 47, null, "timeout", "target did not respond within 3000ms", 3001, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f4", FIXTURE_JOBS[0]!.id, "succeeded", 1, 63, 200, null, null, 38, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f5", FIXTURE_JOBS[1]!.id, "succeeded", 2, 95, 200, null, null, 57, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f6", FIXTURE_JOBS[2]!.id, "dead", 2, 128, null, "timeout", "target did not respond within 3000ms", 2999, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f7", FIXTURE_JOBS[0]!.id, "succeeded", 1, 160, 200, null, null, 44, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f8", FIXTURE_JOBS[1]!.id, "succeeded", 1, 198, 200, null, null, 61, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f9", FIXTURE_JOBS[0]!.id, "succeeded", 1, 245, 200, null, null, 39, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fa", FIXTURE_JOBS[2]!.id, "dead", 2, 300, null, "timeout", "target did not respond within 3000ms", 3000, null),
  run("9f1c2d3e-0000-4000-8000-0000000000fb", FIXTURE_JOBS[0]!.id, "succeeded", 1, 355, 200, null, null, 47, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fc", FIXTURE_JOBS[1]!.id, "succeeded", 1, 420, 200, null, null, 52, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fd", FIXTURE_JOBS[0]!.id, "succeeded", 1, 500, 200, null, null, 40, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fe", FIXTURE_JOBS[1]!.id, "dead", 3, 590, 503, "http_5xx", "target responded 503", 19, null),
  run("9f1c2d3e-0000-4000-8000-0000000000ff", FIXTURE_JOBS[0]!.id, "succeeded", 1, 690, 200, null, null, 43, '{"ok":true}'),
];

const succeeded = FIXTURE_RUNS.filter((r) => r.state === "succeeded").length;
const dead = FIXTURE_RUNS.filter((r) => r.state === "dead").length;

/**
 * Runs per hour, counted from the trail rather than written out by hand.
 *
 * The chart sits directly above the counts it claims to summarise, so a bucket
 * that disagreed with the rows would be visible to anyone who looked. Counting
 * them makes the disagreement impossible instead of hoping nobody checks.
 */
function hourBuckets(): Stats["buckets"] {
  const counts = new Map<number, { succeeded: number; dead: number; inFlight: number }>();
  for (const r of FIXTURE_RUNS) {
    const elapsedMs = DEMO_NOW.getTime() - new Date(r.finishedAt ?? r.scheduledFor).getTime();
    const hoursBack = Math.floor(elapsedMs / 3_600_000);
    const bucket = counts.get(hoursBack) ?? { succeeded: 0, dead: 0, inFlight: 0 };
    if (r.state === "succeeded") bucket.succeeded += 1;
    if (r.state === "dead") bucket.dead += 1;
    if (r.state === "running" || r.state === "pending") bucket.inFlight += 1;
    counts.set(hoursBack, bucket);
  }
  return [...counts.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([hoursBack, bucket]) => ({
      hour: hoursAgo(hoursBack),
      ...bucket,
    }));
}

export const FIXTURE_STATS: Stats = {
  activeJobs: FIXTURE_JOBS.filter((job) => job.enabled).length,
  runs24h: FIXTURE_RUNS.length,
  succeeded24h: succeeded,
  terminal24h: succeeded + dead,
  successRate: succeeded / (succeeded + dead),
  deadLetterDepth: dead,
  buckets: hourBuckets(),
  nextRuns: FIXTURE_JOBS.filter((job) => job.enabled && job.nextRunAt !== null).map((job) => ({
    id: job.id,
    name: job.name,
    nextRunAt: job.nextRunAt!,
  })),
  recentRuns: FIXTURE_RUNS.slice(0, 8).map((r) => ({
    id: r.id,
    jobId: r.jobId,
    jobName: FIXTURE_JOBS.find((j) => j.id === r.jobId)!.name,
    state: r.state,
    httpStatus: r.httpStatus,
    errorKind: r.errorKind,
    durationMs: r.durationMs,
    finishedAt: r.finishedAt,
  })),
};

/** Every dynamic route a static export needs, so the build can prerender them. */
export function fixtureRouteIds(): { jobs: string[]; runs: string[] } {
  return {
    jobs: FIXTURE_JOBS.map((job) => job.id),
    runs: FIXTURE_RUNS.map((run) => run.id),
  };
}