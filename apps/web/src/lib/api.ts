/**
 * Typed client for the Cronhaus API.
 *
 * One module owns the contract: the base URL, the auth header, the envelope's error
 * shape, and the translation of transport failures into states the UI can render.
 * Keeping it out of the components is what makes the whole surface testable without
 * a browser, and without mocking fetch.
 *
 * The key is read from the environment and sent only from this server: an operator
 * sets it once in the container, and it never reaches the browser bundle — which is
 * the only way a key can be provisioned to a Next.js app without exposing it.
 */

const DEFAULT_API_URL = "http://localhost:4000";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export class ApiRequestError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** A failure to reach the API at all — distinct from the API saying no. */
export class ApiUnreachableError extends Error {
  constructor(readonly url: string, cause: unknown) {
    super(`cannot reach the Cronhaus API at ${url}`);
    this.name = "ApiUnreachableError";
    this.cause = cause;
  }
}

/**
 * Whether the API said "this row does not exist" rather than "I could not answer".
 *
 * A dashboard that reports an outage as a 404 sends the operator looking for a
 * deleted job instead of a stopped container.
 */
export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.statusCode === 404;
}

export interface Job {
  id: string;
  name: string;
  targetUrl: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  scheduleType: "cron" | "once" | "webhook";
  cronExpression: string | null;
  /** The secret URL segment for inbound webhooks. Null for every other job. */
  webhookToken: string | null;
  /** Where to POST a failure alert. Null means no alert (ADR-016). */
  alertWebhookUrl: string | null;
  timezone: string;
  runAt: string | null;
  nextRunAt: string | null;
  enabled: boolean;
  timeoutMs: number;
  maxAttempts: number;
  backoff: { baseMs: number; factor: number; maxMs: number; jitter: "none" | "full" };
  concurrencyLimit: number;
  /** Requests per second this job may make. Null means unpaced. */
  rateLimitPerSecond: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Run {
  id: string;
  jobId: string;
  attempt: number;
  state: "pending" | "running" | "succeeded" | "dead";
  scheduledFor: string;
  startedAt: string | null;
  finishedAt: string | null;
  leaseExpiresAt: string | null;
  lockedBy: string | null;
  durationMs: number | null;
  httpStatus: number | null;
  requestSnapshot: unknown;
  responsePreview: string | null;
  errorKind: string | null;
  errorMessage: string | null;
  createdAt: string;
  /**
   * The job this run belongs to, when the API joins it in.
   *
   * A client that joins page one of `/v1/jobs` on its own reads "deleted" for
   * every job past that page, which is why this travels with the run instead.
   */
  jobName?: string | null;
  /** The job's configured attempt budget, so `3/5` can be told from `3/3`. */
  maxAttempts?: number | null;
}

export interface Page<T> {
  items: readonly T[];
  nextCursor: string | null;
}

/**
 * The page size the dashboard asks for when a list does not say otherwise.
 *
 * The API has its own default, but a client that never states its intent can
 * silently disagree with the pagination controls it renders — which is how a
 * page size of 25 became a page size of 20 once before.
 */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export interface Stats {
  activeJobs: number;
  runs24h: number;
  succeeded24h: number;
  terminal24h: number;
  /** Null while nothing has finished in the window. */
  successRate: number | null;
  deadLetterDepth: number;
  buckets: readonly { hour: string; succeeded: number; dead: number; inFlight: number }[];
  nextRuns: readonly { id: string; name: string; nextRunAt: string }[];
  recentRuns: readonly {
    id: string;
    jobId: string;
    jobName: string;
    state: string;
    httpStatus: number | null;
    errorKind: string | null;
    durationMs: number | null;
    finishedAt: string | null;
  }[];
}

export interface JobCreateInput {
  name: string;
  targetUrl: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  scheduleType: "cron" | "once" | "webhook";
  cronExpression?: string | null;
  timezone?: string;
  runAt?: string | null;
  timeoutMs?: number;
  maxAttempts?: number;
  backoff?: Job["backoff"];
  concurrencyLimit?: number;
  enabled?: boolean;
}

export interface CronhausApi {
  baseUrl: string;
  listJobs(cursor?: string | null, limit?: number): Promise<Page<Job>>;
  getJob(id: string): Promise<Job>;
  createJob(input: JobCreateInput): Promise<Job>;
  updateJob(id: string, patch: Partial<JobCreateInput>): Promise<Job>;
  deleteJob(id: string): Promise<void>;
  listRuns(filter?: {
    jobId?: string | null;
    state?: Run["state"] | null;
    cursor?: string | null;
    /** Explicit page size; omitted uses `DEFAULT_PAGE_SIZE`, never the API's. */
    limit?: number;
    /** Free-text match over the recorded failure detail. */
    q?: string | null;
  }): Promise<Page<Run>>;
  getRun(id: string): Promise<Run>;
  getStats(): Promise<{ stats: Stats }>;
  replayRun(id: string): Promise<Run>;
  /** Start a run now, outside the schedule. */
  runJobNow(id: string, idempotencyKey?: string): Promise<Run>;
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null) return false;
  const body = value as { error?: unknown };
  return typeof body.error === "object" && body.error !== null && "code" in body.error;
}

/** A page size outside the API's bounds is a client bug, not a request to send. */
function clampLimit(limit: number): number {
  if (!Number.isInteger(limit)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, limit));
}

/**
 * The key this server presents to the API.
 *
 * Read at request time rather than captured at module load, so a test can set it
 * and a process can be restarted with a different one.
 */
function authHeader(): string | null {
  const key = process.env.CRONHAUS_API_KEY?.trim();
  return key === undefined || key === "" ? null : `Bearer ${key}`;
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function createApi(baseUrl: string = process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL): CronhausApi {
  const root = baseUrl.replace(/\/$/, "");

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${root}${path}`, {
        ...init,
        // Never cached: a dashboard showing a queue that stopped two minutes ago
        // is worse than a slow one. This is also what makes live pages dynamic
        // without a build-time `dynamic` export that a static export could not
        // accept.
        cache: "no-store",
        headers: {
          accept: "application/json",
          ...(init?.body === undefined ? {} : { "content-type": "application/json" }),
          // Sent whether or not the API requires it: an API with no keys ignores
          // the header, and one with keys needs it.
          ...(authHeader() === null ? {} : { authorization: authHeader()! }),
          ...init?.headers,
        },
      });
    } catch (cause) {
      throw new ApiUnreachableError(root, cause);
    }

    const body = await parseBody(response);
    if (!response.ok) {
      if (isApiErrorBody(body)) {
        throw new ApiRequestError(response.status, body.error.code, body.error.message, body.error.details);
      }
      throw new ApiRequestError(response.status, "unknown", `request failed with ${response.status}`);
    }
    return body as T;
  }

  return {
    baseUrl: root,
    async listJobs(cursor = null, limit = DEFAULT_PAGE_SIZE): Promise<Page<Job>> {
      const query = `?limit=${clampLimit(limit)}${cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`}`;
      const body = await request<{ jobs: Job[]; nextCursor: string | null }>(`/v1/jobs${query}`);
      return { items: body.jobs, nextCursor: body.nextCursor };
    },
    async getJob(id) {
      const body = await request<{ job: Job }>(`/v1/jobs/${id}`);
      return body.job;
    },
    async createJob(input) {
      const body = await request<{ job: Job }>("/v1/jobs", {
        method: "POST",
        body: JSON.stringify(input),
      });
      return body.job;
    },
    async updateJob(id, patch) {
      const body = await request<{ job: Job }>(`/v1/jobs/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return body.job;
    },
    async deleteJob(id) {
      await request<null>(`/v1/jobs/${id}`, { method: "DELETE" });
    },
    async listRuns(
      filter: {
        jobId?: string | null;
        state?: Run["state"] | null;
        cursor?: string | null;
        limit?: number;
        q?: string | null;
      } = {},
    ): Promise<Page<Run>> {
      const params = new URLSearchParams();
      if (filter.jobId) params.set("jobId", filter.jobId);
      if (filter.state) params.set("state", filter.state);
      if (filter.cursor) params.set("cursor", filter.cursor);
      // Sent even at the default: a client that omits it inherits whatever the
      // API happens to change its default to later.
      params.set("limit", String(clampLimit(filter.limit ?? DEFAULT_PAGE_SIZE)));
      const q = filter.q?.trim();
      if (q !== undefined && q !== "") params.set("q", q);
      const query = params.toString();
      const body = await request<{ runs: Run[]; nextCursor: string | null }>(
        `/v1/runs${query === "" ? "" : `?${query}`}`,
      );
      return { items: body.runs, nextCursor: body.nextCursor };
    },
    async getStats() {
      return request<{ stats: Stats }>("/v1/stats");
    },
    async getRun(id) {
      const body = await request<{ run: Run }>(`/v1/runs/${id}`);
      return body.run;
    },
    async replayRun(id) {
      const body = await request<{ run: Run }>(`/v1/runs/${id}/replay`, { method: "POST" });
      return body.run;
    },
    async runJobNow(id, idempotencyKey) {
      const body = await request<{ run: Run; deduped: boolean }>(`/v1/jobs/${id}/run`, {
        method: "POST",
        body: JSON.stringify({}),
        headers: idempotencyKey === undefined ? {} : { "idempotency-key": idempotencyKey },
      });
      return body.run;
    },
  };
}