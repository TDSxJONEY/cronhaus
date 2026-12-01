import { describe, expect, it } from "vitest";
import {
  hasActiveFilters,
  LIMIT,
  parseRunFilters,
  toSearchParams,
} from "../filters.js";

describe("parseRunFilters", () => {
  it("defaults to everything, sorted newest first", () => {
    expect(parseRunFilters({})).toEqual({ jobId: null, state: null, cursor: null, q: null, limit: LIMIT });
  });

  it("reads a known state and drops an unknown one", () => {
    expect(parseRunFilters({ state: "dead" }).state).toBe("dead");
    // An unknown state must not silently become "show everything".
    expect(parseRunFilters({ state: "zombie" }).state).toBeNull();
  });

  it("accepts a custom limit within bounds and rejects the rest", () => {
    expect(parseRunFilters({ limit: "50" }).limit).toBe(50);
    expect(parseRunFilters({ limit: "0" }).limit).toBe(LIMIT);
    expect(parseRunFilters({ limit: "9999" }).limit).toBe(LIMIT);
    expect(parseRunFilters({ limit: "abc" }).limit).toBe(LIMIT);
  });

  it("treats an empty string as absent", () => {
    expect(parseRunFilters({ jobId: "", cursor: "", state: "", q: "" })).toEqual({
      jobId: null,
      state: null,
      cursor: null,
      q: null,
      limit: LIMIT,
    });
  });

  it("takes the first value of a repeated parameter", () => {
    expect(parseRunFilters({ state: ["dead", "pending"] }).state).toBe("dead");
  });

  it("reads a search term and keeps it in the round trip", () => {
    expect(parseRunFilters({ q: "timeout" }).q).toBe("timeout");
    expect(parseRunFilters({ q: "" }).q).toBeNull();
    const params = toSearchParams({ jobId: null, state: null, cursor: null, q: "503", limit: LIMIT });
    expect(params.get("q")).toBe("503");
    expect(parseRunFilters(Object.fromEntries(params)).q).toBe("503");
  });

  it("round-trips through toSearchParams", () => {
    const filters = { jobId: "job-1", state: "dead" as const, cursor: "abc", q: null, limit: 10 };
    const params = toSearchParams(filters);
    expect(parseRunFilters(Object.fromEntries(params))).toEqual(filters);
  });

  it("omits defaults from the query string so links stay clean", () => {
    const params = toSearchParams({ jobId: null, state: null, cursor: null, q: null, limit: LIMIT });
    expect(params.toString()).toBe("");
  });
});

describe("hasActiveFilters", () => {
  it("is false only for the unfiltered first page", () => {
    expect(hasActiveFilters({ jobId: null, state: null, cursor: null, q: null, limit: LIMIT })).toBe(false);
    expect(hasActiveFilters({ jobId: "j", state: null, cursor: null, q: null, limit: LIMIT })).toBe(true);
    expect(hasActiveFilters({ jobId: null, state: "dead", cursor: null, q: null, limit: LIMIT })).toBe(true);
    expect(hasActiveFilters({ jobId: null, state: null, cursor: null, q: "timeout", limit: LIMIT })).toBe(true);
  });

  it("does not treat paging as a filter", () => {
    // Clear belongs to the filters, not to the scroll position: page two of an
    // unfiltered log must not offer to reset the user's place in it.
    expect(hasActiveFilters({ jobId: null, state: null, cursor: "abc", q: null, limit: LIMIT })).toBe(false);
  });
});
