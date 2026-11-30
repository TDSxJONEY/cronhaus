/**
 * Worker pool.
 *
 * Claim -> execute -> finish, forever, with a bounded number of in-flight runs.
 * The crash-recovery contract (AGENT_RULES §5) lives in two places, both here:
 *   1. a claim only ever returns runs we hold a lease on, and
 *   2. `stop()` stops claiming and *waits* for in-flight calls to record their
 *      outcome — it never abandons a run mid-flight, and a run cancelled by
 *      shutdown is left `running` for its lease to expire and be reclaimed.
 */

import type { BackoffPolicy, HttpMethod, RunRow } from "@cronhaus/core";
import type { AttemptResult } from "./executor.js";

export interface WorkerJob {
  readonly run: RunRow;
  readonly jobId: string;
  readonly targetUrl: string;
  readonly method: HttpMethod;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly timeoutMs: number;
  readonly backoff: BackoffPolicy;
  readonly maxAttempts: number;
  /** Requests per second this job may make. Null means unpaced. */
  readonly rateLimitPerSecond: number | null;
}

export interface WorkerDeps {
  /** Claim up to `limit` runs; empty means "nothing due right now". */
  readonly claim: (limit: number) => Promise<readonly RunRow[]>;
  /** Everything a run needs to be executed - read right after the claim. */
  readonly loadJob: (run: RunRow) => Promise<WorkerJob>;
  /**
   * Take a rate-limit token for the job, or explain why the attempt cannot run.
   * Returns null when the attempt may proceed. Optional: a deployment without
   * pacing simply does not provide it.
   */
  readonly acquireToken?: (job: WorkerJob) => Promise<AttemptResult | null>;
  readonly execute: (job: WorkerJob, shutdownSignal: AbortSignal) => Promise<AttemptResult>;
  readonly finish: (run: RunRow, job: WorkerJob, result: AttemptResult) => Promise<void>;
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface WorkerOptions {
  readonly id: string;
  readonly concurrency: number;
  /** How long to wait between claims when the queue is empty. */
  readonly idleDelayMs?: number;
  readonly drainTimeoutMs?: number;
}

export class Worker {
  private readonly log: (message: string, meta?: Record<string, unknown>) => void;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly idleResolvers: Array<() => void> = [];
  private readonly shutdownSignal: AbortSignal;
  private readonly abortShutdown: () => void;
  private running = false;
  private stopping = false;

  constructor(
    private readonly options: WorkerOptions,
    private readonly deps: WorkerDeps,
  ) {
    this.log = deps.log ?? (() => undefined);
    const controller = new AbortController();
    this.shutdownSignal = controller.signal;
    this.abortShutdown = () => controller.abort();
  }

  get id(): string {
    return this.options.id;
  }

  get inFlightCount(): number {
    return this.inFlight.size;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.log("worker started", { worker: this.options.id, concurrency: this.options.concurrency });
    void this.loop();
  }

  /**
   * Stop claiming, then wait for in-flight executions to record their outcome.
   * Resolves even if `drainTimeoutMs` elapses — an operator pressing Ctrl+C
   * twice must never hang — but in-flight runs stay `running` for the lease
   * reclaim path instead of being stamped failed.
   */
  async stop(timeoutMs?: number): Promise<void> {
    if (!this.running) return;
    this.stopping = true;
    this.releaseIdle();
    const pending = [...this.inFlight];
    if (pending.length > 0) {
      const deadline = timeoutMs ?? this.options.drainTimeoutMs ?? 30_000;
      await Promise.race([
        Promise.allSettled(pending),
        new Promise((resolve) => setTimeout(resolve, deadline)),
      ]);
    }
    this.abortShutdown();
    this.inFlight.clear();
    this.running = false;
    this.log("worker stopped", { worker: this.options.id });
  }

  private async loop(): Promise<void> {
    while (this.running && !this.stopping) {
      // Claim only the capacity actually free. Without this the "pool" is not a
      // pool: while executions are stuck, the loop would keep claiming and the
      // queue of pending work would grow without bound.
      const free = Math.max(0, this.options.concurrency - this.inFlight.size);
      if (free === 0) {
        await this.idle();
        continue;
      }
      const claimed = await this.deps.claim(free);
      if (this.stopping) return;
      if (claimed.length === 0) {
        await this.idle();
        continue;
      }
      for (const run of claimed) {
        const promise = this.process(run).finally(() => {
          this.inFlight.delete(promise);
        });
        this.inFlight.add(promise);
      }
      // Yield to the event loop between batches. Everything above resolves as a
      // microtask, so a busy queue would otherwise spin forever inside the
      // microtask queue and starve timers, signals, and the server itself —
      // SIGTERM would never be delivered to a busy worker.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  private idle(): Promise<void> {
    const delay = this.options.idleDelayMs ?? 500;
    return new Promise<void>((resolve) => {
      const fire = () => {
        resolve();
      };
      const timer = setTimeout(fire, delay);
      this.idleResolvers.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private releaseIdle(): void {
    for (const release of this.idleResolvers.splice(0)) release();
  }

  private async process(run: RunRow): Promise<void> {
    let job: WorkerJob;
    try {
      job = await this.deps.loadJob(run);
    } catch (error) {
      // The job row vanished or the read failed: the lease will lapse and the
      // run returns to the queue rather than being silently dropped.
      this.log("failed to load job for run", { run: run.id, err: String(error) });
      return;
    }

    let result: AttemptResult;
    try {
      result = await this.deps.execute(job, this.shutdownSignal);
    } catch (error) {
      // The last line of defence. An executor that throws takes down the whole
      // process through an unhandled rejection, and a worker that keeps dying
      // takes the scheduler and the API with it. The run is left leased so it is
      // retried rather than lost, and the failure is recorded loudly.
      this.log("run execution threw", {
        run: run.id,
        err: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    if (result.outcome === "aborted") {
      // Cancelled work: leave the lease to lapse. Recording a failure here would
      // stamp a lie into the audit trail.
      this.log("run aborted, lease left to expire", { run: run.id, reason: result.reason });
      return;
    }

    try {
      await this.deps.finish(run, job, result);
    } catch (error) {
      // A failed write-back must not become an unhandled rejection either: the
      // lease lapses and the run is retried.
      this.log("failed to record run outcome", {
        run: run.id,
        err: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    this.log("run finished", {
      run: run.id,
      outcome: result.outcome,
      httpStatus: result.httpStatus,
    });
  }
}

export function createWorkerId(): string {
  return `worker-${Math.random().toString(36).slice(2, 10)}`;
}