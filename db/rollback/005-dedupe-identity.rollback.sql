-- ROLLBACK of 005 dedupe holds and grant identity. It ERASES the grant identity details (export nothing: they are encrypted, and the family gives them again). Run by the schema owner only, in ONE transaction, and only AFTER a backup.
-- Before running it, release or cancel every held item in the administration: a held item that loses its hold row would be sent with the next message of its case.
DROP INDEX IF EXISTS case_items_offer_idx;
DROP INDEX IF EXISTS family_cases_email_idx;
DROP INDEX IF EXISTS family_cases_phone_idx;
DROP TABLE IF EXISTS grant_identity;
DROP TABLE IF EXISTS item_holds;
DELETE FROM schema_migrations WHERE id = '005-dedupe-identity';
