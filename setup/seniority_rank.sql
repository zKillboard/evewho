ALTER TABLE ew_profile_members ADD COLUMN seniority_rank int unsigned DEFAULT NULL;
-- next step
UPDATE ew_profile_stats
SET revision = revision + 1, due_at = now()
WHERE entity_type = 'corporation' AND due_at IS NULL AND published = revision
  AND JSON_EXTRACT(summary, '$.roster.total') > 1;
