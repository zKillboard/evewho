const {duration} = require('../../util/career');
module.exports = {
	paths: '/list/corp/char/joined/:id/:page',
	get: getData
}

async function getData(req, res) {
	const app = req.app.app;

	let offset = 250 * (req.params.page - 1);
	if (offset < 0 || offset > 10000) return { package: { characters: [], entity_type: 'character' }, ttl: 3600 };
	if (req.params.id < 1999999) return { package: { characters: [], entity_type: 'character' }, ttl: 3600 }; // Ignore NPC corps

	const query = `select h.character_id id, c.name, c.corporation_id,
		unix_timestamp(h.start_date) started, coalesce(unix_timestamp(h.end_date),
			if(c.corporation_id = 1000001, unix_timestamp(c.recycled_at), unix_timestamp())) ended,
		date_format(h.start_date, '%Y/%m/%d %H:%i') start_date,
		date_format(coalesce(h.end_date, if(c.corporation_id = 1000001, c.recycled_at, null)), '%Y/%m/%d %H:%i') end_date,
		h.end_date is null and c.corporation_id = 1000001 estimated
		from ew_history h left join ew_characters c on h.character_id = c.character_id
		where h.corporation_id = ? order by h.start_date desc limit 250 offset ?`;
	let result = await app.mysql.query(query, [req.params.id, offset]);
	for (const row of result) row.duration = duration(row.started, row.ended);

	return {
		package: { characters: result, entity_type: 'character' },
		view: 'history_rows.pug',
		ttl: 3600  // 1 hour
	};
}
