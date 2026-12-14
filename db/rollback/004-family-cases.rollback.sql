-- ROLLBACK of 004 family cases. Run by the schema owner only, in ONE transaction, and only AFTER a backup: it removes the family requests, the personal areas and the price list with everything in them.
-- To stop the route WITHOUT losing anything, set the setting public.family_enabled to false instead: that is the first thing to do, and usually the only one needed.
-- The requests themselves (treatment_requests, applicants, consents, request_notes) are not touched and stay in the older screens.
DROP TRIGGER IF EXISTS kc_request_of_item ON treatment_requests;
DROP TRIGGER IF EXISTS kc_item_to_request ON case_items;
DROP FUNCTION IF EXISTS kc_request_of_item();
DROP FUNCTION IF EXISTS kc_item_to_request();
DROP TABLE IF EXISTS item_identity, case_links, portal_sessions, portal_codes, portal_accounts, price_list, offer_settings, case_outbox, case_item_events, case_items, family_cases;
DELETE FROM schema_migrations WHERE id = '004-family-cases';
