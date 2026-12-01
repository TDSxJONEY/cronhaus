/**
 * The read-only twin of `actions.ts`, used by static demo builds.
 *
 * A `DEMO_MODE` export is deployed to a CDN, and a CDN has no Node server to run
 * a server action on — so Next refuses to build one at all. `next.config.ts`
 * swaps this module in wherever the actions module is imported, which keeps the
 * real one out of the export graph instead of shipping code that cannot run.
 *
 * Every entry refuses rather than pretending. A demo button that silently does
 * nothing teaches a visitor the wrong thing about the product.
 */

import type { JobCreateInput } from "../lib/api.js";
import { FIXTURE_JOBS, FIXTURE_STATS } from "../lib/fixtures.js";
import type { ActionResult, CreateJobResult } from "./actions.js";

const REFUSAL = "This is a static demo — it is read-only. Start a real stack to make changes.";

export async function createJobAction(_input: JobCreateInput): Promise<CreateJobResult> {
  return { ok: false, message: REFUSAL, fields: [] };
}

export async function runJobNow(_jobId: string): Promise<ActionResult> {
  return { ok: false, message: REFUSAL };
}

export async function replayDeadRun(_runId: string): Promise<ActionResult> {
  return { ok: false, message: REFUSAL };
}

export async function getShellData(): Promise<{ jobs: readonly typeof FIXTURE_JOBS[number][]; deadLetterDepth: number }> {
  return { jobs: FIXTURE_JOBS, deadLetterDepth: FIXTURE_STATS.deadLetterDepth };
}

export async function setJobEnabled(_jobId: string, _enabled: boolean): Promise<ActionResult> {
  return { ok: false, message: REFUSAL };
}

export async function updateJobAction(_id: string, _input: Partial<JobCreateInput>): Promise<CreateJobResult> {
  return { ok: false, message: REFUSAL, fields: [] };
}

export async function deleteJobAction(_jobId: string): Promise<ActionResult> {
  return { ok: false, message: REFUSAL };
}