import type { Metadata, Viewport } from "next";
import "./globals.css";
import "../styles/v0.css";
import { AppShell } from "../components/v0/app-shell";
import { DEMO_MODE } from "../lib/data-source";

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
 * It deliberately does not fetch the API. Shell search and the dead-letter count
 * are loaded by the shell through a server action after hydration; a layout that
 * fetched would turn every route dynamic and make the production build fail when
 * the API is not running in the build container.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell demo={DEMO_MODE}>{children}</AppShell>
      </body>
    </html>
  );
}