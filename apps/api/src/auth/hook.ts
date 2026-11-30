/**
 * The auth hook.
 *
 * Off unless keys exist, which is the locked contract: a self-hosted instance on
 * a laptop should answer without a ceremony, and the same binary must be safe to
 * put behind a domain once keys are set (ADR-014).
 *
 * Three routes are deliberately exempt, and each for its own reason rather than
 * for convenience:
 *   /v1/health      — a health check that cannot authenticate is not a health check
 *   /v1/hooks/:token — the token in the URL *is* the bearer secret (ADR-007)
 *   /api/test-sink  — a dummy target that must stay reachable by jobs, which do
 *                     not carry API keys
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { hashApiKey, loadValidKeyHashes, touchApiKey } from "./keys.js";
import { sendApiError } from "../http/errors.js";

export interface AuthOptions {
  readonly pool: Pool;
  /** When true, every request without a valid key is refused. */
  readonly enabled: boolean;
  /** Called with the key's digest, for the audit trail. */
  readonly onAuthenticated?: (digest: string) => void;
}

const EXEMPT_PATTERNS: readonly RegExp[] = [
  /^\/v1\/health$/,
  /^\/v1\/hooks\/[^/]+$/, // the token in the URL is the credential
  /^\/api\/test-sink/, // reached by jobs, which carry no key
];

function isExempt(url: string): boolean {
  return EXEMPT_PATTERNS.some((pattern) => pattern.test(url));
}

/** Bearer token from either conventional header, because both are in the wild. */
function presentedKey(request: FastifyRequest): string | null {
  const header = request.headers.authorization ?? request.headers["x-api-key"];
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const value = match === null ? header.trim() : match[1]!.trim();
  return value === "" ? null : value;
}

export function registerAuth(app: FastifyInstance, options: AuthOptions): void {
  if (!options.enabled) return;

  app.addHook("preHandler", async (request: FastifyRequest, reply: FastifyReply) => {
    if (isExempt(request.url)) return;

    const key = presentedKey(request);
    if (key === null) {
      sendApiError(reply, 401, "unauthorized", "an API key is required");
      return;
    }

    const digest = hashApiKey(key);
    const valid = await loadValidKeyHashes(options.pool);
    if (!valid.has(digest)) {
      sendApiError(reply, 401, "unauthorized", "the API key is not valid");
      return;
    }

    options.onAuthenticated?.(digest);
    void touchApiKey(options.pool, digest, new Date());
  });
}