"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { CheckIcon } from "../icons";

/**
 * The v0 toast host.
 *
 * The reference keeps one toast slot at the bottom of the shell. It exists so a
 * write action can report success without a page-level banner, and so failure
 * feedback stays in the same place as success rather than appearing only under
 * the button that happened to be pressed.
 */

interface ToastApi {
  notify: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function V0ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);

  const notify = useCallback((next: string) => {
    setMessage(next);
    window.setTimeout(() => setMessage((current) => (current === next ? null : current)), 2400);
  }, []);

  const api = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {message === null ? null : (
        <div className="toast" role="status" aria-live="polite">
          <CheckIcon />
          {message}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useV0Toast(): ToastApi {
  const context = useContext(ToastContext);
  if (context === null) throw new Error("useV0Toast must be used inside V0ToastProvider");
  return context;
}