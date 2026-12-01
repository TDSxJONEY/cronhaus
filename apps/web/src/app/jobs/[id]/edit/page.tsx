import { notFound } from "next/navigation";
import { isNotFoundError } from "../../../../lib/api.js";
import { createDataSource } from "../../../../lib/data-source.js";
import { fixtureRouteIds } from "../../../../lib/fixtures.js";
import { LoadFailure } from "../../../../lib/states.js";
import { EditJobClient } from "../../../../components/v0/edit-job-client";

/**
 * Edit a job.
 *
 * Reads the real job first and hands it to the shared v0 form, so the edit view
 * and the create view are one implementation over the same API contract.
 */

/** Only the fixture set is prerendered; a live stack has no fixed route list. */
export function generateStaticParams(): { id: string }[] {
  return fixtureRouteIds().jobs.map((id) => ({ id }));
}

export const dynamic = "force-dynamic";

export default async function EditJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const api = createDataSource();

  let job;
  try {
    job = await api.getJob(id);
  } catch (error) {
    if (isNotFoundError(error)) notFound();
    console.error("[edit job] api request failed", error);
    return <LoadFailure error={error} baseUrl={api.baseUrl} />;
  }

  return <EditJobClient job={job} />;
}