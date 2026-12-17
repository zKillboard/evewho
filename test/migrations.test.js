const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const path = require('node:path');
const fs = require('node:fs/promises');
const mysql = require('mysql2/promise');

const server = process.env.EVEWHO_TEST_MYSQL_URL;

test('cron upgrades a disposable MySQL database before starting jobs', {skip: !server}, async t => {
    const admin = await mysql.createConnection(server);
    const name = 'evewho_test_' + randomUUID().replaceAll('-', '');
    let created = false;
    let db;
    t.after(async () => {
        try {
            if (db) await db.end();
            if (created) await admin.query('DROP DATABASE ??', [name]);
        } finally {
            await admin.end();
        }
    });
    await admin.query('CREATE DATABASE ??', [name]);
    created = true;

    const url = new URL(server);
    url.pathname = '/' + name;
    const migrate = () => promisify(execFile)(process.execPath,
        [path.resolve(__dirname, '../bin/cron.js'), '--migrate-only'],
        {env: {...process.env, MYSQL_LOAD: 'true', MYSQL_CONNECTION_URL: url.href}, timeout: 15000});
    url.searchParams.set('multipleStatements', 'true');
    db = await mysql.createConnection(url.href);
    const schema = await fs.readFile(path.resolve(__dirname, '../setup/evewho.ddl'), 'utf8');
    await db.query(schema);
    assert.deepEqual((await migrate()).stdout.split('\n').filter(line => line.startsWith('Applying ')),
        ['Applying profile_snapshots.sql step 3', 'Applying seniority_rank.sql step 2']);

    // Recreate the pre-upgrade layout, leaving birthday in place and a
    // conflicting history table to simulate an interrupted manual upgrade.
    await db.query(`
        DROP TABLE ew_migrations, ew_profile_stats, ew_profile_members, ew_site_stats, ew_member_counts, ew_combat, ew_universe, ew_security_history;
        CREATE TABLE ew_security_history (wrong INT);
        ALTER TABLE ew_history DROP INDEX corp_history_end, DROP INDEX corp_history_member;
        ALTER TABLE ew_corporation_alliance_history DROP INDEX alliance_history_start, DROP INDEX alliance_history_end;
        ALTER TABLE ew_corporations DROP INDEX ceoID, DROP COLUMN date_founded, DROP COLUMN creator_id;
        ALTER TABLE ew_alliances DROP COLUMN date_founded, MODIFY avg_sec_status DECIMAL(2,1);
        ALTER TABLE ew_corporations MODIFY avg_sec_status DECIMAL(2,1) NOT NULL DEFAULT 0;
        ALTER TABLE ew_characters DROP COLUMN recycled_at;
        ALTER TABLE ew_factions MODIFY name VARCHAR(32) NOT NULL;
        INSERT INTO ew_corporations (corporation_id, name, diff, memberCount, mc_2)
            VALUES (3000000, 'Migration test', 1, 12, 11),
                   (3000001, 'Long closed', 0, 0, 0), (1000001, 'NPC', 0, 5, 5)`);
    await assert.rejects(migrate(), error => error.code === 1 && /ew_security_history/.test(error.stderr));
    const [completed] = await db.query('SELECT filename FROM ew_migrations');
    assert.deepEqual(completed.map(row => row.filename), ['member_counts.sql']);

    await db.query('DROP TABLE ew_security_history');
    const runs = await Promise.all([migrate(), migrate()]);
    assert.equal(runs.filter(r => r.stdout.includes('Applying organization_stats.sql')).length, 1);
    assert.doesNotMatch((await migrate()).stdout, /Applying /);
    const [counts] = await db.query('SELECT member_count FROM ew_member_counts WHERE entity_id = 3000000 ORDER BY snapshot_date');
    assert.deepEqual(counts.map(row => row.member_count), [11, 12]);
    const [history] = await db.query('SELECT filename FROM ew_migrations');
    assert.equal(history.length, 9);
    await db.query('SELECT creator_id FROM ew_corporations LIMIT 0');
    await db.query('SELECT seniority_rank FROM ew_profile_members LIMIT 0');
    await db.query('SELECT recycled_at FROM ew_characters LIMIT 0');
    await db.query('UPDATE ew_corporations SET avg_sec_status = -10.0');
    const [queue] = await db.query('SELECT entity_id FROM ew_profile_stats WHERE due_at IS NOT NULL');
    assert.deepEqual(queue.map(row => row.entity_id), [3000000]);
    const [indexes] = await db.query(`select index_name as idx, group_concat(column_name order by seq_in_index) as cols
        from information_schema.statistics where table_schema = database()
        and table_name in ('ew_history', 'ew_corporation_alliance_history')
        and index_name like '%history_%' group by index_name`);
    assert.deepEqual(Object.fromEntries(indexes.map(row => [row.idx, row.cols])), {
        corp_history_start: 'corporation_id,start_date',
        corp_history_end: 'corporation_id,end_date,character_id',
        corp_history_member: 'character_id,corporation_id,start_date,end_date',
        alliance_history_start: 'alliance_id,start_date',
        alliance_history_end: 'alliance_id,end_date,corporation_id'
    });
    await db.query('SELECT snapshot_date, summary FROM ew_site_stats LIMIT 0');
    await db.query('SELECT corporation_id, alliance_id FROM ew_combat LIMIT 0');
});
