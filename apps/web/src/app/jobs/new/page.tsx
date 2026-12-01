"use client";

import { useRouter } from "next/navigation";
import { JobForm } from "../../../components/v0/job-form";
import { XIcon } from "../../../components/icons";

/**
 * Create a job.
 *
 * The page is deliberately thin: the v0 inspector drawer pattern is reused for
 * creation by mounting the job form directly, so the same form serves create and
 * edit. This keeps one form implementation rather than two that drift.
 */
export default function NewJobPage() {
  const router = useRouter();

  return (
    <div className="overlay">
      <aside className="inspector create-drawer" aria-label="Create a job">
        <div className="inspector-head">
          <div>
            <div className="eyebrow">SCHEDULER / CONFIGURATION</div>
            <h2>Create a job</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Close" onClick={() => router.push("/jobs")}>
            <XIcon />
          </button>
        </div>
        <div className="inspector-scroll">
          <JobForm onDone={() => router.push("/jobs")} />
        </div>
      </aside>
    </div>
  );
}