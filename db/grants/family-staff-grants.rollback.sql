-- The exact opposite of family-staff-grants.sql.
REVOKE SELECT, INSERT, UPDATE ON staff_members, staff_assignments, staff_requests FROM kaspchem_app;
REVOKE USAGE ON SEQUENCE staff_members_id_seq, staff_assignments_id_seq, staff_requests_id_seq FROM kaspchem_app;
