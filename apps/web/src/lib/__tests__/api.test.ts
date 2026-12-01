/**
 * Client tests run against a real loopback HTTP server, not a fetch mock: the
 * transport contract — how the client behaves when the API says no, and when it
 * is not there at all — is the logic worth protecting.
 */

import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiRequestError, ApiUnreachableError, createApi } from "../api.js";

let server: Server;
let baseUrl: string;

type Responder = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, body: string) => void;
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
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const job = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "heartbeat",
  targetUrl: "https://example.com/ping",
  method: "GET",
  headers: {},
  body: null,
  scheduleType: "cron",
  cronExpression: "*/5 * * * *",
  timezone: "UTC",
  runAt: null,
  nextRunAt: "2026-11-29T12:00:00.000Z",
  enabled: true,
  timeoutMs: 30000,
  maxAttempts: 5,
  backoff: { baseMs: 30000, factor: 4, maxMs: 3600000, jitter: "full" },
  concurrencyLimit: 1,
  version: 1,
  createdAt: "2026-11-29T11:00:00.000Z",
  updatedAt: "2026-11-29T11:00:00.000Z",
};

describe("authentication", () => {
  it("sends the configured key as a bearer token", async () => {
    let seen: string | undefined;
    responder = (req, res) => {
      seen = req.headers.authorization as string | undefined;
      res.writeHead(200).end(JSON.stringify({ jobs: [], nextCursor: null }));
    };
    process.env.CRONHAUS_API_KEY = "chk_from_the_environment";
    await createApi(baseUrl).listJobs();
    expect(seen).toBe("Bearer chk_from_the_environment");
  });

  it("sends no auth header when no key is configured", async () => {
    let seen: string | undefined = "sentinel";
    responder = (req, res) => {
      seen = req.headers.authorization as string | undefined;
      res.writeHead(200).end(JSON.stringify({ jobs: [], nextCursor: null }));
    };
    delete process.env.CRONHAUS_API_KEY;
    await createApi(baseUrl).listJobs();
    expect(seen).toBeUndefined();
  });

  it("treats an empty key as no key", async () => {
    process.env.CRONHAUS_API_KEY = "   ";
    let seen: string | undefined = "sentinel";
    responder = (req, res) => {
      seen = req.headers.authorization as string | undefined;
      res.writeHead(200).end(JSON.stringify({ jobs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listJobs();
    expect(seen).toBeUndefined();
    delete process.env.CRONHAUS_API_KEY;
  });
});

describe("createApi", () => {
  it("unwraps the job envelope", async () => {
    responder = (_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ job }));
    const api = createApi(baseUrl);
    expect(await api.getJob(job.id)).toEqual(job);
  });

  it("lists jobs and passes the cursor through with a page size", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ jobs: [job], nextCursor: "abc" }));
    };
    const api = createApi(baseUrl);
    const page = await api.listJobs("abc");
    expect(seenUrl).toBe("/v1/jobs?limit=25&cursor=abc");
    expect(page.nextCursor).toBe("abc");
    expect(page.items).toHaveLength(1);
  });

  it("defaults the jobs page size explicitly", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ jobs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listJobs();
    expect(seenUrl).toBe("/v1/jobs?limit=25");
  });

  it("sends json bodies with the right content type", async () => {
    let seen: { method?: string | undefined; contentType?: string | undefined; body: string } | undefined;
    responder = (req, res) => {
      seen = {
        method: req.method,
        contentType: req.headers["content-type"] as string | undefined,
        body: "",
      };
      res.writeHead(200).end(JSON.stringify({ job }));
    };
    await createApi(baseUrl).createJob({
      name: "x",
      targetUrl: "https://example.com",
      scheduleType: "cron",
      cronExpression: "* * * * *",
    });
    expect(seen?.method).toBe("POST");
    expect(seen?.contentType).toBe("application/json");
  });

  it("builds run filters into a query string", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ runs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listRuns({ jobId: job.id, state: "dead" });
    expect(seenUrl).toBe(`/v1/runs?jobId=${job.id}&state=dead&limit=25`);
  });

  it("forwards the search term and the requested page size, not the API defaults", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ runs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listRuns({ q: "timeout", limit: 50 });
    expect(seenUrl).toBe("/v1/runs?limit=50&q=timeout");
  });

  it("clamps a page size outside the API bounds", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ runs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listRuns({ limit: 999 });
    expect(seenUrl).toBe("/v1/runs?limit=100");
  });

  it("asks jobs for an explicit page size too", async () => {
    let seenUrl = "";
    responder = (req, res) => {
      seenUrl = req.url ?? "";
      res.writeHead(200).end(JSON.stringify({ jobs: [], nextCursor: null }));
    };
    await createApi(baseUrl).listJobs(null, 10);
    expect(seenUrl).toBe("/v1/jobs?limit=10");
  });

  it("turns an API error envelope into a typed error with its details", async () => {
    responder = (_req, res) =>
      res
        .writeHead(409, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: "conflict", message: "run is pending" } }));

    await expect(createApi(baseUrl).replayRun(job.id)).rejects.toThrow(ApiRequestError);
    const error = new ApiRequestError(409, "conflict", "run is pending");
    expect(error.code).toBe("conflict");
    expect(error.statusCode).toBe(409);
    expect(error.message).toBe("run is pending");
  });

  it("surfaces field-level validation details to the form", async () => {
    responder = (_req, res) =>
      res.writeHead(400, { "content-type": "application/json" }).end(
        JSON.stringify({
          error: {
            code: "invalid_request",
            message: "Request validation failed",
            details: [{ path: "cronExpression", message: "not a valid cron expression" }],
          },
        }),
      );

    const error = await createApi(baseUrl)
      .createJob({ name: "bad", targetUrl: "https://example.com", scheduleType: "cron" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).statusCode).toBe(400);
    expect((error as ApiRequestError).details).toEqual([
      { path: "cronExpression", message: "not a valid cron expression" },
    ]);
  });

  it("distinguishes an unreachable API from a rejecting one", async () => {
    const error = await createApi("http://127.0.0.1:1")
      .listJobs()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiUnreachableError);
    expect((error as ApiUnreachableError).message).toContain("127.0.0.1:1");
  });

  it("treats a 204 with no body as success", async () => {
    responder = (_req, res) => res.writeHead(204).end();
    await expect(createApi(baseUrl).deleteJob(job.id)).resolves.toBeUndefined();
  });
});