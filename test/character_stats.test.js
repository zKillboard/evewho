const test = require('node:test');
const assert = require('node:assert/strict');
const {age, employment, statistics} = require('../util/career');
const {combat} = require('../util/combat');
const day = n => Date.UTC(2026, 0, n) / 1000;

test('birthday uses calendar months and clamps leap-day anniversaries', () => {
	assert.equal(age('2024/02/29', Date.UTC(2025, 1, 28) / 1000), '1y 0m 0d');
	assert.equal(age('2025/12/31', day(30)), '0y 0m 30d');
	assert.equal(age('2020/07/31', day(1)), '5y 5m 1d');
	assert.equal(age('2026/01/02', day(1)), undefined);
	assert.equal(statistics([], {}, day(1)).age, undefined);
});

test('employment durations count whole days and show calendar details', () => {
	const start = Date.UTC(2024, 0, 31, 23, 45) / 1000;
	const rows = employment([
		{record_id: 5, start, end: Date.UTC(2025, 2, 2, 1, 5) / 1000},
		{record_id: 4, start, end: Date.UTC(2024, 2, 2, 1, 5) / 1000},
		{record_id: 3, start, end: start + 86400 + 1200},
		{record_id: 2, start, end: start + 4800},
		{record_id: 1, start, end: start + 1200},
		{record_id: 0, start, end: start + 30}
	]);
	assert.deepEqual(rows.map(row => row.duration.days), [395, 30, 1, 0, 0, 0]);
	assert.deepEqual(rows.map(row => row.duration.detail), [
		'1y 1mo 1d 1h 20m', '1mo 1d 1h 20m', '1d 20m', '1h 20m', '20m', 'Less than a minute'
	]);
});

test('alliance tenure spans transfers, while rejoining a corporation starts a new stay', () => {
	const rows = employment([
		{record_id: 4, id: 2, start: day(10), end: day(13), alliance_id: 7, joined: day(10), departed: day(13)},
		{record_id: 3, id: 3, start: day(8), end: day(10), alliance_id: 7, joined: day(9), departed: day(10)},
		{record_id: 3, id: 3, start: day(8), end: day(10), alliance_id: 6, joined: day(8), departed: day(9)},
		{record_id: 2, id: 2, start: day(4), end: day(8)},
		{record_id: 1, id: 1, start: day(1), end: day(4), npc: 1}
	]);
	assert.equal(rows.length, 4);
	const s = statistics(rows, {corporation_id: 2, alliance_id: 7}, day(13));
	assert.equal(s.current, 3);
	assert.equal(s.currentAlliance, 4);
	assert.equal(s.longest, 4);
	assert.equal(s.rejoined, 1);
	assert.equal(s.mean, 3);
	assert.equal(s.median, 3);
	assert.equal(s.recent, 3);
	assert.equal(s.npc, 25);
	assert.equal(s.allied, 41.7);
	assert.equal(s.independent, 33.3);
	assert.equal(s.estimated, true);
	assert.deepEqual(s.years, [{year: 2026, corps: 3, alliances: 1}]);
	const known = statistics(rows, {birthday:'2025/01/01'}, day(13));
	assert.equal(known.estimated, false);
	assert.equal(known.age, '1y 0m 12d');
});

test('combat summaries space events by date and rank ships and regions', t => {
	t.mock.method(Date, 'now', () => Date.parse('2026-01-05T00:01:00Z'));
	const data = combat([
		{date:'2025/10/08', loss:0},
		{date:'2026/01/05', loss:1},
		{date:'2026/01/02', ship_id: 1, ship: 'Rifter', region:'Delve', loss:1, isk:'100.00'},
		{date:'2026/01/04', ship_id: 1, ship: 'Rifter', region:'Delve', loss:0, isk:'120.00'}
	]);
	assert.equal(data.lost, 100);
	assert.equal(data.destroyed, 120);
	assert.equal(data.start, '2025/10/08');
	assert.equal(data.end, '2026/01/05');
	assert.deepEqual(data.days.map(d => d.column), [1, 87, 89, 90]);
	assert.deepEqual(data.ships, [['Rifter', 2]]);
	assert.deepEqual(data.regions, [['Delve', 2]]);
});
