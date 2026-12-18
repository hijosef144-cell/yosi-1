-- ROLLBACK of 006 drafts. Run by the schema owner only, in ONE transaction, and only AFTER a backup: it removes every saved questionnaire, consent to reminders and their record.
DROP TABLE IF EXISTS code_purposes;
DROP TABLE IF EXISTS result_mails;
DROP TABLE IF EXISTS draft_contacts;
DROP TABLE IF EXISTS account_consents;
DROP TABLE IF EXISTS family_drafts;
DELETE FROM schema_migrations WHERE id = '006-drafts';
