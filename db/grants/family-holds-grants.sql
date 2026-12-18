-- What the code needs on the tables of migration 005 (tests/family-grants.test.js runs the route as kaspchem_app with family-app-grants.sql and this file). No DELETE; nothing for PUBLIC; no grant option.
GRANT SELECT, INSERT, UPDATE ON item_holds, grant_identity TO kaspchem_app;
