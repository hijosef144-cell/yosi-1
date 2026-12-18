-- Migration 005: holding a suspected duplicate for an administrator (the owner's decisions 14, t-1 to t-4, 15-16.12.2026), and the identity details of the work grant quick check (decisions 10, 12, t-5 to t-7). Adding this file applies nothing: running it on any hosted database needs the owner's approval.
-- Additive only, like every migration: two new tables and four indexes. No existing table, column or row is changed. The way back is db/rollback/005-dedupe-holds.rollback.sql.
--
-- A service item is held when the same service, for overlapping persons, from the same phone or e-mail, is still open in another case created in the last 90 days. A held item stays in its case,
-- is not passed to the provider (no message, not in the provider's area, figures or reminders), and waits for an administrator: released (then one message for it alone) or cancelled as a duplicate.
-- The family is shown no special state for it. The exact same submission sent twice is stopped earlier, by family_cases.submission_id, and never reaches this table.

CREATE TABLE IF NOT EXISTS item_holds (
  request_id   BIGINT PRIMARY KEY REFERENCES case_items(request_id) ON DELETE CASCADE,
  state        TEXT NOT NULL DEFAULT 'held' CHECK (state IN ('held','released','cancelled')),
  reason       JSONB NOT NULL,                        -- the earlier cases that matched and how (phone, e-mail or both); never a name, phone or address
  held_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at   TIMESTAMPTZ,
  decided_by   TEXT,                                  -- kind:id of who decided, e.g. admin:<e-mail> (ready for other kinds of actors)
  release_key  TEXT UNIQUE                            -- the dedupe_key of the one message that carries this item after a release
);
CREATE INDEX IF NOT EXISTS item_holds_state_idx ON item_holds (state);
CREATE INDEX IF NOT EXISTS family_cases_phone_idx ON family_cases (contact_phone);
CREATE INDEX IF NOT EXISTS family_cases_email_idx ON family_cases (lower(contact_email));
CREATE INDEX IF NOT EXISTS case_items_offer_idx ON case_items (offer_key);

-- Service 13 only (the work grant quick check), and only while the owner's switch private.grant_identity_enabled is on: number, issue date, a valid passport (yes/no) and abroad in the last three years (yes/no), per person.
-- A table of its own because item_identity (004) allows only me/husband/wife and holds the authorization of the insurance agency; the grant may be for the spouse ('sp') and has no authorization.
-- Encrypted by the application before it arrives (the same key and scheme as item_identity); in no message, log, export or print; shown to the provider of the item alone, each view recorded; kept until the family asks to erase.
CREATE TABLE IF NOT EXISTS grant_identity (
  request_id       BIGINT NOT NULL REFERENCES case_items(request_id) ON DELETE CASCADE,
  person           TEXT NOT NULL CHECK (person IN ('me','sp','husband','wife')),
  payload          TEXT,
  consent_version  TEXT,
  consent_at       TIMESTAMPTZ,
  provided_at      TIMESTAMPTZ,
  purged_at        TIMESTAMPTZ,
  PRIMARY KEY (request_id, person)
);
