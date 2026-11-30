"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { replayDeadRun, runJobNow } from "./actions.js";

/**
 * Replay button for the dead-letter queue.
 *
 * The pending state uses `useTransition` so the button itself reports the wait,
 * and the router refresh that follows makes the server-rendered rows re-read —
 * including the row that just left the queue. A failure is stated next to the
 * button that caused it, where the operator is already looking.
 */
export function ReplayButton({ runId }: { runId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setFailure(null);
          startTransition(async () => {
            const result = await replayDeadRun(runId);
            if (result.ok) {
              router.refresh();
              return;
            }
            setFailure(result.message);
          });
        }}
        className="rounded-md border border-accent/40 px-2.5 py-1 font-mono text-xs text-accent hover:bg-accent/10 disabled:opacity-50"
      >
        {pending ? "Replaying…" : "Replay"}
      </button>
      {failure === null ? null : <span className="text-xs text-bad">{failure}</span>}
    </div>
  );
}

/**
 * Run a job now, from its detail page.
 *
 * The button reports its own wait through a transition, and refreshes the
 * server-rendered runs table so the new row appears without a manual reload.
 */
export function RunNowButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setFailure(null);
          startTransition(async () => {
            const result = await runJobNow(jobId);
            if (result.ok) {
              router.refresh();
              return;
            }
            setFailure(result.message);
          });
        }}
        className="rounded-md border border-hairline-strong px-3 py-1.5 text-sm text-ink hover:border-accent hover:text-accent disabled:opacity-50"
      >
        {pending ? "Starting…" : "Run now"}
      </button>
      {failure === null ? null : <span className="text-xs text-bad">{failure}</span>}
    </div>
  );
}