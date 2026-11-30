/**
 * Key management.
 *
 * Creating and revoking keys is a read of the trust boundary, so it sits behind
 * auth like everything else: a key is required to make another key, which is what
 * stops a fresh deploy with no keys from being fillable by whoever reaches it
 * first. The first key comes from the environment (see config.apiKeys).
 */

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { Pool } from "pg";
import { createApiKey, listApiKeys, revokeApiKey } from "../../auth/keys.js";
import { uuidSchema } from "../schemas.js";
import { sendApiError } from "../errors.js";

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const apiKeysRoutes: FastifyPluginAsync<{ pool: Pool }> = async (app, options) => {
  const pool = options.pool;

  /** Keys list safely: digests only, never the key itself. */
  app.get("/v1/api-keys", async () => ({ keys: await listApiKeys(pool) }));

  /**
   * Create a key. The plaintext is in this response and nowhere else — the row
   * stores its digest, so a second read cannot recover it.
   */
  app.post("/v1/api-keys", async (request, reply) => {
    const input = createSchema.parse(request.body);
    const issued = await createApiKey(pool, { name: input.name });
    reply.code(201).send({
      key: issued.key,
      warning: "Store this key now; it is not retrievable afterwards.",
    });
  });

  app.delete<{ Params: { id: string } }>("/v1/api-keys/:id", async (request, reply) => {
    const id = uuidSchema.parse(request.params.id);
    const revoked = await revokeApiKey(pool, id);
    if (!revoked) {
      sendApiError(reply, 404, "not_found", `key ${id} not found or already revoked`);
      return;
    }
    reply.send({ revoked: true });
  });
};