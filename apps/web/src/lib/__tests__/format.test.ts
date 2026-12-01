import { describe, expect, it } from "vitest";
import {
  attemptLabel,
  errorLabel,
  formatDuration,
  formatRelative,
  formatTimestamp,
  httpStatusTone,
  runStateMeta,
  truncateTarget,
} from "../format.js";

describe("runStateMeta", () => {
  it("maps every persisted state to a label and tone", () => {
    expect(runStateMeta("pending").label).toBe("pending");
    expect(runStateMeta("running").label).toBe("running");
    expect(runStateMeta("running").pulse).toBe(true);
    expect(runStateMeta("succeeded").tone).toBe("ok");
    expect(runStateMeta("dead").tone).toBe("bad");
  });

  it("falls back to pending for an unknown state rather than throwing", () => {
    expect(runStateMeta("bogus").label).toBe("pending");
  });
});

describe("errorLabel", () => {
  it("labels the taxonomy the operator acts on", () => {
    expect(errorLabel("timeout")).toBe("timed out");
    expect(errorLabel("dns")).toBe("dns failure");
    expect(errorLabel("http_5xx")).toBe("target 5xx");
    expect(errorLabel("http_4xx")).toBe("target 4xx");
    expect(errorLabel(null)).toBe("—");
    expect(errorLabel("nonsense")).toBe("unknown error");
  });
});

describe("formatDuration", () => {
  it("reads as an operator reads it", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(890)).toBe("890ms");
    expect(formatDuration(1400)).toBe("1.4s");
    expect(formatDuration(12_400)).toBe("12s");
    expect(formatDuration(123_000)).toBe("2m 03s");
  });
});

describe("formatRelative", () => {
  const now = new Date("2026-11-29T12:00:00.000Z");

  it("counts forward before the fire and backward after", () => {
    expect(formatRelative("2026-11-29T12:05:00.000Z", now)).toBe("in 5m");
    expect(formatRelative("2026-11-29T11:55:00.000Z", now)).toBe("5m ago");
    expect(formatRelative(null, now)).toBe("—");
  });

  it("collapses near-instant differences", () => {
    expect(formatRelative("2026-11-29T12:00:10.000Z", now)).toBe("in a moment");
    expect(formatRelative("2026-11-29T11:59:50.000Z", now)).toBe("just now");
  });

  it("keeps two units at most, and drops minutes for day-scale gaps", () => {
    expect(formatRelative("2026-11-30T18:30:00.000Z", now)).toBe("in 1d 6h");
    expect(formatRelative("2026-11-29T13:45:00.000Z", now)).toBe("in 1h 45m");
  });
});

describe("formatTimestamp", () => {
  it("renders a sortable UTC stamp", () => {
    expect(formatTimestamp("2026-11-29T12:00:00.000Z")).toBe("2026-11-29 12:00:00 UTC");
    expect(formatTimestamp(null)).toBe("—");
  });
});

describe("truncateTarget", () => {
  it("keeps short targets verbatim", () => {
    expect(truncateTarget("https://example.com/ping")).toBe("example.com/ping");
  });

  it("truncates long targets from the front, within the budget", () => {
    const url = "https://example.com/a/very/long/path/that/keeps/going/and/going";
    const truncated = truncateTarget(url, 20);
    expect(truncated).toHaveLength(20);
    expect(truncated.startsWith("…")).toBe(true);
    expect(url.endsWith(truncated.slice(1))).toBe(true);
  });
});

describe("attemptLabel", () => {
  it("shows the budget position, not just the count", () => {
    expect(attemptLabel(2, 5)).toBe("2/5");
  });
});

describe("httpStatusTone", () => {
  it("reserves green for a target that accepted the request", () => {
    expect(httpStatusTone(200)).toBe("success");
    expect(httpStatusTone(204)).toBe("success");
  });

  it("warns on a client refusal and fails on a target error", () => {
    expect(httpStatusTone(404)).toBe("warning");
    expect(httpStatusTone(429)).toBe("warning");
    expect(httpStatusTone(500)).toBe("error");
    expect(httpStatusTone(503)).toBe("error");
  });

  it("stays neutral when there is no status yet", () => {
    expect(httpStatusTone(null)).toBe("muted");
    expect(httpStatusTone(100)).toBe("muted");
  });
});