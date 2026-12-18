-- What the code needs on the tables of migration 007. No DELETE; nothing for PUBLIC; no grant option.
GRANT SELECT, INSERT, UPDATE ON account_methods, voice_counters, voice_playback, code_holds TO kaspchem_app;
GRANT SELECT, INSERT ON account_events, voice_calls TO kaspchem_app;
GRANT USAGE ON SEQUENCE account_methods_id_seq, account_events_id_seq, voice_calls_id_seq TO kaspchem_app;
