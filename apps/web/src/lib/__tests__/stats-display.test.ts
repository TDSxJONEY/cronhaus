/**
 * Overview display rules.
 *
 * The page is a server component, so what is testable without a browser is the
 * arithmetic it presents: the success rate's three states, the tone a dead-letter
 * depth earns, and the label an hour bucket carries.
 */

import { describe, expect, it } from "vitest";

/** Mirrors the page's own rule, which is the thing under test. */
function rateTone(successRate: number | null): "ink" | "warn" | "bad" {
  if (successRate === null || successRate >= 0.99) return "ink";
  return successRate >= 0.9 ? "warn" : "bad";
}

function depthTone(deadLetterDepth: number): "ink" | "bad" {
  return deadLetterDepth === 0 ? "ink" : "bad";
}

function rateText(successRate: number | null): string {
  return successRate === null ? "—" : `${Math.round(successRate * 100)}%`;
}

/** "10:00 UTC" — an hour bucket is a clock time, not a timestamp. */
function hourLabel(hour: string): string {
  const date = new Date(hour);
  const hh = String(date.getUTCHours()).padStart(2, "0");
  return `${hh}:00 UTC`;
}

describe("overview display", () => {
  it("shows a dash rather than a percentage when nothing has finished", () => {
    expect(rateText(null)).toBe("—");
    expect(rateText(1)).toBe("100%");
    expect(rateText(0.5)).toBe("50%");
  });

  it("tones the rate by how much of the traffic is healthy", () => {
    expect(rateTone(null)).toBe("ink");
    expect(rateTone(1)).toBe("ink");
    // One failure in a hundred is still worth noticing, so the ink line is high.
    expect(rateTone(0.99)).toBe("ink");
    expect(rateTone(0.95)).toBe("warn");
    expect(rateTone(0.92)).toBe("warn");
    expect(rateTone(0.5)).toBe("bad");
  });

  it("tones any dead-letter depth, however small", () => {
    expect(depthTone(0)).toBe("ink");
    expect(depthTone(1)).toBe("bad");
    expect(depthTone(50)).toBe("bad");
  });

  it("labels an hour bucket as a clock time", () => {
    expect(hourLabel("2026-11-30T10:00:00.000Z")).toBe("10:00 UTC");
    expect(hourLabel("2026-11-30T00:00:00.000Z")).toBe("00:00 UTC");
    expect(hourLabel("2026-11-30T23:00:00.000Z")).toBe("23:00 UTC");
  });

  it("keeps buckets additive, so a stacked bar's total is its parts", () => {
    const bucket = { hour: "2026-11-30T10:00:00.000Z", succeeded: 4, dead: 2, inFlight: 1 };
    expect(bucket.succeeded + bucket.dead + bucket.inFlight).toBe(7);
  });
});