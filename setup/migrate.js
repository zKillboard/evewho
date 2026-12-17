'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');

// MySQL DDL commits independently. Check each step so interrupted upgrades
// and databases initialized from the current schema can safely resume.
const hasColumns = (table, ...columns) => async db => {
    const [rows] = await db.query(`
        SELECT COLUMN_NAME AS col FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ?`, [table]);
    const names = new Set(rows.map(row => row.col));
    return columns.every(column => names.has(column));
};

async function factionNamesWidened(db) {
    const [rows] = await db.query(`
        SELECT CHARACTER_MAXIMUM_LENGTH AS len FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'ew_factions' AND column_name = 'name'`);
    return rows[0]?.len >= 128;
}

const securityWidened = table => async db => {
    const [rows] = await db.query(`
        SELECT NUMERIC_PRECISION - NUMERIC_SCALE AS digits FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ? AND column_name = 'avg_sec_status'`, [table]);
    return rows[0]?.digits >= 2;
};

const hasIndex = (table, name, columns) => async db => {
    const [rows] = await db.query(`
        SELECT COLUMN_NAME AS col FROM information_schema.statistics
        WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
        ORDER BY seq_in_index`, [table, name]);
    return rows.map(row => row.col).join(',') === columns;
};

async function historyInitialized(db) {
    // A current installation already has the later snapshot column.
    if (await hasColumns('ew_member_counts', 'avg_sec_status')(db)) return true;
    const [rows] = await db.query('SELECT 1 FROM ew_member_counts LIMIT 1');
    return rows.length > 0;
}

async function combatUpgraded(db) {
    return await hasColumns('ew_combat', 'corporation_id', 'alliance_id')(db)
        && await hasIndex('ew_combat', 'PRIMARY', 'character_id,killmail_id,loss,corporation_id')(db)
        && await hasIndex('ew_combat', 'corp_activity', 'corporation_id,occurred')(db)
        && await hasIndex('ew_combat', 'alliance_activity', 'alliance_id,occurred')(db);
}

// Explicit order. Only these SQL files can run, never the installation dump.
const migrations = [
    ['member_counts.sql', [
        hasColumns('ew_member_counts', 'entity_type', 'entity_id', 'snapshot_date', 'member_count'),
        historyInitialized
    ]],
    ['character_stats.sql', [
        hasColumns('ew_characters', 'birthday'),
        factionNamesWidened,
        hasIndex('ew_corporations', 'ceoID', 'ceoID'),
        hasColumns('ew_security_history', 'character_id', 'observed', 'status'),
        hasColumns('ew_combat', 'character_id', 'killmail_id', 'occurred', 'loss', 'ship_id', 'system_id', 'isk'),
        hasColumns('ew_universe', 'kind', 'id', 'name', 'parent_id', 'retry_after')
    ]],
    ['organization_stats.sql', [
        hasColumns('ew_corporations', 'date_founded'),
        hasColumns('ew_alliances', 'date_founded'),
        hasColumns('ew_member_counts', 'avg_sec_status'),
        combatUpgraded
    ]],
    ['site_stats.sql', [
        hasColumns('ew_site_stats', 'snapshot_date', 'summary')
    ]],
    ['profile_indexes.sql', [
        hasIndex('ew_history', 'corp_history_start', 'corporation_id,start_date'),
        hasIndex('ew_history', 'corp_history_end', 'corporation_id,end_date,character_id'),
        hasIndex('ew_history', 'corp_history_member', 'character_id,corporation_id,start_date,end_date'),
        hasIndex('ew_corporation_alliance_history', 'alliance_history_start', 'alliance_id,start_date'),
        hasIndex('ew_corporation_alliance_history', 'alliance_history_end', 'alliance_id,end_date,corporation_id')
    ]],
    ['profile_snapshots.sql', [
        hasColumns('ew_profile_stats', 'entity_type', 'entity_id', 'revision', 'published', 'due_at', 'generated_at', 'summary'),
        hasColumns('ew_profile_members', 'entity_type', 'entity_id', 'revision', 'member_id', 'joined', 'seniority'),
        // This one-time bootstrap is idempotent, including after a partial upgrade.
        async () => false
    ]],
    ['profile_corrections.sql', [
        securityWidened('ew_corporations'),
        securityWidened('ew_alliances'),
        hasColumns('ew_characters', 'recycled_at')
    ]],
    ['seniority_rank.sql', [
        hasColumns('ew_profile_members', 'seniority_rank'),
        async () => false
    ]],
    ['corporation_creator.sql', [
        hasColumns('ew_corporations', 'creator_id')
    ]]
];

async function apply(db, file, checks) {
    const sql = await fs.readFile(path.join(__dirname, file), 'utf8');
    const steps = sql.split(/^-- next step\s*$/m);
    if (steps.length !== checks.length) throw new Error('Unexpected step count in ' + file);
    for (const [i, check] of checks.entries()) {
        if (await check(db)) continue;
        console.log(`Applying ${file} step ${i + 1}`);
        await db.query(steps[i]);
    }
    await db.query('INSERT INTO ew_migrations (filename) VALUES (?)', [file]);
    console.log('Migration complete:', file);
}

module.exports = async function migrate(config) {
    // A named lock belongs to one MySQL session and is released on disconnect.
    const db = await mysql.createConnection(config);
    try {
        const [[{locked}]] = await db.query(`
            SELECT GET_LOCK(CONCAT('evewho:', SHA1(DATABASE())), 60) AS locked`);
        if (locked !== 1) throw new Error('Could not acquire the EveWho migration lock');
        await db.query('SELECT character_id FROM ew_characters LIMIT 0');
        await db.query(`CREATE TABLE IF NOT EXISTS ew_migrations (
            filename VARCHAR(255) PRIMARY KEY,
            applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB`);
        const [rows] = await db.query('SELECT filename FROM ew_migrations');
        const completed = new Set(rows.map(row => row.filename));
        for (const [file, checks] of migrations) {
            if (!completed.has(file)) await apply(db, file, checks);
        }
        console.log('EveWho migrations complete');
    } finally {
        await db.end();
    }
};
