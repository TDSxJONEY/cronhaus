import { createDataSource } from "../lib/data-source.js";
import { LoadFailure } from "../lib/states.js";
import { OverviewView } from "../components/v0/overview";

/**
 * Overview — the operator's command center.
 *
 * Everything is read in one request and rendered on the server, so the first
 * paint is the real state of the queue rather than a skeleton that fills in later.
 */

export const dynamic = "force-dynamic";

export default async function Home() {
  const api = createDataSource();

  try {
    const [stats, jobs] = await Promise.all([api.getStats(), api.listJobs(null, 100)]);
    return <OverviewView stats={stats.stats} jobs={jobs.items} />;
  } catch (error) {
    console.error("[overview] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }
}