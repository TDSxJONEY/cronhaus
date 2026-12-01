/**
 * Job form defaults and rules.
 *
 * The form is where a job is born, and the API is where it is judged: these two
 * helpers make sure the default a new job starts from is one the API will
 * accept. Keeping them pure and out of the component is what lets them be
 * unit tested without a DOM, and without reimplementing the API's rule here.
 *
 * The rule mirrored is the API's: a GET or HEAD request cannot carry a body
 * (RFC 9110 §9.3.1). A form that prefills one hands the operator a job whose
 * every attempt is guaranteed to fail.
 */

const BODYLESS_METHODS: readonly string[] = ["GET", "HEAD"];

/** The sample body a body-carrying method starts from — friendly, and sendable. */
export const DEFAULT_BODY = '{\n  "source": "cronhaus"\n}';

export interface BodyCapableJob {
  readonly method: string;
  readonly body: unknown;
}

/**
 * What the body textarea should start with.
 *
 * An existing job's body is always shown verbatim, even when the stored
 * combination is itself invalid — the operator has to be able to see the thing
 * they need to delete. A new job only gets the sample when its method can carry
 * one.
 */
export function initialBodyText(job: BodyCapableJob | undefined): string {
  if (job !== undefined && job.body !== null && job.body !== undefined) {
    return JSON.stringify(job.body, null, 2);
  }
  if (job === undefined) return "";
  return BODYLESS_METHODS.includes(job.method) ? "" : DEFAULT_BODY;
}

/**
 * Why this method with this body text is unsendable, or null when it is fine.
 *
 * Empty text means no body, which every method accepts, so only typed text
 * against a bodiless method is a problem.
 */
export function bodyMethodProblem(method: string, bodyText: string): string | null {
  if (!BODYLESS_METHODS.includes(method)) return null;
  if (bodyText.trim() === "") return null;
  return `a ${method} request cannot carry a body`;
}