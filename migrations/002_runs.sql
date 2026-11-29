-- 002_runs.sql — one row per execution (a run), one row per retry attempt trail.
--
-- Persisted row states: pending | running | succeeded | dead
--   pending -> running (claim) -> succeeded
--                              -> pending (retryable failure, attempt+1)
--                              -> dead    (attempts exhausted)
--   running -> pending (lease expired; reclaimed, attempt already burned)
-- Replay never mutates a row: it inserts a NEW run row (full audit trail kept).

CREATE TABLE IF NOT EXISTS runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  attempt          integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  state            text NOT NULL CHECK (state IN ('pending', 'running', 'succeeded', 'dead')),
  scheduled_for    timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  finished_at      timestamptz,
  lease_expires_at timestamptz,
  locked_by        text,
  duration_ms      integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  http_status      integer CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  request_snapshot jsonb,
  response_preview text,
  error_kind       text CHECK (error_kind IN
                     ('timeout', 'dns', 'network', 'http_5xx', 'http_4xx', 'aborted', 'unknown')),
  error_message    text,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Claim hot path: due pending runs, oldest fire first.
CREATE INDEX IF NOT EXISTS runs_pending_idx
  ON runs (scheduled_for)
  WHERE state = 'pending';

-- Reclaim path: expired leases among running runs.
CREATE INDEX IF NOT EXISTS runs_running_lease_idx
  ON runs (lease_expires_at)
  WHERE state = 'running';

-- Operator views: per-job history and the dead-letter queue.
CREATE INDEX IF NOT EXISTS runs_job_created_idx
  ON runs (job_id, created_at DESC);

CREATE INDEX IF NOT EXISTS runs_dead_idx
  ON runs (created_at DESC)
  WHERE state = 'dead';