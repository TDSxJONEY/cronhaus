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
const hoursAgo = (n: number): string => new Date(T0 - n * 3_600_000).toISOString();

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
    nextRunAt: minutes(0),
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
    nextRunAt: minutes(0),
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
    nextRunAt: minutes(0),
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

const run = (
  id: string,
  jobId: string,
  state: Run["state"],
  attempt: number,
  ago: number,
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
  scheduledFor: minutes(ago),
  startedAt: minutes(ago),
  finishedAt: minutes(ago),
  leaseExpiresAt: null,
  lockedBy: null,
  durationMs,
  httpStatus,
  requestSnapshot: { targetUrl: "http://app:4000/api/test-sink", method: "GET", headers: {}, body: null },
  responsePreview: preview,
  errorKind,
  errorMessage,
  createdAt: minutes(ago),
});

export const FIXTURE_RUNS: readonly Run[] = [
  run("9f1c2d3e-0000-4000-8000-0000000000f1", FIXTURE_JOBS[0]!.id, "succeeded", 1, 4, 200, null, null, 41, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f2", FIXTURE_JOBS[1]!.id, "dead", 3, 9, 503, "http_5xx", "target responded 503", 22, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f3", FIXTURE_JOBS[2]!.id, "dead", 2, 13, null, "timeout", "target did not respond within 3000ms", 3001, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f4", FIXTURE_JOBS[0]!.id, "succeeded", 1, 17, 200, null, null, 38, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f5", FIXTURE_JOBS[1]!.id, "succeeded", 2, 21, 200, null, null, 57, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f6", FIXTURE_JOBS[2]!.id, "dead", 2, 26, null, "timeout", "target did not respond within 3000ms", 2999, null),
  run("9f1c2d3e-0000-4000-8000-0000000000f7", FIXTURE_JOBS[0]!.id, "succeeded", 1, 31, 200, null, null, 44, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f8", FIXTURE_JOBS[1]!.id, "succeeded", 1, 37, 200, null, null, 61, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000f9", FIXTURE_JOBS[0]!.id, "succeeded", 1, 44, 200, null, null, 39, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fa", FIXTURE_JOBS[2]!.id, "dead", 2, 51, null, "timeout", "target did not respond within 3000ms", 3000, null),
  run("9f1c2d3e-0000-4000-8000-0000000000fb", FIXTURE_JOBS[0]!.id, "succeeded", 1, 58, 200, null, null, 47, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fc", FIXTURE_JOBS[1]!.id, "succeeded", 1, 65, 200, null, null, 52, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fd", FIXTURE_JOBS[0]!.id, "succeeded", 1, 72, 200, null, null, 40, '{"ok":true}'),
  run("9f1c2d3e-0000-4000-8000-0000000000fe", FIXTURE_JOBS[1]!.id, "dead", 3, 79, 503, "http_5xx", "target responded 503", 19, null),
  run("9f1c2d3e-0000-4000-8000-0000000000ff", FIXTURE_JOBS[0]!.id, "succeeded", 1, 86, 200, null, null, 43, '{"ok":true}'),
];

const succeeded = FIXTURE_RUNS.filter((r) => r.state === "succeeded").length;
const dead = FIXTURE_RUNS.filter((r) => r.state === "dead").length;

export const FIXTURE_STATS: Stats = {
  activeJobs: FIXTURE_JOBS.filter((job) => job.enabled).length,
  runs24h: FIXTURE_RUNS.length,
  succeeded24h: succeeded,
  terminal24h: succeeded + dead,
  successRate: succeeded / (succeeded + dead),
  deadLetterDepth: dead,
  buckets: [
    { hour: hoursAgo(23), succeeded: 3, dead: 1, inFlight: 0 },
    { hour: hoursAgo(20), succeeded: 4, dead: 1, inFlight: 0 },
    { hour: hoursAgo(16), succeeded: 5, dead: 0, inFlight: 0 },
    { hour: hoursAgo(11), succeeded: 3, dead: 1, inFlight: 0 },
    { hour: hoursAgo(6), succeeded: 3, dead: 1, inFlight: 0 },
    { hour: hoursAgo(2), succeeded: 2, dead: 1, inFlight: 0 },
    { hour: hoursAgo(0), succeeded: 1, dead: 0, inFlight: 0 },
  ],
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