-- Migration 004: family cases, service items, grouped dispatch, personal areas and the price list. Adding this file applies nothing: running it on any hosted database needs the owner's approval, like every migration before it.
-- It only adds: eleven tables, their indexes, and two triggers that keep a request and its item in one state. The way back is db/rollback/004-family-cases.rollback.sql.
--
-- What is reused: applicants, treatment_requests (one per service item, so the dashboard, the export, the outcomes and the revenues keep working), consents, request_notes, professionals, services, audit_log.
-- What is new: a case that ties the items of one submission together, the treatment state of an item (the ONE source of it: the request's own status follows by trigger), an outbox with one row per message,
-- accounts with proof of address for families and providers, and the encrypted identity details that only service 23 needs.

CREATE TABLE IF NOT EXISTS family_cases (
  id               BIGSERIAL PRIMARY KEY,
  submission_id    UUID NOT NULL UNIQUE,                 -- made by the browser once per submission: a second send of the same one creates nothing
  applicant_id     BIGINT NOT NULL REFERENCES applicants(id) ON DELETE CASCADE,
  contact_name     TEXT NOT NULL,                        -- exactly what was typed and confirmed for THIS case (the applicant row keeps the first details of a phone number)
  contact_phone    TEXT NOT NULL,
  contact_email    TEXT NOT NULL CHECK (contact_email <> ''),
  contact_hash     TEXT NOT NULL,
  entry            TEXT NOT NULL CHECK (entry IN ('family','quick','focus')),
  station          BOOLEAN NOT NULL DEFAULT FALSE,
  content_version  TEXT NOT NULL,
  answers          JSONB NOT NULL,
  consent_version  TEXT NOT NULL,
  areas            JSONB NOT NULL DEFAULT '[]',          -- the areas in which something came up (id, name, icon): what the family's certificate says, and nothing else about them
  consent_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS case_items (
  request_id             BIGINT PRIMARY KEY REFERENCES treatment_requests(id) ON DELETE CASCADE,
  case_id                BIGINT NOT NULL REFERENCES family_cases(id) ON DELETE CASCADE,
  offer_key              TEXT NOT NULL,
  title                  TEXT NOT NULL,
  professional_id        BIGINT REFERENCES professionals(id),        -- NULL only on the internal route
  route                  TEXT NOT NULL CHECK (route IN ('provider','internal')),
  persons                TEXT[] NOT NULL DEFAULT '{}',
  subtypes               JSONB NOT NULL DEFAULT '[]',
  flags                  JSONB NOT NULL DEFAULT '{}',
  shared_facts           JSONB NOT NULL DEFAULT '[]',                -- what the provider may see, frozen at submission; empty unless the owner allowed fields for this offer
  price_shown            JSONB,                                      -- exactly the words of the price the family was shown (a list: one, or one for each kind of service); a later change of the price list never touches it
  prep                   JSONB,                                      -- what this family was asked to prepare (title, text, link), frozen at submission; NULL for most services
  status                 TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','received','contacted','not_started','in_progress','waiting_for_family','completed','not_relevant','cancelled')),
  status_changed_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_acknowledged_at  TIMESTAMPTZ,
  first_contacted_at     TIMESTAMPTZ,
  family_update          TEXT,
  family_next_action     TEXT,
  expected_start_on      DATE,
  UNIQUE (case_id, offer_key),
  CHECK (route = 'internal' OR professional_id IS NOT NULL),
  CHECK (status <> 'waiting_for_family' OR family_next_action IS NOT NULL),
  CHECK (status <> 'not_started' OR expected_start_on IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS case_items_case_idx ON case_items (case_id);
CREATE INDEX IF NOT EXISTS case_items_provider_idx ON case_items (professional_id, status);

-- The timeline. `visibility`: a note for the family and an internal one are different rows, and the family's queries select only 'family'.
CREATE TABLE IF NOT EXISTS case_item_events (
  id          BIGSERIAL PRIMARY KEY,
  request_id  BIGINT NOT NULL REFERENCES case_items(request_id) ON DELETE CASCADE,
  actor       TEXT NOT NULL,
  actor_role  TEXT NOT NULL CHECK (actor_role IN ('system','provider','admin','family')),
  kind        TEXT NOT NULL CHECK (kind IN ('status','note','help','reminder','identity','assign')),
  old_status  TEXT,
  new_status  TEXT,
  reason      TEXT,
  body        TEXT,
  visibility  TEXT NOT NULL CHECK (visibility IN ('family','internal')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_item_events_idx ON case_item_events (request_id, id);

-- One row per message. dedupe_key makes a second message of the same kind impossible, whatever is retried.
CREATE TABLE IF NOT EXISTS case_outbox (
  id               BIGSERIAL PRIMARY KEY,
  dedupe_key       TEXT NOT NULL UNIQUE,
  kind             TEXT NOT NULL CHECK (kind IN ('provider_referral','family_summary','provider_reminder','certificate')),
  case_id          BIGINT NOT NULL REFERENCES family_cases(id) ON DELETE CASCADE,
  professional_id  BIGINT REFERENCES professionals(id),
  recipient        TEXT,                                  -- the provider's address at the moment of the submission
  state            TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed','unconfirmed','blocked')),
  mail_mode        TEXT,
  attempts         INT NOT NULL DEFAULT 0,
  last_error       TEXT,
  message_id       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at       TIMESTAMPTZ,
  sent_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS case_outbox_case_idx ON case_outbox (case_id);

-- The owner's decisions per offer: is it open, what was confirmed by the provider before a first contact, and which answers may be passed on. One offer, one row: an answer of a provider changes one row.
CREATE TABLE IF NOT EXISTS offer_settings (
  offer_key          TEXT PRIMARY KEY CHECK (offer_key ~ '^[a-z0-9-]{1,30}$'),
  route_state        TEXT NOT NULL DEFAULT 'hold' CHECK (route_state IN ('hold','internal','open')),
  prep_text          TEXT,                                -- what the family is asked to prepare after it sent the request. NULL: the text that came with the content, if any; empty: nothing
  prep_url           TEXT,
  prep_when          TEXT NOT NULL DEFAULT 'always' CHECK (prep_when IN ('always','returns')),   -- returns: only for a family that reported returned payments
  min_fields         TEXT,
  direct_channel     TEXT,
  share_fields       TEXT[] NOT NULL DEFAULT '{}',
  updated_by         TEXT,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The price list: what a family pays, one row per service and provider (or per offer that has no service number). Changed by the owner in the administration, read everywhere a price is shown.
-- Kaspchem's own share has no column here. The older table "pricing" and everything that reads it stay as they were.
CREATE TABLE IF NOT EXISTS price_list (
  item_key        TEXT        PRIMARY KEY,                        -- s<service>-p<provider>, or o-<offer>
  service_id      BIGINT      REFERENCES services(id) ON DELETE RESTRICT,
  professional_id BIGINT      NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT,
  offer_key       TEXT,
  label           TEXT        NOT NULL,
  price_model     TEXT        NOT NULL CHECK (price_model IN ('fixed','percent','percent_min','percent_or','range','quote','free')),
  price           NUMERIC(12,2) CHECK (price > 0),
  percent_low     NUMERIC(5,2)  CHECK (percent_low > 0 AND percent_low <= 100),
  percent_high    NUMERIC(5,2)  CHECK (percent_high > percent_low AND percent_high <= 100),
  minimum_amount  NUMERIC(12,2) CHECK (minimum_amount > 0),
  basis_text      TEXT,                                               -- what a percentage is taken from, only when it is agreed
  headline        TEXT,                                               -- quote: the words in place of a number
  terms_text      TEXT,                                               -- shown to the family under the price
  open_question   TEXT,                                               -- for the owner only: what is still to be decided
  source_note     TEXT,                                               -- for the owner only: where the price comes from
  shown           BOOLEAN     NOT NULL DEFAULT false,                 -- approved for families; an offer without it is not given
  approved_by     TEXT,
  approved_at     TIMESTAMPTZ,
  updated_by      TEXT        NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((service_id IS NULL) = (offer_key IS NOT NULL)),
  CHECK (NOT shown OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK ((price IS NOT NULL) = (price_model = 'fixed') AND (percent_low IS NOT NULL) = (price_model IN ('percent','percent_min','percent_or','range')) AND (percent_high IS NOT NULL) = (price_model = 'range')
    AND (minimum_amount IS NOT NULL) = (price_model IN ('percent_min','percent_or')) AND (headline IS NOT NULL) = (price_model = 'quote'))
);

-- Accounts: a family proves its address; a provider exists only by invitation and belongs to one professional.
CREATE TABLE IF NOT EXISTS portal_accounts (
  id               BIGSERIAL PRIMARY KEY,
  role             TEXT NOT NULL CHECK (role IN ('family','provider')),
  email            TEXT NOT NULL,                         -- the proven address: an e-mail, or tel:05… for a family that entered by a phone call
  professional_id  BIGINT REFERENCES professionals(id) ON DELETE CASCADE,
  invited_by       TEXT,
  verified_at      TIMESTAMPTZ,
  revoked_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (role, email),
  CHECK ((role = 'provider') = (professional_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS portal_codes (
  id          BIGSERIAL PRIMARY KEY,
  role        TEXT NOT NULL,
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  ticket_hash TEXT NOT NULL UNIQUE,                       -- the window that asked for the code
  asked_by    TEXT NOT NULL,                              -- salted hash, never the raw IP
  attempts    INT NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_codes_idx ON portal_codes (role, email, id DESC);
CREATE TABLE IF NOT EXISTS portal_sessions (
  token_hash  TEXT PRIMARY KEY,
  account_id  BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A case belongs to a family account only after an explicit link (a proven address AND the end of the phone number of that case).
CREATE TABLE IF NOT EXISTS case_links (
  case_id     BIGINT NOT NULL REFERENCES family_cases(id) ON DELETE CASCADE,
  account_id  BIGINT NOT NULL REFERENCES portal_accounts(id) ON DELETE CASCADE,
  linked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, account_id)
);

-- Service 23 only. The values are encrypted by the application before they arrive here; they are in no other table, no log, no message and no export.
CREATE TABLE IF NOT EXISTS item_identity (
  request_id        BIGINT NOT NULL REFERENCES case_items(request_id) ON DELETE CASCADE,
  person            TEXT NOT NULL CHECK (person IN ('me','husband','wife')),
  payload           TEXT,                                 -- AES-256-GCM; kept until the family asks to erase it (no automatic erasure, the owner 15.12.2026)
  consent_version   TEXT,
  consent_at        TIMESTAMPTZ,
  provided_at       TIMESTAMPTZ,
  handed_over_at    TIMESTAMPTZ,
  purge_after       TIMESTAMPTZ,                          -- unused: nothing erases by date
  purged_at         TIMESTAMPTZ,
  authorization_state TEXT NOT NULL DEFAULT 'pending' CHECK (authorization_state IN ('pending','link_sent','signed')),
  authorization_at  TIMESTAMPTZ,
  PRIMARY KEY (request_id, person)
);

-- One source for the treatment state. The status of the underlying request is derived from the item, and the older screens cannot set a different one.
CREATE OR REPLACE FUNCTION kc_item_to_request() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  UPDATE treatment_requests SET status = CASE NEW.status WHEN 'contacted' THEN 'contacted' WHEN 'in_progress' THEN 'in_progress' WHEN 'waiting_for_family' THEN 'awaiting_client' WHEN 'completed' THEN 'done' WHEN 'not_relevant' THEN 'closed' WHEN 'cancelled' THEN 'closed' ELSE 'new' END, updated_at = now() WHERE id = NEW.request_id;
  RETURN NULL;
END
$f$;
CREATE OR REPLACE TRIGGER kc_item_to_request AFTER UPDATE OF status ON case_items FOR EACH ROW EXECUTE FUNCTION kc_item_to_request();
CREATE OR REPLACE FUNCTION kc_request_of_item() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE s TEXT; p BIGINT;
BEGIN
  SELECT CASE ci.status WHEN 'contacted' THEN 'contacted' WHEN 'in_progress' THEN 'in_progress' WHEN 'waiting_for_family' THEN 'awaiting_client' WHEN 'completed' THEN 'done' WHEN 'not_relevant' THEN 'closed' WHEN 'cancelled' THEN 'closed' ELSE 'new' END, ci.professional_id INTO s, p FROM case_items ci WHERE ci.request_id = NEW.id;
  IF FOUND AND (NEW.status IS DISTINCT FROM s OR NEW.professional_id IS DISTINCT FROM p) THEN RAISE EXCEPTION 'managed_in_case' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END
$f$;
CREATE OR REPLACE TRIGGER kc_request_of_item BEFORE UPDATE OF status, professional_id ON treatment_requests FOR EACH ROW EXECUTE FUNCTION kc_request_of_item();
