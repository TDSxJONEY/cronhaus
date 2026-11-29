/**
 * Outbound HTTP executor.
 *
 * Every attempt ends in exactly one of four outcomes (core's AttemptOutcome plus
 * `aborted`): succeeded, retryable, final, or aborted. The classification is the
 * whole point — `error_kind` is what the DLQ and the timeline are built on, so a
 * timeout, a dead DNS name, and a 503 are three different stories, not one
 * "request failed".
 *
 * Aborted is deliberately distinct from every failure: a run the operator (or a
 * shutdown) killed mid-flight is left `running` for its lease to expire, because
 * recording a failure for work we cancelled would be a lie in the audit trail.
 */

import type { ErrorKind, HttpMethod } from "@cronhaus/core";

export type AttemptResult =
  | { outcome: "succeeded"; httpStatus: number; durationMs: number; responsePreview: string }
  | { outcome: "retryable"; httpStatus: number | null; durationMs: number; responsePreview: string | null; errorKind: ErrorKind; errorMessage: string }
  | { outcome: "final"; httpStatus: number | null; durationMs: number; responsePreview: string | null; errorKind: ErrorKind; errorMessage: string }
  | { outcome: "aborted"; durationMs: number; reason: "timeout" | "shutdown" };

export interface ExecuteTargetInput {
  readonly targetUrl: string;
  readonly method: HttpMethod;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly timeoutMs: number;
  readonly previewBytes: number;
  /** Set while the process is draining: in-flight calls are cancelled, not failed. */
  readonly shutdownSignal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
}

export class InvalidTargetUrlError extends Error {
  constructor(readonly url: string) {
    super(`target URL is not http(s): ${url}`);
    this.name = "InvalidTargetUrlError";
  }
}

/** Objects are JSON, strings pass through, nothing else is sent as a string. */
export function serializeBody(body: unknown): { body: string | undefined; contentType: string | null } {
  if (body === null || body === undefined) return { body: undefined, contentType: null };
  if (typeof body === "string") return { body, contentType: null };
  return { body: JSON.stringify(body), contentType: "application/json" };
}

/**
 * Read at most `previewBytes` of the body, then stop.
 * A target returning 500 MB must not become a 500 MB row (RUN_PREVIEW_BYTES).
 */
export async function readPreview(response: Response, previewBytes: number): Promise<string> {
  if (previewBytes <= 0) return "";
  const body = response.body;
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < previewBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value !== undefined) {
        chunks.push(value);
        size += value.byteLength;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const preview = new Uint8Array(Math.min(size, previewBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, preview.byteLength - offset);
    preview.set(chunk.subarray(0, take), offset);
    offset += take;
  }
  return new TextDecoder().decode(preview.subarray(0, previewBytes));
}

function classifyFetchError(error: unknown): { errorKind: ErrorKind; message: string } {
  if (error instanceof Error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
      return { errorKind: "dns", message: `dns lookup failed: ${String(error.message)}` };
    }
    return { errorKind: "network", message: error.message };
  }
  return { errorKind: "unknown", message: String(error) };
}

/** 5xx is the target's own transient fault; 4xx is our request and will not self-heal. */
type ClassifiedStatus =
  | { outcome: "succeeded" }
  | { outcome: "retryable" | "final"; errorKind: ErrorKind; errorMessage: string };

function classifyStatus(status: number): ClassifiedStatus {
  if (status >= 500) {
    return { outcome: "retryable", errorKind: "http_5xx", errorMessage: `target responded ${status}` };
  }
  if (status >= 400) {
    return {
      outcome: "final",
      errorKind: "http_4xx",
      errorMessage: `target rejected the request with ${status}`,
    };
  }
  return { outcome: "succeeded" };
}

export async function executeTarget(input: ExecuteTargetInput): Promise<AttemptResult> {
  const doFetch = input.fetchImpl ?? fetch;
  const now = input.now ?? (() => Date.now());
  const startedAt = now();

  if (!/^https?:\/\//.test(input.targetUrl)) {
    throw new InvalidTargetUrlError(input.targetUrl);
  }

  const timeout = AbortSignal.timeout(input.timeoutMs);
  const signal =
    input.shutdownSignal === undefined
      ? timeout
      : AbortSignal.any([timeout, input.shutdownSignal]);

  const { body, contentType } = serializeBody(input.body);
  const headers: Record<string, string> = { ...input.headers };
  if (contentType !== null && headers["content-type"] === undefined) {
    headers["content-type"] = contentType;
  }

  try {
    const response = await doFetch(input.targetUrl, {
      method: input.method,
      headers,
      redirect: "follow",
      signal,
      ...(body === undefined ? {} : { body }),
    });
    const classified = classifyStatus(response.status);
    const responsePreview = await readPreview(response, input.previewBytes);
    const durationMs = now() - startedAt;
    if (classified.outcome === "succeeded") {
      return { outcome: "succeeded", httpStatus: response.status, durationMs, responsePreview };
    }
    return {
      outcome: classified.outcome,
      httpStatus: response.status,
      durationMs,
      responsePreview,
      errorKind: classified.errorKind,
      errorMessage: classified.errorMessage,
    };
  } catch (error) {
    const durationMs = now() - startedAt;

    if (input.shutdownSignal?.aborted === true) {
      return { outcome: "aborted", durationMs, reason: "shutdown" };
    }
    if (timeout.aborted) {
      return {
        outcome: "retryable",
        httpStatus: null,
        durationMs,
        responsePreview: null,
        errorKind: "timeout",
        errorMessage: `target did not respond within ${input.timeoutMs}ms`,
      };
    }
    const { errorKind, message } = classifyFetchError(error);
    return {
      outcome: "retryable",
      httpStatus: null,
      durationMs,
      responsePreview: null,
      errorKind,
      errorMessage: message,
    };
  }
}