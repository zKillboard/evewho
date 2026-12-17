const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {randomUUID} = require('node:crypto');
const mysql = require('mysql2/promise');
const Database = require('fundamen/classes/Database');

const server = process.env.EVEWHO_TEST_MYSQL_URL;
async function database(t) {
    const url = new URL(server);
    url.searchParams.set('multipleStatements', 'true');
    const connection = await mysql.createConnection(url.href);
    const query = async (...args) => (await connection.query(...args))[0];
    const name = 'evewho_ingest_' + randomUUID().replaceAll('-', '');
    let created = false, db;
    t.after(async () => {
        try {
            if (db) await db.close();
            if (created) await query('DROP DATABASE ??', [name]);
        } finally {
            await connection.end();
        }
    });
    await query('CREATE DATABASE ??', [name]);
    created = true;
    await query('USE ??', [name]);
    await query(await fs.readFile(require.resolve('../setup/evewho.ddl'), 'utf8'));
    url.pathname = '/' + name;
    db = new Database(url.href);
    return db;
}

test('Stats uses only the matching seven-day snapshot for each leaderboard', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`
        insert into ew_corporations (corporation_id, name, memberCount, diff)
            values (3000000, 'Corp', 107, 5), (3000001, 'New', 99, 99);
        insert into ew_alliances (alliance_id, name, ticker, executor_corp, memberCount, diff)
            values (3000000, 'Alliance', 'A', 3000000, 110, 5);
        insert into ew_member_counts (entity_type, entity_id, snapshot_date, member_count) values
            ('corporation', 3000000, current_date - interval 7 day, 100),
            ('corporation', 3000000, current_date - interval 5 day, 102),
            ('corporation', 3000001, current_date - interval 6 day, 90),
            ('alliance', 3000000, current_date - interval 7 day, 120)`);
    await require('../cron/stats').exec({mysql});
    const {package: stats} = await require('../www/controllers/stats').get({app: {app: {mysql}}});
    assert.deepEqual(stats.corporations.map(row => row.weeklyChange), [7, null]);
    assert.equal(stats.alliances[0].weeklyChange, -10);
});

test('ESI counts and weekly changes survive recalculation with a partial roster', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`insert into ew_corporations (corporation_id, name, memberCount, mc_7, diff)
        values (3000000, 'Example', 300, 450, -150)`);
    const app = {mysql, redis: {set: async () => 'OK'}, util: {isDowntime: () => false}};
    const corp = {name: 'Example', ticker: 'EX', member_count: 500, creator_id: 42};
    t.mock.method(globalThis, 'fetch', async url => url.endsWith('/alliancehistory')
        ? new Response(null, {status: 502}) : Response.json(corp));
    const read = () => mysql.query('select memberCount, diff from ew_corporations where corporation_id = 3000000');
    for (const [count, expected] of [[500, 500], [undefined, 500], [0, 0]]) {
        corp.member_count = count;
        await require('../cron/update_corporations').exec(app);
        assert.equal((await mysql.queryRow('select creator_id from ew_corporations where corporation_id = 3000000')).creator_id, 42);
        delete corp.creator_id;
        assert.deepEqual(await read(), [{memberCount: expected, diff: expected - 450}]);
        await mysql.query('update ew_corporations set recalc = 1');
        await require('../cron/recalculate_corporations').exec(app);
        assert.deepEqual(await read(), [{memberCount: expected, diff: expected - 450}]);
    }
});

async function rebuild(mysql, type, id) {
    await mysql.query(`insert into ew_profile_stats (entity_type, entity_id, due_at) values (?, ?, now())
        on duplicate key update revision = revision + 1, due_at = now()`, [type, id]);
    await require('../cron/profile_stats').exec({mysql});
}

test('rosters merge adjacent stays across 90 days but preserve a one-second gap', {skip: !server}, async t => {
    const mysql = await database(t);
    const {organization} = require('../util/organization');
    await mysql.query(`
        set time_zone = '+00:00';
        insert into ew_characters (character_id, corporation_id, alliance_id, name) values
            (1, 50, 0, 'Continuous'), (2, 50, 0, 'Returned'), (3, 50, 0, 'Overlapping');
        insert into ew_corporations (corporation_id, alliance_id, name, diff)
            select character_id, 50, name, 0 from ew_characters;
        insert into ew_history (record_id, character_id, corporation_id, start_date, end_date) values
            (1, 1, 50, now() - interval 120 day, now() - interval 95 day),
            (2, 1, 50, now() - interval 95 day, now() - interval 10 day),
            (3, 1, 50, now() - interval 10 day, null),
            (4, 2, 50, now() - interval 95 day, now() - interval 10 day - interval 1 second),
            (5, 2, 50, now() - interval 10 day, null),
            (6, 3, 50, now() - interval 95 day, now() - interval 10 day),
            (7, 3, 50, now() - interval 60 day, now() - interval 40 day),
            (8, 3, 50, now() - interval 10 day, null),
            (9, 4, 50, now() - interval 120 day, now() - interval 60 day),
            (10, 5, 50, now() - interval 60 day, now() - interval 10 day),
            (11, 6, 50, now() - interval 120 day, now() - interval 91 day),
            (12, 2, 51, now() - interval 95 day, null);
        insert into ew_corporation_alliance_history (record_id, corporation_id, alliance_id, start_date, end_date, is_deleted)
            select record_id, character_id, corporation_id, start_date, end_date, 1 from ew_history`);
    for (const type of ['corporation', 'alliance']) {
        await rebuild(mysql, type, 50);
        const {roster} = await organization(mysql, type, {[type + '_id']: 50});
        assert.deepEqual(roster.longest.map(row => [row.id, row.days]), [[1, 120], [3, 95], [2, 10]], type);
        assert.deepEqual(roster.retention.map(r => [r.days, r.total, r.retained]), [[30, 4, 2], [90, 4, 2]], type);
    }
});

test('pilot seniority uses continuous tenure, then birthday, then alphabetical name', {skip: !server}, async t => {
    const mysql = await database(t);
    const {organization} = require('../util/organization');
    const profile = require('../www/controllers/character');
    const current = require('../www/controllers/corp_char_current');
    const request = id => ({app: {app: {mysql}}, params: {id: String(id), page: 1}});
    await mysql.query(`
        set time_zone = '+00:00';
        insert into ew_characters (character_id, corporation_id, alliance_id, name, birthday) values
            (1, 3000000, 0, 'Zulu', '2005-01-01'), (2, 3000000, 0, 'Alpha', '2006-01-01'),
            (3, 3000000, 0, 'Unknown join', null);
        insert into ew_history (record_id, character_id, corporation_id, start_date, end_date) values
            (1, 1, 3000000, now() - interval 60 day, null),
            (2, 2, 3000000, now() - interval 120 day, now() - interval 10 day),
            (3, 2, 3000000, now() - interval 10 day, null)`);

    async function check(senior, junior) {
        await rebuild(mysql, 'corporation', 3000000);
        assert.deepEqual((await profile.get(request(senior))).package.stats.seniority,
            {percent: 100, position: 1, total: 2});
        assert.deepEqual((await profile.get(request(junior))).package.stats.seniority,
            {percent: 0, position: 2, total: 2});
        const {roster} = await organization(mysql, 'corporation', {corporation_id: 3000000});
        assert.deepEqual(roster.longest.map(row => row.id), [senior, junior]);
    }
    await check(2, 1);
    await mysql.query('update ew_history set end_date = end_date - interval 1 second where record_id = 2');
    await check(1, 2);

    await mysql.query('update ew_history set end_date = now() - interval 11 day where record_id = 2');
    await mysql.query('update ew_history set start_date = now() - interval if(character_id = 1, 241, 245) hour where end_date is null');
    await check(2, 1);

    await mysql.query('update ew_history set start_date = now() - interval 10 day where end_date is null');
    await check(1, 2);
    await mysql.query("update ew_characters set birthday = '2005-01-01' where character_id = 2");
    await check(2, 1);
    const list = await current.get(request(3000000));
    assert.deepEqual(list.package.characters.map(row => row.id), [2, 1, 3]);
    await mysql.query('update ew_characters set birthday = null where character_id = 2');
    await check(1, 2);
});

test('failed queue inserts roll back history and an identical retry queues the refresh', {skip: !server}, async t => {
    const mysql = await database(t);
    const {saveHistory} = require('../classes/profileQueue');
    for (const [type, table] of [['corporation', 'ew_history'], ['alliance', 'ew_corporation_alliance_history']]) {
        const records = [{record_id: 1, [type + '_id']: 3000000, start_date: '2020-01-01T00:00:00Z'}];
        const save = () => saveHistory(mysql, type, 42, records);
        await mysql.query(`create trigger fail_queue before insert on ew_profile_stats
            for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
        await assert.rejects(save(), /queue unavailable/);
        assert.deepEqual(await mysql.query(`select record_id from ${table}`), []);
        assert.deepEqual(await mysql.query('select entity_id from ew_profile_stats where entity_type = ?', [type]), []);
        await mysql.query('drop trigger fail_queue');
        await save();
        await save();
        assert.deepEqual(await mysql.query(`select record_id from ${table}`), [{record_id: 1}]);
        assert.deepEqual(await mysql.query('select entity_id, revision from ew_profile_stats where entity_type = ?', [type]),
            [{entity_id: 3000000, revision: 1}]);
    }
});

test('history changes queue both sides once and unchanged organizations stay idle', {skip: !server}, async t => {
    const mysql = await database(t);
    const {saveHistory} = require('../classes/profileQueue');
    const cron = require('../cron/profile_stats');
    const rows = [{record_id: 1, corporation_id: 3000000, start_date: '2015-02-03T02:01:00Z'}];
    await saveHistory(mysql, 'corporation', 1, rows);
    await mysql.query('update ew_profile_stats set due_at = now()');
    await cron.exec({mysql});
    await saveHistory(mysql, 'corporation', 1, rows);
    assert.equal(await mysql.queryField('n', 'select count(*) n from ew_profile_stats where due_at is not null'), 0);
    rows.push({record_id: 2, corporation_id: 3000001, start_date: '2026-03-01T01:01:01Z'});
    await saveHistory(mysql, 'corporation', 1, rows);
    await saveHistory(mysql, 'corporation', 1, rows);
    const jobs = await mysql.query('select entity_id, revision from ew_profile_stats where due_at is not null order by entity_id');
    assert.deepEqual(jobs, [{entity_id: 3000000, revision: 2}, {entity_id: 3000001, revision: 1}]);
    await mysql.query('update ew_profile_stats set due_at = now()');
    await cron.exec({mysql});
    await mysql.query('update ew_profile_stats set generated_at = now() - interval 5 year');
    await cron.exec({mysql});
    assert.equal(await mysql.queryField('n', 'select count(*) n from ew_profile_stats where generated_at < now() - interval 4 year'), 2);
});

test('alliance activity and current list respect continuous stays, gaps and unknown dates', {skip: !server}, async t => {
    const mysql = await database(t);
    const list = require('../www/controllers/alli_corp_current');
    const {organization} = require('../util/organization');
    await mysql.query(`
        insert into ew_corporations (corporation_id, name, alliance_id, diff) values
            (3000000, 'Known', 100, 0), (3000001, 'Unknown', 100, 0);
        insert into ew_corporation_alliance_history (record_id, corporation_id, alliance_id, start_date, end_date) values
            (1, 3000000, 100, now() - interval 120 day, now() - interval 10 day),
            (2, 3000000, 100, now() - interval 10 day, null)`);
    for (const gap of [false, true]) {
        if (gap) await mysql.query('update ew_corporation_alliance_history set end_date = end_date - interval 1 second where record_id = 1');
        await rebuild(mysql, 'alliance', 100);
        const result = await list.get({app: {app: {mysql}}, params: {id: 100, page: 1}});
        const expected = await mysql.queryField('joined', "select date_format(start_date,'%Y/%m/%d %H:%i') joined from ew_corporation_alliance_history where record_id = ?", [gap ? 2 : 1]);
        assert.deepEqual(result.package.characters.map(c => c.start_date), [expected, null]);
        const {activity} = await organization(mysql, 'alliance', {alliance_id: 100});
        for (const key of ['joined', 'departed']) assert.equal(activity.days.reduce((n, v) => n + v[key], 0), Number(gap));
    }
});

test('10k pilots share one published ranking, even after a failed refresh', {skip: !server}, async t => {
    const mysql = await database(t);
    const {pilotSeniority} = require('../util/membershipStays');
    const {organization} = require('../util/organization');
    const current = require('../www/controllers/corp_char_current');
    const cron = require('../cron/profile_stats');
    const id = 3000000;
    const pilots = Array.from({length: 10000}, (_, i) => [i + 1, id, 0, 'Pilot ' + (10000 + i)]);
    await mysql.query('insert into ew_characters (character_id, corporation_id, alliance_id, name) values ?', [pilots]);
    await mysql.query(`insert into ew_history (character_id, record_id, corporation_id, start_date)
        select character_id, character_id, corporation_id, now() - interval 120 day from ew_characters`);
    await rebuild(mysql, 'corporation', id);
    const web = {query: async (sql, args) => {
        assert.doesNotMatch(sql, /ew_history|ew_corporation_alliance_history|\bover\s*\(/i);
        return mysql.query(sql, args);
    }};
    assert.deepEqual(await pilotSeniority(web, id, 1), {percent: 100, position: 1, total: 10000});
    assert.deepEqual(await pilotSeniority(web, id, 501), {percent: 95, position: 501, total: 10000});
    const {roster} = await organization(web, 'corporation', {corporation_id: id});
    assert.equal(roster.total, 10000);
    const page = await current.get({app: {app: {mysql: web}}, params: {id, page: 1}});
    assert.equal(page.package.characters.length, 250);
    assert.deepEqual(await pilotSeniority(web, id, 10000), {percent: 0, position: 10000, total: 10000});
    await mysql.query('update ew_profile_stats set revision = revision + 1, due_at = now()');
    let batches = 0;
    const log = t.mock.method(console, 'error', () => {});
    await cron.exec({mysql: {query: async (sql, args) => {
        if (sql.includes('insert into ew_profile_members') && ++batches === 2) throw Error('batch failure');
        return mysql.query(sql, args);
    }}});
    assert.equal(log.mock.callCount(), 1);
    assert.equal(batches, 2);
    assert.deepEqual(await pilotSeniority(web, id, 10000), {percent: 0, position: 10000, total: 10000});
    assert.equal(await mysql.queryField('published', 'select published from ew_profile_stats'), 1);
});

test('activity advances at midnight and retention at the daily snapshot cutoff', {skip: !server}, async t => {
    const mysql = await database(t);
    const {organization} = require('../util/organization');
    const read = () => organization(mysql, 'corporation', {corporation_id: 3000000});
    await mysql.query(`
        set time_zone = '+00:00';
        set timestamp = unix_timestamp('2026-05-01 23:00:00');
        insert into ew_characters (character_id, corporation_id, alliance_id, name) values
            (1, 3000000, 0, 'Junior'), (2, 3000000, 0, 'Senior');
        insert into ew_history (record_id, character_id, corporation_id, start_date) values
            (1, 1, 3000000, now() - interval 29 day - interval 23 hour),
            (2, 2, 3000000, now() - interval 89 day - interval 1 hour)`);
    await rebuild(mysql, 'corporation', 3000000);
    assert.equal((await read()).activity.days[0].joined, 1);
    await mysql.query("set timestamp = unix_timestamp('2026-05-02 01:00:00')");
    const aged = await read();
    assert.deepEqual(aged.roster.longest.map(p => p.days), [89, 29]);
    assert.deepEqual(aged.roster.retention.map(r => r.total), [1, 0]);
    assert.equal(aged.roster.net, 0);
    await mysql.query("set timestamp = unix_timestamp('2026-05-02 23:00:00')");
    const next = await read();
    assert.deepEqual(next.roster.retention.map(r => r.total), [2, 1]);
    await rebuild(mysql, 'corporation', 3000000);
    const fresh = await read();
    assert.deepEqual(next.roster.retention, fresh.roster.retention);
    assert.deepEqual(next.roster.longest.map(p => p.days), [90, 30]);
    assert.deepEqual(aged.activity.days, fresh.activity.days);
});

test('character metadata, flags and profile refresh commit together after a failed queue insert', {skip: !server}, async t => {
    const mysql = await database(t);
    const timer = t.mock.method(globalThis, 'setInterval', () => {});
    const job = require('../cron/update_characters_full');
    timer.mock.restore();
    const logged = t.mock.method(console, 'error', () => {});
    await mysql.query(`
        insert into ew_characters (character_id, corporation_id, alliance_id, name, history_added, recent_change)
            values (42, 3000000, 9000000, 'Original', 1, 0);
        insert into ew_corporations (corporation_id, name, diff, recalc) values (3000000, 'Corp', 0, 0);
        insert into ew_alliances (alliance_id, name, ticker, executor_corp, diff, recalc)
            values (9000000, 'Alliance', 'A', 3000000, 0, 0);
        create trigger fail_queue before insert on ew_profile_stats
            for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
    t.mock.method(globalThis, 'fetch', async () => Response.json({
        name: 'Renée🚀Ж', birthday: '2008-03-04T05:06:07Z', security_status: 2.5,
        corporation_id: 3000000, alliance_id: 9000000
    }));
    const refresh = () => job.exec({mysql, util: {isDowntime: () => false}});
    const state = () => mysql.queryRow(`select name, date_format(birthday, '%Y-%m-%d') birthday, history_added, recent_change,
        (select recalc from ew_corporations) corp, (select recalc from ew_alliances) alliance,
        (select count(*) from ew_security_history) observations,
        (select revision from ew_profile_stats where entity_type = 'corporation' and entity_id = 3000000) revision
        from ew_characters where character_id = 42`);
    const timestamp = () => mysql.queryRow('select lastUpdated from ew_characters where character_id = 42');
    const originalTime = await timestamp();
    const before = await state();
    await refresh();
    assert.deepEqual(await timestamp(), originalTime);
    assert.match(logged.mock.calls[0].arguments[2].message, /queue unavailable/);
    assert.deepEqual(await state(), before);
    await mysql.query('drop trigger fail_queue');
    await refresh();
    await refresh();
    assert.equal(logged.mock.callCount(), 1);
    assert.deepEqual(await state(), {name: 'Renée__', birthday: '2008-03-04', history_added: 0,
        recent_change: 0, corp: 1, alliance: 1, observations: 1, revision: 1});
});

test('name-only refresh rolls back its timestamp and rename when queuing fails', {skip: !server}, async t => {
    const mysql = await database(t);
    const job = require('../cron/update_names');
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
        Response.json([{category: 'character', id: 42, name: 'Сarnes Sanctorum'}]));
    await mysql.query(`
        insert into ew_characters (character_id, corporation_id, alliance_id, name)
            values (42, 3000000, 0, '?arnes Sanctorum');
        create trigger fail_queue before insert on ew_profile_stats
            for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
    const character = () => mysql.queryRow('select name, name_phonetic, lastNameUpdate from ew_characters where character_id = 42');
    const before = await character();
    await assert.rejects(job.exec({mysql}), /queue unavailable/);
    assert.deepEqual(await character(), before);
    await mysql.query('drop trigger fail_queue');
    await job.exec({mysql});
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal((await character()).name, '_arnes Sanctorum');
    await mysql.query('update ew_characters set lastNameUpdate = now() - interval 4 month');
    await job.exec({mysql});
    assert.equal(fetch.mock.callCount(), 3);
    assert.deepEqual(await mysql.query('select entity_id, revision from ew_profile_stats'), [{entity_id: 3000000, revision: 1}]);
});

test('transient name failures back off both employment groups without splitting or marking success', {skip: !server}, async t => {
    const mysql = await database(t);
    const job = require('../cron/update_names');
    const app = {mysql};
    await mysql.query(`insert into ew_characters (character_id, corporation_id, alliance_id, name, lastEmploymentChange)
        values (1, 3000000, 0, 'Recent', now()), (2, 3000000, 0, 'Older', now() - interval 6 year)`);
    const timestamps = () => mysql.query('select lastNameUpdate from ew_characters order by character_id');
    const before = await timestamps();
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({error: 'Unavailable'}, {status: 503}));
    await job.exec(app);
    assert.deepEqual(await timestamps(), before);
    now += 4 * 60000;
    await job.exec(app);
    assert.equal(fetch.mock.callCount(), 1);
    now += 2 * 60000;
    fetch.mock.mockImplementation(async () => Response.json([
        {category: 'character', id: 1, name: 'Recent'}, {category: 'character', id: 2, name: 'Older'}
    ]));
    await job.exec(app);
    assert.equal(fetch.mock.callCount(), 2);
    assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body).sort(), [1, 2]);
    await job.exec(app);
    assert.equal(fetch.mock.callCount(), 2);
});

test('a missing character ID is isolated without delaying valid names', {skip: !server}, async t => {
    const mysql = await database(t);
    const job = require('../cron/update_names');
    const app = {mysql, sleep: async () => {}};
    await mysql.query(`insert into ew_characters (character_id, corporation_id, alliance_id, name)
        values (1, 3000000, 0, 'Missing'), (2, 3000000, 0, 'Old Name')`);
    const fetch = t.mock.method(globalThis, 'fetch', async (url, options) =>
        JSON.parse(options.body).includes(1)
            ? Response.json({error: 'Ensure all IDs are valid before resolving.'}, {status: 404})
            : Response.json([{category: 'character', id: 2, name: 'New Name'}]));
    await job.exec(app);
    assert.equal(fetch.mock.callCount(), 3);
    assert.deepEqual(await mysql.query('select name from ew_characters order by character_id'),
        [{name: 'Missing'}, {name: 'New Name'}]);
    await job.exec(app);
    assert.equal(fetch.mock.callCount(), 3);
});

test('both affiliation queues save moves and profile refreshes together', {skip: !server}, async t => {
    const mysql = await database(t);
    const buckets = [];
    const app = {mysql, util: {isDowntime: () => false}, redis: {spop: async bucket => {
        buckets.push(bucket);
        return ['42'];
    }}};
    t.mock.method(globalThis, 'fetch', async () => Response.json([{character_id: 42, corporation_id: 3000001}]));
    await mysql.query(`
        insert into ew_characters (character_id, corporation_id, alliance_id, name, history_added, recent_change)
            values (42, 3000000, 0, 'Pilot', 1, 0);
        insert into ew_history (record_id, character_id, corporation_id, start_date)
            values (1, 42, 3000000, '2018-04-01');
        create trigger fail_queue before insert on ew_profile_stats
            for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
    const full = require('../cron/update_characters_by_affiliation');
    const recent = require('../cron/update_characters_by_affiliation_5yr');
    const state = () => mysql.queryRow('select corporation_id, history_added, recent_change, lastAffUpdated from ew_characters');
    const before = await state();
    await assert.rejects(recent.exec(app), /queue unavailable/);
    assert.deepEqual(await state(), before);
    await mysql.query('drop trigger fail_queue');
    await full.exec(app);
    await recent.exec(app);
    assert.deepEqual(buckets, ['evewho:affiliates:recent', 'evewho:affiliates', 'evewho:affiliates:recent']);
    const after = await state();
    assert.equal(after.corporation_id, 3000001);
    assert.equal(after.history_added, 0);
    assert.equal(after.recent_change, 1);
    assert.deepEqual(await mysql.query('select entity_id, revision from ew_profile_stats order by entity_id'),
        [{entity_id: 3000000, revision: 1}, {entity_id: 3000001, revision: 1}]);
});

test('alliance refresh applies joins and departures once, including new and transferred corporations', {skip: !server}, async t => {
    const mysql = await database(t);
    const app = {mysql, util: {isDowntime: () => false}};
    const job = require('../cron/update_alliances');
    await mysql.query(`
        insert into ew_alliances (alliance_id, name, ticker, executor_corp, diff)
            values (9000000, 'Alliance', 'A', 3000000, 0);
        insert into ew_corporations (corporation_id, alliance_id, name, diff) values
            (3000000, 9000000, 'Remains', 0), (3000001, 9000000, 'Leaves', 0), (3000002, 9000001, 'Moves', 0)`);
    let members = [3000000, 3000002, 3000003];
    t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/corporations')
        ? members : {name: 'Аlliance', ticker: 'A🚀é', executor_corporation_id: 3000000}));
    const refresh = async () => {
        await mysql.query('update ew_alliances set lastUpdated = now() - interval 2 day');
        await job.exec(app);
    };
    const roster = () => mysql.query('select corporation_id from ew_corporations where alliance_id = 9000000 order by corporation_id');
    await refresh();
    assert.deepEqual(await mysql.queryRow('select name, ticker from ew_alliances'), {name: '_lliance', ticker: 'A_é'});
    assert.deepEqual(await roster(), members.map(corporation_id => ({corporation_id})));
    await refresh();
    assert.deepEqual(await mysql.query('select entity_id, revision from ew_profile_stats order by entity_id'),
        [{entity_id: 9000000, revision: 1}, {entity_id: 9000001, revision: 1}]);
    members = [];
    await refresh();
    assert.deepEqual(await roster(), []);
});

test('a failed refresh request leaves the corporation count and its alliance eligible for retry', {skip: !server}, async t => {
    const mysql = await database(t);
    const job = require('../cron/update_corporations');
    const app = {mysql, redis: {set: async () => 'OK'}, util: {isDowntime: () => false}};
    await mysql.query(`
        insert into ew_corporations (corporation_id, name, memberCount, alliance_id, diff)
            values (3000000, 'Corp', 10, 9000000, 0);
        create trigger fail_queue before insert on ew_profile_stats
            for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
    t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/alliancehistory')
        ? [] : {name: 'Сorp', ticker: 'CЖ🚀', member_count: 20, alliance_id: 9000001}));
    const logged = t.mock.method(console, 'log', () => {});
    const read = () => mysql.queryRow('select memberCount, alliance_id, lastUpdated from ew_corporations');
    const before = await read();
    await job.exec(app);
    assert.match(logged.mock.calls[0].arguments[0], /queue unavailable/);
    assert.deepEqual(await read(), before);
    await mysql.query('drop trigger fail_queue');
    await job.exec(app);
    assert.equal((await read()).memberCount, 20);
    assert.deepEqual(await mysql.queryRow('select name, ticker from ew_corporations'), {name: '_orp', ticker: 'C__'});
    await job.exec(app);
    assert.deepEqual(await mysql.query('select entity_id, revision from ew_profile_stats order by entity_id'),
        [{entity_id: 3000000, revision: 1}, {entity_id: 9000000, revision: 1}, {entity_id: 9000001, revision: 1}]);
});

test('a new stay enables daily name checks immediately after the history import', {skip: !server}, async t => {
    const mysql = await database(t);
    const {saveHistory} = require('../classes/profileQueue');
    const names = require('../cron/update_names');
    const fetch = t.mock.method(globalThis, 'fetch', async () =>
        Response.json([{category: 'character', id: 42, name: 'Pilot'}]));
    await mysql.query(`
        set timestamp = unix_timestamp('2026-05-02 12:00:00');
        insert into ew_characters (character_id, corporation_id, alliance_id, name, lastEmploymentChange, lastNameUpdate)
            values (42, 3000001, 0, 'Pilot', '2018-01-01', now() - interval 2 day)`);
    await saveHistory(mysql, 'corporation', 42, [
        {record_id: 1, corporation_id: 3000000, start_date: '2026-04-01T00:00:00Z'}
    ]);
    await names.exec({mysql});
    assert.equal(fetch.mock.callCount(), 0);
    const save = () => saveHistory(mysql, 'corporation', 42, [
        {record_id: 2, corporation_id: 3000001, start_date: '2026-05-01T10:00:00Z'}
    ]);
    await mysql.query(`create trigger fail_queue before insert on ew_profile_stats
        for each row signal sqlstate '45000' set message_text = 'queue unavailable'`);
    await assert.rejects(save(), /queue unavailable/);
    await names.exec({mysql});
    assert.equal(fetch.mock.callCount(), 0);
    await mysql.query('drop trigger fail_queue');
    await save();
    await names.exec({mysql});
    assert.equal(fetch.mock.callCount(), 1);
    assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), [42]);
});

test('corporation rankings exclude NPCs before limiting results and repair stale entries', {skip: !server}, async t => {
    const mysql = await database(t);
    await require('../classes/entity').add({mysql}, 'corp', 1000001);
    assert.equal(await mysql.queryField('is_npc_corp', 'select is_npc_corp from ew_corporations'), 1);
    const rows = [];
    for (const alliance of [0, 42]) {
        rows.push([1000500 + alliance, 'Unclassified', 0, alliance, 9999999, 9, 9999999, -9]);
        rows.push([8000000 + alliance, 'Flagged', 1, alliance, 9999999, 9, 9999999, 9]);
        for (let i = 0; i < 10; i++) rows.push([3000000 + alliance + i, 'Player', 0, alliance, 100, 2, 12, 1]);
    }
    await mysql.query(`insert into ew_corporations
        (corporation_id, name, is_npc_corp, alliance_id, memberCount, active, diff, avg_sec_status) values ?`, [rows]);
    const cache = new Map();
    const app = {mysql, redis: {get: key => cache.get(key) ?? null, set: (key, value) => cache.set(key, value)}};
    await require('../cron/home').exec(app);
    for (const key of Object.keys(require('../util/corporationRankings').queries)) {
        const ranking = JSON.parse(cache.get(key));
        assert.equal(ranking.length, 10, key);
        assert.ok(ranking.every(row => row.name === 'Player'), key);
    }
    cache.set('corp:top_member_count1', JSON.stringify([{id: 1000001}]));
    const {package: home} = await require('../www/controllers/home').get({app: {app}});
    assert.equal(home.big_corporations.length, 10);
    assert.deepEqual(JSON.parse(cache.get('corp:top_member_count1')), home.big_corporations);
});

test('security averages allow -10 and both alliances converge after a corporation transfers', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`
        insert into ew_alliances (alliance_id, name, ticker, executor_corp, diff) values
            (9000000, 'Old', 'O', 3000000, 0), (9000001, 'New', 'N', 3000001, 0);
        insert into ew_corporations (corporation_id, alliance_id, name, diff, memberCount) values
            (3000000, 9000000, 'Moving', 0, 2), (3000001, 9000001, 'Staying', 0, 1);
        insert into ew_characters (character_id, corporation_id, alliance_id, name, sec_status) values
            (1, 3000000, 9000000, 'First', -10), (2, 3000000, 9000000, 'Second', -10),
            (3, 3000001, 9000001, 'Third', 5)`);
    const recalc = require('../cron/recalculate_alliances');
    await require('../cron/recalculate_corporations').exec({mysql});
    await recalc.exec({mysql});
    for (const type of ['corporation', 'alliance']) {
        const rows = await mysql.query(`select avg_sec_status, recalc from ew_${type}s order by ${type}_id`);
        assert.deepEqual(rows.map(r => [Number(r.avg_sec_status), r.recalc]), [[-10, 0], [5, 0]]);
    }

    await mysql.query('update ew_corporations set alliance_id = 9000001 where corporation_id = 3000000');
    const app = {mysql, util: {isDowntime: () => false}, redis: {spop: async () => ['1', '2']}};
    t.mock.method(globalThis, 'fetch', async () => Response.json([1, 2].map(character_id =>
        ({character_id, corporation_id: 3000000, alliance_id: 9000001}))));
    const job = require('../cron/update_characters_by_affiliation_5yr');
    await job.exec(app);
    await recalc.exec(app);
    await job.exec(app);
    const rows = await mysql.query('select memberCount, corp_count, avg_sec_status, recalc from ew_alliances order by alliance_id');
    assert.deepEqual(rows.map(r => [r.memberCount, r.corp_count, Number(r.avg_sec_status), r.recalc]), [[0, 0, 0, 0], [3, 2, -5, 0]]);
});

test('recycled careers stop at first observation and older open stays have an unknown end', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`
        set time_zone = '+00:00';
        set timestamp = unix_timestamp('2026-05-11 12:00:00');
        insert into ew_characters (character_id, corporation_id, alliance_id, name, history_added) values
            (1, 3000000, 0, 'New', 1), (2, 1000001, 0, 'Older', 1);
        insert into ew_history (record_id, character_id, corporation_id, start_date) values
            (1, 1, 3000000, '2026-05-01'), (2, 2, 3000000, '2026-05-01')`);
    const app = {mysql, util: {isDowntime: () => false}, redis: {spop: async () => ['1', '2']}};
    t.mock.method(globalThis, 'fetch', async () => Response.json([1, 2].map(character_id =>
        ({character_id, corporation_id: 1000001}))));
    const job = require('../cron/update_characters_by_affiliation_5yr');
    const profile = require('../www/controllers/character');
    const read = async id => (await profile.get({app: {app}, params: {id}})).package;
    let now = Date.parse('2026-05-11T12:00:00Z');
    t.mock.method(Date, 'now', () => now);
    await job.exec(app);
    const first = await read(1);
    assert.equal(first.history[1].days, 10);
    assert.match(first.history[1].end_date, /est\./);
    assert.doesNotMatch(first.stats.jobs[0].range, /Present/);
    now += 7 * 86400000;
    await mysql.query("set timestamp = unix_timestamp('2026-05-18 12:00:00')");
    await job.exec(app);
    const later = await read(1);
    assert.deepEqual(later.stats.jobs, first.stats.jobs);
    assert.equal(later.history[1].days, 10);
    const older = await read(2);
    assert.equal(older.history[1].end_date, 'Unknown');
    assert.equal(older.history[1].days, null);
    assert.equal(older.stats.jobs, undefined);
    assert.equal(older.career.corporations, '1');
    assert.equal(older.career.longest.length, 0);
    assert.equal(older.stats.birthday, '2026/05/01');
    assert.equal(older.stats.estimated, true);
});

test('recycling counts one departure and ages out of both retention cohorts', {skip: !server}, async t => {
    const mysql = await database(t);
    const {organization} = require('../util/organization');
    const read = () => organization(mysql, 'corporation', {corporation_id: 3000000});
    await mysql.query(`
        set time_zone = '+00:00';
        set timestamp = unix_timestamp('2026-01-01 12:00:00');
        insert into ew_characters (character_id, corporation_id, alliance_id, name, recycled_at) values
            (1, 3000000, 0, 'Stays', null), (2, 1000001, 0, 'Recycled', now()), (3, 1000001, 0, 'Unknown', null);
        insert into ew_history (character_id, record_id, corporation_id, start_date)
            select character_id, character_id, 3000000, now() - interval 120 day from ew_characters`);
    await rebuild(mysql, 'corporation', 3000000);
    const initial = await read();
    assert.equal(initial.activity.days[29].departed, 1);
    assert.deepEqual(initial.roster.retention.map(r => r.total), [2, 2]);
    const departed = require('../www/controllers/corp_char_departed');
    const request = {app: {app: {mysql}}, params: {id: 3000000, page: 1}};
    await mysql.query(`insert into ew_history (character_id, record_id, corporation_id, start_date, end_date)
        values (2, 4, 3000000, '2024-01-01', '2024-02-01')`);
    const {package: data} = await departed.get(request);
    assert.deepEqual(data.characters.map(c => [c.id, c.end_date, c.estimated]), [
        [2, '2026/01/01 12:00', 1], [2, '2024/02/01 00:00', 0]
    ]);
    for (const [age, totals] of [[30, [1, 2]], [90, [1, 1]]]) {
        await mysql.query("set timestamp = unix_timestamp('2026-01-01 12:00:00' + interval ? day)", [age]);
        assert.deepEqual((await read()).roster.retention.map(r => r.total), totals);
        await rebuild(mysql, 'corporation', 3000000);
        assert.deepEqual((await read()).roster.retention.map(r => r.total), totals);
    }
});

test('a pilot swap refreshes both security averages and missed daily runs catch expired joins', {skip: !server}, async t => {
    const mysql = await database(t);
    const app = {mysql, util: {isDowntime: () => false}, redis: {spop: async () => ['1', '2']}};
    await mysql.query(`
        set timestamp = unix_timestamp('2026-05-01 12:00:00');
        insert into ew_corporations (corporation_id, name, memberCount, diff, avg_sec_status, recalc) values
            (3000000, 'A', 1, 0, 5, 0), (3000001, 'B', 1, 0, -5, 0);
        insert into ew_characters (character_id, corporation_id, alliance_id, name, sec_status) values
            (1, 3000000, 0, 'First', 5), (2, 3000001, 0, 'Second', -5);
        insert into ew_history (record_id, character_id, corporation_id, start_date) values
            (1, 3, 3000000, current_date - interval 89 day),
            (2, 4, 3000000, current_date - interval 89 day),
            (3, 5, 3000000, current_date - interval 89 day)`);
    t.mock.method(globalThis, 'fetch', async () => Response.json([
        {character_id: 1, corporation_id: 3000001}, {character_id: 2, corporation_id: 3000000}
    ]));
    const recalc = require('../cron/recalculate_corporations');
    const daily = require('../cron/daily');
    await require('../cron/update_characters_by_affiliation_5yr').exec(app);
    await recalc.exec(app);
    const rows = await mysql.query('select avg_sec_status, active from ew_corporations order by corporation_id');
    assert.deepEqual(rows.map(r => [Number(r.avg_sec_status), r.active]), [[-5, 1], [5, 0]]);
    await daily.exec(app);
    await recalc.exec(app);
    await mysql.query("set timestamp = unix_timestamp('2026-09-03 12:00:00')");
    await daily.exec(app);
    await recalc.exec(app);
    assert.equal(await mysql.queryField('active', 'select active from ew_corporations where corporation_id = 3000000'), 0);
});

test('character rankings require a move in the last year and include earlier employment', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`
        insert into ew_characters (character_id, corporation_id, alliance_id, name, birthday) values
            (42, 3000000, 0, 'Pilot', current_date - interval 500 day),
            (43, 3000001, 0, 'Old move', current_date - interval 900 day),
            (44, 3000001, 0, 'First job', current_date - interval 800 day),
            (45, 3000001, 0, 'Same corporation', current_date - interval 700 day),
            (46, 1000002, 0, 'NPC member', current_date - interval 1000 day);
        insert into ew_corporations (corporation_id, name, ceoID, memberCount, diff, date_founded) values
            (3000000, 'Example', 42, 200, 0, current_date - interval 1500 day),
            (3000001, 'Other', 42, 500, 0, current_date - interval 2000 day),
            (1000002, 'NPC', 44, 600, 0, null);
        insert into ew_corporations (corporation_id, name, creator_id, ceoID, diff, date_founded) values
            (3000002, 'First', 42, 43, 0, current_date - interval 300 day),
            (3000003, 'Second', 42, 0, 0, current_date),
            (3000004, 'Earlier', 42, 0, 0, current_date - interval 400 day),
            (3000005, 'No recent move', 43, 42, 0, current_date),
            (1000003, 'NPC corp', 42, 0, 0, current_date);
        insert into ew_corporation_alliance_history (corporation_id, record_id, alliance_id, start_date, end_date) values
            (3000001, 1, 7, current_date - interval 280 day, current_date - interval 210 day),
            (3000001, 2, 8, current_date - interval 210 day, current_date - interval 160 day),
            (3000000, 3, 8, current_date - interval 160 day, current_date - interval 70 day),
            (3000000, 4, 7, current_date - interval 62 day, null);
        insert into ew_history (record_id, character_id, corporation_id, start_date, end_date) values
            (1, 42, 3000000, current_date - interval 160 day, current_date - interval 90 day),
            (2, 42, 3000000, current_date - interval 85 day, current_date - interval 70 day),
            (3, 42, 3000000, current_date - interval 62 day, null),
            (4, 42, 1000002, current_date - interval 70 day, current_date - interval 62 day),
            (5, 43, 1000002, current_date - interval 500 day, current_date - interval 400 day),
            (6, 43, 3000001, current_date - interval 400 day, null),
            (7, 44, 3000001, current_date - interval 3 day, null),
            (8, 45, 3000001, current_date - interval 80 day, current_date - interval 3 day),
            (9, 45, 3000001, current_date - interval 3 day, null),
            (10, 42, 3000001, current_date - interval 450 day, current_date - interval 300 day),
            (11, 42, 3000001, current_date - interval 250 day, current_date - interval 160 day),
            (12, 46, 1000003, current_date - interval 500 day, current_date - interval 20 day),
            (13, 46, 1000002, current_date - interval 20 day, null)`);
    const cache = new Map();
    await require('../cron/character_career_rankings').exec({mysql, redis: cache});
    const rankings = JSON.parse(cache.get('char:career_rankings'));
    // Alliance 8 continues through a corp transfer, then starts a new stay after a gap.
    for (const [key, score] of Object.entries({allianceChanges: 3, internalMoves: 1, corpReturns: 2, ceos: 200, founders: 2, joins: 2, returns: 2})) {
        assert.deepEqual(rankings[key].map(row => [row.name, Number(row.score)]), [['Pilot', score]]);
    }
    assert.equal(Object.keys(rankings).length, 7);
    for (const rows of Object.values(rankings)) {
        assert.ok(rows.every(row => row.corp_id === 3000000 && row.corp_name === 'Example'));
    }
});

test('corporation hoppers rank median stays shortest first and merge adjacent records', {skip: !server}, async t => {
    const mysql = await database(t);
    await mysql.query(`
        insert into ew_corporations (corporation_id, name, diff) values (3000000, 'A', 0), (3000001, 'B', 0);
        insert into ew_characters (character_id, corporation_id, alliance_id, name) values
            (19, 3000000, 0, 'Short'), (20, 3000001, 0, 'Even'), (21, 3000000, 0, 'Odd')`);
    const history = [];
    for (const id of [19, 20, 21]) {
        let start = Date.now() - 30 * 86400000;
        for (let i = 1; i <= id; i++) {
            const end = start + i * 60000;
            const corp = 3000000 + (i - 1) % 2;
            if (i === 1) {
                history.push([history.length + 1, id, corp, new Date(start), new Date(start + 30000)]);
                start += 30000;
            }
            history.push([history.length + 1, id, corp, new Date(start), i === id ? null : new Date(end)]);
            start = end;
        }
    }
    await mysql.query('insert into ew_history (record_id, character_id, corporation_id, start_date, end_date) values ?', [history]);
    const cache = new Map();
    await require('../cron/character_career_rankings').exec({mysql, redis: cache});
    const {hoppers} = JSON.parse(cache.get('char:career_rankings'));
    assert.deepEqual(hoppers.map(row => [row.id, Number(row.score)]), [[20, 630], [21, 660]]);
});
