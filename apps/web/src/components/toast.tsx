"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { cx } from "./ui";
import { AlertIcon, CheckIcon } from "./icons";

/**
 * Toasts for outcomes that happen away from the pointer.
 *
 * Replay and run-now are actions whose result the user may be watching from
 * another part of the page; a message rendered under the button they just
 * clicked does not tell them anything once they scroll to the queue. These are
 * polite (`role="status"`), auto-dismiss, and live in one place so every write
 * path reports success and failure the same way.
 */

export type ToastTone = "ok" | "bad";

export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly tone: ToastTone;
}

interface ToastApi {
  push: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<readonly Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((message: string, tone: ToastTone = "ok") => {
    const id = nextId.current;
    nextId.current += 1;
    setToasts((current) => [...current, { id, message, tone }]);
    // Long enough to read an "attempt 3 of 5", short enough not to linger.
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 5000);
  }, []);

  const api = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-full max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={cx(
              "pointer-events-auto flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm shadow-raised backdrop-blur-sm",
              toast.tone === "ok"
                ? "border-ok/25 bg-ok/10 text-ok"
                : "border-bad/25 bg-bad/10 text-bad",
            )}
          >
            <span className="mt-0.5">{toast.tone === "ok" ? <CheckIcon /> : <AlertIcon />}</span>
            <span className="leading-snug">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (context === null) throw new Error("useToast must be used inside ToastProvider");
  return context;
}