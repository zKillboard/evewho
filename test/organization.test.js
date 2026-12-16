const test = require('node:test');
const assert = require('node:assert/strict');
const {summarizeRoster} = require('../cron/profile_stats');
const {organizationCombat} = require('../util/combat');

test('roster excludes unknown join dates and distinguishes rejoining from staying', () => {
	const result = summarizeRoster([
		{id: 1, days: 365, prior30: 1, prior90: 1},
		{id: 2, days: 30, prior30: 1, prior90: 0},
		{id: 3, days: 90, prior30: 1, prior90: 1},
		{id: 4, days: 1, prior30: 1, prior90: 1},
		{id: 5, days: null, prior30: 0, prior90: 1}
	]);
	assert.equal(result.total, 4);
	assert.deepEqual(result.ranges.map(r => r.count), [1,1,1,1]);
	assert.deepEqual(result.longest.map(r => r.id), [1,3,2,4]);
	assert.equal(result.median, 60);
	assert.equal(result.mean, 122);
	assert.deepEqual(result.retention.map(r => r.percent), [75,50]);
	assert.equal(summarizeRoster([]).retention[0].percent, null);
});

test('organization graphs use grouped daily counts, values and region totals', async t => {
	t.mock.method(Date, 'now', () => Date.parse('2026-01-02T23:59:59Z'));
	const mysql = {query: async (sql, params) => {
		assert.deepEqual(params, [50]);
		assert.match(sql, /alliance_id = \?/);
		if (sql.includes('count(distinct character_id)')) return [{pilots: 12}];
		if (sql.includes('appearances')) return [{name: 'Rifter', appearances: 15}];
		assert.match(sql, /group by occurred, killmail_id, loss/);
		return [
			{date: '2026/01/02', reports: 3, loss: 0, isk: 120, region: 'Delve'},
			{date: '2025/10/05', reports: 2, loss: 1, isk: 90, region: 'Delve'}
		];
	}};
	const result = await organizationCombat(mysql, true, 50);
	assert.equal(result.peak, 3);
	assert.equal(result.pilots, 12);
	assert.equal(result.destroyed, 120);
	assert.equal(result.lost, 90);
	assert.deepEqual(result.days, [
		{date: '2025/10/05', kills: 0, losses: 2, column: 1},
		{date: '2026/01/02', kills: 3, losses: 0, column: 90}
	]);
	assert.deepEqual(result.regions, [['Delve',5]]);
	assert.deepEqual(result.ships, [['Rifter',15]]);
});
