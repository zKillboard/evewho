ALTER TABLE ew_characters ADD COLUMN birthday date DEFAULT NULL;
-- next step
ALTER TABLE ew_factions MODIFY name varchar(128) NOT NULL;
-- next step
ALTER TABLE ew_corporations ADD KEY ceoID (ceoID);
-- next step

CREATE TABLE ew_security_history (
  character_id int NOT NULL,
  observed date NOT NULL,
  status decimal(5,3) NOT NULL,
  PRIMARY KEY (character_id, observed),
  KEY expiry (observed)
) ENGINE=InnoDB;
-- next step

CREATE TABLE ew_combat (
  character_id int NOT NULL,
  killmail_id bigint unsigned NOT NULL,
  occurred date NOT NULL,
  loss tinyint NOT NULL,
  ship_id int DEFAULT NULL,
  system_id int DEFAULT NULL,
  isk decimal(22,2) DEFAULT NULL,
  PRIMARY KEY (character_id, killmail_id, loss),
  KEY expiry (occurred)
) ENGINE=InnoDB;
-- next step

CREATE TABLE ew_universe (
  kind enum('types','systems','constellations','regions') NOT NULL,
  id int NOT NULL,
  name varchar(255) DEFAULT NULL,
  parent_id int DEFAULT NULL,
  retry_after datetime DEFAULT NULL,
  PRIMARY KEY (kind, id),
  KEY pending (retry_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
