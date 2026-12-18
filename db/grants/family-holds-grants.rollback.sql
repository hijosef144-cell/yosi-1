-- The exact opposite of family-holds-grants.sql.
REVOKE SELECT, INSERT, UPDATE ON item_holds, grant_identity FROM kaspchem_app;
