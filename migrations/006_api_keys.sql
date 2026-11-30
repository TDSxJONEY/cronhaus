-- 006_api_keys.sql — API keys, stored hashed.
--
-- A key is a bearer secret: presenting it is the whole proof, so the only thing
-- that can be stored safely is its digest. sha256 is deliberate rather than bcrypt
-- or argon2 — those exist to slow down guessing against a low-entropy secret, and
-- a 256-bit random key has nothing to guess. Speed is what makes the lookup an
-- index scan instead of a scan-and-hash.
--
-- The key itself is shown exactly once, at creation. `prefix` is kept so an
-- operator can tell which key is which in a log line without the row being a
-- secret; `last_used_at` is what makes rotation a decision rather than a guess.

CREATE TABLE IF NOT EXISTS api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  key_hash     text NOT NULL UNIQUE,
  prefix       text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

-- The lookup path: an unrevoked key by its digest.
CREATE INDEX IF NOT EXISTS api_keys_hash_idx
  ON api_keys (key_hash)
  WHERE revoked_at IS NULL;