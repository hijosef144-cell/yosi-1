-- ROLLBACK of 007 sign-in methods. Run by the schema owner only, in ONE transaction, and only AFTER a backup. Accounts keep portal_accounts.email, so nobody loses the way in by e-mail.
DROP TABLE IF EXISTS code_holds;
DROP TABLE IF EXISTS voice_playback;
DROP TABLE IF EXISTS voice_calls;
DROP TABLE IF EXISTS voice_counters;
DROP TABLE IF EXISTS account_events;
DROP TABLE IF EXISTS account_methods;
DELETE FROM schema_migrations WHERE id = '007-sign-in-methods';
