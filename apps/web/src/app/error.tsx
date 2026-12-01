"use client";

import { useEffect } from "react";
import { Button } from "../components/ui";

/**
 * Route error boundary.
 *
 * The distinction that matters to an operator: the API said no versus the API
 * could not be reached versus this page simply never existed. A 404 must not be
 * dressed up as a crash, and a crash must not be dressed up as a 404 — so this
 * stays deliberately generic and points at the runbook rather than guessing.
 */

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[cronhaus] route error", error);
  }, [error]);

  return (
    <section className="max-w-3xl space-y-6">
      <header className="space-y-1">
        <div className="text-2xs font-medium uppercase tracking-[0.18em] text-ink-faint">
          Unexpected error
        </div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
          Something went wrong
        </h1>
        <p className="text-sm text-ink-muted">
          The error has been logged to the server console. If the API was restarting, the next
          request usually clears this; if it persists, the API logs are the trail to follow.
        </p>
      </header>

      <div className="rounded-lg border border-bad/30 bg-surface p-4 text-sm text-bad">
        {error.message === "" ? "Unknown error" : error.message}
        {error.digest === undefined ? null : (
          <p className="mt-2 font-mono text-xs text-ink-muted">Reference: {error.digest}</p>
        )}
      </div>

      <Button variant="primary" size="sm" onClick={reset}>
        Try again
      </Button>
    </section>
  );
}