ALTER TABLE ew_corporations MODIFY avg_sec_status DECIMAL(3,1) NOT NULL DEFAULT 0.0;
-- next step
ALTER TABLE ew_alliances MODIFY avg_sec_status DECIMAL(3,1) DEFAULT NULL;
-- next step
ALTER TABLE ew_characters ADD COLUMN recycled_at TIMESTAMP NULL DEFAULT NULL;
