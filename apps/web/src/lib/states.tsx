/**
 * Shared failure panels.
 *
 * Correctness before decoration: the same three sentences an operator needs on
 * every page, so a page never has to invent its own wording or forget one. The
 * API-down case is deliberately distinct from a rejected request — one means the
 * stack is not running, the other means the stack answered.
 */

import type { ReactNode } from "react";
import { ApiUnreachableError } from "./api.js";
import { Alert, PageHeader } from "../components/ui";

export function InlineAlert({
  tone = "bad",
  children,
}: {
  tone?: "bad" | "warn";
  children: ReactNode;
}) {
  return <Alert tone={tone}>{children}</Alert>;
}

/** What to render when a page could not load. */
export function LoadFailure({ error, baseUrl }: { error: unknown; baseUrl: string }) {
  if (error instanceof ApiUnreachableError) {
    return (
      <section className="space-y-6">
        <PageHeader
          eyebrow="Unavailable"
          title="The API is not running"
          description="Nothing answered at the address below, so this page cannot show the current state of the queue."
        />
        <Alert tone="bad" title={`Expected the Cronhaus API at ${baseUrl}`}>
          <p>
            Start the app container, or point the dashboard at the right API with{" "}
            <code className="font-mono text-ink">NEXT_PUBLIC_API_URL</code>, then reload.
          </p>
          <p className="mt-2 text-xs text-ink-faint">
            This is deliberately different from a rejected request: the stack did not answer at
            all, so no job or run is missing from this screen — the data simply could not be read.
          </p>
        </Alert>
      </section>
    );
  }

  const message = error instanceof Error ? error.message : String(error);
  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="Request failed"
        title="This page could not be loaded"
        description="The API answered, but not with what this page needed."
      />
      <Alert tone="bad" title={message}>
        <p>Check the API container logs. If the failure repeats, that reference is the trail to follow.</p>
      </Alert>
    </section>
  );
}