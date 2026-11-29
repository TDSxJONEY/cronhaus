/**
 * Built-in job templates.
 *
 * Templates are a catalogue, not a resource: they have no lifecycle, no ids in
 * the database, and no writes. Reading them is all there is, which is what keeps
 * "one-click onboarding" a pure read path.
 */

import type { FastifyPluginAsync } from "fastify";
import {
  JOB_TEMPLATES,
  findTemplate,
  type JobTemplate,
  type ResolvedJobTemplate,
} from "../../seed/templates.js";
import { resolveTargetUrl } from "../../seed/demo.js";
import { sendApiError } from "../errors.js";

export interface TemplatesRoutesOptions {
  readonly baseUrl: string;
}

/**
 * Resolve a template's target path into an absolute URL.
 *
 * The catalogue is written as paths so it stays readable and deployment-agnostic;
 * what a client POSTs must be absolute, or the job it creates would point at a
 * path no worker can fetch.
 */
export function resolveTemplate(template: JobTemplate, baseUrl: string): ResolvedJobTemplate {
  const { targetPath, ...job } = template.job;
  return {
    ...template,
    job: { ...job, targetUrl: resolveTargetUrl(baseUrl, targetPath) },
  };
}

export const templatesRoutes: FastifyPluginAsync<TemplatesRoutesOptions> = async (app, options) => {
  const resolve = (template: JobTemplate): ResolvedJobTemplate =>
    resolveTemplate(template, options.baseUrl);

  /** Every template as a ready-to-post job payload, so creating one is a copy. */
  app.get("/v1/templates", async () => ({ templates: JOB_TEMPLATES.map(resolve) }));

  app.get<{ Params: { id: string } }>("/v1/templates/:id", async (request, reply) => {
    const template = findTemplate(request.params.id);
    if (template === undefined) {
      sendApiError(reply, 404, "not_found", `template ${request.params.id} not found`);
      return;
    }
    reply.send({ template: resolve(template) });
  });
};