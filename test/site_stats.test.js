const assert = require('node:assert/strict');
const test = require('node:test');
const pug = require('pug');
const controller = require('../www/controllers/stats');
const {trend} = require('../util/siteStats');

test('trends retain missing days, negative changes, and flat series', () => {
    const rows = [
        {date: '2026-12-01', n: '10'},
        {date: '2026-12-02', n: '9'},
        {date: '2026-12-05', n: '7'}
    ];
    const data = trend(rows, 'n');
    assert.equal(data.segments.length, 2);
    assert.equal(data.change, -3);
    assert.deepEqual(data.points.map(p => p.x), [0,25,100]);
    assert.equal(trend(rows.map(r => ({...r, n: 5})), 'n').points[0].y, 50);
    assert.equal(trend(rows.slice(0,1), 'n'), null);
});

test('Stats renders empty, single-day and multi-day SQL results', async () => {
    const rows = [];
    const req = {app: {app: {mysql: {query: async () => rows}}}};
    const template = pug.compileFile('www/views/stats.pug');
    const render = async () => template((await controller.get(req)).package);
    assert.match(await render(), /first stats refresh/);
    const counts = {character_count: 456, corporation_count: 2, alliance_count: 0};
    const summary = {...counts, generated_at:'2026-12-02T08:00:00Z', refresh_interval_hours:8,
        corporations:[{id: 42, name: 'Example', memberCount: 100, weeklyChange: 0}],
        alliances:[{id: 43, name: 'Missing', memberCount: 80, weeklyChange: null},
            {id: 44, name: 'Legacy', memberCount: 70, diff: 5}]};
    rows.push({...counts, date:'2026-12-02', latest: JSON.stringify(summary)});
    const single = await render();
    assert.match(single, /href="\/corporation\/42"/);
    assert.match(single, /class="delta">0<\/span>/);
    assert.equal(single.match(/<td>—<\/td>/g)?.length, 2);
    assert.doesNotMatch(single, /data-points|NaN|Infinity/);
    rows[0].latest = summary;
    rows.unshift({...counts, date:'2026-12-01', character_count: 400});
    const multi = await render();
    assert.match(multi, /\+56/);
    assert.match(multi, /data-points/);
});
