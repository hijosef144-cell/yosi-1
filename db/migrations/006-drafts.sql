-- Migration 006: saved questionnaires (drafts), the results-only mail, consent to reminders, and the purpose of a sign-in code (the owner's decisions s-1 to s-17, 15.12.2026). Adding this file applies nothing:
-- running it on any hosted database needs the owner's approval. Additive only: five new tables and their indexes; no existing table, column or row changes. The way back is db/rollback/006-drafts.rollback.sql.
--
-- A draft is not a request: no case, no item, nothing for a provider. It holds the answers, the services taken out, the follow-up answers and where the family stopped; never a name, phone, identity detail
-- or grant answer. Administrators may read drafts ("questionnaires in progress", s-6), each look recorded in audit_log; providers never. Nothing deletes a draft by date (s-7): the family discards it.

CREATE TABLE IF NOT EXISTS family_drafts (
  id               BIGSERIAL PRIMARY KEY,
  account_id       BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  entry            TEXT NOT NULL CHECK (entry IN ('family','focus')),
  areas            JSONB NOT NULL DEFAULT '[]',
  answers          JSONB NOT NULL DEFAULT '{}',
  off              JSONB NOT NULL DEFAULT '[]',
  intake           JSONB NOT NULL DEFAULT '{}',
  stage            TEXT NOT NULL DEFAULT 'start',
  step             INT NOT NULL DEFAULT 0,
  content_version  TEXT NOT NULL,
  rev              INT NOT NULL DEFAULT 1,
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','submitted','discarded')),
  origin           TEXT NOT NULL DEFAULT 'home' CHECK (origin IN ('home','station')),   -- for figures only; changes no behaviour (s-13)
  case_id          BIGINT REFERENCES family_cases(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at     TIMESTAMPTZ,
  discarded_at     TIMESTAMPTZ,
  reminders_sent   INT NOT NULL DEFAULT 0,
  last_reminded_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS family_drafts_account_idx ON family_drafts (account_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS family_drafts_open_idx ON family_drafts (status, updated_at) WHERE status = 'open';

-- Consents of an account, apart from the consent of a request: draft_contact = reminders and an administrator's message about a saved questionnaire (s-16). Withdrawn, never deleted.
CREATE TABLE IF NOT EXISTS account_consents (
  id            BIGSERIAL PRIMARY KEY,
  account_id    BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('draft_contact')),
  version       TEXT NOT NULL,
  source        TEXT NOT NULL CHECK (source IN ('save','personal_area')),
  given_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS account_consents_idx ON account_consents (account_id, kind);

-- One row per reminder or manual message about a draft; dedupe_key makes a second one of the same kind impossible (s-16).
CREATE TABLE IF NOT EXISTS draft_contacts (
  id          BIGSERIAL PRIMARY KEY,
  draft_id    BIGINT NOT NULL REFERENCES family_drafts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('reminder','manual')),
  seq         INT NOT NULL DEFAULT 1,
  dedupe_key  TEXT NOT NULL UNIQUE,
  state       TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed','blocked')),
  attempts    INT NOT NULL DEFAULT 0,
  sent_by     TEXT,
  template    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ
);

-- The results-only path (s-9, s-9a): a technical record that a summary was sent. No content, no readable address.
CREATE TABLE IF NOT EXISTS result_mails (
  id          BIGSERIAL PRIMARY KEY,
  email_hash  TEXT NOT NULL,
  asked_by    TEXT,
  origin      TEXT NOT NULL DEFAULT 'home' CHECK (origin IN ('home','station')),
  state       TEXT NOT NULL CHECK (state IN ('sent','failed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS result_mails_hash_idx ON result_mails (email_hash, created_at);

-- What a sign-in code is for, when it is not for signing in: results (the results-only mail) or link (adding a way in, s-17). A code of one purpose never works for another.
CREATE TABLE IF NOT EXISTS code_purposes (
  code_id  BIGINT PRIMARY KEY REFERENCES portal_codes(id) ON DELETE CASCADE,
  purpose  TEXT NOT NULL CHECK (purpose IN ('results','link'))
);
