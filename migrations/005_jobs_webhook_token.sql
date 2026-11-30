-- 005_jobs_webhook_token.sql — the URL secret for inbound webhooks.
--
-- A webhook job is addressed by a token that only the caller knows, so the run
-- queue can be filled by a POST from anywhere without authenticating the caller.
-- One partial unique index rather than a column constraint: the token belongs to
-- webhook jobs only, and NULL is the normal case for every other job.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS webhook_token text;

CREATE UNIQUE INDEX IF NOT EXISTS jobs_webhook_token_idx
  ON jobs (webhook_token)
  WHERE webhook_token IS NOT NULL;

-- The token is a URL segment, so it must not contain a slash.
ALTER TABLE jobs
  ADD CONSTRAINT jobs_webhook_token_shape
  CHECK (webhook_token IS NULL OR webhook_token !~ '/');