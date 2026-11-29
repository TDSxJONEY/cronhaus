/**
 * Built-in job templates.
 *
 * Templates are a catalogue, not a resource: they have no lifecycle, no ids in
 * the database, and no writes. Reading them is all there is, which is what keeps
 * "one-click onboarding" a pure read path.
 */

import type { FastifyPluginAsync } from "fastify";
import { JOB_TEMPLATES, findTemplate } from "../../seed/templates.js";
import { sendApiError } from "../errors.js";

export const templatesRoutes: FastifyPluginAsync = async (app) => {
  /** Every template as a ready-to-use job payload, so creating one is a copy. */
  app.get("/v1/templates", async () => ({ templates: JOB_TEMPLATES }));

  app.get<{ Params: { id: string } }>("/v1/templates/:id", async (request, reply) => {
    const template = findTemplate(request.params.id);
    if (template === undefined) {
      sendApiError(reply, 404, "not_found", `template ${request.params.id} not found`);
      return;
    }
    reply.send({ template });
  });
};