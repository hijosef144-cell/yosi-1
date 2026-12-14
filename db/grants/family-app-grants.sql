-- The family route (migration 004): permissions for the application role kaspchem_app. NOT applied by adding this file; applying it needs the owner's approval, and it is run as the database owner after migration 004.
-- The least the code of netlify/functions/_kaspchem/family needs (tests/family-grants.test.js runs the whole route as kaspchem_app with exactly this). DELETE only for sign-in sessions; nothing for PUBLIC; no grant option.
GRANT SELECT, INSERT, UPDATE ON family_cases, case_items, case_outbox, offer_settings, price_list, portal_accounts, portal_codes, item_identity TO kaspchem_app;
GRANT SELECT, INSERT ON case_item_events, case_links TO kaspchem_app;
GRANT SELECT, INSERT, DELETE ON portal_sessions TO kaspchem_app;
GRANT USAGE ON SEQUENCE family_cases_id_seq, case_item_events_id_seq, case_outbox_id_seq, portal_accounts_id_seq, portal_codes_id_seq TO kaspchem_app;
