const {duration} = require('../../util/career');
module.exports = {
	paths: '/list/corp/char/departed/:id/:page',
	get: getData
}

async function getData(req, res) {
	const app = req.app.app;

	let offset = 250 * (req.params.page - 1);
	if (offset < 0 || offset > 10000) return { package: { characters: [], entity_type: 'character' }, ttl: 3600 };
	if (req.params.id < 1999999) return { package: { characters: [], entity_type: 'character' }, ttl: 3600 }; // Ignore NPC corps

	// Keep recorded departures in index order and merge only enough rows for this page.
	const limit = offset + 250;
	const query = `select d.character_id id, c.name, c.corporation_id, d.estimated,
		unix_timestamp(h.start_date) started, unix_timestamp(d.ended) ended,
		date_format(h.start_date, '%Y/%m/%d %H:%i') start_date,
		date_format(d.ended, '%Y/%m/%d %H:%i') end_date
		from (
			(select character_id, record_id, end_date ended, 0 estimated
			 from ew_history where corporation_id = ? and end_date is not null
			 order by end_date desc, character_id desc, record_id desc limit ?)
			union all
			(select h.character_id, h.record_id, c.recycled_at ended, 1 estimated
			 from ew_history h join ew_characters c on c.character_id = h.character_id
			 where h.corporation_id = ? and h.end_date is null
			 and c.corporation_id = 1000001 and c.recycled_at is not null
			 order by c.recycled_at desc, h.character_id desc, h.record_id desc limit ?)
		) d
		join ew_history h on h.record_id = d.record_id
		left join ew_characters c on c.character_id = d.character_id
		order by d.ended desc, d.character_id desc, d.record_id desc limit 250 offset ?`;
	const result = await app.mysql.query(query, [req.params.id, limit, req.params.id, limit, offset]);
	for (const row of result) row.duration = duration(row.started, row.ended);

	return {
		package: { characters: result, entity_type: 'character' },
		view: 'history_rows.pug',
		ttl: 3600  // 1 hour
	};
}
