import type { Metadata } from "next";
import "./globals.css";
import { CommandPalette } from "./command-palette";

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
          <main className="flex-1 py-8">{children}</main>
        </div>
      </body>
    </html>
  );
}