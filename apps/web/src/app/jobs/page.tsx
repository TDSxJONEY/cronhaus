import { notFound } from "next/navigation";
import { DEMO_MODE } from "../../lib/data-source.js";
import { isNotFoundError } from "../../lib/api.js";
import { createDataSource } from "../../lib/data-source.js";
import { LoadFailure } from "../../lib/states.js";
import { JobsView } from "../../components/v0/jobs";

/**
 * Jobs — the management workspace.
 *
 * The page loads a page of jobs plus its cursor and hands both to the v0 view,
 * which owns search, filtering, and the row actions. Pagination remains
 * server-driven: `/v1/jobs` has no text-search parameter, so filtering this page
 * is client-side and the cursor stays the source of truth for what is loaded.
 */

export const dynamic = "force-dynamic";

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const api = createDataSource();
  // A static export has no request to read a cursor from; it renders the
  // fixture list once. Awaiting searchParams unconditionally would make the
  // demo build impossible.
  const params = DEMO_MODE ? {} : await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;

  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let nextCursor: string | null = null;
  try {
    const page = await api.listJobs(cursor, 25);
    jobs = page.items;
    nextCursor = page.nextCursor;
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[jobs] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  return <JobsView jobs={jobs} nextCursor={nextCursor} cursor={cursor} />;
}