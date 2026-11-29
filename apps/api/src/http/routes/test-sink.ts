/**
 * The built-in dummy target (ADR-008).
 *
 * A first-party, permanent utility: stateless echo plus a dial for status,
 * failure probability, and delay. It exists so a self-hoster can watch retries,
 * backoff, timeouts, and DLQ routing in their first ten minutes with no external
 * service and no network access at all. It is also the default seed target.
 *
 * It never touches the database: an echo endpoint is not a run, and pretending
 * otherwise would put fake rows in an audit trail that exists to be trusted.
 */

import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { testSinkQuerySchema, type TestSinkQuery } from "../schemas.js";

/** Cap on the echoed body, matching RUN_PREVIEW_BYTES on a run row. */
const PREVIEW_BYTES = 2048;

/**
 * Which status the sink answers with.
 *
 * A `failRate` above zero overrides the explicit `status` while it decides to
 * fail, because a dial that never turns is worse than one that lies: the operator
 * is here to watch the failure path.
 */
export function resolveTestSinkStatus(query: TestSinkQuery, random: () => number): number {
  if (query.failRate !== undefined && query.failRate > 0 && random() < query.failRate) {
    return 503;
  }
  return query.status ?? 200;
}

export interface TestSinkRoutesOptions {
  readonly random?: () => number;
  readonly previewBytes?: number;
}

export const testSinkRoutes: FastifyPluginAsync<TestSinkRoutesOptions> = async (app, options) => {
  const random = options.random ?? Math.random;
  const previewBytes = options.previewBytes ?? PREVIEW_BYTES;

  const handler = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const query = testSinkQuerySchema.parse(request.query);
    if (query.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, query.delayMs));
    }

    const status = resolveTestSinkStatus(query, random);
    const echoed = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      query: request.query,
      body: request.body ?? null,
      requestId: request.id,
    };
    const payload = JSON.stringify({ ok: status < 400, echoed, ts: new Date().toISOString() });
    reply
      .code(status)
      .header("x-cronhaus-sink", "1")
      .type("application/json")
      .send(payload.slice(0, previewBytes));
  };

  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
    app.route({ method, url: "/api/test-sink", handler });
  }
};