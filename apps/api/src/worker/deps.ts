/**
 * Production wiring for the worker: claim from Postgres, execute over HTTP,
 * record the outcome back. Kept apart from the Worker loop itself so the loop
 * stays testable with fakes.
 */

import type { Pool } from "pg";
import { shouldRetry, type RunRow } from "@cronhaus/core";
import { claimRuns, finishRun } from "../db/runs.js";
import { getJob } from "../db/jobs.js";
import {
  executeTarget,
  InvalidTargetUrlError,
  type AttemptResult,
  type ExecuteTargetInput,
} from "./executor.js";
import type { WorkerDeps, WorkerJob } from "./worker.js";

export interface WorkerDepsOptions {
  readonly pool: Pool;
  /** Identity stamped on every claim — the lease this worker owns. */
  readonly workerId: string;
  readonly leaseMs: number;
  readonly runPreviewBytes: number;
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
  readonly fetchImpl?: typeof fetch;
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
        targetUrl: job.targetUrl,
        method: job.method,
        headers: job.headers,
        body: job.body,
        timeoutMs: job.timeoutMs,
        backoff: job.backoff,
        maxAttempts: job.maxAttempts,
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
      }
    },
  };
}