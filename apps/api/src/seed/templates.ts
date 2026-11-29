/**
 * Built-in job templates.
 *
 * Locked decision: onboarding is one-click templates plus seeded history. These
 * three are concrete personal automations (the daily use Cronhaus was built
 * against), not abstract samples — each one is a job an operator would actually
 * run today, which is what makes a gallery worth having.
 */

/**
 * A template's job, as it is stored in the catalogue.
 *
 * `targetPath` is a path on this API, not a URL: the catalogue is
 * deployment-agnostic, and the route that serves it resolves the path against the
 * API's own base URL. Posting a template's job therefore always yields an absolute
 * target, which is the only kind a worker can fetch.
 */
export interface JobTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly job: {
    readonly name: string;
    readonly targetPath: string;
    readonly method: "GET" | "POST";
    readonly scheduleType: "cron";
    readonly cronExpression: string;
    readonly timezone: string;
    readonly timeoutMs: number;
    readonly maxAttempts: number;
    readonly headers: Record<string, string>;
    readonly body: unknown;
  };
}

export const JOB_TEMPLATES: readonly JobTemplate[] = [
  {
    id: "keep-alive",
    name: "Keep-alive pinger",
    description:
      "Pings your free-tier deployments on a schedule so they do not spin down between visits. Point it at anything with a /health route.",
    job: {
      name: "Keep-alive pinger",
      targetPath: "/api/test-sink?status=200",
      method: "GET",
      scheduleType: "cron",
      cronExpression: "*/10 * * * *",
      timezone: "UTC",
      timeoutMs: 10_000,
      maxAttempts: 5,
      headers: {},
      body: null,
    },
  },
  {
    id: "job-board-alerts",
    name: "Job-board alerts to Discord",
    description:
      "Polls a job board or RSS feed and posts new matches into a Discord webhook. Replace the target with your own scraper endpoint.",
    job: {
      name: "Job-board alerts",
      targetPath: "/api/test-sink?status=200",
      method: "POST",
      scheduleType: "cron",
      cronExpression: "*/30 * * * *",
      timezone: "UTC",
      timeoutMs: 15_000,
      maxAttempts: 5,
      headers: { "content-type": "application/json" },
      body: { feed: "https://example.com/jobs.rss", webhook: "https://discord.com/api/webhooks/..." },
    },
  },
  {
    id: "dsa-revision",
    name: "DSA revision reminders",
    description:
      "A daily nudge to revise a topic, posted to whatever endpoint you like. The schedule is the revision cadence, not the reminder text.",
    job: {
      name: "DSA revision",
      targetPath: "/api/test-sink?status=200",
      method: "POST",
      scheduleType: "cron",
      cronExpression: "0 9 * * 1-5",
      timezone: "Asia/Kolkata",
      timeoutMs: 10_000,
      maxAttempts: 3,
      headers: {},
      body: { topic: "dynamic programming", deck: "blind-75" },
    },
  },
];

export function findTemplate(id: string): JobTemplate | undefined {
  return JOB_TEMPLATES.find((template) => template.id === id);
}

/** A template with its target resolved to an absolute URL, ready to be posted. */
export interface ResolvedJobTemplate extends Omit<JobTemplate, "job"> {
  readonly job: Omit<JobTemplate["job"], "targetPath"> & { readonly targetUrl: string };
}
