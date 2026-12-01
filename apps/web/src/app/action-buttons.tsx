"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteJobAction, replayDeadRun, runJobNow, setJobEnabled } from "./actions.js";
import { Button } from "../components/ui";
import { Dialog } from "../components/dialog";
import { useToast } from "../components/toast";
import { PauseIcon, PlayIcon, ReplayIcon, TrashIcon } from "../components/icons";
import type { Job } from "../lib/api.js";

/**
 * Dashboard buttons that mutate through server actions.
 *
 * `components.tsx` reaches this through a dynamic boundary, so a `DEMO_MODE`
 * static build never includes it — and therefore never includes the server
 * actions it imports, which a static export cannot carry.
 *
 * Every outcome is reported, not implied. The old versions refreshed the page on
 * success and showed a sentence on failure; a success the user was watching
 * somewhere else on the page was indistinguishable from nothing happening.
 */

export function ActionButtons({ kind, id }: { kind: "replay" | "run-now"; id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const toast = useToast();

  const label = kind === "replay" ? "Replay" : "Run now";
  const busy = kind === "replay" ? "Replaying…" : "Starting…";
  const call = kind === "replay" ? replayDeadRun : runJobNow;
  const success = (message: string): void => {
    setFailure(null);
    toast.push(message, "ok");
    router.refresh();
  };
  const fail = (message: string): void => {
    setFailure(message);
    toast.push(message, "bad");
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant={kind === "replay" ? "secondary" : "ghost"}
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const result = await call(id);
            if (result.ok) success(result.message);
            else fail(result.message);
          });
        }}
        icon={kind === "replay" ? <ReplayIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
      >
        {pending ? busy : label}
      </Button>
      {failure === null ? null : <span className="text-xs text-bad">{failure}</span>}
    </div>
  );
}

/**
 * Pause/resume and delete for one job.
 *
 * Delete is behind a confirm dialog that names the cascade, because runs are
 * deleted with the job — an operator consenting to "delete" is also consenting
 * to losing the audit trail unless they know otherwise.
 */
export function JobLifecycleActions({ job }: { job: Job }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const setEnabled = (enabled: boolean): void => {
    startTransition(async () => {
      const result = await setJobEnabled(job.id, enabled);
      if (result.ok) {
        setFailure(null);
        toast.push(result.message, "ok");
        router.refresh();
        return;
      }
      setFailure(result.message);
      toast.push(result.message, "bad");
    });
  };

  const remove = (): void => {
    setConfirming(false);
    startTransition(async () => {
      const result = await deleteJobAction(job.id);
      if (result.ok) {
        toast.push(result.message, "ok");
        router.push("/jobs");
        return;
      }
      setFailure(result.message);
      toast.push(result.message, "bad");
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => setEnabled(!job.enabled)}
          icon={job.enabled ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
        >
          {job.enabled ? "Pause" : "Resume"}
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={pending}
          onClick={() => setConfirming(true)}
          icon={<TrashIcon className="h-3.5 w-3.5" />}
        >
          Delete
        </Button>
      </div>
      {failure === null ? null : <span className="text-xs text-bad">{failure}</span>}
      <Dialog
        open={confirming}
        title={`Delete ${job.name}?`}
        description="The job and every run it has ever made are deleted. This cannot be undone."
        confirmLabel="Delete job"
        danger
        onConfirm={remove}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}