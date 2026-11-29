import { describe, expect, it } from "vitest";
import { buildServer } from "../server.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";

const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/x", NODE_ENV: "test" });
const pool = createPool(config.databaseUrl);

const app = () => buildServer({ config, pool, logger: false });

describe("templates routes", () => {
  it("lists every template as a ready-to-post job payload", async () => {
    const response = await app().inject({ method: "GET", url: "/v1/templates" });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.templates).toHaveLength(3);
    expect(body.templates[0].job.scheduleType).toBe("cron");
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