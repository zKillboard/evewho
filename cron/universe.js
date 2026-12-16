const {HEADERS} = require('../classes/constants');
const parents = {systems: ['constellations', 'constellation_id'], constellations: ['regions', 'region_id']};

module.exports = {span: 5, exec: resolveNames};

// Resolve only systems and ship types seen on killmails. Cache the system's
// constellation and its region so profiles need no outbound requests.
async function resolveNames(app) {
	if (app.pause420 || app.util.isDowntime()) return;
	const rows = await app.mysql.query('select kind, id from ew_universe where retry_after <= now() order by retry_after limit 5');
	for (const {kind, id} of rows) {
		await app.mysql.query('update ew_universe set retry_after = now() + interval 1 hour where kind = ? and id = ?', [kind, id]);
		const res = await fetch('https://esi.evetech.net/universe/' + kind + '/' + id + '/', HEADERS);
		if (res.status === 420 || res.status === 429) return;
		if (!res.ok) continue;
		const item = await res.json();
		const [parent, field] = parents[kind] || [];
		const parentId = field ? item[field] : null;
		if (parentId) {
			await app.mysql.query('insert ignore into ew_universe (kind, id, retry_after) values (?, ?, now())', [parent, parentId]);
		}
		await app.mysql.query('update ew_universe set name = ?, parent_id = ?, retry_after = null where kind = ? and id = ?',
			[item.name, parentId, kind, id]);
	}
}
