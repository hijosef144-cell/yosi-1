-- The exact opposite of family-app-grants.sql.
REVOKE USAGE ON SEQUENCE family_cases_id_seq, case_item_events_id_seq, case_outbox_id_seq, portal_accounts_id_seq, portal_codes_id_seq FROM kaspchem_app;
REVOKE SELECT, INSERT, DELETE ON portal_sessions FROM kaspchem_app;
REVOKE SELECT, INSERT ON case_item_events, case_links FROM kaspchem_app;
REVOKE SELECT, INSERT, UPDATE ON family_cases, case_items, case_outbox, offer_settings, price_list, portal_accounts, portal_codes, item_identity FROM kaspchem_app;
