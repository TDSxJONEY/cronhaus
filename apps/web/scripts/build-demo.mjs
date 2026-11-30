/**
 * Build the static, read-only demo export.
 *
 * Next decides between the two builds from `DEMO_MODE` at config time, which
 * makes it an environment variable a caller can forget to set. Wrapping it in a
 * script means the mode cannot be half-applied: the variable is set before Next
 * is ever loaded, so the config, the fixtures, and the bundle all see the same
 * value. The env-var syntax for this differs on every shell; this does not.
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

const build = spawnSync("next", ["build"], {
  cwd: webRoot,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    DEMO_MODE: "true",
    // The public name is the one Next inlines into the browser bundle, and the
    // read-only buttons are client components. Setting only the server-side name
    // leaves the client thinking it is the live dashboard.
    NEXT_PUBLIC_DEMO_MODE: "true",
  },
});

if (build.error === undefined && build.status !== 0) {
  console.error(`demo build failed with status ${String(build.status)}`);
}

process.exit(build.status ?? 1);