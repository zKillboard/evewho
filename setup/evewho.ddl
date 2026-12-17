-- MySQL dump 10.13  Distrib 8.0.43, for Linux (x86_64)
--
-- Host: localhost    Database: evewho
-- ------------------------------------------------------
-- Server version	8.0.43-0ubuntu0.22.04.2

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

DROP TABLE IF EXISTS ew_profile_members, ew_profile_stats;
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

CREATE TABLE ew_profile_members (
  entity_type enum('corporation','alliance') NOT NULL,
  entity_id int NOT NULL,
  revision bigint unsigned NOT NULL,
  member_id int NOT NULL,
  joined datetime NOT NULL,
  seniority tinyint unsigned DEFAULT NULL,
  seniority_rank int unsigned DEFAULT NULL,
  PRIMARY KEY (entity_type, entity_id, revision, member_id)
) ENGINE=InnoDB;

DROP TABLE IF EXISTS ew_site_stats;
CREATE TABLE ew_site_stats (
  snapshot_date date NOT NULL PRIMARY KEY,
  summary json NOT NULL
) ENGINE=InnoDB;

DROP TABLE IF EXISTS ew_security_history, ew_combat, ew_universe;
CREATE TABLE ew_security_history (
  character_id int NOT NULL,
  observed date NOT NULL,
  status decimal(5,3) NOT NULL,
  PRIMARY KEY (character_id, observed),
  KEY expiry (observed)
) ENGINE=InnoDB;

CREATE TABLE ew_combat (
  character_id int NOT NULL,
  killmail_id bigint unsigned NOT NULL,
  occurred date NOT NULL,
  loss tinyint NOT NULL,
  ship_id int DEFAULT NULL,
  system_id int DEFAULT NULL,
  isk decimal(22,2) DEFAULT NULL,
  corporation_id int NOT NULL DEFAULT 0,
  alliance_id int NOT NULL DEFAULT 0,
  PRIMARY KEY (character_id, killmail_id, loss, corporation_id),
  KEY corp_activity (corporation_id, occurred),
  KEY alliance_activity (alliance_id, occurred),
  KEY expiry (occurred)
) ENGINE=InnoDB;

CREATE TABLE ew_universe (
  kind enum('types','systems','constellations','regions') NOT NULL,
  id int NOT NULL,
  name varchar(255) DEFAULT NULL,
  parent_id int DEFAULT NULL,
  retry_after datetime DEFAULT NULL,
  PRIMARY KEY (kind, id),
  KEY pending (retry_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

DROP TABLE IF EXISTS ew_member_counts;
CREATE TABLE ew_member_counts (
  entity_type enum('corporation','alliance') NOT NULL,
  entity_id int NOT NULL,
  snapshot_date date NOT NULL,
  member_count int NOT NULL,
  avg_sec_status decimal(4,2) DEFAULT NULL,
  PRIMARY KEY (entity_type, entity_id, snapshot_date),
  KEY expiry (snapshot_date)
) ENGINE=InnoDB;

--
-- Table structure for table `ew_alliances`
--

DROP TABLE IF EXISTS `ew_alliances`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_alliances` (
  `date_founded` date DEFAULT NULL,
  `alliance_id` int NOT NULL,
  `faction_id` int NOT NULL DEFAULT '0',
  `memberCount` int DEFAULT NULL,
  `corp_count` int NOT NULL DEFAULT '0',
  `name` varchar(128) CHARACTER SET latin1 NOT NULL,
  `name_phonetic` varchar(64) CHARACTER SET latin1 DEFAULT NULL,
  `ticker` varchar(6) CHARACTER SET latin1 NOT NULL,
  `executor_corp` int NOT NULL,
  `lastUpdated` timestamp NULL DEFAULT '1970-01-01 00:00:01',
  `mc_2` int NOT NULL DEFAULT '0',
  `mc_3` int NOT NULL DEFAULT '0',
  `mc_4` int NOT NULL DEFAULT '0',
  `mc_5` int NOT NULL DEFAULT '0',
  `mc_6` int NOT NULL DEFAULT '0',
  `mc_7` int NOT NULL DEFAULT '0',
  `diff` int NOT NULL,
  `avg_sec_status` decimal(3,1) DEFAULT NULL,
  `recalc` tinyint(1) NOT NULL DEFAULT '1',
  `description` varchar(4096) CHARACTER SET latin1 DEFAULT NULL,
  PRIMARY KEY (`alliance_id`),
  KEY `name` (`name`),
  KEY `member_count` (`memberCount`),
  KEY `diff` (`diff`),
  KEY `avg_sec_status` (`avg_sec_status`),
  KEY `ticker` (`ticker`),
  KEY `name_phonetic` (`name_phonetic`),
  KEY `recalc` (`recalc`),
  KEY `idx_prefix` (`name`(10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ew_characters`
--

DROP TABLE IF EXISTS `ew_characters`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_characters` (
  `character_id` int NOT NULL,
  `corporation_id` int NOT NULL,
  `alliance_id` int NOT NULL,
  `faction_id` int NOT NULL DEFAULT '0',
  `name` varchar(128) CHARACTER SET latin1 NOT NULL,
  `name_phonetic` varchar(64) CHARACTER SET latin1 DEFAULT NULL,
  `birthday` date DEFAULT NULL,
  `recycled_at` timestamp NULL DEFAULT NULL,
  `sec_status` decimal(3,1) DEFAULT NULL,
  `lastUpdated` timestamp NOT NULL DEFAULT '1970-01-01 00:00:01',
  `history_added` tinyint(1) NOT NULL DEFAULT '0',
  `lastAffUpdated` timestamp NOT NULL DEFAULT '1970-01-01 00:00:01',
  `recent_change` int DEFAULT '1',
  `lastEmploymentChange` timestamp NOT NULL DEFAULT '1970-01-01 00:00:01',
  `lastNameUpdate` datetime NOT NULL DEFAULT '1970-01-01 00:00:00',
  UNIQUE KEY `character_id` (`character_id`),
  KEY `corporation_id` (`corporation_id`),
  KEY `alliance_id` (`alliance_id`),
  KEY `name` (`name`),
  KEY `sec_status` (`sec_status`),
  KEY `name_phonetic` (`name_phonetic`),
  KEY `lastUpdated` (`lastUpdated`),
  KEY `history_added` (`history_added`),
  KEY `corporation_id_2` (`corporation_id`,`lastUpdated`),
  KEY `lastAffUpdated` (`lastAffUpdated`),
  KEY `recent_change` (`recent_change`,`lastUpdated`),
  KEY `lastUpdated_2` (`lastUpdated`,`recent_change`),
  KEY `corporation_id_3` (`corporation_id`,`recent_change`,`lastUpdated`,`lastAffUpdated`),
  KEY `corporation_id_4` (`corporation_id`,`recent_change`,`lastUpdated`,`lastAffUpdated`,`lastEmploymentChange`),
  KEY `lastEmploymentChange` (`lastEmploymentChange`),
  KEY `lastEmploymentChange_2` (`lastEmploymentChange`,`lastAffUpdated`),
  KEY `lastAffUpdated_2` (`lastAffUpdated`,`lastEmploymentChange`),
  KEY `idx_prefix` (`name`(10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ew_corporations`
--

DROP TABLE IF EXISTS `ew_corporations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_corporations` (
  `date_founded` date DEFAULT NULL,
  `corporation_id` int NOT NULL,
  `faction_id` int NOT NULL DEFAULT '0',
  `alliance_id` int NOT NULL DEFAULT '0',
  `name` varchar(128) CHARACTER SET latin1 NOT NULL,
  `name_phonetic` varchar(64) CHARACTER SET latin1 DEFAULT NULL,
  `is_npc_corp` tinyint(1) NOT NULL DEFAULT '0',
  `mc_2` int NOT NULL DEFAULT '0',
  `mc_3` int NOT NULL DEFAULT '0',
  `mc_4` int NOT NULL DEFAULT '0',
  `mc_5` int NOT NULL DEFAULT '0',
  `mc_6` int NOT NULL DEFAULT '0',
  `mc_7` int NOT NULL DEFAULT '0',
  `diff` int NOT NULL,
  `modulus` int DEFAULT NULL,
  `ticker` varchar(6) CHARACTER SET latin1 DEFAULT NULL,
  `ceoID` int NOT NULL DEFAULT '0',
  `creator_id` int DEFAULT NULL,
  `description` varchar(8192) CHARACTER SET latin1 DEFAULT NULL,
  `url` varchar(256) CHARACTER SET latin1 DEFAULT NULL,
  `taxRate` int NOT NULL DEFAULT '0',
  `memberCount` int NOT NULL DEFAULT '0',
  `avg_sec_status` decimal(3,1) NOT NULL DEFAULT '0.0',
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `lastUpdated` timestamp NULL DEFAULT '1970-01-01 00:00:01',
  `recalc` tinyint(1) NOT NULL DEFAULT '1',
  UNIQUE KEY `corporation_id` (`corporation_id`),
  KEY `ceoID` (`ceoID`),
  KEY `isNpcCorp` (`is_npc_corp`),
  KEY `name` (`name`),
  KEY `alliance_id` (`alliance_id`),
  KEY `diff` (`diff`),
  KEY `modulus` (`modulus`),
  KEY `avg_sec_status` (`avg_sec_status`),
  KEY `active` (`active`),
  KEY `faction_id` (`faction_id`),
  KEY `ticker` (`ticker`),
  KEY `name_phonetic` (`name_phonetic`),
  KEY `lastUpdated` (`lastUpdated`),
  KEY `member_count_2` (`alliance_id`,`corporation_id`,`active`),
  KEY `lastUpdated_2` (`lastUpdated`),
  KEY `memberCount` (`memberCount`),
  KEY `recalc` (`recalc`),
  KEY `npc_alli` (`is_npc_corp`,`alliance_id`),
  KEY `idx_prefix` (`name`(10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ew_corporation_alliance_history`
--

DROP TABLE IF EXISTS `ew_corporation_alliance_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_corporation_alliance_history` (
  `corporation_id` int NOT NULL,
  `record_id` int NOT NULL,
  `alliance_id` int NOT NULL DEFAULT '0',
  `is_deleted` tinyint(1) NOT NULL DEFAULT '0',
  `start_date` timestamp NULL DEFAULT NULL,
  `end_date` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`corporation_id`,`record_id`),
  KEY `alliance_id` (`alliance_id`),
  KEY `alliance_history_start` (`alliance_id`,`start_date`),
  KEY `alliance_history_end` (`alliance_id`,`end_date`,`corporation_id`),
  KEY `start_date` (`start_date`),
  KEY `end_date` (`end_date`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ew_factions`
--

DROP TABLE IF EXISTS `ew_factions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_factions` (
  `faction_id` int NOT NULL,
  `name` varchar(128) NOT NULL,
  PRIMARY KEY (`faction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Table structure for table `ew_history`
--

DROP TABLE IF EXISTS `ew_history`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ew_history` (
  `record_id` int NOT NULL,
  `character_id` int NOT NULL,
  `corporation_id` int NOT NULL,
  `start_date` timestamp NULL DEFAULT NULL,
  `end_date` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`record_id`),
  KEY `corporation_id` (`corporation_id`),
  KEY `character_id` (`character_id`),
  KEY `corp_history_start` (`corporation_id`,`start_date`),
  KEY `corp_history_end` (`corporation_id`,`end_date`,`character_id`),
  KEY `corp_history_member` (`character_id`,`corporation_id`,`start_date`,`end_date`),
  KEY `start_date` (`start_date`),
  KEY `end_date` (`end_date`)
) ENGINE=InnoDB DEFAULT CHARSET=latin1;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2025-10-22 13:42:30
