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

test('directory rankings show member changes, corporation counts and security separately', async () => {
    const rows = [
        {id: 98000001, name: 'Growing', memberCount: 1200, diff: 3, avg_sec_status: -2.5},
        {id: 98000002, name: 'Flat', memberCount: 2400, diff: 0},
        {id: 98000003, name: 'Shrinking', memberCount: 0, diff: -2}
    ];
    for (const page of ['home', 'corps', 'allis']) {
        const template = pug.compileFile('www/views/' + page + '.pug');
        const controller = require('../www/controllers/' + page);
        const render = async get => template((await controller.get({app: {app: {redis: {get}}}})).package);
        assert.match(await render(async () => null), /No rankings available yet/);
        const html = await render(async key => JSON.stringify(key === 'alli:dead_alliances'
            ? [{id: 42, name: 'Empty', corp_count: 0, diff: -5}] : rows));
        assert.doesNotMatch(html, /NaN|Infinity|200%/);
        assert.match(html, /1,200/);
        assert.match(html, /class="delta up">\+3/);
        assert.match(html, /class="delta down">-2/);
        for (const section of html.split('<section>').slice(1)) {
            if (section.includes('>Growing ') || section.includes('>Shrinking ')) {
                assert.doesNotMatch(section, /98000002/);
            }
        }
        if (page !== 'home') assert.match(html, /<td>-2\.5<\/td>/);
        if (page === 'allis') {
            const most = html.split('>Most Corporations</h2>')[1].split('</section>')[0];
            assert.match(most, /<th>Corporations<\/th><th>7d pilot change<\/th>/);
            assert.match(most, /class="delta up">\+3/);
            assert.match(html, /<th>Name<\/th><th>7d change<\/th>/);
        }
    }
});

test('Characters renders eight cached rankings and keeps the last snapshot on refresh failure', async () => {
    const cache = new Map();
    const redis = {get: key => cache.get(key) || null, set: (key, value) => cache.set(key, value)};
    const app = {redis, mysql: {}};
    const page = require('../www/controllers/chars');
    const template = pug.compileFile('www/views/chars.pug');
    const render = async () => template((await page.get({app: {app}})).package);
    assert.match(await render(), /No rankings available yet/);

    const rows = ['allianceChanges', 'corpReturns', 'ceos', 'founders', 'joins', 'returns', 'hoppers', 'internalMoves']
        .map(category => ({category, id: 42, name: 'Pilot', score: '1200.00'}));
    rows.push({category: 'hoppers', id: 44, score: 5400});
    rows[2].corp_id = 98000001;
    rows[2].corp_name = 'Example';
    rows.push({category: 'allianceChanges', id: 43, score: 600});
    app.mysql.query = async () => rows;
    const refresh = require('../cron/character_career_rankings').exec;
    await refresh(app);
    const html = await render();
    assert.match(html, />Alliances<.*>Corporations<.*href="\/char\/" aria-current="page">Characters<.*>Stats</);
    assert.equal(html.match(/<table /g).length, 8);
    assert.match(html, /Most Frequent Corporation Hoppers/);
    assert.match(html, /20m 0s/);
    assert.match(html, /1h 30m/);
    assert.doesNotMatch(html, /450%|NaN|Infinity/);
    assert.match(html, /Most Corporation Changes Without Changing Alliance/);
    assert.match(html, /Most Alliance Changes/);
    assert.match(html, /Most Returns to One Corporation/);
    assert.match(html, /Most Corporations Founded in the Last Year/);
    assert.doesNotMatch(html, /Last 30 days|CEO membership/);
    assert.ok(html.indexOf('Only characters who changed corporations in the last year') > html.lastIndexOf('</table>'));
    assert.match(html, /href="\/character\/42">Pilot/);
    assert.match(html, /href="\/corporation\/98000001">Example/);
    assert.match(html, /1,200/);
    assert.doesNotMatch(html, /CEOs of Oldest Corporations/);
    assert.doesNotMatch(html, /Longest Memberships Ended|Longest Absences Before Returning/);
    assert.match(html, /width:50%/);
    app.mysql.query = async () => { throw new Error('timeout'); };
    await assert.rejects(refresh(app), /timeout/);
    assert.equal(await render(), html);
    app.mysql.query = async () => rows.slice(0, 1);
    await refresh(app);
    assert.equal((await render()).match(/<table /g).length, 1);
});
