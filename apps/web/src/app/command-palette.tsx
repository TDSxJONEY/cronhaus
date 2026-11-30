"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Command palette.
 *
 * Keyboard-first navigation, because an operator who lives in this dashboard
 * should not have to reach for the mouse. It is a client component that navigates
 * by URL — it holds no data of its own, so the pages it opens stay
 * server-rendered and always current.
 */

export interface Command {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly href: string;
}

export const COMMANDS: readonly Command[] = [
  { id: "overview", label: "Go to Overview", hint: "stats and timeline", href: "/" },
  { id: "jobs", label: "Go to Jobs", hint: "every schedule", href: "/jobs" },
  { id: "jobs-new", label: "Create a job", hint: "new schedule", href: "/jobs/new" },
  { id: "runs", label: "Go to Runs", hint: "the run log", href: "/runs" },
  { id: "dead-letter", label: "Go to Dead Letter", hint: "awaiting replay", href: "/dead-letter" },
];

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
        setQuery("");
        setSelected(0);
      }
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === "") return COMMANDS;
    return COMMANDS.filter(
      (command) =>
        command.label.toLowerCase().includes(needle) ||
        command.hint.toLowerCase().includes(needle),
    );
  }, [query]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-hairline-strong px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
      >
        Search… <span className="ml-1 font-mono text-[10px]">⌘K</span>
      </button>
    );
  }

  const go = (command: Command): void => {
    setOpen(false);
    router.push(command.href);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24">
      <div className="w-full max-w-lg rounded-lg border border-hairline-strong bg-panel shadow-xl">
        <input
          autoFocus
          className="w-full rounded-t-lg bg-transparent px-4 py-3 text-sm text-ink placeholder:text-ink-muted/60 focus:outline-none"
          placeholder="Search commands…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setSelected((value) => Math.min(value + 1, filtered.length - 1));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setSelected((value) => Math.max(value - 1, 0));
            }
            if (event.key === "Enter") {
              event.preventDefault();
              const command = filtered[selected];
              if (command !== undefined) go(command);
            }
          }}
        />
        <ul className="border-t border-hairline">
          {filtered.length === 0 ? (
            <li className="px-4 py-3 text-sm text-ink-muted">No commands match.</li>
          ) : (
            filtered.map((command, index) => (
              <li key={command.id}>
                <button
                  type="button"
                  className={`flex w-full items-baseline justify-between px-4 py-2.5 text-left text-sm ${
                    index === selected ? "bg-accent/10 text-accent" : "text-ink"
                  }`}
                  onClick={() => go(command)}
                >
                  {command.label}
                  <span className="font-mono text-xs text-ink-muted">{command.hint}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}

/** Pure filter, so the behaviour is testable without rendering. */
export function filterCommands(commands: readonly Command[], query: string): readonly Command[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return commands;
  return commands.filter(
    (command) =>
      command.label.toLowerCase().includes(needle) || command.hint.toLowerCase().includes(needle),
  );
}