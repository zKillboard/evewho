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
    assert.equal(trend([], 'n'), null);
    assert.deepEqual(trend(rows.slice(0,1), 'n'), {
        points: [{date: '2026-12-01', x: 50, y: 50, value: 10}], segments: [], change: null
    });
});

test('Stats renders empty, single-day and multi-day SQL results', async () => {
    const rows = [];
    const req = {app: {app: {mysql: {query: async () => rows}}}};
    const template = pug.compileFile('www/views/stats.pug');
    const render = async () => template((await controller.get(req)).package);
    assert.match(await render(), /first stats refresh/);
    const counts = {character_count: 456, player_corporation_count: 12, alliance_count: 9, populated_alliance_count: 4};
    const summary = {...counts, generated_at:'2026-12-02T08:00:00Z', refresh_interval_hours:8,
        corporations:[{id: 42, name: 'Example', memberCount: 100, weeklyChange: 0}],
        alliances:[{id: 43, name: 'Missing', memberCount: 80, weeklyChange: null},
            {id: 44, name: 'Legacy', memberCount: 70, diff: 5}]};
    rows.push({...counts, date:'2026-12-02', latest: JSON.stringify(summary)});
    const single = await render();
    assert.match(single, /href="\/corporation\/42"/);
    assert.match(single, /class="delta">0<\/span>/);
    assert.equal(single.match(/<td>—<\/td>/g)?.length, 2);
    assert.doesNotMatch(single, /NaN|Infinity/);
    assert.equal(single.match(/<small>2026-12-02<\/small>/g)?.length, 2);
    assert.match(single, /Available after the next stats refresh/);
    rows[0].recruiting_corporation_count = 3;
    rows[0].latest = {...summary, recruiting_corporation_count: 3};
    rows.unshift({...counts, date:'2026-12-01', character_count: 400, populated_alliance_count: 6});
    const multi = await render();
    assert.match(multi, /\+56/);
    assert.match(multi, /Corporations<small class="ml-1">\(recruited in last 90 days\)<\/small>/);
    assert.match(multi, /<\/small><\/h2><div class="stat-total">3<\/div><div class="spark"/);
    assert.match(multi, /Alliances<small class="ml-1">Populated<\/small><\/h2><div class="stat-total">4<span class="delta down">-2/);
    rows[0].recruiting_corporation_count = 0;
    assert.match(await render(), /<\/small><\/h2><div class="stat-total">3<span class="delta up">\+3/);
});
