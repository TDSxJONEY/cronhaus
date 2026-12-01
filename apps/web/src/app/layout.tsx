import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { CommandPalette } from "./command-palette";
import { ToastProvider } from "../components/toast";
import { PrimaryNav } from "../components/primary-nav";
import { ButtonLink } from "../components/ui";
import { PlusIcon } from "../components/icons";
import { DEMO_MODE } from "../lib/data-source";

export const metadata: Metadata = {
  title: "Cronhaus",
  description: "Scheduled-job and webhook automation runner for developers",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-canvas text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-ink"
        >
          Skip to content
        </a>
        <ToastProvider>
          <div className="mx-auto flex min-h-screen max-w-[84rem] flex-col px-4 sm:px-6 lg:px-8">
            {/* The shell is the product's frame: brand, where you are, and the one
                action every screen needs. It stays quiet so the pages can lead. */}
            <header className="sticky top-0 z-30 -mx-4 mb-6 border-b border-hairline bg-canvas/85 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <Link href="/" className="group flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-md border border-accent/25 bg-accent/10 text-accent"
                  >
                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.7}>
                      <circle cx="8" cy="8" r="5.2" />
                      <path d="M8 4.6V8l2.3 1.7" strokeLinecap="round" />
                    </svg>
                  </span>
                  <span className="flex flex-col leading-none">
                    <span className="text-sm font-semibold tracking-tight text-ink group-hover:text-accent">
                      Cronhaus
                    </span>
                    <span className="mt-0.5 hidden text-2xs text-ink-faint sm:block">
                      scheduled jobs, guaranteed
                    </span>
                  </span>
                </Link>
                <PrimaryNav />
                <div className="ml-auto flex items-center gap-2">
                  <ButtonLink href="/jobs/new" variant="primary" size="sm" icon={<PlusIcon className="h-3.5 w-3.5" />}>
                    New job
                  </ButtonLink>
                  <CommandPalette />
                </div>
              </div>
            </header>

            {DEMO_MODE ? (
              <p className="mb-6 rounded-md border border-warn/25 bg-warn/10 px-4 py-2 text-center text-xs text-warn">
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

            <main id="main" className="flex-1 pb-12">
              {children}
            </main>
          </div>
        </ToastProvider>
      </body>
    </html>
  );
}