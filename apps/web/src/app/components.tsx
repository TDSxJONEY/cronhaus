"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { DEMO_MODE } from "../lib/data-source.js";
import type { ActionButtons as ActionButtonsType, JobLifecycleActions as JobLifecycleActionsType } from "./action-buttons.js";

/**
 * Dashboard buttons that mutate through server actions.
 *
 * A static `DEMO_MODE` export cannot include server actions at all — a CDN has no
 * server to run them — so the buttons are loaded through a dynamic boundary that
 * the static build can drop entirely. The demo is read-only by design; offering a
 * button that cannot work would be worse than not offering it.
 */
const ActionButtons = dynamic<ComponentProps<typeof ActionButtonsType>>(
  () => import("./action-buttons.js").then((mod) => mod.ActionButtons),
  { ssr: false },
);

const JobLifecycleActions = dynamic<ComponentProps<typeof JobLifecycleActionsType>>(
  () => import("./action-buttons.js").then((mod) => mod.JobLifecycleActions),
  { ssr: false },
);

export function ReplayButton({ runId }: { runId: string }) {
  if (DEMO_MODE) return null;
  return <ActionButtons kind="replay" id={runId} />;
}

export function RunNowButton({ jobId }: { jobId: string }) {
  if (DEMO_MODE) return null;
  return <ActionButtons kind="run-now" id={jobId} />;
}

/** Pause/resume and delete. The whole job row, not just its schedule, changes. */
export function JobActions({ job }: { job: ComponentProps<typeof JobLifecycleActionsType>["job"] }) {
  if (DEMO_MODE) return null;
  return <JobLifecycleActions job={job} />;
}