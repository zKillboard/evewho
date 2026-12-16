CREATE INDEX corp_history_start ON ew_history (corporation_id, start_date);
-- next step
CREATE INDEX corp_history_end ON ew_history (corporation_id, end_date, character_id);
-- next step
CREATE INDEX corp_history_member ON ew_history (character_id, corporation_id, start_date, end_date);
-- next step
CREATE INDEX alliance_history_start ON ew_corporation_alliance_history (alliance_id, start_date);
-- next step
CREATE INDEX alliance_history_end ON ew_corporation_alliance_history (alliance_id, end_date, corporation_id);
