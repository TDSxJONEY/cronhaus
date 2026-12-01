# Cronhaus

Self-hostable scheduled-job and webhook automation runner for developers —
durable retries, dead-letter queue with replay, lease-based crash recovery,
and one-command `docker compose up`.

> Early development. Architecture, governance, and scope live in
> [PROJECT_MEMORY.md](PROJECT_MEMORY.md); agent and contributor rules live in
> [AGENT_RULES.md](AGENT_RULES.md).

## Run it

```bash
docker compose up
```

That brings up Postgres, the engine (API + scheduler + worker in one process),
and the dashboard, with demo data already seeded so nothing looks empty:

| Service | URL |
|---|---|
| Dashboard | http://localhost:3000 |
| API | http://localhost:4000/v1 |

Three jobs are seeded on first boot — one healthy, one that already reached the
dead-letter queue, and one that times out — with ~15 historical runs behind them.
Delete them and the stack keeps working; set `SEED_DEMO=false` to skip the seed
entirely. `SEED_DEMO` is idempotent: restarting the stack never duplicates the
demo.

## Share it without running it

The dashboard has a second build mode that renders a fixed sample dataset into
plain HTML and JavaScript — no server, no database, nothing to attack:

```bash
npm run build:demo -w @cronhaus/web    # writes apps/web/out
```

It is read-only by construction: a static host has no Node process for a write
to run in, so the buttons are not hidden, they are not built. Drop the output on
any static host (or `npx serve apps/web/out`) to share a link that always works
and always shows the same numbers. See
[RUN_LOCAL.md §8](RUN_LOCAL.md) for what a visitor can and cannot do.

### The dashboard

The dashboard is built for one job: answer "is anything wrong?" and then let you
fix it.

- **Overview** is a command center. It leads with the failure state and a direct
  recovery action, then the four numbers that give it context: active jobs, runs
  in 24h, success rate, and dead-letter depth. Its chart is scaled, time-accurate,
  and ships a screen-reader table.
- **Jobs** is a management workspace — open a job, run it now, pause or resume it,
  or delete it with confirmation. Desktop gets dense rows; phones get purpose-built
  cards with the same fields.
- **Runs** is the investigation surface. Job, state, HTTP, duration, error, and
  time filters live in the URL, so a filtered view is linkable.
- **Run detail** is an execution inspector: the failure explained in operational
  language, attempt and timing context, and syntax-aware request/response panels.
  JSON is pretty-printed; HTML or plain text is preserved verbatim and never
  rendered as markup.
- **Dead letter** is the recovery workspace. Replay always inserts a new run; the
  dead row is never modified.

The layout is desktop-first but usable at phone widths: dense tables on desktop,
stacked cards on mobile.

### Pointing the dashboard at another API

The API base URL is baked into the dashboard image at build time (Next inlines
public env), so a different backend is a rebuild:

```bash
docker compose build --build-arg NEXT_PUBLIC_API_URL=http://your-api:4000 web
```

### Publishing it publicly

The HTTPS profile is ready, and now so is authentication. Set a key first:

```bash
API_KEYS=chk_your_key_here ACME_DOMAIN=cronhaus.duckdns.org docker compose --profile tls up
```

Caddy terminates TLS for the domain and redirects HTTP to HTTPS; the dashboard
reads the same key from its environment and needs nothing else.

**Do not expose an instance without `API_KEYS` set.** With a key, every route
except `/v1/health`, `/v1/hooks/:token` and `/api/test-sink` requires one; without
it the API writes to anyone who can reach it. Keys are stored as digests, shown
once at creation, and revocable — see [RUN_LOCAL.md](RUN_LOCAL.md) §4c.

### Development

```bash
npm install
npm run build          # build every workspace
npm run typecheck      # strict, across core/api/web
npm run test           # includes the Postgres-backed suites when available
npm run test:e2e -w @cronhaus/web    # dashboard smoke suite; needs the stack on :3000
```

The queue guarantees are only real against a real Postgres, so the integration
suites run when `CRONHAUS_TEST_DATABASE_URL` points at one (CI runs one as a
service container):

```bash
docker run -d --name cronhaus-pg -e POSTGRES_PASSWORD=cronhaus \
  -e POSTGRES_USER=cronhaus -e POSTGRES_DB=cronhaus_test -p 5432:5432 postgres:16-alpine
CRONHAUS_TEST_DATABASE_URL=postgres://cronhaus:cronhaus@localhost:5432/cronhaus_test \
  npm run test
```

## What it guarantees

- **No double-fire.** A firing inserts the run and advances `next_run_at` in one
  transaction, guarded by the cursor the scheduler read — a restart or a second
  instance cannot duplicate a fire.
- **No lost runs.** A run is only owned while its lease is active, so a crashed
  worker's work is reclaimable the moment the lease lapses.
- **No silent failures.** Everything a target did is recorded: status, duration, a
  capped response preview, and an error kind (`timeout`, `dns`, `network`,
  `http_5xx`, `http_4xx`, `aborted`, `unknown`). Exhausted retries land in a
  dead-letter queue you can replay with one click.
- **Replay never mutates.** It inserts a new run, so the audit trail shows both
  what failed and what was retried.

`GET /v1/templates` returns the three built-in templates (keep-alive pinger,
job-board alerts, DSA revision reminders) as ready-to-post job payloads. The
dashboard can create, pause, resume, run now, and delete jobs; it does not yet
expose the template catalogue, editing a job's request, or key management as
screens — those remain API operations.

## Status

v0.3 is complete: webhooks, API keys, run-now idempotency, alerts, and the
operator dashboard. The visual redesign is delivered on the
`feature/cronhaus-visual-redesign` branch — a control-room design system, a
job-management workspace, and an execution inspector for run detail. See the
version checklist in PROJECT_MEMORY.md.

## Measured performance

Taken with `node bench/run.mjs` against `docker compose up` on a single node
(4 CPU / 16 GB Linux container host), default configuration — 4 concurrent workers,
1-second scheduler tick, Postgres 16, no Redis. These are **single-run numbers**;
treat them as a shape, not a guarantee. Reproduce them with the stack running:

```bash
node bench/run.mjs
```

| Measurement | Result |
|---|---|
| `GET /v1/health` (HTTP floor) | ~5,000 req/s, p50 10 ms, p99 24 ms |
| `GET /v1/runs?limit=50` (operator read path) | ~500 req/s, p50 99 ms, p99 139 ms |
| `POST /v1/jobs` (write path: validation + insert) | ~410 req/s, p50 120 ms, p99 184 ms |
| Queue drain, 50 jobs: time to first fire | 30.2 s — the cron minute, not the engine |
| Queue drain, 50 jobs: fire → execute → record | 7.1 s (**7 runs/s**) |

The drain is the number that says something about Cronhaus, so it is worth
splitting in two. The 30 s before anything happens is the calendar: a `* * * * *`
job created at 12:00:47 is due at 12:01:00, so up to a minute passes with an empty
queue. Quoting that as throughput measures where in the minute you happened to
run, which is why it is reported separately rather than folded into a rate.

What is left — 50 runs claimed, executed against their target, and recorded, in
7.1 s — is the engine, and it is deliberately unoptimised: it is bounded by the
worker pool (4 concurrent) and the scheduler tick (1 s), not by the database. A
single Postgres query (the `SKIP LOCKED` claim) is not what a run spends its time
on — an HTTP call to the target is.

A second run on the same machine produced roughly a quarter of the health
throughput, and the drain rate varied similarly. Variance that large is the reason
these are reported as a shape rather than a spec.

## How it compares

| Tool | Type | Scheduling | Inbound webhooks | Durable retries + DLQ | Lease crash recovery | Web UI | 1-command stack | License | RAM |
|---|---|---|---|---|---|---|---|---|---|
| Linux crontab | minimal | ✅ cron | ❌ | ❌ | ❌ | ❌ | OS-native | GPL | ~0 |
| cron-job.org | SaaS cron | ✅ | ❌ | partial | ❌ | partial | n/a (SaaS) | proprietary | n/a |
| TickHook | scheduler | ✅ cron/interval | ✅ | ❌ | ❌ | minimal | ✅ | source-available | ~100 MB |
| n8n | workflow builder | ✅ trigger nodes | ✅ nodes | ✅ error workflow | partial | ✅ full | ⚠️ heavy (DB+Redis) | fair-code (SUL) | ~1–2 GB |
| Activepieces | workflow builder | ✅ trigger nodes | ✅ nodes | ✅ | partial | ✅ full | ⚠️ medium | MIT | ~0.6–1 GB |
| Svix | webhook gateway | ❌ | ✅ (inbound mgmt) | ✅ | partial | ✅ | ⚠️ service | OSS + paid cloud | ~200 MB |
| Hookdeck Outpost | webhook gateway | ❌ | ✅ | ✅ | partial | ✅ | medium | OSS + paid cloud | ~300 MB |
| Temporal / Airflow | workflow engines | ✅ | ✅ | ✅ | ✅ | ✅ heavy | ❌ | MIT/Apache | GB-scale |
| **Cronhaus** | **scheduled-job + webhook runner** | ✅ **cron/one-off** | ✅ **unified queue** | ✅ **backoff+jitter, DLQ+replay** | ✅ **lease reclaim** | ✅ **operator UI** | ✅ **one compose** | **MIT** | **~0.4 GB target** |

*Approximate comparison, drawn from the tools' own docs. Cronhaus's RAM figure is
a design target measured in Stage 5; the rest are as reported by each project.*

Where Cronhaus deliberately does **not** compete: no drag-and-drop canvas, no
400-connector registry, no multi-user workspaces. The integration model is "an
HTTP call with headers and a JSON body", which is a boundary rather than a gap —
it is what keeps the trust surface small and the composability total.

## License

MIT