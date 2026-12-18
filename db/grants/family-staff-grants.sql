-- What the code needs on the tables of migration 008. No DELETE; nothing for PUBLIC; no grant option.
GRANT SELECT, INSERT, UPDATE ON staff_members, staff_assignments, staff_requests TO kaspchem_app;
GRANT USAGE ON SEQUENCE staff_members_id_seq, staff_assignments_id_seq, staff_requests_id_seq TO kaspchem_app;
