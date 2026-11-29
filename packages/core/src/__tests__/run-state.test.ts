import { describe, expect, it } from "vitest";
import {
  ATTEMPT_OUTCOMES,
  RUN_EVENTS,
  RUN_STATES,
  canTransition,
  eventForOutcome,
  isRunState,
  isTerminal,
  transition,
} from "../run-state.js";
import type { RunEvent, RunState } from "../run-state.js";

const LEGAL: Array<[RunState, RunEvent, RunState]> = [
  ["pending", "claim", "running"],
  ["running", "succeed", "succeeded"],
  ["running", "retry", "pending"],
  ["running", "finalize", "dead"],
  ["running", "expire", "pending"],
];

const ILLEGAL: Array<[RunState, RunEvent]> = [
  ["pending", "succeed"],
  ["pending", "expire"],
  ["running", "claim"],
  ["succeeded", "claim"],
  ["succeeded", "retry"],
  ["dead", "claim"],
  ["dead", "finalize"],
];

describe("run state machine", () => {
  it("exposes the persisted states, events, and outcomes", () => {
    expect(RUN_STATES).toEqual(["pending", "running", "succeeded", "dead"]);
    expect(RUN_EVENTS).toEqual(["claim", "succeed", "retry", "finalize", "expire"]);
    expect(ATTEMPT_OUTCOMES).toEqual(["succeeded", "retryable", "final"]);
  });

  it.each(LEGAL)("allows %s --%s--> %s", (from, event, to) => {
    expect(canTransition(from, event)).toBe(true);
    expect(transition(from, event)).toBe(to);
  });

  it.each(ILLEGAL)("rejects %s --%s-->", (from, event) => {
    expect(canTransition(from, event)).toBe(false);
    expect(() => transition(from, event)).toThrow(/illegal run transition/);
  });

  it("marks succeeded and dead terminal", () => {
    expect(isTerminal("succeeded")).toBe(true);
    expect(isTerminal("dead")).toBe(true);
    expect(isTerminal("pending")).toBe(false);
    expect(isTerminal("running")).toBe(false);
  });

  it("maps attempt outcomes onto events", () => {
    expect(eventForOutcome("succeeded")).toBe("succeed");
    expect(eventForOutcome("retryable")).toBe("retry");
    expect(eventForOutcome("final")).toBe("finalize");
  });

  it("rejects non-persisted states like 'failed'", () => {
    expect(isRunState("pending")).toBe(true);
    expect(isRunState("failed")).toBe(false);
  });
});