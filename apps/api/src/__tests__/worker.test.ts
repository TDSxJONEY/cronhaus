/**
 * Worker tests with fakes — the loop, the drain, and the lease rules are all
 * worker behaviour, not database behaviour, so no Postgres is involved.
 */

import { describe, expect, it, vi } from "vitest";
import type { RunRow } from "@cronhaus/core";
import { Worker, type WorkerDeps, type WorkerJob } from "../worker/worker.js";
import type { AttemptResult } from "../worker/executor.js";

function run(id: string, overrides: Partial<RunRow> = {}): RunRow {
  return {
    id,
    jobId: "job-1",
    attempt: 1,
    state: "pending",
    scheduledFor: new Date(),
    startedAt: null,
    finishedAt: null,
    leaseExpiresAt: null,
    lockedBy: "w1",
    durationMs: null,
    httpStatus: null,
    requestSnapshot: null,
    responsePreview: null,
    errorKind: null,
    errorMessage: null,
    createdAt: new Date(),
    ...overrides,
  };
}

const job = {
  run: run("run-1"),
  jobId: "job-1",
  targetUrl: "https://example.com",
  method: "POST",
  headers: {},
  body: null,
  timeoutMs: 1000,
  backoff: { baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" },
  maxAttempts: 5,
} as WorkerJob;

function deps(overrides: Partial<WorkerDeps> = {}): WorkerDeps {
  return {
    claim: async () => [],
    loadJob: async (r) => ({ ...job, run: r }),
    execute: async () => ({ outcome: "succeeded", httpStatus: 200, durationMs: 1, responsePreview: "ok" }),
    finish: async () => undefined,
    log: () => undefined,
    ...overrides,
  };
}

function worker(d: WorkerDeps, options: { idleDelayMs?: number } = {}) {
  return new Worker(
    { id: "w1", concurrency: 4, idleDelayMs: options.idleDelayMs ?? 5, drainTimeoutMs: 1000 },
    d,
  );
}

describe("Worker", () => {
  it("claims, executes, and finishes what it claimed", async () => {
    const finish = vi.fn(async (_run: RunRow, _job: WorkerJob, _result: AttemptResult) => undefined);
    let claims = 0;
    // The queue holds one run: a fake that always returns work would make the
    // worker's repeated claims look like a bug when they are correct behaviour.
    const w = worker(
      deps({
        claim: async () => {
          claims += 1;
          return claims === 1 ? [run("run-1")] : [];
        },
        finish,
      }),
    );

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await w.stop();

    expect(finish).toHaveBeenCalledTimes(1);
    expect(finish.mock.calls[0]![0].id).toBe("run-1");
    expect(finish.mock.calls[0]![2]).toMatchObject({ outcome: "succeeded", httpStatus: 200 });
  });

  it("does not finish an aborted run — the lease is left to lapse", async () => {
    const finish = vi.fn(async (_run: RunRow, _job: WorkerJob, _result: AttemptResult) => undefined);
    const w = worker(
      deps({
        claim: async () => [run("run-1")],
        execute: async () => ({ outcome: "aborted", durationMs: 5, reason: "shutdown" }),
        finish,
      }),
    );

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 25));
    await w.stop();

    expect(finish).not.toHaveBeenCalled();
  });

  it("keeps draining after stop is requested: nothing is abandoned mid-flight", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const finish = vi.fn(async (_run: RunRow, _job: WorkerJob, _result: AttemptResult) => undefined);
    let claims = 0;
    const w = worker(
      deps({
        // The queue holds exactly two runs: while both executions are blocked
        // the pool must not conjure more work to fill its capacity.
        claim: async () => {
          claims += 1;
          return claims === 1 ? [run("run-1"), run("run-2")] : [];
        },
        execute: async () => {
          await gate;
          return { outcome: "succeeded", httpStatus: 200, durationMs: 1, responsePreview: "ok" };
        },
        finish,
      }),
    );

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(w.inFlightCount).toBe(2);

    // stop() returns only once both in-flight runs have recorded their outcome.
    const stopping = w.stop();
    await new Promise((resolve) => setTimeout(resolve, 5));
    release();
    await stopping;

    expect(finish).toHaveBeenCalledTimes(2);
    expect(w.inFlightCount).toBe(0);
  });

  it("stops claiming as soon as stop is requested", async () => {
    const claim = vi.fn(async () => [run("run-1")]);
    const w = worker(deps({ claim }));

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const callsBeforeStop = claim.mock.calls.length;
    await w.stop();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(claim.mock.calls.length).toBe(callsBeforeStop);
  });

  it("tolerates a job that vanished while the run was leased", async () => {
    const finish = vi.fn(async () => undefined);
    const w = worker(
      deps({
        claim: async () => [run("run-1")],
        loadJob: async () => {
          throw new Error("job row deleted");
        },
        finish,
      }),
    );

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 25));
    await w.stop();

    // Nothing was executed and nothing was finished: the run stays leased and is
    // reclaimed when its lease lapses.
    expect(finish).not.toHaveBeenCalled();
  });

  it("passes its own shutdown signal to the executor", async () => {
    let seen: AbortSignal | undefined;
    const w = worker(
      deps({
        claim: async () => [run("run-1")],
        execute: async (_job, signal) => {
          seen = signal;
          return { outcome: "succeeded", httpStatus: 200, durationMs: 1, responsePreview: "ok" };
        },
      }),
    );

    w.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const whileRunning = seen;
    await w.stop();
    expect(whileRunning).toBeInstanceOf(AbortSignal);
    expect((whileRunning as AbortSignal).aborted).toBe(true);
  });
});