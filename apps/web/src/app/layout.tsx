import type { Metadata } from "next";
import "./globals.css";
import { CommandPalette } from "./command-palette";
import { DEMO_MODE } from "../lib/data-source";

export const metadata: Metadata = {
  title: "Cronhaus",
  description: "Scheduled-job and webhook automation runner for developers",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-canvas text-ink">
        <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-6">
          <header className="flex items-center justify-between border-b border-hairline py-4">
            <div className="flex items-baseline gap-3">
              <span className="text-base font-semibold tracking-tight">Cronhaus</span>
              <span className="font-mono text-xs text-ink-muted">scheduled jobs, guaranteed</span>
            </div>
            <nav className="flex items-center gap-5 text-sm text-ink-muted">
              <a className="hover:text-ink" href="/jobs">
                Jobs
              </a>
              <a className="hover:text-ink" href="/runs">
                Runs
              </a>
              <a className="hover:text-ink" href="/dead-letter">
                Dead letter
              </a>
              <CommandPalette />
            </nav>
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
          <main className="flex-1 py-8">{children}</main>
        </div>
      </body>
    </html>
  );
}