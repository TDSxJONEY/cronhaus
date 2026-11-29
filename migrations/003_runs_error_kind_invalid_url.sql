-- 003_runs_error_kind_invalid_url.sql — add the invalid_url error kind.
--
-- A target URL that is not http(s) cannot be fetched at all: the job is
-- misconfigured, and the run fails before a socket is ever opened. Recording that
-- as `unknown` would hide a configuration error inside "something went wrong",
-- which is the one distinction an operator cannot act on.
--
-- The constraint is replaced rather than edited in place: a merged migration is
-- never modified (AGENT_RULES §4).

ALTER TABLE runs DROP CONSTRAINT IF EXISTS runs_error_kind_check;

ALTER TABLE runs ADD CONSTRAINT runs_error_kind_check CHECK (error_kind IN
  ('timeout', 'dns', 'network', 'http_5xx', 'http_4xx', 'aborted', 'unknown', 'invalid_url'));