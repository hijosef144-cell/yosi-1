-- Migration 007: ways into an account, a security journal, and the counters that cap voice calls (the owner's decisions s-17, b5, b6, 15-17.12.2026). Adding this file applies nothing: running it on any hosted database
-- needs the owner's approval. Additive only: three new tables and their indexes. portal_accounts.email stays as it is; moving the existing addresses into account_methods is a separate, approved step.
--
-- A verified way in (an e-mail or a phone) belongs to one account only while it is active. An account may hold several. Nothing here dials or sends.

CREATE TABLE IF NOT EXISTS account_methods (
  id           BIGSERIAL PRIMARY KEY,
  account_id   BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('email','phone')),
  value        TEXT NOT NULL,                       -- e-mail in lower case, or an Israeli phone as 05XXXXXXXX / 0XXXXXXXX
  verified_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS account_methods_active_uq ON account_methods (kind, value) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS account_methods_account_idx ON account_methods (account_id);

-- Sign-ins, ways added or removed, merges and "sign out everywhere": who and when, never a code or any content
CREATE TABLE IF NOT EXISTS account_events (
  id          BIGSERIAL PRIMARY KEY,
  account_id  BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('signin','method_added','method_removed','merged','signout_all','voice_call')),
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_events_idx ON account_events (account_id, created_at DESC);

-- Atomic caps for voice calls: one row per key and period; a call is placed only when its increment came back below the cap (INSERT ... ON CONFLICT ... DO UPDATE ... WHERE n < cap RETURNING)
CREATE TABLE IF NOT EXISTS voice_counters (
  key     TEXT NOT NULL,
  period  TEXT NOT NULL,
  n       INT NOT NULL DEFAULT 0,
  PRIMARY KEY (key, period)
);

-- Our own record of every voice call we asked for (no number, no code: a keyed hash of the number, and the platform's call and campaign ids). The daily comparison with the platform's list of
-- outbound calls flags any call that is not here: a sign that the key leaked (the lab's analysis, 17.12.2026).
CREATE TABLE IF NOT EXISTS voice_calls (
  id           BIGSERIAL PRIMARY KEY,
  number_hash  TEXT NOT NULL,
  purpose      TEXT NOT NULL CHECK (purpose IN ('signin','signup','link')),
  call_id      TEXT,
  campaign_id  TEXT,
  outcome      TEXT NOT NULL CHECK (outcome IN ('queued','refused','uncertain','capped')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voice_calls_time_idx ON voice_calls (created_at);

-- P1 (the owner, 16.12.2026, through the telephony lab): after every voice call the platform's replay is switched off (campaignPlaybackSet, then confirmed with campaignPlaybackGet), so that no one
-- calling the number back can hear the code. One row per campaign: 'off' once confirmed, 'failed' when every try failed. Ids only.
CREATE TABLE IF NOT EXISTS voice_playback (
  campaign_id  TEXT PRIMARY KEY,
  state        TEXT NOT NULL CHECK (state IN ('pending','off','failed')),
  tries        INT NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A code read aloud is held until its campaign's replay is confirmed off: a held code is not accepted (and a try at it is not counted). Released, or cancelled after three failed tries.
CREATE TABLE IF NOT EXISTS code_holds (
  code_id      BIGINT PRIMARY KEY REFERENCES portal_codes(id) ON DELETE CASCADE,
  campaign_id  TEXT,
  tries        INT NOT NULL DEFAULT 0,
  released_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
