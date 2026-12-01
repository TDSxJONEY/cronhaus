/**
 * Run-log filter parsing.
 *
 * Pure because it is the part of the runs page that can be wrong in ways an
 * operator would feel: an unknown state silently showing everything, a malformed
 * cursor crashing the page, or a filter that quietly drops itself on the next
 * reload.
 */

import { isRunState, type RunState } from "@cronhaus/core/browser";

export const LIMIT = 25;
export const MAX_LIMIT = 100;

const STATES: readonly RunState[] = ["pending", "running", "succeeded", "dead"];

export interface RunFilters {
  readonly jobId: string | null;
  readonly state: RunState | null;
  readonly cursor: string | null;
  readonly limit: number;
  /** Free-text search over the recorded failure detail. */
  readonly q: string | null;
}

export type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Build the filter set from a URL's query string.
 *
 * Anything unrecognised is ignored rather than rejected: a stale link should show
 * a usable page, not an error. A malformed state is dropped so the log stays
 * readable.
 */
export function parseRunFilters(params: SearchParams): RunFilters {
  const state = first(params.state);
  const jobId = first(params.jobId);
  const rawLimit = first(params.limit);
  const cursor = first(params.cursor);
  const q = first(params.q);

  let limit = LIMIT;
  if (rawLimit !== undefined && rawLimit !== "") {
    const parsed = Number(rawLimit);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_LIMIT) {
      limit = parsed;
    }
  }

  return {
    jobId: jobId === undefined || jobId === "" ? null : jobId,
    state: state !== undefined && isRunState(state) ? state : null,
    cursor: cursor === undefined || cursor === "" ? null : cursor,
    q: q === undefined || q === "" ? null : q,
    limit,
  };
}

/** The inverse: build a query string that will parse back into these filters. */
export function toSearchParams(filters: RunFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.jobId !== null) params.set("jobId", filters.jobId);
  if (filters.state !== null) params.set("state", filters.state);
  if (filters.limit !== LIMIT) params.set("limit", String(filters.limit));
  if (filters.cursor !== null) params.set("cursor", filters.cursor);
  if (filters.q !== null) params.set("q", filters.q);
  return params;
}

/** Whether a filter is anything other than "everything", for the clear button. */
export function hasActiveFilters(filters: RunFilters): boolean {
  // The cursor is paging, not filtering. Treating it as a filter put a Clear
  // button on every page past the first, which resets scroll for no reason.
  return filters.jobId !== null || filters.state !== null || filters.q !== null;
}

export { STATES };
