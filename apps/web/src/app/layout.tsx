import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { CommandPalette } from "./command-palette";
import { ButtonLink } from "../components/ui";
import { PrimaryNav } from "../components/primary-nav";
import { ToastProvider } from "../components/toast";
import { DEMO_MODE } from "../lib/data-source";

export const metadata: Metadata = {
  title: "Cronhaus",
  description: "Scheduled-job and webhook automation runner for developers",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-canvas text-ink">
        <ToastProvider>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-ink"
        >
          Skip to content
        </a>
        <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 sm:px-6">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline py-4">
            <div className="flex items-baseline gap-3">
              <Link href="/" className="text-base font-semibold tracking-tight hover:text-accent">
                Cronhaus
              </Link>
              <span className="hidden font-mono text-xs text-ink-muted sm:inline">
                scheduled jobs, guaranteed
              </span>
            </div>
            <PrimaryNav />
            <div className="flex items-center gap-2">
              <ButtonLink href="/jobs/new" variant="primary" size="sm">
                New job
              </ButtonLink>
              <CommandPalette />
            </div>
          </header>
          {DEMO_MODE ? (
            <p className="border-b border-warn/20 bg-warn/5 py-2 text-center text-xs text-warn">
              Static demo of fixed sample data — read-only.{" "}
              <a
                href="https://github.com/TDSxJONEY/cronhaus#run-it"
                className="underline hover:text-ink"
              >
                Run the real stack
              </a>{" "}
              to use Cronhaus on your own jobs.
            </p>
          ) : null}
          <main id="main" className="flex-1 py-6 sm:py-8">
            {children}
          </main>
        </div>
        </ToastProvider>
      </body>
    </html>
  );
}