/**
 * Shared UI primitives.
 *
 * These exist so every screen spells "primary action" the same way. They are
 * deliberately static — no hooks, no event handlers, no client boundary — so
 * they can render from server components and stay in the static demo bundle.
 * Anything that mutates lives behind its own dynamic boundary (see
 * `app/components.tsx`), which is what keeps DEMO_MODE free of server actions.
 *
 * Visual rules encoded here: surfaces are layered, not boxed; hairlines separate
 * rather than decorate; one accent marks action or location; status is a word
 * plus a colour, never colour alone; numbers are tabular mono.
 */

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import Link from "next/link";
import { runStateMeta, type RunState } from "../lib/format.js";
import {
  AlertIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  ReplayIcon,
  SearchIcon,
  TrashIcon,
} from "./icons";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ buttons */

type Variant = "primary" | "secondary" | "danger" | "ghost";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink hover:bg-accent/90 active:bg-accent/80 shadow-[0_10px_24px_-14px_rgba(110,168,254,0.9)]",
  secondary:
    "bg-surface-2 text-ink hover:bg-surface-raised hover:text-accent active:bg-surface-raised border border-hairline-strong/70",
  danger:
    "bg-surface-2 text-bad hover:bg-bad hover:text-canvas active:bg-bad/90 border border-bad/30",
  ghost: "text-ink-muted hover:bg-white/5 hover:text-ink",
};

const SIZE = {
  sm: "h-8 gap-1.5 px-2.5 text-xs",
  md: "h-10 gap-2 px-3.5 text-sm",
} as const;

function variantClass(variant: Variant, size: keyof typeof SIZE, extra?: string): string {
  return cx(
    "inline-flex items-center justify-center rounded-md font-medium transition-[background-color,color,border-color,box-shadow,transform] duration-150",
    "disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none",
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: keyof typeof SIZE;
  icon?: ReactNode;
}

/** A real button: it acts, it does not navigate. */
export function Button({
  variant = "secondary",
  size = "md",
  className,
  icon,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type="button" className={variantClass(variant, size, className)} {...rest}>
      {icon}
      {children}
    </button>
  );
}

/** A button that navigates. Same visual weight, different semantics. */
export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  className,
  children,
  icon,
}: {
  href: string;
  variant?: Variant;
  size?: keyof typeof SIZE;
  className?: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <Link href={href} className={variantClass(variant, size, className)}>
      {icon}
      {children}
    </Link>
  );
}

/* --------------------------------------------------------------- containers */

/**
 * A panel is a raised surface, not a bordered box. It has no border by default:
 * separation comes from the background change. Add `bordered` only when it must
 * separate from another surface of the same tone.
 */
export function Panel({
  title,
  description,
  children,
  className,
  actions,
  bordered = false,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
  bordered?: boolean;
}) {
  return (
    <section
      className={cx(
        "rounded-lg bg-surface shadow-panel",
        bordered && "border border-hairline",
        className,
      )}
    >
      {title === undefined && actions === undefined ? null : (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="min-w-0">
            {title === undefined ? null : (
              <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-ink-faint">
                {title}
              </h2>
            )}
            {description === undefined ? null : (
              <p className="mt-1 text-xs text-ink-muted">{description}</p>
            )}
          </div>
          {actions === undefined ? null : <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  eyebrow,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <header className="space-y-3">
      {breadcrumbs}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          {eyebrow === undefined ? null : (
            <div className="text-2xs font-medium uppercase tracking-[0.18em] text-ink-faint">
              {eyebrow}
            </div>
          )}
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">{title}</h1>
          {description === undefined ? null : (
            <p className="max-w-prose text-sm text-ink-muted">{description}</p>
          )}
        </div>
        {actions === undefined ? null : <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** Empty states always offer the next action; an empty page is a dead end. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-hairline-strong/70 bg-surface/60 px-6 py-10 text-center">
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      <p className="mx-auto mt-2 max-w-prose text-sm text-ink-muted">{description}</p>
      {action === undefined ? null : <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Alert({
  tone = "bad",
  children,
  role = "alert",
  title,
}: {
  tone?: "bad" | "warn" | "ok";
  children?: ReactNode;
  role?: "alert" | "status";
  title?: string;
}) {
  const border =
    tone === "bad" ? "border-bad/30" : tone === "warn" ? "border-warn/30" : "border-ok/30";
  const text = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ok";
  const glyph = tone === "bad" ? <AlertIcon /> : tone === "ok" ? <CheckIcon /> : <AlertIcon />;
  return (
    <div
      className={cx("rounded-lg border bg-surface/80 px-4 py-3", border, text)}
      role={role}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5">{glyph}</span>
        <div className="min-w-0 flex-1 space-y-1">
          {title === undefined ? null : <p className="text-sm font-semibold">{title}</p>}
          {children === undefined ? null : <div className="text-sm text-ink-muted">{children}</div>}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- table */

/**
 * Tables are the operator's reading surface. They are not cards: no outer
 * shadow, no padded widget chrome — just dense rows, hairlines, and a header
 * small enough to scan past. Mobile layouts should switch to cards instead of
 * squeezing this.
 */
export function Table({
  caption,
  children,
  className,
}: {
  caption: string;
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <div className={cx("overflow-x-auto rounded-lg bg-surface shadow-panel", className)}>
      <table className="w-full min-w-[52rem] border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={cx(
        "border-b border-hairline px-4 py-2.5 text-left text-2xs font-medium uppercase tracking-[0.14em] text-ink-faint",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <td className={cx("border-b border-hairline px-4 py-2.5 align-middle", className)}>
      {children}
    </td>
  );
}

/* -------------------------------------------------------------------- forms */

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode | undefined;
  error?: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-ink-muted">
        {label}
      </label>
      {children}
      {error === undefined || error === null ? null : (
        <p className="text-xs text-bad">{error}</p>
      )}
      {hint === undefined ? null : <p className="text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}

const CONTROL =
  "h-10 w-full rounded-md border border-hairline-strong/60 bg-surface-2 px-3 text-sm text-ink placeholder:text-ink-faint/80 transition-colors focus:border-accent focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-accent/35";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(CONTROL, className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cx(CONTROL, "appearance-none pr-9", className)} {...rest}>
        {children}
      </select>
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint">
        <svg viewBox="0 0 10 6" className="h-2.5 w-2.5" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------- status */

const TONE_TEXT = {
  neutral: "text-ink border-hairline-strong/70 bg-white/5",
  muted: "text-ink-muted border-hairline-strong/60 bg-white/5",
  ok: "text-ok border-ok/25 bg-ok/10",
  warn: "text-warn border-warn/25 bg-warn/10",
  bad: "text-bad border-bad/25 bg-bad/10",
} as const;

/**
 * A status pill.
 *
 * Pills replace the old bordered text chips: they read as labels rather than
 * buttons, carry semantic colour, and keep the text label as the primary signal.
 */
export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: keyof typeof TONE_TEXT;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
        TONE_TEXT[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function RunStateBadge({ state }: { state: string }) {
  const meta = runStateMeta(state as RunState);
  const tone = meta.tone === "muted" ? "muted" : meta.tone;
  return <Badge tone={tone}>{meta.label}</Badge>;
}

export function JobStateBadge({ enabled }: { enabled: boolean }) {
  return <Badge tone={enabled ? "ok" : "muted"}>{enabled ? "live" : "paused"}</Badge>;
}

/** Compact stat block for overview, job summary, and run metadata. */
export function StatCard({
  label,
  value,
  hint,
  tone = "ink",
  emphasis = false,
}: {
  label: string;
  value: string;
  hint: ReactNode;
  tone?: "ink" | "ok" | "warn" | "bad";
  emphasis?: boolean;
}) {
  const valueTone =
    tone === "ok" ? "text-ok" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-ink";
  return (
    <div
      className={cx(
        "rounded-lg bg-surface p-4 shadow-panel transition-colors",
        emphasis ? "ring-1 ring-accent/25" : "border border-hairline",
      )}
    >
      <div className="text-2xs font-medium uppercase tracking-[0.16em] text-ink-faint">{label}</div>
      <div className={cx("num mt-2 text-3xl leading-none", valueTone)}>{value}</div>
      <div className="mt-2 text-xs text-ink-muted">{hint}</div>
    </div>
  );
}

/* --------------------------------------------------------------- pagination */

export function Pagination({
  newerHref,
  olderHref,
  endLabel = "end of list",
}: {
  newerHref: string | null;
  olderHref: string | null;
  endLabel?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      {newerHref === null ? (
        <span />
      ) : (
        <Link
          href={newerHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-ink-muted hover:bg-white/5 hover:text-ink"
        >
          <ArrowLeftIcon />
          Newer
        </Link>
      )}
      {olderHref === null ? (
        <span className="text-xs text-ink-faint">{endLabel}</span>
      ) : (
        <Link
          href={olderHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-ink-muted hover:bg-white/5 hover:text-ink"
        >
          Older
          <ArrowRightIcon />
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ actions */

export const actionIcons = {
  plus: <PlusIcon />,
  run: <PlayIcon />,
  pause: <PauseIcon />,
  delete: <TrashIcon />,
  search: <SearchIcon />,
  replay: <ReplayIcon />,
};