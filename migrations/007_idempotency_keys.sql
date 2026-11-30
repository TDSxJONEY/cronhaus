-- 007_idempotency_keys.sql — dedupe window for run-now.
--
-- A client that retries a request must not start a second run: a retry after a
-- timeout is indistinguishable from a first attempt, so the server has to remember
-- the first one. The window is 24h by product decision (v0.3).
--
-- The unique index is what makes it safe under concurrency rather than by luck:
-- two simultaneous requests with the same key cannot both insert, so one of them
-- is forced to look up what the other created.
--
-- Expired rows are deleted rather than filtered, because a unique index cannot
-- express a time window - the window is a policy, the index is a mechanic.

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id     uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  key        text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  run_id     uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idempotency_keys_job_key_idx
  ON idempotency_keys (job_id, key);