-- What the code needs on the tables of migration 006. No DELETE (a draft is discarded, a consent withdrawn); nothing for PUBLIC; no grant option.
GRANT SELECT, INSERT, UPDATE ON family_drafts, account_consents, draft_contacts, result_mails TO kaspchem_app;
GRANT SELECT, INSERT ON code_purposes TO kaspchem_app;
GRANT USAGE ON SEQUENCE family_drafts_id_seq, account_consents_id_seq, draft_contacts_id_seq, result_mails_id_seq TO kaspchem_app;
