import Link from "next/link";

/**
 * Not found.
 *
 * Written for the case the dashboard can actually distinguish: a job or run id
 * that does not exist. It is separate from `error.tsx` on purpose — an API
 * outage must never be reported as "this job is missing".
 */

export default function NotFound() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Not found</h1>
      <div className="rounded-lg border border-hairline bg-panel p-6">
        <p className="text-sm text-ink">This job or run does not exist.</p>
        <p className="mt-2 text-sm text-ink-muted">
          The link may be stale — jobs can be deleted, and their runs go with them. Start
          from the lists to find the current state.
        </p>
      </div>
      <div className="flex gap-3">
        <Link
          href="/jobs"
          className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-canvas hover:opacity-90"
        >
          Go to jobs
        </Link>
        <Link
          href="/runs"
          className="rounded-md border border-hairline-strong px-3 py-2 text-sm text-ink hover:border-accent hover:text-accent"
        >
          Go to runs
        </Link>
      </div>
    </section>
  );
}