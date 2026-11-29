/**
 * Demo seed.
 *
 * An empty dashboard demos terribly: a visitor cannot see a retry, a dead-letter
 * queue, or a success rate if there is nothing in them. The seed writes a small,
 * internally consistent story — a healthy job, a flaky one that has already
 * reached the DLQ, and one that timed out — plus enough history that every state
 * and error kind is represented at least once.
 *
 * It is idempotent: running it twice must not duplicate a story that is already
 * there, because `SEED_DEMO=true` on a container that was stopped and started
 * again is the normal case, not an accident.
 */

import type { Pool } from "pg";

export interface SeedOptions {
  readonly now?: Date;
  /** Base URL used to resolve each job's target path into an absolute URL. */
  readonly baseUrl?: string;
}

const DEFAULT_BASE_URL = "http://localhost:4000";

/** A path on this API, resolved to a URL the worker can actually fetch. */
export function resolveTargetUrl(baseUrl: string, targetPath: string): string {
  return `${baseUrl.replace(/\/$/, "")}${targetPath}`;
}

interface SeededJob {
  readonly name: string;
  readonly targetUrl: string;
  readonly method: "GET" | "POST";
  readonly cronExpression: string;
  readonly scheduleType: "cron";
  readonly maxAttempts: number;
  readonly timeoutMs: number;
  readonly enabled: boolean;
}

/**
 * The three jobs that between them tell the whole product story.
 *
 * `targetPath` is a path on this API, not a URL: the worker cannot fetch a
 * relative path, so the seed resolves each one against the API's own base URL
 * before storing it. That keeps the demo readable while guaranteeing every stored
 * target is absolute.
 */
const DEMO_JOBS: readonly (Omit<SeededJob, "targetUrl"> & { targetPath: string })[] = [
  {
    name: "Heartbeat — keep the demo alive",
    targetPath: "/api/test-sink?status=200",
    method: "GET",
    cronExpression: "* * * * *",
    scheduleType: "cron",
    maxAttempts: 5,
    timeoutMs: 30_000,
    enabled: true,
  },
  {
    name: "Flaky endpoint — retries, then the DLQ",
    targetPath: "/api/test-sink?status=503&failRate=0.5",
    method: "POST",
    cronExpression: "*/2 * * * *",
    scheduleType: "cron",
    maxAttempts: 3,
    timeoutMs: 30_000,
    enabled: true,
  },
  {
    name: "Slow endpoint — the timeout killer",
    targetPath: "/api/test-sink?status=200&delayMs=8000",
    method: "GET",
    cronExpression: "*/3 * * * *",
    scheduleType: "cron",
    maxAttempts: 2,
    timeoutMs: 3_000,
    enabled: true,
  },
];

/** A believable spread of history: mostly succeeding, with the failures shown. */
export const DEMO_RUN_HISTORY: readonly {
  readonly jobIndex: number;
  readonly state: "succeeded" | "dead";
  readonly attempt: number;
  readonly httpStatus: number | null;
  readonly errorKind: string | null;
  readonly errorMessage: string | null;
  readonly minutesAgo: number;
  readonly durationMs: number;
}[] = [
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 58, durationMs: 41 },
  { jobIndex: 1, state: "dead", attempt: 3, httpStatus: 503, errorKind: "http_5xx", errorMessage: "target responded 503", minutesAgo: 55, durationMs: 22 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 50, durationMs: 38 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 45, durationMs: 44 },
  { jobIndex: 2, state: "dead", attempt: 2, httpStatus: null, errorKind: "timeout", errorMessage: "target did not respond within 3000ms", minutesAgo: 40, durationMs: 3001 },
  { jobIndex: 1, state: "succeeded", attempt: 2, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 34, durationMs: 61 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 32, durationMs: 39 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 28, durationMs: 52 },
  { jobIndex: 1, state: "dead", attempt: 3, httpStatus: 503, errorKind: "http_5xx", errorMessage: "target responded 503", minutesAgo: 24, durationMs: 19 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 20, durationMs: 46 },
  { jobIndex: 2, state: "dead", attempt: 2, httpStatus: null, errorKind: "timeout", errorMessage: "target did not respond within 3000ms", minutesAgo: 18, durationMs: 2999 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 12, durationMs: 43 },
  { jobIndex: 1, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 8, durationMs: 57 },
  { jobIndex: 0, state: "succeeded", attempt: 1, httpStatus: 200, errorKind: null, errorMessage: null, minutesAgo: 4, durationMs: 40 },
];

export interface SeedResult {
  readonly jobsCreated: number;
  readonly runsCreated: number;
  readonly skipped: boolean;
}

/**
 * Insert the demo jobs and their history.
 *
 * The whole thing runs in one transaction: a half-seeded database is worse than
 * none, because the dashboard would then tell a story that contradicts itself.
 */
export async function seedDemoData(pool: Pool, options: SeedOptions = {}): Promise<SeedResult> {
  const now = options.now ?? new Date();
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;

  const alreadySeeded = await pool.query<{ count: string }>(
    "select count(*) from jobs where name = any($1::text[])",
    [DEMO_JOBS.map((job) => job.name)],
  );
  if (Number(alreadySeeded.rows[0]?.count ?? 0) > 0) {
    return { jobsCreated: 0, runsCreated: 0, skipped: true };
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    const jobIds: string[] = [];
    for (const job of DEMO_JOBS) {
      const { rows } = await client.query<{ id: string }>(
        `insert into jobs (name, target_url, method, schedule_type, cron_expression, timezone,
                            timeout_ms, max_attempts, next_run_at, enabled)
         values ($1, $2, $3, $4, $5, 'UTC', $6, $7, $8, $9)
         returning id`,
        [
          job.name,
          resolveTargetUrl(baseUrl, job.targetPath),
          job.method,
          job.scheduleType,
          job.cronExpression,
          job.timeoutMs,
          job.maxAttempts,
          new Date(now.getTime() + 60_000),
          job.enabled,
        ],
      );
      jobIds.push(rows[0]!.id);
    }

    let runsCreated = 0;
    for (const run of DEMO_RUN_HISTORY) {
      const jobId = jobIds[run.jobIndex];
      if (jobId === undefined) continue;
      const createdAt = new Date(now.getTime() - run.minutesAgo * 60_000);
      await client.query(
        `insert into runs (job_id, state, attempt, scheduled_for, started_at, finished_at,
                           duration_ms, http_status, error_kind, error_message, created_at)
         values ($1::uuid, $2::text, $3::int, $4::timestamptz, $4::timestamptz,
                 $4::timestamptz + ($5::int * interval '1 millisecond'),
                 $5::int, $6::int, $7::text, $8::text, $4::timestamptz)`,
        [
          jobId,
          run.state,
          run.attempt,
          createdAt,
          run.durationMs,
          run.httpStatus,
          run.errorKind,
          run.errorMessage,
        ],
      );
      runsCreated += 1;
    }

    await client.query("commit");
    return { jobsCreated: jobIds.length, runsCreated, skipped: false };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}