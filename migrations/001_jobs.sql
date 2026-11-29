-- 001_jobs.sql — scheduled jobs (cron / one-off / webhook targets)
--
-- next_run_at is the scheduler's cursor: the loop scans jobs whose next_run_at
-- is due, inserts a run, and advances next_run_at in the SAME transaction,
-- guarded by the old value (optimistic concurrency) so restarts never double-fire.

CREATE TABLE IF NOT EXISTS jobs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  target_url        text NOT NULL CHECK (length(target_url) BETWEEN 1 AND 2048),
  method            text NOT NULL DEFAULT 'POST'
                      CHECK (method IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD')),
  headers           jsonb NOT NULL DEFAULT '{}'::jsonb,
  body              jsonb,
  schedule_type     text NOT NULL
                      CHECK (schedule_type IN ('cron', 'once', 'webhook')),
  cron_expression   text CHECK (cron_expression IS NULL OR length(cron_expression) <= 255),
  timezone          text NOT NULL DEFAULT 'UTC',
  run_at            timestamptz,
  next_run_at       timestamptz,
  enabled           boolean NOT NULL DEFAULT true,
  timeout_ms        integer NOT NULL DEFAULT 30000 CHECK (timeout_ms BETWEEN 100 AND 600000),
  max_attempts      integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 20),
  backoff           jsonb NOT NULL DEFAULT
                      '{"baseMs":30000,"factor":4,"maxMs":3600000,"jitter":"full"}'::jsonb,
  concurrency_limit integer NOT NULL DEFAULT 1 CHECK (concurrency_limit BETWEEN 1 AND 50),
  version           integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT jobs_schedule_shape CHECK (
    (schedule_type = 'cron'   AND cron_expression IS NOT NULL)
 OR (schedule_type = 'once'   AND run_at IS NOT NULL)
 OR (schedule_type = 'webhook')
  )
);

-- Scheduler scan: enabled jobs whose next fire is due.
CREATE INDEX IF NOT EXISTS jobs_next_run_at_idx
  ON jobs (next_run_at)
  WHERE enabled;