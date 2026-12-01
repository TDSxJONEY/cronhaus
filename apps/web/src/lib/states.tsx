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

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-hairline bg-panel p-6">
      <div className="text-xs uppercase tracking-wide text-ink-muted">{title}</div>
      <div className="mt-2 text-sm text-ink">{children}</div>
    </div>
  );
}

export function InlineAlert({
  tone = "bad",
  children,
}: {
  tone?: "bad" | "warn";
  children: ReactNode;
}) {
  const border = tone === "bad" ? "border-bad/30" : "border-warn/30";
  const text = tone === "bad" ? "text-bad" : "text-warn";
  return (
    <div className={`rounded-lg border ${border} bg-panel p-4 text-sm ${text}`} role="status">
      {children}
    </div>
  );
}

/** What to render when a page could not load. */
export function LoadFailure({ error, baseUrl }: { error: unknown; baseUrl: string }) {
  if (error instanceof ApiUnreachableError) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">API unavailable</h1>
        <Panel title="The Cronhaus API is not reachable">
          <p className="text-bad">Could not reach the API at {baseUrl}.</p>
          <p className="mt-2 text-ink-muted">
            Start the app container (or point the dashboard at the right API) and reload.
            This is different from the API rejecting a request — nothing answered at all.
          </p>
        </Panel>
      </div>
    );
  }

  const message = error instanceof Error ? error.message : String(error);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Could not load this page</h1>
      <Panel title="The request failed">
        <p className="text-bad">{message}</p>
        <p className="mt-2 text-ink-muted">
          The API answered, but not with what this page needed. Check the API container logs;
          if this repeats, the reference below helps trace it.
        </p>
      </Panel>
    </div>
  );
}