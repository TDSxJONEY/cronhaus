"use client";

import { useRouter } from "next/navigation";
import type { Job } from "../../lib/api.js";
import { JobForm } from "./job-form";
import { XIcon } from "../icons";

/**
 * Client half of the edit-job route.
 *
 * Split from the server page so the page can stay a server component (real job
 * read, real not-found handling) while the form remains a client component that
 * can call the server action.
 */
export function EditJobClient({ job }: { job: Job }) {
  const router = useRouter();

  return (
    <div className="overlay">
      <aside className="inspector create-drawer" aria-label={`Edit ${job.name}`}>
        <div className="inspector-head">
          <div>
            <div className="eyebrow">SCHEDULER / CONFIGURATION</div>
            <h2>Edit job settings</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close" onClick={() => router.push(`/jobs/${job.id}`)}>
            <XIcon />
          </button>
        </div>
        <div className="inspector-scroll">
          <JobForm job={job} onDone={() => router.push(`/jobs/${job.id}`)} />
        </div>
      </aside>
    </div>
  );
}