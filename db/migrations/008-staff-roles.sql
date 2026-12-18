-- Migration 008: the administration's staff and what each of them may reach (the owner's decisions, 17.12.2026). Adding this file applies nothing: running it on any hosted database
-- needs the owner's approval. Additive only: three new tables and their indexes. The main administrators stay in KASPCHEM_ADMIN_EMAILS (Netlify's environment): no screen and no row here can make
-- anyone a main administrator. Every request asks these tables again, so a revoked member is refused at once, also with a session that is still open.

-- office and station staff; a member is revoked, never deleted (the journal keeps who added and who revoked)
CREATE TABLE IF NOT EXISTS staff_members (
  id           BIGSERIAL PRIMARY KEY,
  email        TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('office','station')),
  added_by     TEXT NOT NULL,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_by   TEXT,
  revoked_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_members_active_idx ON staff_members (lower(email)) WHERE revoked_at IS NULL;

-- the cases a station worker may open: the families they took in, and those they located with two details that match; until the end of that day
CREATE TABLE IF NOT EXISTS staff_assignments (
  id           BIGSERIAL PRIMARY KEY,
  staff_email  TEXT NOT NULL,
  case_id      BIGINT NOT NULL REFERENCES family_cases(id) ON DELETE CASCADE,
  source       TEXT NOT NULL CHECK (source IN ('intake','located','assigned')),
  assigned_by  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  ended_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS staff_assignments_staff_idx ON staff_assignments (lower(staff_email), expires_at);

-- what an office worker asks and a main administrator decides: today only the erasure of identity details at the family's request
CREATE TABLE IF NOT EXISTS staff_requests (
  id           BIGSERIAL PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('identity_erase')),
  request_id   BIGINT NOT NULL REFERENCES case_items(request_id) ON DELETE CASCADE,
  asked_by     TEXT NOT NULL,
  reason       TEXT,
  asked_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  state        TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','done','declined')),
  decided_by   TEXT,
  decided_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_requests_open_idx ON staff_requests (kind, request_id) WHERE state = 'open';
