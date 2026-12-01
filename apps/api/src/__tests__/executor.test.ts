/**
 * Executor tests run against a real loopback HTTP server — no network, no
 * mocks of fetch: timeouts, aborts, and previews are exactly the behaviours that
 * only exist against a live socket.
 */

import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executeTarget, InvalidTargetUrlError, readPreview, serializeBody } from "../worker/executor.js";

let server: Server;
let baseUrl: string;

type Handler = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void;
let handler: Handler = (_req, res) => res.writeHead(200).end("ok");

beforeAll(async () => {
  server = createServer((req, res) => handler(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
    // The shutdown-abort test leaves a socket open on purpose. Without closing
    // idle connections here, `server.close()` waits forever for the target that
    // never responds and the suite fails on a teardown hook rather than a test.
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

const target = (path: string): string => `${baseUrl}${path}`;

describe("serializeBody", () => {
  it("passes strings through and JSON-encodes objects", () => {
    expect(serializeBody("raw")).toEqual({ body: "raw", contentType: null });
    expect(serializeBody({ a: 1 })).toEqual({ body: '{"a":1}', contentType: "application/json" });
    expect(serializeBody(null)).toEqual({ body: undefined, contentType: null });
  });
});

describe("executeTarget", () => {
  it("records a 2xx as succeeded with a preview", async () => {
    handler = (_req, res) => res.writeHead(200, { "content-type": "text/plain" }).end("pong");
    const result = await executeTarget({
      targetUrl: target("/ping"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 2000,
      previewBytes: 2048,
    });
    expect(result).toMatchObject({ outcome: "succeeded", httpStatus: 200 });
    if (result.outcome === "succeeded") expect(result.responsePreview).toBe("pong");
  });

  it("sends method, headers, and body to the target", async () => {
    let seen: { method?: string | undefined; headers: unknown; body: string } | undefined;
    handler = (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        seen = { method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() };
        res.writeHead(200).end("ok");
      });
    };
    await executeTarget({
      targetUrl: target("/echo"),
      method: "POST",
      headers: { "X-Token": "abc" },
      body: { hello: "world" },
      timeoutMs: 2000,
      previewBytes: 2048,
    });
    expect(seen?.method).toBe("POST");
    expect((seen?.headers as Record<string, string>)["x-token"]).toBe("abc");
    expect(seen?.body).toBe('{"hello":"world"}');
  });

  it("caps the preview at previewBytes", async () => {
    handler = (_req, res) => res.writeHead(200).end("x".repeat(10_000));
    const result = await executeTarget({
      targetUrl: target("/big"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 2000,
      previewBytes: 16,
    });
    if (result.outcome !== "succeeded") throw new Error("expected success");
    expect(result.responsePreview).toHaveLength(16);
  });

  it("classifies 5xx as retryable", async () => {
    handler = (_req, res) => res.writeHead(503).end("unavailable");
    const result = await executeTarget({
      targetUrl: target("/flaky"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 2000,
      previewBytes: 2048,
    });
    expect(result.outcome).toBe("retryable");
    if (result.outcome === "retryable") expect(result.errorKind).toBe("http_5xx");
  });

  it("classifies 4xx as final — a client error does not self-heal", async () => {
    handler = (_req, res) => res.writeHead(404).end("nope");
    const result = await executeTarget({
      targetUrl: target("/missing"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 2000,
      previewBytes: 2048,
    });
    expect(result.outcome).toBe("final");
    if (result.outcome === "final") expect(result.errorKind).toBe("http_4xx");
  });

  it("classifies a slow target as a timeout, retryable", async () => {
    handler = (_req, res) => setTimeout(() => res.writeHead(200).end("late"), 2000);
    const result = await executeTarget({
      targetUrl: target("/slow"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 50,
      previewBytes: 2048,
    });
    expect(result.outcome).toBe("retryable");
    if (result.outcome === "retryable") {
      expect(result.errorKind).toBe("timeout");
      expect(result.errorMessage).toContain("50ms");
    }
    expect(result.durationMs).toBeLessThan(1000);
  });

  it("classifies a dead port as a network error", async () => {
    const result = await executeTarget({
      targetUrl: "http://127.0.0.1:1/nope",
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 2000,
      previewBytes: 2048,
    });
    expect(result.outcome).toBe("retryable");
    if (result.outcome === "retryable") {
      expect(["network", "dns"]).toContain(result.errorKind);
    }
  });

  it("distinguishes a shutdown abort from a timeout", async () => {
    const controller = new AbortController();
    const pending = executeTarget({
      targetUrl: target("/hangs"),
      method: "GET",
      headers: {},
      body: null,
      timeoutMs: 5000,
      previewBytes: 2048,
      shutdownSignal: controller.signal,
    });
    handler = (_req, res) => {
      // never responds
      void res;
    };
    setTimeout(() => controller.abort(), 30);
    const result = await pending;
    expect(result).toMatchObject({ outcome: "aborted", reason: "shutdown" });
  });

  it("rejects a non-http target before any socket is opened", async () => {
    await expect(
      executeTarget({
        targetUrl: target("/x").replace("http", "ftp"),
        method: "GET",
        headers: {},
        body: null,
        timeoutMs: 1000,
        previewBytes: 2048,
      }),
    ).rejects.toThrow(InvalidTargetUrlError);
  });
});

describe("readPreview", () => {
  it("returns an empty string for a zero cap and a null body", async () => {
    const response = new Response(null, { status: 200 });
    expect(await readPreview(response, 0)).toBe("");
    expect(await readPreview(new Response("hi", { status: 200 }), 0)).toBe("");
  });
});