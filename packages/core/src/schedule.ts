/**
 * Cron parsing and next-run computation (pure; croner holds no timers here).
 * The scheduler persists next_run_at in Postgres — this module only answers
 * "when does this expression fire next?", for a timezone.
 */

import { Cron } from "croner";

interface CronOptions {
  timezone?: string;
  paused?: boolean;
}

/** Construct without ever starting a real timer (paused + stopped). */
function withCron<T>(expression: string, timezone: string | undefined, fn: (job: Cron) => T): T {
  const options: CronOptions = { paused: true };
  if (timezone !== undefined) options.timezone = timezone;
  const job = new Cron(expression, options);
  try {
    return fn(job);
  } finally {
    job.stop();
  }
}

export function parseCron(expression: string, timezone?: string): Cron {
  return withCron(expression, timezone, (job) => job);
}

/** Valid by construction AND resolvable — a bad timezone only surfaces at computation time. */
export function isValidCron(expression: string, timezone?: string): boolean {
  try {
    nextRunAt(expression, timezone);
    return true;
  } catch {
    return false;
  }
}

export function nextRunAt(expression: string, timezone?: string, from: Date = new Date()): Date {
  return withCron(expression, timezone, (job) => {
    const next = job.nextRun(from);
    if (next === null) {
      throw new Error(`cron expression has no next run: ${expression}`);
    }
    return next;
  });
}

/** The next N fire times — powers the schedule preview in the job form. */
export function nextRunTimes(
  expression: string,
  timezone: string | undefined,
  count: number,
  from: Date = new Date(),
): Date[] {
  return withCron(expression, timezone, (job) => {
    const runs: Date[] = [];
    let cursor = from;
    while (runs.length < count) {
      const next = job.nextRun(cursor);
      if (next === null) break;
      runs.push(next);
      cursor = next;
    }
    return runs;
  });
}