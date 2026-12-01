import Link from "next/link";
import { ButtonLink } from "../components/ui";

/**
 * Not found.
 *
 * Written for the case the dashboard can actually distinguish: a job or run id
 * that does not exist. It is separate from `error.tsx` on purpose — an API
 * outage must never be reported as "this job is missing".
 */

export default function NotFound() {
  return (
    <section className="max-w-3xl space-y-6">
      <header className="space-y-1">
        <div className="text-2xs font-medium uppercase tracking-[0.18em] text-ink-faint">
          Not found
        </div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
          This job or run does not exist
        </h1>
        <p className="text-sm text-ink-muted">
          The link may be stale — jobs can be deleted, and their runs go with them. Start from the
          lists to find the current state.
        </p>
      </header>

      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/jobs" variant="primary" size="sm">
          Go to jobs
        </ButtonLink>
        <Link
          href="/runs"
          className="inline-flex h-8 items-center rounded-md border border-hairline-strong/70 bg-surface-2 px-2.5 text-xs text-ink hover:text-accent"
        >
          Go to runs
        </Link>
      </div>
    </section>
  );
}