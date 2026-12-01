import { notFound } from "next/navigation";
import { DEMO_MODE } from "../../lib/data-source.js";
import { isNotFoundError } from "../../lib/api.js";
import { createDataSource } from "../../lib/data-source.js";
import { LoadFailure } from "../../lib/states.js";
import { RunsView } from "../../components/v0/runs";

/**
 * Runs — the investigation surface.
 *
 * The server page loads a page of runs and the jobs needed to name them, then
 * reads the `run` query parameter so the inspector drawer is linkable. A run
 * opened by URL survives a reload, which is what makes a failing run something
 * an operator can paste into a ticket.
 */

export const dynamic = "force-dynamic";

export default async function RunsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const api = createDataSource();
  const params = DEMO_MODE ? {} : await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;
  const selectedRunId = typeof params.run === "string" ? params.run : null;

  let runs: Awaited<ReturnType<typeof api.listRuns>>["items"] = [];
  let jobs: Awaited<ReturnType<typeof api.listJobs>>["items"] = [];
  let nextCursor: string | null = null;
  try {
    const [runPage, jobPage] = await Promise.all([
      api.listRuns({ cursor, limit: 25 }),
      api.listJobs(null, 100),
    ]);
    runs = runPage.items;
    nextCursor = runPage.nextCursor;
    jobs = jobPage.items;
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[runs] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  return (
    <RunsView
      runs={runs}
      jobs={jobs}
      selectedRunId={selectedRunId}
      nextCursor={nextCursor}
      cursor={cursor}
    />
  );
}