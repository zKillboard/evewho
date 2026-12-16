-- On existing installations run once, between daily jobs.
CREATE TABLE ew_member_counts (
  entity_type enum('corporation','alliance') NOT NULL,
  entity_id int NOT NULL,
  snapshot_date date NOT NULL,
  member_count int NOT NULL,
  PRIMARY KEY (entity_type, entity_id, snapshot_date),
  KEY expiry (snapshot_date)
) ENGINE=InnoDB;
-- next step

-- The legacy columns have no dates. Treat mc_2 as yesterday and mc_7
-- as six days ago. Ignore default zeros preceding the first positive count.
INSERT INTO ew_member_counts (entity_type, entity_id, snapshot_date, member_count)
SELECT entity_type, entity_id, CURRENT_DATE - INTERVAL age DAY,
       CASE age WHEN 6 THEN mc_7 WHEN 5 THEN mc_6 WHEN 4 THEN mc_5
                WHEN 3 THEN mc_4 WHEN 2 THEN mc_3 WHEN 1 THEN mc_2
                ELSE memberCount END
FROM (
  SELECT 'corporation' AS entity_type, corporation_id AS entity_id,
         memberCount, mc_2, mc_3, mc_4, mc_5, mc_6, mc_7
  FROM ew_corporations WHERE is_npc_corp = 0 AND corporation_id >= 1999999
  UNION ALL
  SELECT 'alliance', alliance_id, memberCount, mc_2, mc_3, mc_4, mc_5, mc_6, mc_7
  FROM ew_alliances
) AS entities
CROSS JOIN (
  SELECT 0 AS age UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3
  UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6
) AS ages
WHERE age <= CASE WHEN mc_7 > 0 THEN 6 WHEN mc_6 > 0 THEN 5 WHEN mc_5 > 0 THEN 4
                  WHEN mc_4 > 0 THEN 3 WHEN mc_3 > 0 THEN 2 WHEN mc_2 > 0 THEN 1
                  WHEN memberCount > 0 THEN 0 ELSE -1 END
  AND (age > 0 OR memberCount IS NOT NULL);
