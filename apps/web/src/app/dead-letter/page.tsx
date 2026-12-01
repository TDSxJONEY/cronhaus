import { notFound } from "next/navigation";
import { DEMO_MODE } from "../../lib/data-source.js";
import { isNotFoundError } from "../../lib/api.js";
import { createDataSource } from "../../lib/data-source.js";
import { LoadFailure } from "../../lib/states.js";
import { DeadLetterView } from "../../components/v0/dead-letter";

/**
 * Dead letter — the failure recovery workspace.
 *
 * The server page loads the dead runs and the jobs needed to name them, plus a
 * cursor so a long queue is reachable rather than silently truncated at one page.
 */

export const dynamic = "force-dynamic";

export default async function DeadLetterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const api = createDataSource();
  const params = DEMO_MODE ? {} : await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;

  let runs: Awaited<ReturnType<typeof api.listRuns>>["items"] = [];
  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let nextCursor: string | null = null;
  try {
    const [runPage, jobPage] = await Promise.all([
      api.listRuns({ state: "dead", cursor, limit: 25 }),
      api.listJobs(null, 100),
    ]);
    runs = runPage.items;
    nextCursor = runPage.nextCursor;
    jobs = jobPage.items;
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[dead-letter] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  return <DeadLetterView runs={runs} jobs={jobs} nextCursor={nextCursor} cursor={cursor} />;
}