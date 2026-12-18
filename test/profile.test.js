const test = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const {career, membership} = require('../util/profile');

test('membership shows only available days and preserves gaps and closures', () => {
	assert.deepEqual(membership({memberCount: 12}, []), [12]);
	assert.deepEqual(membership({memberCount: null}, []), []);
	assert.deepEqual(membership({memberCount: 0}, [
		{age: 3, member_count: 12}, {age: 1, member_count: 4}, {age: 0, member_count: 3}
	]), [12, null, 4, 0]);

	const rows = Array.from({length: 100}, (_, age) => ({age, member_count: age}));
	const counts = membership({memberCount: 1000}, rows);
	assert.equal(counts.length, 90);
	assert.equal(counts[0], 89);
	assert.equal(counts[88], 1);
	assert.equal(counts[89], 1000);
});

const {buildSummary} = require('../cron/profile_stats');
const {advanceSummary} = require('../util/organization');
const day = 86400;
const now = 20000 * day;

test('activity and tenure age without rebuilding an unchanged roster', () => {
	const {summary} = buildSummary([
		{id: 1, started: now - 29 * day, ended: null, observed: now, midnight: now, affiliated: 1},
		{id: 2, started: now - 120 * day, ended: now, observed: now, midnight: now}
	]);
	assert.deepEqual(summary.days[0], {joined: 1, departed: 0});
	assert.deepEqual(summary.days[29], {joined: 0, departed: 1});
	const {roster, days} = advanceSummary(structuredClone(summary), 1, 1);
	assert.equal(roster.net, -1);
	assert.equal(days[28].departed, 1);
	assert.equal(roster.retention[0].percent, 50);
	assert.equal(roster.longest[0].days, 30);
	const aged = advanceSummary(summary, 400, 400);
	assert.equal(aged.roster.net, 0);
	assert.deepEqual(aged.roster.ranges.map(r => r.count), [0, 0, 0, 1]);
	assert.deepEqual(aged.roster.retention.map(r => r.percent), [100, 100]);
});

test('career totals repeat memberships and counts each alliance once', () => {
	const stay = {id: 1, name: 'Corp', start_date: '2026/01/01 00:00', days: 8, alliances: [{id: 5, name: "Alliance", days: 3}]};
	const result = career([stay, {...stay, id: 2, days: 10}, {...stay, start_date: '2024/01/01 00:00'}]);
	assert.equal(result.first, '2024/01/01');
	assert.equal(result.longest[0].days, 16);
	assert.equal(result.corporations, '2');
	assert.equal(result.alliances, '1')
	assert.deepEqual(result.longestAlliances, [{id: 5, name: 'Alliance', days: 9}]);
});

test('corporation seniority shows exact counts even when the percentage rounds to 100', () => {
	const character = pug.renderFile('www/views/character.pug', {
		details: {character_id: 42}, history: [], career: career([]),
		stats: {seniority: {position: 2, total: 10000, percent: 100}}
	});
	assert.match(character, /Rank 2 of 10,000/);
	assert.match(character, /1 above · 9,998 below/);
	assert.match(character, /Senior to 100%/);
});

test('empty histories and NPC profiles render without a roster request', () => {
	const character = pug.renderFile('www/views/character.pug', {
		details: {character_id: 42}, history: [], career: career([])
	});
	assert.match(character, /No employment history/);
	assert.doesNotMatch(character, /list_id=/);
	const npc = pug.renderFile('www/views/corporation.pug', {
		details: {corporation_id: 1000001}, alliance_history: []
	});
	assert.match(npc, /unavailable for NPC corporations/);
	assert.doesNotMatch(npc, /list_id=/);
});

test('closed alliances remain in character employment and longest memberships', async () => {
	const character = require('../www/controllers/character');
	const mysql = {query: async sql => {
		if (sql.includes('from ew_characters ch')) return [{character_id: 42, name: 'Pilot'}];
		if (!sql.includes('ew_corporation_alliance_history')) return [];
		return [{record_id: 1, id: 3000000, name: 'Corp', start_date: '2026/01/01',
			start: 1767225600, end: 1768089600, alliance_id: 5, alliance_name: 'Former Alliance',
			alliance_closed: 1, joined: 1767225600, departed: 1767657600}];
	}};
	const {package: data} = await character.get({app: {app: {mysql}}, params: {id: '42'}});
	assert.equal(data.stats.allied, 50);
	assert.equal(data.career.alliances, '1');
	assert.deepEqual(data.career.longestAlliances, [{id: 5, name: 'Former Alliance', closed: true, days: 5}]);
	const html = pug.renderFile('www/views/character.pug', data);
	assert.equal(html.match(/\(closed\)/g)?.length, 2);
});

test('profiles awaiting their first snapshot show live rosters without inventing zero activity', async () => {
	const {organization} = require('../util/organization');
	const mysql = {query: async sql => {
		assert.doesNotMatch(sql, /ew_history|ew_corporation_alliance_history/);
		return [];
	}};
	for (const type of ['corporation', 'alliance']) {
		const details = {[type + '_id']: 3000000, memberCount: 10, corp_count: 2};
		const data = await organization(mysql, type, details);
		const html = pug.renderFile('www/views/' + type + '.pug', {details, ...data, alliance_history: []});
		assert.match(html, /No activity snapshot yet/);
		assert.match(html, /list_id="3000000"/);
		assert.doesNotMatch(html, /Net pilots|Net corporations|data-days=/);
	}
});

test('roster tabs keep the image and name together before tenure and dates', async () => {
	const render = pug.compileFile('www/views/history_rows.pug');
	for (const list of ['alli_corp', 'corp_char']) {
		for (const tab of ['current', 'joined', 'departed']) {
			const controller = require('../www/controllers/' + list + '_' + tab);
			const mysql = {query: async () => [{
				id: 42, name: 'Member', started: 0, ended: 93600,
				start_date: '1970/01/01 00:00', end_date: tab === 'current' ? null : '1970/01/02 02:00'
			}]};
			const result = await controller.get({app: {app: {mysql}}, params: {id: 3000000, page: 1}});
			const html = render(result.package);
			assert.equal(html.match(/<td/g).length, 3);
			assert.match(html, /<img .*Member<\/a><\/div><\/td><td class="duration"><button .*data-original-title="1d 2h">1<\/button><\/td><td class="align-bottom">/);
			assert.equal(html.includes('1970/01/02 02:00'), tab !== 'current');
		}
	}
});

test('Open Graph previews use the profile identity and available stats', () => {
	const render = pug.compileFile('www/views/layout.pug');
	const pilot = render({
		title: 'Pilot One', details: {character_id: 42, corporation_id: 7, corp_name: 'A & B', sec_status: 0},
		combat: {kills: 1200, losses: 1}
	});
	assert.match(pilot, /property="og:description" content="A &amp; B · Sec status 0 · Last 90 days: 1,200 kills \/ 1 loss"/);
	assert.match(pilot, /characters\/42\/portrait/);
	const corp = render({title: 'A & B', details: {corporation_id: 7, alliance_id: 8, ticker: 'AB', memberCount: null, alli_name: 'Union'}});
	assert.match(corp, /property="og:title" content="A &amp; B \[AB\] · Corporation"/);
	assert.match(corp, /property="og:description" content="Alliance: Union"/);
	const alliance = render({title: 'Union', details: {alliance_id: 8, memberCount: 0, corp_count: 1}});
	assert.match(alliance, /property="og:description" content="0 pilots · 1 corporation"/);
});
