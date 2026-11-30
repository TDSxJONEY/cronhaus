/**
 * Cronhaus load benchmarks.
 *
 *   node bench/run.mjs                    # against http://localhost:4000
 *   API_URL=http://app:4000 node ...      # from inside the compose network
 *   DRAIN_JOBS=50 node ...                # jobs used by the drain test
 *
 * Four measurements, in the order they matter:
 *   1. health          - the floor: how fast the HTTP layer is with no work
 *   2. run log read    - the operator path, with keyset pagination
 *   3. job create      - the write path: Zod validation plus a jsonb insert
 *   4. queue drain     - the number that is actually about Cronhaus: schedule N
 *                        jobs, then watch them fire, execute, and record
 *
 * The drain test reports TWO span figures, and the split is the point:
 *
 *   time to first fire - calendar, not engine. A `* * * * *` job created at
 *                        12:00:47 is due at 12:01:00, so up to a minute passes
 *                        before any run exists. Reporting that as throughput
 *                        measures where in the minute you happened to run.
 *   drain after first  - engine. From the moment the queue starts filling to
 *                        the last run recorded: firing, claiming, executing,
 *                        and writing, across the worker pool.
 *
 * The second figure is the one quoted in the README, because it is the one that
 * says something about Cronhaus rather than about a clock.
 *
 * The drain test creates real jobs. They are cleaned up afterwards, by name, so
 * a benchmark run leaves no debris in a demo stack.
 */

import autocannon from "autocannon";

const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const DRAIN_JOBS = Number(process.env.DRAIN_JOBS ?? 50);
const PREFIX = `bench-${Date.now().toString(36)}`;

const JSON_HEADERS = { "content-type": "application/json" };

function hr(title) {
  console.log(`\n${"-".repeat(72)}\n${title}\n${"-".repeat(72)}`);
}

async function shoot(url, options) {
  const result = await autocannon({ url, ...options });
  return {
    rps: Math.round(result.requests.average),
    p50: result.latency.average,
    p99: result.latency.p99,
    errors: result.errors,
    non2xx: result.non2xx,
  };
}

function show(label, stats) {
  console.log(
    `${label.padEnd(22)} ${String(stats.rps).padStart(7)} req/s   ` +
      `p50 ${String(Math.round(stats.p50)).padStart(4)}ms   ` +
      `p99 ${String(Math.round(stats.p99)).padStart(5)}ms   ` +
      `${stats.non2xx} non-2xx`,
  );
  if (stats.errors > 0 || stats.non2xx > 0) {
    console.log(`  !! ${stats.errors} errors, ${stats.non2xx} non-2xx responses`);
  }
}

async function api(path, init) {
  const response = await fetch(`${API_URL}${path}`, init);
  if (!response.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${response.status}`);
  }
  return response.json();
}

/** Every job this run created is tracked by name prefix, not by id. */
const PREFIX_MARKER = `${PREFIX}-`;

async function createJob(name, cronExpression, targetUrl) {
  const body = {
    name,
    targetUrl,
    method: "GET",
    scheduleType: "cron",
    cronExpression,
    timezone: "UTC",
    timeoutMs: 10_000,
    maxAttempts: 1,
  };
  const { job } = await api("/v1/jobs", {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return job;
}

/**
 * Delete everything this run created, by name, sweeping until a pass deletes
 * nothing.
 *
 * The write-path benchmark fires POST /v1/jobs directly, so its jobs are never
 * returned to this script — an id-tracking cleanup would miss every one of them
 * (which is exactly how ~1,700 stray jobs ended up in a demo database the first
 * time this ran). Sweeping by prefix is the only thing that cannot leak.
 *
 * A single pass is not enough: the write benchmark's trailing responses can land
 * after the sweep has already paged past the newest rows. Repeating until a pass
 * deletes nothing is what makes cleanup idempotent rather than lucky.
 */
async function cleanup() {
  let deleted = 0;
  for (let pass = 0; pass < 10; pass += 1) {
    let passDeleted = 0;
    let cursor = null;
    do {
      const page = await api(`/v1/jobs?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      for (const job of page.jobs ?? []) {
        if (!job.name.startsWith(PREFIX_MARKER)) continue;
        await fetch(`${API_URL}/v1/jobs/${job.id}`, { method: "DELETE" }).catch(() => undefined);
        passDeleted += 1;
      }
      cursor = page.nextCursor;
    } while (cursor !== null && cursor !== undefined);
    deleted += passDeleted;
    if (passDeleted === 0) break;
  }
  return deleted;
}

async function main() {
  console.log(`API: ${API_URL}`);
  const startedAt = Date.now();
  const results = {};

  // A guaranteed-existing target that answers instantly and never fails.
  const sink = `${API_URL}/api/test-sink?status=200`;

  try {
    hr("1. Health (HTTP floor)");
    results.health = await shoot(`${API_URL}/v1/health`, {
      duration: 10,
      connections: 50,
    });
    show("GET /v1/health", results.health);

    hr("2. Run log read (operator path, 50 rows)");
    results.runLog = await shoot(`${API_URL}/v1/runs?limit=50`, {
      duration: 10,
      connections: 50,
    });
    show("GET /v1/runs?limit=50", results.runLog);

    hr("3. Job create (write path: validation + insert)");
    results.create = await shoot(`${API_URL}/v1/jobs`, {
      duration: 10,
      connections: 50,
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({
        name: `${PREFIX}-write`,
        targetUrl: sink,
        method: "GET",
        scheduleType: "cron",
        cronExpression: "0 0 1 1 *",
        timezone: "UTC",
        timeoutMs: 10_000,
        maxAttempts: 1,
      }),
    });
    show("POST /v1/jobs", results.create);

    hr(`4. Queue drain (${DRAIN_JOBS} jobs, fire -> execute -> record)`);
    const drainIds = new Set();
    for (let i = 0; i < DRAIN_JOBS; i += 1) {
      const job = await createJob(`${PREFIX}-drain-${i}`, "* * * * *", sink);
      drainIds.add(job.id);
    }
    console.log(`created ${DRAIN_JOBS} jobs, all due on the next minute boundary`);

    /**
     * Count this run's runs across the whole log, not the first page.
     *
     * Pages are keyset-paginated, so a count taken from page one is a count of
     * whatever is newest — which after the write benchmark is a lot of rows that
     * are not these jobs. Every pass here therefore walks to the end of the log.
     */
    async function tally() {
      let seen = 0;
      let succeeded = 0;
      for (let cursor = null; ; ) {
        const page = await api(`/v1/runs?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
        for (const run of page.runs ?? []) {
          if (!drainIds.has(run.jobId)) continue;
          seen += 1;
          if (run.state === "succeeded") succeeded += 1;
        }
        if (page.nextCursor === null || page.nextCursor === undefined) break;
        cursor = page.nextCursor;
      }
      return { seen, succeeded };
    }

    const waitStart = Date.now();
    let firstSeenAt = null;
    let allDoneAt = null;
    let succeeded = 0;
    while (Date.now() - waitStart < 300_000) {
      const tallyResult = await tally();
      // The queue starting to fill is the engine's start, not the calendar's.
      if (firstSeenAt === null && tallyResult.seen > 0) firstSeenAt = Date.now();
      if (tallyResult.succeeded >= DRAIN_JOBS) {
        succeeded = tallyResult.succeeded;
        allDoneAt = Date.now();
        break;
      }
      succeeded = tallyResult.succeeded;
      // Fast polling while waiting: the drain span is measured, and a 1s poll
      // would put a second of quantization error into a figure that is seconds.
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    const toFirstFire = firstSeenAt === null ? null : (firstSeenAt - waitStart) / 1000;
    const drainSeconds = firstSeenAt !== null ? (allDoneAt ?? Date.now()) - firstSeenAt : null;
    const drain = drainSeconds === null ? null : drainSeconds / 1000;

    results.drain = {
      jobs: DRAIN_JOBS,
      succeeded,
      secondsToFirstFire: toFirstFire === null ? null : Math.round(toFirstFire * 10) / 10,
      drainSeconds: drain === null ? null : Math.round(drain * 10) / 10,
      runsPerSecond: drain === null || drain === 0 ? null : Math.round((succeeded / drain) * 10) / 10,
    };
    console.log(
      `${succeeded}/${DRAIN_JOBS} runs succeeded; ` +
        `first fire after ${results.drain.secondsToFirstFire}s (cron granularity), ` +
        `drained in ${results.drain.drainSeconds}s ` +
        `(${results.drain.runsPerSecond} runs/s sustained)`,
    );

    console.log(`\ntotal wall clock: ${Math.round((Date.now() - startedAt) / 1000)}s`);
    console.log("\n(as JSON, for a number that has to be quoted)");
    console.log(JSON.stringify({ apiUrl: API_URL, ...results }, null, 2));
  } finally {
    const removed = await cleanup();
    console.log(`\ncleaned up ${removed} benchmark jobs`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});