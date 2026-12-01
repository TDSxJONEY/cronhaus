"use client";

import { useEffect } from "react";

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
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <div className="rounded-lg border border-bad/30 bg-panel p-6">
        <p className="text-sm text-bad">
          This page could not render. The error has been logged to the server console.
        </p>
        <p className="mt-2 text-sm text-ink-muted">
          If the API was restarting, the next request usually clears this. If it persists,
          check the dashboard container logs and the API address it is configured to use.
        </p>
        {error.digest === undefined ? null : (
          <p className="mt-2 font-mono text-xs text-ink-muted">Reference: {error.digest}</p>
        )}
      </div>
      <button
        type="button"
        onClick={reset}
        className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-canvas hover:opacity-90"
      >
        Try again
      </button>
    </section>
  );
}