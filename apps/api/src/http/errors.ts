/**
 * One error envelope for the whole API: `{ error: { code, message, details } }`.
 *
 * A client never has to special-case Fastify's default `{ statusCode, error }`
 * shape, and validation failures come back with field-level detail instead of
 * a Postgres constraint error leaking through as a 500.
 */

import type { FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function sendApiError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  const body: ApiErrorBody = { error: { code, message } };
  if (details !== undefined) {
    body.error.details = details;
  }
  reply.code(statusCode).send(body);
}

export function errorHandler(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof ZodError) {
    sendApiError(reply, 400, "invalid_request", "Request validation failed", error.issues.map(
      (issue) => ({ path: issue.path.join("."), message: issue.message }),
    ));
    return;
  }

  const statusCode =
    typeof (error as { statusCode?: unknown }).statusCode === "number"
      ? (error as { statusCode: number }).statusCode
      : 500;

  if (statusCode >= 500) {
    request.log.error({ err: error }, "unhandled request error");
    sendApiError(reply, 500, "internal_error", "Unexpected error");
    return;
  }

  sendApiError(reply, statusCode, "request_rejected", String((error as Error).message ?? error));
}

export function notFoundHandler(request: FastifyRequest, reply: FastifyReply): void {
  sendApiError(reply, 404, "not_found", `Route ${request.method} ${request.url} not found`);
}