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

import { ApiRequestError, ApiUnreachableError, createApi, type Job, type JobCreateInput } from "../lib/api.js";

export type ActionResult = { ok: true; message: string } | { ok: false; message: string };

export interface CreateJobResult {
  ok: boolean;
  jobId?: string;
  /** A sentence for the banner under the form. */
  message: string;
  /** Field paths the API rejected, so the form can point at the right inputs. */
  fields: string[];
}

function fieldPaths(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  return details
    .map((detail) => (detail as { path?: unknown }).path)
    .filter((path): path is string => typeof path === "string");
}

/**
 * Create a job.
 *
 * Runs on the server, like replay: the browser never needs to reach the API
 * directly, so the inlined `NEXT_PUBLIC_API_URL` (which names the compose service,
 * e.g. `http://app:4000`) only ever has to resolve from inside this container.
 */
export async function createJobAction(input: JobCreateInput): Promise<CreateJobResult> {
  try {
    const job = await createApi().createJob(input);
    return { ok: true, jobId: job.id, message: "Job created", fields: [] };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message, fields: fieldPaths(error.details) };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable.", fields: [] };
    }
    return { ok: false, message: "Could not create the job.", fields: [] };
  }
}

/**
 * Start a job's run immediately, outside its schedule.
 *
 * No idempotency key, because this is a deliberate action by a person rather than
 * a client retry — a double-click should run twice, not be swallowed. The API
 * accepts an `Idempotency-Key` for callers that DO need the guarantee.
 */
export async function runJobNow(jobId: string): Promise<ActionResult> {
  try {
    const run = await createApi().runJobNow(jobId);
    return { ok: true, message: `Run started (${run.id.slice(0, 8)}).` };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable." };
    }
    return { ok: false, message: "Could not start the run." };
  }
}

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

/**
 * Shell data: jobs for search, dead-letter depth for the nav count.
 *
 * The shell is a client component, but the API key stays server-side — so this
 * is a server action rather than a browser fetch. It is loaded after hydration
 * on purpose: a layout that fetched the API itself would make every route
 * dynamic at build time, which breaks the production build when the API is not
 * running in the build container.
 */
export async function getShellData(): Promise<{ jobs: readonly Job[]; deadLetterDepth: number }> {
  const api = createApi();
  const [jobs, stats] = await Promise.all([api.listJobs(null, 100), api.getStats()]);
  return { jobs: jobs.items, deadLetterDepth: stats.stats.deadLetterDepth };
}

/**
 * Pause or resume a job.
 *
 * A partial update, not a replace: only `enabled` is sent, so pausing a job
 * cannot quietly rewrite the schedule the operator configured. The API
 * recomputes `next_run_at` on resume, which is why this returns no cursor.
 */
export async function setJobEnabled(jobId: string, enabled: boolean): Promise<ActionResult> {
  try {
    await createApi().updateJob(jobId, { enabled });
    return { ok: true, message: enabled ? "Job resumed" : "Job paused" };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable." };
    }
    return { ok: false, message: enabled ? "Could not resume the job." : "Could not pause the job." };
  }
}

/**
 * Update an existing job from the job settings form.
 *
 * This is the missing write behind the v0 job settings view: the API already
 * supports a partial PATCH, and the dashboard needs a server action for it so
 * the API key stays server-side and writes keep one contract. It sends a full
 * field set for the fields the form owns, so an edit is a deliberate replace of
 * those fields rather than a surprise partial update.
 */
export async function updateJobAction(id: string, input: Partial<JobCreateInput>): Promise<CreateJobResult> {
  try {
    await createApi().updateJob(id, input);
    return { ok: true, message: "Job saved", fields: [] };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message, fields: fieldPaths(error.details) };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable.", fields: [] };
    }
    return { ok: false, message: "Could not save the job.", fields: [] };
  }
}

/**
 * Delete a job and its runs.
 *
 * Destructive, so it is only ever called from a confirm dialog. Deletion
 * cascades to runs by schema, which the dialog has to say — an operator
 * deciding whether to delete also decides whether the history goes with it.
 */
export async function deleteJobAction(jobId: string): Promise<ActionResult> {
  try {
    await createApi().deleteJob(jobId);
    return { ok: true, message: "Job deleted" };
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof ApiUnreachableError) {
      return { ok: false, message: "The Cronhaus API is not reachable." };
    }
    return { ok: false, message: "Could not delete the job." };
  }
}