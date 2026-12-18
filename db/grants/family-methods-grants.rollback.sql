-- The exact opposite of family-methods-grants.sql.
REVOKE USAGE ON SEQUENCE account_methods_id_seq, account_events_id_seq, voice_calls_id_seq FROM kaspchem_app;
REVOKE SELECT, INSERT ON account_events, voice_calls FROM kaspchem_app;
REVOKE SELECT, INSERT, UPDATE ON account_methods, voice_counters, voice_playback, code_holds FROM kaspchem_app;
