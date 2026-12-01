"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

/**
 * Primary navigation.
 *
 * `aria-current="page"` is the whole point: a dark shell with a blue accent needs
 * to say where you are without relying on the reader remembering which link was
 * brighter a moment ago. Client-only because the pathname is a browser concern —
 * the links themselves stay ordinary anchors so they work before hydration.
 */

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/jobs", label: "Jobs" },
  { href: "/runs", label: "Runs" },
  { href: "/dead-letter", label: "Dead letter" },
] as const;

export function PrimaryNav() {
  const pathname = usePathname() ?? "/";

  return (
    <nav aria-label="Primary" className="flex flex-wrap items-center gap-1">
      {NAV.map((item) => {
        const current = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? "page" : undefined}
            className={cx(
              "rounded-md px-2.5 py-1.5 text-sm transition-colors",
              current
                ? "bg-accent-soft text-accent ring-1 ring-accent/20"
                : "text-ink-muted hover:bg-white/5 hover:text-ink",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}