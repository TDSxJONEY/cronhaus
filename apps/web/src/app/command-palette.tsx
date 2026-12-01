"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Command palette — a dialog, not a dropdown.
 *
 * Keyboard-first navigation, because an operator who lives in this dashboard
 * should not reach for the mouse. It navigates by URL and holds no data of its
 * own, so the pages it opens stay server-rendered and always current.
 *
 * The accessible bits are load-bearing rather than decoration: the overlay is a
 * modal dialog, the input owns an `aria-activedescendant` pointing at the
 * highlighted option, Tab is trapped while it is open, and focus returns to the
 * trigger on Escape. Without those it is a pile of divs that happens to respond
 * to Cmd+K.
 */

export interface Command {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly href: string;
}

export const COMMANDS: readonly Command[] = [
  { id: "overview", label: "Overview", hint: "stats and timeline", href: "/" },
  { id: "jobs", label: "Jobs", hint: "every schedule", href: "/jobs" },
  { id: "jobs-new", label: "Create job", hint: "new schedule", href: "/jobs/new" },
  { id: "runs", label: "Runs", hint: "the run log", href: "/runs" },
  { id: "dead-letter", label: "Dead letter", hint: "awaiting replay", href: "/dead-letter" },
];

function optionId(id: string): string {
  return `command-option-${id}`;
}

export function CommandPalette() {
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  // Cmd/Ctrl+K anywhere, and Escape as a second way out. Registered once.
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

  const filtered = useMemo(() => filterCommands(COMMANDS, query), [query]);

  // Focus moves into the dialog on open, and back to the trigger on close, so
  // keyboard focus is never stranded on a removed input.
  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      return;
    }
    // Only restore when the palette had been open, not on first render.
    if (triggerRef.current !== null && document.activeElement === document.body) {
      triggerRef.current.focus();
    }
  }, [open]);

  function close(): void {
    setOpen(false);
  }

  function go(command: Command): void {
    close();
    router.push(command.href);
  }

  function onOverlayKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.preventDefault();
      triggerRef.current?.focus();
      close();
      return;
    }
    if (event.key === "Tab") {
      // The dialog has exactly one tab stop; trapping here keeps Tab from
      // walking into the page behind the overlay.
      event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((value) => Math.min(value + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((value) => Math.max(value - 1, 0));
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setSelected(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setSelected(Math.max(filtered.length - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const command = filtered[selected];
      if (command !== undefined) go(command);
    }
  }

  const activeId = filtered[selected] === undefined ? undefined : optionId(filtered[selected].id);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          setQuery("");
          setSelected(0);
        }}
        className="rounded-md border border-hairline-strong px-3 py-1.5 text-xs text-ink-muted hover:text-ink"
      >
        Search… <span className="ml-1 font-mono text-[10px]">⌘K</span>
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24"
          onClick={(event) => {
            // Clicking the backdrop closes; clicking inside does not.
            if (event.target === event.currentTarget) close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onKeyDown={onOverlayKeyDown}
            className="w-full max-w-lg rounded-lg border border-hairline-strong bg-surface-raised shadow-xl"
          >
            <label htmlFor="command-palette-input" className="sr-only">
              Search commands
            </label>
            <input
              id="command-palette-input"
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls="command-palette-list"
              aria-activedescendant={activeId}
              autoComplete="off"
              className="w-full rounded-t-lg bg-transparent px-4 py-3 text-sm text-ink placeholder:text-ink-muted/60 focus-visible:outline-none"
              placeholder="Search commands…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(0);
              }}
            />
            {filtered.length === 0 ? (
              <p role="status" className="border-t border-hairline px-4 py-3 text-sm text-ink-muted">
                No commands match.
              </p>
            ) : (
              <ul
                id="command-palette-list"
                role="listbox"
                aria-label="Commands"
                className="border-t border-hairline"
              >
                {filtered.map((command, index) => {
                  const isActive = index === selected;
                  return (
                    <li
                      key={command.id}
                      id={optionId(command.id)}
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setSelected(index)}
                      onClick={() => go(command)}
                      className={`flex cursor-pointer items-baseline justify-between px-4 py-2.5 text-left text-sm ${
                        isActive ? "bg-accent/10 text-accent" : "text-ink"
                      }`}
                    >
                      {command.label}
                      <span className="font-mono text-xs text-ink-muted">{command.hint}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </>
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