-- 004_jobs_rate_limit.sql — optional per-job pacing.
--
-- A job that calls a rate-limited third-party API needs to hold itself below
-- that limit regardless of how many workers or instances are running. A NULL is
-- the default and means "no limit", so every existing job keeps its behaviour.
--
-- Stored per second, capacity of one token (strictly paced), matching the bucket
-- in core. The floor is one request per 11.6 days rather than a round number:
-- anything slower is not a rate limit, and a "one call per hour" job is a
-- perfectly ordinary thing to configure against a paid API's quota.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS rate_limit_per_second numeric(14,6) CHECK (rate_limit_per_second IS NULL OR rate_limit_per_second >= 0.000001);