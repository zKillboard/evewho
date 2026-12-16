-- Apply after member_counts.sql and character_stats.sql on existing databases.
ALTER TABLE ew_corporations ADD COLUMN date_founded date DEFAULT NULL;
-- next step
ALTER TABLE ew_alliances ADD COLUMN date_founded date DEFAULT NULL;
-- next step
ALTER TABLE ew_member_counts ADD COLUMN avg_sec_status decimal(4,2) DEFAULT NULL;
-- next step

-- Keep the affiliations recorded on the killmail. Older rows have unknown
-- affiliations. Character 0 represents participation without a named pilot.
ALTER TABLE ew_combat
  ADD COLUMN corporation_id int NOT NULL DEFAULT 0,
  ADD COLUMN alliance_id int NOT NULL DEFAULT 0,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (character_id, killmail_id, loss, corporation_id),
  ADD KEY corp_activity (corporation_id, occurred),
  ADD KEY alliance_activity (alliance_id, occurred);
