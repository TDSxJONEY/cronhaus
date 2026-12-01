"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getShellData } from "../../app/actions.js";
import type { Job } from "../../lib/api.js";
import {
  ActivityIcon,
  AlarmClockIcon,
  BellIcon,
  ChevronRightIcon,
  ClockIcon,
  GaugeIcon,
  MenuIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  ShieldAlertIcon,
  SunIcon,
} from "../icons";
import { ToastProvider as LegacyToastProvider } from "../toast";
import { V0ToastProvider } from "./toast";

/**
 * v0 application shell.
 *
 * The reference layout is a client-side workspace: sidebar, topbar, mobile
 * header/nav, theme toggle, and a ⌘K search overlay. This port keeps the exact
 * structure and class names, but routes by URL rather than a client page state
 * so Cronhaus keeps real server-rendered pages and deep links.
 *
 * Search is wired to real jobs passed from the server layout. It navigates to
 * real routes; it does not filter a hardcoded list.
 */

const NAV = [
  { name: "Overview", href: "/", icon: GaugeIcon },
  { name: "Jobs", href: "/jobs", icon: AlarmClockIcon },
  { name: "Runs", href: "/runs", icon: ActivityIcon },
  { name: "Dead letter", href: "/dead-letter", icon: ShieldAlertIcon },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function currentLabel(pathname: string): string {
  if (pathname === "/") return "Overview";
  if (pathname.startsWith("/jobs")) return "Jobs";
  if (pathname.startsWith("/runs")) return "Runs";
  if (pathname.startsWith("/dead-letter")) return "Dead letter";
  return "Workspace";
}

export function AppShell({
  children,
  jobs: initialJobs,
  deadCount: initialDeadCount,
  demo = false,
}: {
  children: React.ReactNode;
  jobs?: readonly Job[];
  deadCount?: number;
  demo?: boolean;
}) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [jobs, setJobs] = useState<readonly Job[]>(initialJobs ?? []);
  const [deadCount, setDeadCount] = useState<number>(initialDeadCount ?? 0);

  useEffect(() => {
    setTheme(window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }, []);

  // Shell data is loaded after hydration. The layout does not fetch it, because
  // that would make every route dynamic and break the production build when the
  // API is not reachable inside the build container.
  useEffect(() => {
    if (initialJobs !== undefined && initialDeadCount !== undefined) return;
    let cancelled = false;
    void getShellData()
      .then((data) => {
        if (cancelled) return;
        setJobs(data.jobs);
        setDeadCount(data.deadLetterDepth);
      })
      .catch((error: unknown) => {
        console.error("[shell] shell data failed", error);
      });
    return () => {
      cancelled = true;
    };
  }, [initialJobs, initialDeadCount]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((value) => !value);
      }
      if (event.key === "Escape") {
        setSearchOpen(false);
        setSearchText("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const needle = searchText.trim().toLowerCase();
  const matchedPages = NAV.filter((item) => item.name.toLowerCase().includes(needle));
  const matchedJobs = jobs.filter((job) => job.name.toLowerCase().includes(needle));

  const ThemeIcon = theme === "light" ? MoonIcon : SunIcon;

  return (
    <V0ToastProvider>
      <LegacyToastProvider>
      <a
        href="#main-content"
        className="skip-link"
        onClick={() => {
          const main = document.getElementById("main-content");
          if (main !== null) {
            main.setAttribute("tabindex", "-1");
            main.focus();
          }
        }}
      >
        Skip to content
      </a>
      <div className="app-shell" data-theme={theme}>
        <aside className="sidebar">
          <Link className="brand" href="/">
            <span className="brand-mark">
              <ClockIcon />
            </span>
            <span>
              <b>Cronhaus</b>
              <small>Scheduled jobs</small>
            </span>
          </Link>
          <div className="sidebar-label">WORKSPACE</div>
          <nav className="side-nav" aria-label="Primary">
            {NAV.map((item) => (
              <Link
                key={item.name}
                href={item.href}
                className={isActive(pathname, item.href) ? "active" : ""}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
              >
                <item.icon />
                <span>{item.name}</span>
                {item.name === "Dead letter" && deadCount > 0 ? (
                  <span className="nav-count">{deadCount}</span>
                ) : null}
              </Link>
            ))}
          </nav>
          <Link className="side-create" href="/jobs/new">
            <PlusIcon />
            New job
          </Link>
          <button className="side-search" type="button" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
            Search jobs <kbd>⌘K</kbd>
          </button>
          <div className="sidebar-bottom">
            <span className="live-dot" />
            All systems operational
          </div>
        </aside>

        <header className="mobile-header">
          <Link className="mobile-menu" href="/jobs" aria-label="Open jobs">
            <MenuIcon />
          </Link>
          <span className="mobile-brand">
            <span className="brand-mark">
              <ClockIcon />
            </span>
            Cronhaus
          </span>
          <button className="icon-button" type="button" aria-label="Toggle theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
            <ThemeIcon />
          </button>
          {/* Search on touch: Cmd-K does not exist on a phone, and the sidebar
              trigger is display:none here, so the overlay needs a mobile entry. */}
          <button className="icon-button" type="button" aria-label="Search jobs" onClick={() => setSearchOpen(true)}>
            <SearchIcon />
          </button>
          <Link className="mobile-add" href="/jobs/new" aria-label="New job">
            <PlusIcon />
          </Link>
        </header>

        <div className="workspace">
          <header className="topbar">
            <div className="breadcrumbs">
              <span>Acme production</span>
              <ChevronRightIcon />
              <b>{currentLabel(pathname)}</b>
            </div>
            <div className="top-actions">
              <button className="search-trigger" type="button" onClick={() => setSearchOpen(true)}>
                <SearchIcon />
                Search <kbd>⌘K</kbd>
              </button>
              <button className="icon-button" type="button" aria-label="Notifications">
                <BellIcon />
              </button>
              <button className="icon-button theme-toggle" type="button" aria-label="Toggle theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
                <ThemeIcon />
              </button>
              <span className="avatar">AJ</span>
            </div>
          </header>

          <main className="main-content" id="main-content">
            {demo ? (
              <div className="inline-alert" role="status">
                <ShieldAlertIcon />
                <span>
                  <b>Static demo is read-only</b>
                  <small>Run the real stack to schedule your own jobs.</small>
                </span>
              </div>
            ) : null}
            {children}
          </main>

          <footer className="app-footer">
            <span>
              <i className="live-dot" /> All systems operational
            </span>
            <span>
              CRONHAUS <b>·</b> V1.8.2
            </span>
          </footer>
        </div>

        <nav className="mobile-nav" aria-label="Mobile primary">
          {NAV.map((item) => (
            <Link
              key={item.name}
              href={item.href}
              className={isActive(pathname, item.href) ? "active" : ""}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
            >
              <item.icon />
              <span>{item.name === "Dead letter" ? "Dead" : item.name}</span>
            </Link>
          ))}
        </nav>

        {searchOpen ? (
          <div
            className="search-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSearchOpen(false);
            }}
          >
            <section className="search-dialog" aria-label="Search jobs and pages">
              <div className="search-dialog-input">
                <SearchIcon />
                <input
                  autoFocus
                  aria-label="Search jobs and pages"
                  placeholder="Search jobs and pages…"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                />
                <button type="button" onClick={() => setSearchOpen(false)}>
                  ESC
                </button>
              </div>
              <div className="search-group-label">PAGES</div>
              {matchedPages.map((item) => (
                <button
                  className="search-result"
                  key={item.name}
                  type="button"
                  onClick={() => {
                    router.push(item.href);
                    setSearchOpen(false);
                    setSearchText("");
                  }}
                >
                  <item.icon />
                  <span>{item.name}</span>
                  <small>Page</small>
                </button>
              ))}
              <div className="search-group-label">JOBS</div>
              {matchedJobs.map((job) => (
                <button
                  className="search-result"
                  key={job.id}
                  type="button"
                  onClick={() => {
                    router.push(`/jobs/${job.id}`);
                    setSearchOpen(false);
                    setSearchText("");
                  }}
                >
                  <AlarmClockIcon />
                  <span>{job.name}</span>
                  <small>{job.id.slice(0, 8)}</small>
                </button>
              ))}
              {matchedPages.length === 0 && matchedJobs.length === 0 ? (
                <div className="search-group-label">NO RESULTS</div>
              ) : null}
            </section>
          </div>
        ) : null}
      </div>
      </LegacyToastProvider>
    </V0ToastProvider>
  );
}