import { describe, expect, it } from "vitest";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { resolveTemplate } from "../http/routes/templates.js";
import { JOB_TEMPLATES, findTemplate } from "../seed/templates.js";

const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });
const pool = createPool(config.databaseUrl);

/** Built with an explicit base URL so the resolved value is deterministic. */
const app = (baseUrl = "http://api.test:4000") =>
  buildServer({ config: { ...config, appBaseUrl: baseUrl }, pool, logger: false });

describe("templates routes", () => {
  it("lists every template as a ready-to-post job payload", async () => {
    const response = await app().inject({ method: "GET", url: "/v1/templates" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.templates).toHaveLength(3);
    expect(body.templates[0].job.scheduleType).toBe("cron");
  });

  it("resolves each target to an absolute URL against the API's base", async () => {
    const response = await app("http://app:4000").inject({ method: "GET", url: "/v1/templates" });
    const templates = response.json().templates;
    for (const template of templates) {
      // A relative target would create a job no worker can execute.
      expect(template.job.targetUrl.startsWith("http://app:4000/")).toBe(true);
      expect(template.job.targetPath).toBeUndefined();
    }
  });

  it("reads one template by id", async () => {
    const response = await app().inject({ method: "GET", url: "/v1/templates/keep-alive" });
    expect(response.statusCode).toBe(200);
    expect(response.json().template.name).toBe("Keep-alive pinger");
  });

  it("404s an unknown template id in the standard envelope", async () => {
    const response = await app().inject({ method: "GET", url: "/v1/templates/nope" });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("not_found");
  });

  it("accepts no writes: templates are a catalogue, not a resource", async () => {
    const post = await app().inject({
      method: "POST",
      url: "/v1/templates",
      payload: { job: { name: "x" } },
    });
    expect(post.statusCode).toBe(404);
  });
});

describe("resolveTemplate", () => {
  it("keeps everything but swaps the path for an absolute URL", () => {
    const template = findTemplate("job-board-alerts")!;
    const resolved = resolveTemplate(template, "http://app:4000");
    expect(resolved.job.targetUrl).toBe("http://app:4000/api/test-sink?status=200");
    expect(resolved.job.method).toBe("POST");
    expect(resolved.job.body).toEqual(template.job.body);
    // The path is gone once resolved: a consumer must not see both.
    expect("targetPath" in resolved.job).toBe(false);
  });

  it("does not double a slash when the base URL has a trailing one", () => {
    const resolved = resolveTemplate(findTemplate("keep-alive")!, "http://app:4000/");
    expect(resolved.job.targetUrl).toBe("http://app:4000/api/test-sink?status=200");
  });

  it("is a pure copy: the catalogue is never mutated", () => {
    const before = JOB_TEMPLATES.map((t) => t.job.targetPath);
    resolveTemplate(findTemplate("dsa-revision")!, "http://somewhere:9999");
    expect(JOB_TEMPLATES.map((t) => t.job.targetPath)).toEqual(before);
  });
});