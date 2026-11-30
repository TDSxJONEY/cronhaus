-- 008_jobs_alert_webhook.sql — per-job failure alerts (ADR-016).
--
-- Alerts are opt-in per job, and the URL is supplied by the operator rather than
-- chosen by Cronhaus: an instance-level default can also come from the environment,
-- and a job-level URL overrides it.
--
-- The URL is a whole webhook, not a channel name, because both Discord and
-- Telegram accept a POST to a fixed URL — the channel is in the URL, which means
-- the project never has to hold a credential or know a chat id.
--
-- Alert delivery is deliberately not transactional with the run: a failed alert
-- must never make a dead run un-recorded, because the run is the product and the
-- alert is a convenience.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS alert_webhook_url text CHECK (alert_webhook_url IS NULL OR length(alert_webhook_url) <= 2048);