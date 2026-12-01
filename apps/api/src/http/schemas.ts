/**
 * Request validation for the HTTP surface (Zod, per the locked stack).
 *
 * Everything a client can send is defined here, once: routes parse, the
 * repository trusts. Schedule shape is enforced by the same rules the database
 * CHECK encodes in migrations/001_jobs.sql, so a bad payload never reaches SQL
 * as a constraint violation.
 */

import { z } from "zod";
import { isValidCron } from "@cronhaus/core";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
export const SCHEDULE_TYPES = ["cron", "once", "webhook"] as const;

export const uuidSchema = z.uuid();

/** The built-in dummy target (ADR-008): a stateless echo with a failure dial. */
export const testSinkQuerySchema = z.object({
  status: z.coerce.number().int().min(100).max(599).optional(),
  failRate: z.coerce.number().min(0).max(1).optional(),
  delayMs: z.coerce.number().int().min(0).max(30000).default(0),
});

export type TestSinkQuery = z.output<typeof testSinkQuerySchema>;

/** http/https only — a job target that speaks anything else is a config mistake. */
const httpUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => /^https?:\/\//.test(value) && z.url().safeParse(value).success, {
    message: "must be an http(s) URL",
  });

const jobFields = {
  name: z.string().trim().min(1).max(200),
  targetUrl: httpUrlSchema,
  method: z.enum(HTTP_METHODS),
  headers: z.record(z.string().min(1), z.string()),
  body: z.unknown(),
  scheduleType: z.enum(SCHEDULE_TYPES),
  cronExpression: z.string().max(255).nullable(),
  timezone: z.string().min(1).max(64),
  runAt: z.iso.datetime({ offset: true }).nullable(),
  timeoutMs: z.int().min(100).max(600_000),
  maxAttempts: z.int().min(1).max(20),
  backoff: z.object({
    baseMs: z.int().min(1000).max(60_000),
    factor: z.number().min(1).max(10),
    maxMs: z.int().min(60_000).max(3_600_000),
    jitter: z.enum(["none", "full"]),
  }),
  concurrencyLimit: z.int().min(1).max(50),
  /** Null and absent both mean "no limit", which is the default for every job. */
  rateLimitPerSecond: z.number().min(0.000001).max(10_000).nullable().optional(),
  /**
   * Where to POST a failure alert. Optional, and off unless set: an alert the
   * operator did not ask for is noise, not a feature (ADR-016).
   */
  alertWebhookUrl: z.url({ protocol: /^https?:$/ }).max(2048).nullable().optional(),
  enabled: z.boolean(),
};

const BACKOFF_DEFAULTS = {
  baseMs: 30_000,
  factor: 4,
  maxMs: 3_600_000,
  jitter: "full",
} as const;

const createDefaults = {
  method: z.enum(HTTP_METHODS).default("POST"),
  headers: z.record(z.string().min(1), z.string()).default({}),
  body: z.unknown().nullish().default(null),
  scheduleType: z.enum(SCHEDULE_TYPES).default("cron"),
  cronExpression: z.string().max(255).nullable().default(null),
  timezone: z.string().min(1).max(64).default("UTC"),
  runAt: z.iso.datetime({ offset: true }).nullable().default(null),
  timeoutMs: z.int().min(100).max(600_000).default(30_000),
  maxAttempts: z.int().min(1).max(20).default(5),
  rateLimitPerSecond: z.number().min(0.000001).max(10_000).nullish().default(null),
  alertWebhookUrl: z.url({ protocol: /^https?:$/ }).max(2048).nullish().default(null),
  backoff: z
    .object({
      baseMs: z.int().min(1000).max(60_000),
      factor: z.number().min(1).max(10),
      maxMs: z.int().min(60_000).max(3_600_000),
      jitter: z.enum(["none", "full"]),
    })
    .default(() => BACKOFF_DEFAULTS),
  concurrencyLimit: z.int().min(1).max(50).default(1),
  enabled: z.boolean().default(true),
};

/** Methods that cannot carry a request body (RFC 9110 §9.3.1). */
const BODYLESS_METHODS: readonly string[] = ["GET", "HEAD"];

/**
 * Why this method and this body cannot coexist, or null when they can.
 *
 * A body on a GET or HEAD is a contradiction rather than a preference: the
 * runtime refuses to send it, so every attempt fails with "Request with
 * GET/HEAD method cannot have body" and the run is retried into the
 * dead-letter queue for a mistake that was fully visible when the job was
 * written. Refuse it at the edge instead of burning the attempt budget on it.
 */
export function methodBodyConflict(method: string | undefined, body: unknown): string | null {
  if (method === undefined || !BODYLESS_METHODS.includes(method)) return null;
  if (body === null || body === undefined) return null;
  return `a ${method} request cannot carry a body`;
}

function refineMethodBody(
  value: { method?: string | undefined; body?: unknown },
  ctx: z.RefinementCtx,
): void {
  // Only judged when the payload itself settles the method: a partial update
  // carrying one half of the pair has to be checked against the stored job,
  // which the PATCH route does.
  if (value.method === undefined) return;
  const conflict = methodBodyConflict(value.method, value.body);
  if (conflict !== null) {
    ctx.addIssue({ code: "custom", path: ["body"], message: conflict });
  }
}

/** Cron + timezone must parse and resolve — croner surfaces a bad zone late. */
function refineSchedule(value: {
  scheduleType: string;
  cronExpression: string | null;
  timezone: string;
  runAt: string | null;
}, ctx: z.RefinementCtx): void {
  if (value.scheduleType === "cron") {
    if (value.cronExpression === null) {
      ctx.addIssue({ code: "custom", path: ["cronExpression"], message: "required for cron jobs" });
      return;
    }
    if (!isValidCron(value.cronExpression, value.timezone)) {
      ctx.addIssue({
        code: "custom",
        path: ["cronExpression"],
        message: "not a valid cron expression for this timezone",
      });
    }
  } else if (value.cronExpression !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["cronExpression"],
      message: `only valid for cron jobs, not ${value.scheduleType}`,
    });
  }

  if (value.scheduleType === "once") {
    if (value.runAt === null) {
      ctx.addIssue({ code: "custom", path: ["runAt"], message: "required for one-off jobs" });
    } else if (new Date(value.runAt).getTime() <= Date.now()) {
      ctx.addIssue({ code: "custom", path: ["runAt"], message: "must be in the future" });
    }
  } else if (value.runAt !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["runAt"],
      message: `only valid for one-off jobs, not ${value.scheduleType}`,
    });
  }
}

export const jobCreateSchema = z
  .object({ ...jobFields, ...createDefaults })
  .superRefine(refineSchedule)
  .superRefine(refineMethodBody);

export const jobUpdateSchema = z
  .object(jobFields)
  .partial()
  .superRefine((value, ctx) => {
    // Only the fields being replaced are re-validated: a partial update must not
    // re-litigate fields the client never sent.
    if (value.scheduleType === "cron" || value.cronExpression !== undefined) {
      refineSchedule(
        {
          scheduleType: value.scheduleType ?? "cron",
          cronExpression: value.cronExpression ?? null,
          timezone: value.timezone ?? "UTC",
          runAt: value.runAt ?? null,
        },
        ctx,
      );
    } else if (value.scheduleType === "once" || value.runAt !== undefined) {
      refineSchedule(
        {
          scheduleType: value.scheduleType ?? "once",
          cronExpression: value.cronExpression ?? null,
          timezone: value.timezone ?? "UTC",
          runAt: value.runAt ?? null,
        },
        ctx,
      );
    }

    refineMethodBody(value, ctx);
  });

export type JobCreateInput = z.output<typeof jobCreateSchema>;
export type JobUpdateInput = z.output<typeof jobUpdateSchema>;
