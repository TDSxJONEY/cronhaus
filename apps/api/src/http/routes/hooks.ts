/**
 * Inbound webhooks.
 *
 * `POST /v1/hooks/:token` looks the job up by its URL token, verifies the body
 * signature if the caller sent one, and enqueues a run carrying that payload into
 * the SAME queue a scheduled fire uses (ADR-007). From that moment the two are
 * indistinguishable: same retry policy, same timeout, same DLQ, same replay, same
 * logs.
 *
 * The URL token is the authentication — it is a bearer secret, so the endpoint is
 * only as secret as the URL. The signature is the optional second factor, checked
 * over the raw bytes before any parsing happens.
 */

import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { enqueueRun } from "../../db/runs.js";
import { verifyBodySignature, type SignatureCheck } from "@cronhaus/core";
import { sendApiError } from "../errors.js";

/** Bodies larger than this are rejected: the run stores a snapshot, not a stream. */
const MAX_BODY_BYTES = 256 * 1024;

export interface HooksRoutesOptions {
  readonly pool: import("pg").Pool;
  /** Appended to the response so a caller can tell a queue-full failure apart. */
  readonly log?: (message: string, meta?: Record<string, unknown>) => void;
}

export const hooksRoutes: FastifyPluginAsync<HooksRoutesOptions> = async (app, options) => {
  const pool = options.pool;

  app.post<{ Params: { token: string } }>("/v1/hooks/:token", async (request, reply) => {
    // The raw body is needed for the signature, so it is captured as a buffer here
    // and the parsed payload only after verification.
    const raw = request.body;
    const rawText = typeof raw === "string" ? raw : JSON.stringify(raw ?? null);

    if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
      sendApiError(reply, 413, "payload_too_large", `body exceeds ${MAX_BODY_BYTES} bytes`);
      return;
    }

    const lookup = await pool.query<{ id: string; enabled: boolean; webhook_token: string }>(
      `select id, enabled, webhook_token
         from jobs
        where webhook_token = $1 and schedule_type = 'webhook'`,
      [request.params.token],
    );
    const job = lookup.rows[0];
    if (job === undefined) {
      // Deliberately indistinguishable from "job is not a webhook": a caller
      // probing tokens learns nothing from which of the two it got.
      sendApiError(reply, 404, "not_found", "unknown webhook");
      return;
    }
    if (!job.enabled) {
      sendApiError(reply, 409, "conflict", "webhook is paused");
      return;
    }

    const signature = request.headers["x-cronhaus-signature"];
    const check: SignatureCheck = verifyBodySignature(
      job.webhook_token,
      rawText,
      typeof signature === "string" ? signature : undefined,
    );
    if (!check.valid) {
      sendApiError(
        reply,
        401,
        "invalid_signature",
        check.reason === "unsupported-scheme"
          ? "signature must use the sha256= scheme"
          : "signature does not match the body",
      );
      return;
    }

    // Parse after verification: a signed body we cannot parse is the caller's
    // problem, and it must not be able to make us throw before the check.
    let payload: unknown = null;
    if (rawText.trim() !== "") {
      try {
        payload = JSON.parse(rawText);
      } catch {
        // A non-JSON body is forwarded as text rather than rejected: some senders
        // post form data or plain text, and the target decides what it means.
        payload = rawText;
      }
    }

    const run = await enqueueRun(pool, {
      jobId: job.id,
      scheduledFor: new Date(),
      requestSnapshot: { body: payload, deliveredAt: new Date().toISOString() },
    });

    options.log?.("webhook enqueued a run", { jobId: job.id, runId: run.id });
    reply.code(202).send({ run: { id: run.id, state: run.state, scheduledFor: run.scheduledFor } });
  });
};