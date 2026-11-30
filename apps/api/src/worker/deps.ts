/**
 * Production wiring for the worker: claim from Postgres, execute over HTTP,
 * record the outcome back. Kept apart from the Worker loop itself so the loop
 * stays testable with fakes.
 */

import type { Pool } from "pg";
import { shouldRetry } from "@cronhaus/core";
import { claimRuns, finishRun } from "../db/runs.js";
import { getJob } from "../db/jobs.js";
import {
  executeTarget,
  InvalidTargetUrlError,
  type AttemptResult,
  type ExecuteTargetInput,
} from "./executor.js";
import { waitForTokens, type RequestSnapshot, type RunRow } from "@cronhaus/core";
import type { RateLimiter } from "../rate-limit/limiter.js";
import type { JobRow } from "../db/jobs.js";
import type { WorkerDeps, WorkerJob } from "./worker.js";

/**
 * What a run should send.
 *
 * The run's snapshot is authoritative; the job row is the fallback for rows that
 * predate it. Anything unrecognised in the snapshot falls back field by field
 * rather than rejecting the run — a corrupted snapshot should degrade to sending
 * the job's configured request, not cost the operator a run.
 */
export function requestFrom(
  run: RunRow,
  job: JobRow,
): Pick<WorkerJob, "targetUrl" | "method" | "headers" | "body"> {
  const snapshot = run.requestSnapshot;
  if (snapshot === null || typeof snapshot !== "object") {
    return { targetUrl: job.targetUrl, method: job.method, headers: job.headers, body: job.body };
  }
  const shape = snapshot as Partial<RequestSnapshot>;
  return {
    targetUrl: typeof shape.targetUrl === "string" ? shape.targetUrl : job.targetUrl,
    method: shape.method ?? job.method,
    headers:
      shape.headers !== null && typeof shape.headers === "object"
        ? (shape.headers as Record<string, string>)
        : job.headers,
    body: "body" in shape ? shape.body : job.body,
  };
}

export interface WorkerDepsOptions {
  readonly pool: Pool;
  /** Identity stamped on every claim — the lease this worker owns. */
  readonly workerId: string;
  readonly leaseMs: number;
  readonly runPreviewBytes: number;
  /** When omitted, no pacing is applied: rate limiting is opt-in per job. */
  readonly rateLimiter?: RateLimiter;
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
  readonly fetchImpl?: typeof fetch;
  /** Opt-in failure alerts (ADR-016). When absent, no alert is ever sent. */
  readonly alerter?: (input: { run: RunRow; job: import("../db/jobs.js").JobRow }) => Promise<void>;
}

/** Re-read the job row for a run, for the paths that need more than the request. */
async function jobRowFor(pool: Pool, jobId: string): Promise<JobRow | null> {
  return getJob(pool, jobId);
}

export function createWorkerDeps(options: WorkerDepsOptions): WorkerDeps {
  const { pool, workerId, leaseMs, runPreviewBytes } = options;
  const log = options.log ?? (() => undefined);

  return {
    async claim(limit: number): Promise<readonly RunRow[]> {
      return claimRuns(pool, { workerId, limit, leaseMs });
    },
    async loadJob(run: RunRow): Promise<WorkerJob> {
      const job = await getJob(pool, run.jobId);
      if (job === null) {
        throw new Error(`job ${run.jobId} disappeared for run ${run.id}`);
      }
      return {
        run,
        jobId: job.id,
        // The snapshot wins: it is what was captured when the run was created, so a
        // scheduled fire and an inbound webhook are the same code path. A run whose
        // snapshot is missing (written before this column existed) falls back to the
        // job row it was created from.
        ...requestFrom(run, job),
        timeoutMs: job.timeoutMs,
        backoff: job.backoff,
        maxAttempts: job.maxAttempts,
        rateLimitPerSecond: job.rateLimitPerSecond,
      };
    },

    /**
     * Take one token from the job's bucket, or explain why this attempt cannot run.
     *
     * Returns null when the attempt may proceed. Otherwise the run is recorded as a
     * throttle failure: retryable, so it goes back to the queue and tries again once
     * the bucket has refilled, rather than burning attempts against a pacing rule
     * the operator set deliberately.
     */
    async acquireToken(job: WorkerJob): Promise<AttemptResult | null> {
      const limiter = options.rateLimiter;
      const rate = job.rateLimitPerSecond;
      if (limiter === undefined || rate === null || rate === undefined) return null;

      const now = Date.now();
      const config = { refillPerSecond: rate, capacity: 1 };
      const decision = await limiter.tryConsume(job.jobId, config, now);
      if (decision.allowed) return null;

      // A wait longer than the job's own timeout cannot be waited out inside it,
      // and an infinite one can never be waited out at all. Both are a failed
      // attempt rather than a held worker.
      const wait = waitForTokens(config, { tokens: 0, refilledAt: now }, now);
      if (wait > job.timeoutMs) {
        log("job throttled: the wait exceeds the job's timeout", {
          run: job.run.id,
          waitMs: Number.isFinite(wait) ? wait : null,
          timeoutMs: job.timeoutMs,
        });
        return {
          outcome: "final",
          httpStatus: null,
          durationMs: 0,
          responsePreview: null,
          errorKind: "timeout",
          errorMessage: Number.isFinite(wait)
            ? `rate limit allows one call every ${Math.round(wait)}ms, beyond the ${job.timeoutMs}ms timeout`
            : `rate limit allows one call every ${Math.round(1000 / rate)}ms, beyond the ${job.timeoutMs}ms timeout`,
        };
      }

      return {
        outcome: "retryable",
        httpStatus: null,
        durationMs: 0,
        responsePreview: null,
        errorKind: "timeout",
        errorMessage: `throttled by the job's rate limit; next call allowed in ${decision.retryAfterMs}ms`,
      };
    },
    async execute(job: WorkerJob, shutdownSignal: AbortSignal): Promise<AttemptResult> {
      const input: ExecuteTargetInput = {
        targetUrl: job.targetUrl,
        method: job.method,
        headers: job.headers,
        body: job.body,
        timeoutMs: job.timeoutMs,
        previewBytes: runPreviewBytes,
        shutdownSignal,
        ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
      };

      try {
        // Pacing happens before the request, not around it: the bucket decides
        // whether this attempt may call the target at all. Waiting is bounded by the
        // job's own timeout, so a bucket slower than the timeout fails fast rather
        // than holding a worker for longer than the request itself is allowed.
        const pace = (await this.acquireToken?.(job)) ?? null;
        if (pace !== null) {
          return pace;
        }
        return await executeTarget(input);
      } catch (error) {
        // An executor throw used to escape this method, reject the worker's
        // per-run promise, and take the whole process down with an unhandled
        // rejection - which then restarted, reclaimed the same run, and crashed
        // again. An attempt always resolves to a result now.
        if (error instanceof InvalidTargetUrlError) {
          // A misconfigured job: terminal, and distinguishable in the DLQ.
          return {
            outcome: "final",
            httpStatus: null,
            durationMs: 0,
            responsePreview: null,
            errorKind: "invalid_url",
            errorMessage: error.message,
          };
        }
        // Anything else is unexpected; classify it as retryable so the run goes
        // back to the queue with backoff rather than being lost, and say so loudly.
        log("executor threw unexpectedly", {
          run: job.run.id,
          err: error instanceof Error ? error.message : String(error),
        });
        return {
          outcome: "retryable",
          httpStatus: null,
          durationMs: 0,
          responsePreview: null,
          errorKind: "unknown",
          errorMessage: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async finish(run: RunRow, job: WorkerJob, result: AttemptResult): Promise<void> {
      if (result.outcome === "aborted") return;
      // The executor reports WHAT the target did; the budget decides whether the
      // run gets another attempt. A retryable failure on the last allowed attempt
      // is a final one, or the run would requeue past max_attempts forever.
      const outcome =
        result.outcome === "retryable" && !shouldRetry(run.attempt, job.maxAttempts)
          ? "final"
          : result.outcome;
      const row = await finishRun(pool, {
        runId: run.id,
        workerId,
        outcome,
        finishedAt: new Date(),
        attempt: run.attempt,
        durationMs: result.durationMs,
        httpStatus: result.httpStatus,
        responsePreview: result.responsePreview,
        errorKind: "errorKind" in result ? result.errorKind : null,
        errorMessage: "errorMessage" in result ? result.errorMessage : null,
        maxAttempts: job.maxAttempts,
        backoff: job.backoff,
      });
      if (row === null) {
        // The lease lapsed and someone else reclaimed the run mid-flight.
        log("finish dropped: lease no longer held", { run: run.id });
        return;
      }

      // Alert after the write-back, on the row that was actually recorded. A run
      // that reached the dead-letter queue is the one signal worth interrupting
      // someone for (ADR-016).
      if (row.state === "dead") {
        const jobRow = await jobRowFor(pool, job.jobId).catch(() => null);
        if (jobRow !== null) {
          await options.alerter?.({ run: row, job: jobRow }).catch((error: unknown) => {
            log("alert dispatch threw", { run: run.id, err: String(error) });
          });
        }
      }
    },
  };
}