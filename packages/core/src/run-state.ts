/**
 * Run state machine (pure).
 *
 * Persisted row states only — what a worker *observes* on an attempt is an
 * event, not a state. See migrations/002_runs.sql for why:
 *   pending -> running (claim) -> succeeded
 *                              -> pending  (retryable failure: attempt+1, new scheduled_for)
 *                              -> dead     (attempts exhausted)
 *   running -> pending  (lease expired: reclaimed; the attempt was already burned)
 *
 * Replay is deliberately absent: it never mutates a row, it inserts a new one.
 */

export const RUN_STATES = ["pending", "running", "succeeded", "dead"] as const;
export type RunState = (typeof RUN_STATES)[number];

export const RUN_EVENTS = ["claim", "succeed", "retry", "finalize", "expire"] as const;
export type RunEvent = (typeof RUN_EVENTS)[number];

/** How a single execution attempt ended, as reported by the worker. */
export const ATTEMPT_OUTCOMES = ["succeeded", "retryable", "final"] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

const TRANSITIONS: Record<RunState, Partial<Record<RunEvent, RunState>>> = {
  pending: { claim: "running" },
  running: {
    succeed: "succeeded",
    retry: "pending",
    finalize: "dead",
    expire: "pending",
  },
  succeeded: {},
  dead: {},
};

export function isRunState(value: string): value is RunState {
  return (RUN_STATES as readonly string[]).includes(value);
}

export function canTransition(from: RunState, event: RunEvent): boolean {
  return TRANSITIONS[from][event] !== undefined;
}

export function transition(from: RunState, event: RunEvent): RunState {
  const next = TRANSITIONS[from][event];
  if (next === undefined) {
    throw new Error(`illegal run transition: ${from} --${event}--> ?`);
  }
  return next;
}

/** States no worker will ever touch again (dead is replayable by copy, ADR-003). */
export function isTerminal(state: RunState): boolean {
  return state === "succeeded" || state === "dead";
}

/** Map a worker-reported attempt outcome onto the state machine event. */
export function eventForOutcome(outcome: AttemptOutcome): "succeed" | "retry" | "finalize" {
  switch (outcome) {
    case "succeeded":
      return "succeed";
    case "retryable":
      return "retry";
    case "final":
      return "finalize";
  }
}