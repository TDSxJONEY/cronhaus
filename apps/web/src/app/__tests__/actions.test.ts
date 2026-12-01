/**
 * The server action, driven end to end against a real loopback server.
 *
 * This is the path the form uses, so what matters is that it stays on the server:
 * the assertion that matters most is that the job's target URL travels to the API
 * untouched, because the alternative — calling the API from the browser — is what
 * broke inside Docker, where the baked-in client URL names the container.
 */

import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createJobAction, deleteJobAction, replayDeadRun, setJobEnabled } from "../actions.js";
import type { JobCreateInput } from "../../lib/api.js";

let server: Server;
let baseUrl: string;

type Responder = (
  req: import("node:http").IncomingMessage,
  res: import("node:http").ServerResponse,
  body: string,
) => void;
let responder: Responder = (_req, res) => res.writeHead(200).end();

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => responder(req, res, Buffer.concat(chunks).toString()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  baseUrl = `http://127.0.0.1:${address.port}`;
  process.env.NEXT_PUBLIC_API_URL = baseUrl;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const input: JobCreateInput = {
  name: "from the form",
  targetUrl: "http://app:4000/api/test-sink?status=200",
  method: "GET",
  scheduleType: "cron",
  cronExpression: "*/5 * * * *",
  timezone: "UTC",
  timeoutMs: 30_000,
  maxAttempts: 5,
};

describe("createJobAction", () => {
  it("posts the job to the API and returns its id", async () => {
    let seen: { method?: string | undefined; url?: string | undefined; body: string } | undefined;
    responder = (req, res, body) => {
      seen = { method: req.method, url: req.url, body };
      res.writeHead(201, { "content-type": "application/json" }).end(
        JSON.stringify({ job: { id: "job-1" } }),
      );
    };

    const result = await createJobAction(input);
    expect(result.ok).toBe(true);
    expect(result.jobId).toBe("job-1");
    expect(seen?.method).toBe("POST");
    expect(seen?.url).toBe("/v1/jobs");
    // The target the operator typed must reach the API verbatim — including the
    // compose-service hostname that only resolves inside the container.
    expect(JSON.parse(seen!.body).targetUrl).toBe("http://app:4000/api/test-sink?status=200");
  });

  it("returns field paths for a validation failure", async () => {
    responder = (_req, res) =>
      res
        .writeHead(400, { "content-type": "application/json" })
        .end(
          JSON.stringify({
            error: {
              code: "invalid_request",
              message: "Request validation failed",
              details: [
                { path: "cronExpression", message: "not a valid cron expression" },
                { path: "targetUrl", message: "must be an http(s) URL" },
              ],
            },
          }),
        );

    const result = await createJobAction(input);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Request validation failed");
    expect(result.fields).toEqual(["cronExpression", "targetUrl"]);
  });

  it("reports an unreachable API as a sentence, not a thrown error", async () => {
    const previous = process.env.NEXT_PUBLIC_API_URL;
    process.env.NEXT_PUBLIC_API_URL = "http://127.0.0.1:1";
    try {
      const result = await createJobAction(input);
      expect(result.ok).toBe(false);
      expect(result.message).toMatch(/not reachable/);
      expect(result.fields).toEqual([]);
    } finally {
      process.env.NEXT_PUBLIC_API_URL = previous;
    }
  });
});

describe("replayDeadRun", () => {
  it("returns the new attempt for a successful replay", async () => {
    responder = (_req, res) =>
      res.writeHead(201, { "content-type": "application/json" }).end(
        JSON.stringify({ run: { id: "run-2", attempt: 0 } }),
      );
    const result = await replayDeadRun("run-1");
    expect(result.ok).toBe(true);
    expect(result.message).toContain("attempt 1");
  });

  it("explains why a replay was refused", async () => {
    responder = (_req, res) =>
      res
        .writeHead(409, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "conflict", message: "run is pending" } }));
    const result = await replayDeadRun("run-1");
    expect(result.ok).toBe(false);
    expect(result.message).toBe("run is pending");
  });
});

describe("setJobEnabled", () => {
  it("sends only the enabled flag, not a full job replacement", async () => {
    let seen: { method?: string | undefined; url?: string | undefined; body: string } | undefined;
    responder = (req, res, body) => {
      seen = { method: req.method, url: req.url, body };
      res.writeHead(200).end(JSON.stringify({ job: { id: "job-1" } }));
    };

    const result = await setJobEnabled("job-1", false);
    expect(result.ok).toBe(true);
    expect(seen?.method).toBe("PATCH");
    expect(seen?.url).toBe("/v1/jobs/job-1");
    // A partial update: pausing must not rewrite the schedule the operator set.
    expect(JSON.parse(seen!.body)).toEqual({ enabled: false });
  });

  it("reports an API rejection as a sentence", async () => {
    responder = (_req, res) =>
      res
        .writeHead(409, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "conflict", message: "job is running" } }));
    const result = await setJobEnabled("job-1", true);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("job is running");
  });
});

describe("deleteJobAction", () => {
  it("deletes by id and reports success", async () => {
    let seen: { method?: string | undefined; url?: string | undefined } | undefined;
    responder = (req, res) => {
      seen = { method: req.method, url: req.url };
      res.writeHead(204).end();
    };

    const result = await deleteJobAction("job-1");
    expect(result.ok).toBe(true);
    expect(seen?.method).toBe("DELETE");
    expect(seen?.url).toBe("/v1/jobs/job-1");
  });

  it("does not claim success when the API refuses", async () => {
    responder = (_req, res) =>
      res
        .writeHead(404, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "not_found", message: "job job-1 not found" } }));
    const result = await deleteJobAction("job-1");
    expect(result.ok).toBe(false);
    expect(result.message).toBe("job job-1 not found");
  });
});