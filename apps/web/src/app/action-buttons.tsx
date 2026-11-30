"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { replayDeadRun, runJobNow } from "./actions.js";

/**
 * The two mutating buttons, isolated from the static export.
 *
 * `components.tsx` reaches this through a dynamic boundary, so a `DEMO_MODE`
 * static build never includes it — and therefore never includes the server
 * actions it imports, which a static export cannot carry.
 */
export function ActionButtons({ kind, id }: { kind: "replay" | "run-now"; id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);

  const label = kind === "replay" ? "Replay" : "Run now";
  const busy = kind === "replay" ? "Replaying…" : "Starting…";
  const call = kind === "replay" ? replayDeadRun : runJobNow;
  const className =
    kind === "replay"
      ? "rounded-md border border-accent/40 px-2.5 py-1 font-mono text-xs text-accent hover:bg-accent/10 disabled:opacity-50"
      : "rounded-md border border-hairline-strong px-3 py-1.5 text-sm text-ink hover:border-accent hover:text-accent disabled:opacity-50";

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setFailure(null);
          startTransition(async () => {
            const result = await call(id);
            if (result.ok) {
              router.refresh();
              return;
            }
            setFailure(result.message);
          });
        }}
        className={className}
      >
        {pending ? busy : label}
      </button>
      {failure === null ? null : <span className="text-xs text-bad">{failure}</span>}
    </div>
  );
}