-- The exact opposite of family-drafts-grants.sql.
REVOKE USAGE ON SEQUENCE family_drafts_id_seq, account_consents_id_seq, draft_contacts_id_seq, result_mails_id_seq FROM kaspchem_app;
REVOKE SELECT, INSERT ON code_purposes FROM kaspchem_app;
REVOKE SELECT, INSERT, UPDATE ON family_drafts, account_consents, draft_contacts, result_mails FROM kaspchem_app;
