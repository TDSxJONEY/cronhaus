/**
 * Shared UI primitives.
 *
 * These exist so every screen spells "primary action" the same way. They are
 * deliberately static — no hooks, no event handlers, no client boundary — so
 * they can render from server components and stay in the static demo bundle.
 * Anything that mutates lives behind its own dynamic boundary (see
 * `app/components.tsx`), which is what keeps DEMO_MODE free of server actions.
 */

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import Link from "next/link";
import { runStateMeta, type RunState } from "../lib/format.js";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------- summary */

const TONE_TEXT_VALUE = {
  ink: "text-ink",
  ok: "text-ok",
  warn: "text-warn",
  bad: "text-bad",
} as const;

/**
 * A single number with the context needed to read it.
 *
 * The hint is not decoration: "12" means nothing, "12 of 15 succeeded" is the
 * rate. These stay plain panels rather than cards with icon flourishes because
 * the operator is scanning for the one value that is wrong.
 */
export function StatCard({
  label,
  value,
  hint,
  tone = "ink",
}: {
  label: string;
  value: string;
  hint: ReactNode;
  tone?: keyof typeof TONE_TEXT_VALUE;
}) {
  return (
    <div className="rounded-lg border border-hairline bg-surface p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</div>
      <div className={`mt-2 font-mono text-2xl ${TONE_TEXT_VALUE[tone]}`}>{value}</div>
      <div className="mt-1 text-xs text-ink-muted">{hint}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ buttons */

type Variant = "primary" | "secondary" | "danger" | "ghost";

const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-accent-ink hover:opacity-90",
  secondary: "border border-hairline-strong text-ink hover:border-accent hover:text-accent",
  danger: "border border-bad/40 text-bad hover:bg-bad/10",
  ghost: "text-ink-muted hover:text-ink",
};

const SIZE = {
  sm: "h-8 px-2.5 text-xs",
  md: "h-10 px-3.5 text-sm",
} as const;

function variantClass(variant: Variant, size: keyof typeof SIZE, extra?: string): string {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50",
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: keyof typeof SIZE;
}

/** A real button: it acts, it does not navigate. */
export function Button({ variant = "secondary", size = "md", className, ...rest }: ButtonProps) {
  return <button type="button" className={variantClass(variant, size, className)} {...rest} />;
}

/** A button that navigates. Same visual weight, different semantics. */
export function ButtonLink({
  href,
  variant = "secondary",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: keyof typeof SIZE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={variantClass(variant, size, className)}>
      {children}
    </Link>
  );
}

/* --------------------------------------------------------------- containers */

export function Panel({
  title,
  children,
  className,
  actions,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <section className={cx("rounded-lg border border-hairline bg-surface p-4", className)}>
      {title === undefined && actions === undefined ? null : (
        <header className="mb-3 flex items-start justify-between gap-3">
          {title === undefined ? null : (
            <h2 className="text-xs font-medium uppercase tracking-wide text-ink-muted">{title}</h2>
          )}
          {actions}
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
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: ReactNode;
}) {
  return (
    <header className="space-y-3">
      {breadcrumbs}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description === undefined ? null : (
            <p className="mt-1 text-sm text-ink-muted">{description}</p>
          )}
        </div>
        {actions === undefined ? null : <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}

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
    <div className="rounded-lg border border-hairline bg-surface p-6 sm:p-8">
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      <p className="mt-1 max-w-prose text-sm text-ink-muted">{description}</p>
      {action === undefined ? null : <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function Alert({
  tone = "bad",
  children,
  role = "alert",
}: {
  tone?: "bad" | "warn" | "ok";
  children: ReactNode;
  role?: "alert" | "status";
}) {
  const border =
    tone === "bad" ? "border-bad/30" : tone === "warn" ? "border-warn/30" : "border-ok/30";
  const text = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-ok";
  return (
    <div className={cx("rounded-lg border bg-surface p-4 text-sm", border, text)} role={role}>
      {children}
    </div>
  );
}

/* -------------------------------------------------------------------- table */

export function Table({
  caption,
  children,
  className,
}: {
  /** Announced to assistive tech and shown only when focused. */
  caption: string;
  children: ReactNode;
  /** Pass `hidden md:block` when the page also renders mobile cards. */
  className?: string | undefined;
}) {
  return (
    <div className={cx("overflow-x-auto rounded-lg border border-hairline bg-surface", className)}>
      <table className="w-full border-collapse text-sm">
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
        "border-b border-hairline px-4 py-2 text-left text-xs font-medium text-ink-muted",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children: ReactNode; className?: string }) {
  return <td className={cx("border-b border-hairline px-4 py-2 align-top", className)}>{children}</td>;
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
      <label htmlFor={htmlFor} className="block text-sm text-ink">
        {label}
      </label>
      {children}
      {error === undefined || error === null ? null : (
        <p className="text-xs text-bad">{error}</p>
      )}
      {hint === undefined ? null : <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

const CONTROL =
  "w-full rounded-md border border-hairline-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus-visible:border-accent";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(CONTROL, className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(CONTROL, "appearance-none pr-8", className)} {...rest}>
      {children}
    </select>
  );
}

/* ------------------------------------------------------------------- status */

const TONE_TEXT = {
  neutral: "text-ink border-hairline-strong",
  muted: "text-ink-muted border-hairline-strong",
  ok: "text-ok border-ok/30",
  warn: "text-warn border-warn/30",
  bad: "text-bad border-bad/30",
} as const;

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: keyof typeof TONE_TEXT;
  children: ReactNode;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-xs",
        TONE_TEXT[tone],
      )}
    >
      {children}
    </span>
  );
}

/** Run state is a word plus a colour — the word carries the meaning alone. */
export function RunStateBadge({ state }: { state: string }) {
  const meta = runStateMeta(state as RunState);
  const tone = meta.tone === "muted" ? "muted" : meta.tone;
  return <Badge tone={tone}>{meta.label}</Badge>;
}

/** Schedule state: on or off, never a run state. */
export function JobStateBadge({ enabled }: { enabled: boolean }) {
  return <Badge tone={enabled ? "ok" : "muted"}>{enabled ? "live" : "paused"}</Badge>;
}

/* ------------------------------------------------------------- pagination */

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
    <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
      <div className="flex items-center gap-3">
        {newerHref === null ? null : (
          <Link href={newerHref} className="hover:text-ink">
            ← Newer
          </Link>
        )}
      </div>
      {olderHref === null ? (
        <span>{endLabel}</span>
      ) : (
        <Link href={olderHref} className="hover:text-ink">
          Older →
        </Link>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- typed */

/** Why this file is safe to import from any component: no `"use client"`. */
export const _staticPrimitives = true;