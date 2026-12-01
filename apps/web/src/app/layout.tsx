import type { Metadata, Viewport } from "next";
import "./globals.css";
import "../styles/v0.css";
import { AppShell } from "../components/v0/app-shell";
import { DEMO_MODE, createDataSource } from "../lib/data-source";
import type { Job } from "../lib/api";

export const metadata: Metadata = {
  title: "Cronhaus — Scheduled jobs, guaranteed",
  description: "A command center for scheduled jobs and reliable HTTP webhook execution.",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "white" },
    { media: "(prefers-color-scheme: dark)", color: "black" },
  ],
};

/**
 * Root layout for the v0 shell.
 *
 * The shell needs real data for search and the dead-letter count, but the
 * layout must never be the reason a page fails. If the API is unreachable, the
 * shell still renders with empty search data and the page itself reports the
 * outage with its own failure panel.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let jobs: readonly Job[] = [];
  let deadCount = 0;

  if (!DEMO_MODE) {
    try {
      const api = createDataSource();
      const [jobPage, stats] = await Promise.all([
        api.listJobs(null, 100),
        api.getStats().catch(() => null),
      ]);
      jobs = jobPage.items;
      deadCount = stats?.stats.deadLetterDepth ?? 0;
    } catch (error) {
      console.error("[layout] shell data failed", error);
      jobs = [];
    }
  }

  return (
    <html lang="en">
      <body>
        <AppShell jobs={jobs} deadCount={deadCount} demo={DEMO_MODE}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}