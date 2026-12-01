import { describe, expect, it } from "vitest";
import { jobCreateSchema, jobUpdateSchema } from "../http/schemas.js";

const future = new Date(Date.now() + 3_600_000).toISOString();

describe("jobCreateSchema", () => {
  it("applies the documented defaults for a cron job", () => {
    const parsed = jobCreateSchema.parse({
      name: "heartbeat",
      targetUrl: "http://localhost:4000/api/test-sink",
      cronExpression: "*/5 * * * *",
    });
    expect(parsed.method).toBe("POST");
    expect(parsed.headers).toEqual({});
    expect(parsed.body).toBeNull();
    expect(parsed.timezone).toBe("UTC");
    expect(parsed.timeoutMs).toBe(30_000);
    expect(parsed.maxAttempts).toBe(5);
    expect(parsed.concurrencyLimit).toBe(1);
    expect(parsed.enabled).toBe(true);
    expect(parsed.backoff).toEqual({ baseMs: 30_000, factor: 4, maxMs: 3_600_000, jitter: "full" });
  });

  it("accepts a webhook job with no schedule", () => {
    const parsed = jobCreateSchema.parse({
      name: "inbound",
      targetUrl: "https://example.com/hook",
      scheduleType: "webhook",
    });
    expect(parsed.scheduleType).toBe("webhook");
    expect(parsed.cronExpression).toBeNull();
  });

  it("rejects a cron job without an expression", () => {
    const result = jobCreateSchema.safeParse({
      name: "broken",
      targetUrl: "https://example.com",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path.join("."))).toContain("cronExpression");
    }
  });

  it("rejects an invalid cron expression and an unresolvable timezone", () => {
    const badCron = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "https://example.com",
      cronExpression: "not a cron",
    });
    expect(badCron.success).toBe(false);

    const badZone = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "https://example.com",
      cronExpression: "*/5 * * * *",
      timezone: "Mars/Olympus",
    });
    expect(badZone.success).toBe(false);
    if (!badZone.success) {
      expect(badZone.error.issues[0]?.path).toContain("cronExpression");
    }
  });

  it("rejects a one-off job without runAt or with a past runAt", () => {
    const missing = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "https://example.com",
      scheduleType: "once",
    });
    expect(missing.success).toBe(false);

    const past = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "https://example.com",
      scheduleType: "once",
      runAt: new Date(Date.now() - 60_000).toISOString(),
    });
    expect(past.success).toBe(false);
    if (!past.success) {
      expect(past.error.issues[0]?.message).toMatch(/must be in the future/);
    }
  });

  it("rejects a non-http target URL", () => {
    const result = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "ftp://example.com",
      cronExpression: "*/5 * * * *",
    });
    expect(result.success).toBe(false);
  });

  it("refuses a body on a method that cannot carry one", () => {
    // Not a preference: the runtime drops the request whole, so every attempt
    // fails and the run is retried into the dead-letter queue for a mistake
    // that was visible at creation time.
    const result = jobCreateSchema.safeParse({
      name: "x",
      targetUrl: "https://example.com",
      cronExpression: "*/5 * * * *",
      method: "GET",
      body: { source: "cronhaus" },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find((i) => i.path.join(".") === "body");
      expect(issue?.message).toBe("a GET request cannot carry a body");
    }

    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        method: "HEAD",
        body: { source: "cronhaus" },
      }).success,
    ).toBe(false);
  });

  it("keeps a body on every method that can carry one", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const result = jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        method,
        body: { source: "cronhaus" },
      });
      expect(result.success).toBe(true);
    }
  });

  it("still accepts a bodiless GET and HEAD job", () => {
    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        method: "GET",
      }).success,
    ).toBe(true);
    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        method: "HEAD",
        body: null,
      }).success,
    ).toBe(true);
  });

  it("enforces the migration's bounds", () => {
    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        timeoutMs: 10,
      }).success,
    ).toBe(false);
    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        maxAttempts: 99,
      }).success,
    ).toBe(false);
    expect(
      jobCreateSchema.safeParse({
        name: "x",
        targetUrl: "https://example.com",
        cronExpression: "*/5 * * * *",
        concurrencyLimit: 0,
      }).success,
    ).toBe(false);
  });
});

describe("jobUpdateSchema", () => {
  it("accepts a partial patch with no schedule fields", () => {
    const parsed = jobUpdateSchema.parse({ name: "renamed" });
    expect(parsed.name).toBe("renamed");
    expect(parsed.scheduleType).toBeUndefined();
  });

  it("validates the schedule only when the client touches it", () => {
    expect(jobUpdateSchema.safeParse({ cronExpression: "bogus" }).success).toBe(false);
    expect(jobUpdateSchema.safeParse({ name: "ok" }).success).toBe(true);
    expect(
      jobUpdateSchema.safeParse({ runAt: new Date(Date.now() - 60_000).toISOString() }).success,
    ).toBe(false);
    expect(
      jobUpdateSchema.safeParse({ runAt: future, scheduleType: "once" }).success,
    ).toBe(true);
  });

  it("judges the method/body pair only when the patch settles the method", () => {
    // A patch carrying the method can be judged on its own.
    expect(
      jobUpdateSchema.safeParse({ method: "GET", body: { a: 1 } }).success,
    ).toBe(false);
    expect(jobUpdateSchema.safeParse({ method: "POST", body: { a: 1 } }).success).toBe(true);

    // A patch carrying only half the pair cannot: the stored method decides,
    // and the PATCH route merges it before writing.
    expect(jobUpdateSchema.safeParse({ body: { a: 1 } }).success).toBe(true);
    expect(jobUpdateSchema.safeParse({ method: "GET" }).success).toBe(true);
  });
});