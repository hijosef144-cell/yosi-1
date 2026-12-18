-- ROLLBACK of 008 staff roles. Run by the schema owner only, in ONE transaction, and only AFTER a backup. Without these tables only the main administrators (KASPCHEM_ADMIN_EMAILS) can enter.
DROP TABLE IF EXISTS staff_requests;
DROP TABLE IF EXISTS staff_assignments;
DROP TABLE IF EXISTS staff_members;
DELETE FROM schema_migrations WHERE id = '008-staff-roles';
