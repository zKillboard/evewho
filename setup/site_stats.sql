CREATE TABLE ew_site_stats (
  snapshot_date date NOT NULL PRIMARY KEY,
  summary json NOT NULL
) ENGINE=InnoDB;
