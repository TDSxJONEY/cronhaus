"use server";

/**
 * Server actions — the only way the dashboard mutates.
 *
 * The browser never talks to the API directly, so no CORS policy is needed and
 * none can be widened by mistake: every write goes through the Node server that
 * already holds the API client. A failed replay comes back as a value rather than
 * a thrown error, because the button that triggered it has to say what went wrong
 * in the same place it was clicked.
 */

import { ApiRequestError, ApiUnreachableError, createApi } from "../lib/api.js";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

export async function replayDeadRun(runId: string): Promise<ActionResult> {
  try {
    const run = await createApi().replayRun(runId);
    return { ok: true, message: `Replayed as a new run (attempt ${run.attempt + 1})` };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable." };
    }
    return { ok: false, message: "Replay failed unexpectedly." };
  }
}