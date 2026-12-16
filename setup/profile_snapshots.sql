CREATE TABLE ew_profile_stats (
  entity_type enum('corporation','alliance') NOT NULL,
  entity_id int NOT NULL,
  revision bigint unsigned NOT NULL DEFAULT 1,
  published bigint unsigned DEFAULT NULL,
  due_at datetime DEFAULT NULL,
  generated_at datetime DEFAULT NULL,
  summary json DEFAULT NULL,
  PRIMARY KEY (entity_type, entity_id),
  KEY pending (due_at)
) ENGINE=InnoDB;
-- next step
CREATE TABLE ew_profile_members (
  entity_type enum('corporation','alliance') NOT NULL,
  entity_id int NOT NULL,
  revision bigint unsigned NOT NULL,
  member_id int NOT NULL,
  joined datetime NOT NULL,
  seniority tinyint unsigned DEFAULT NULL,
  PRIMARY KEY (entity_type, entity_id, revision, member_id)
) ENGINE=InnoDB;
-- next step
INSERT IGNORE INTO ew_profile_stats (entity_type, entity_id, due_at)
SELECT 'alliance', alliance_id, now() - interval least(coalesce(memberCount, 0), 86400) second FROM ew_alliances
WHERE alliance_id > 0 AND (memberCount > 0 OR corp_count > 0 OR mc_2 > 0)
UNION ALL
SELECT 'corporation', corporation_id, now() - interval least(memberCount, 86400) second FROM ew_corporations
WHERE corporation_id >= 1999999 AND is_npc_corp = 0 AND (memberCount > 0 OR mc_2 > 0);
