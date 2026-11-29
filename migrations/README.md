# Migrations

Sequential, versioned, forward-only. Applied in filename order by the migration
runner (delivered with `apps/api` in Stage 2; until then, apply manually with
`psql "$DATABASE_URL" -f migrations/001_jobs.sql`).

Rules (AGENT_RULES §4):
- never edit a migration that has been applied/merged — add a new numbered file;
- every schema change lands here as its own atomic commit;
- `psql "$DATABASE_URL" -f migrations/002_runs.sql` etc.; the runner records
  applied files in `schema_migrations` to stay idempotent.