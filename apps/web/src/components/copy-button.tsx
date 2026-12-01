"use client";

import { useState } from "react";
import { Button } from "./ui";

/**
 * Copy button.
 *
 * A webhook URL is a bearer secret and a failed replay is easier to report by
 * reference than by retyping — so copying is a real action with real feedback,
 * not a decorative icon. It reports both success and refusal rather than
 * silently doing nothing when the clipboard API is unavailable.
 */
export function CopyButton({
  value,
  label = "Copy",
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2000);
  }

  const text = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label;

  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      onClick={copy}
      className={className}
      aria-live="polite"
    >
      {text}
    </Button>
  );
}