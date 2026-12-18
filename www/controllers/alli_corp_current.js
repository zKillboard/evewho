const {duration} = require('../../util/career');
module.exports = {
	paths: '/list/alli/corp/current/:id/:page',
	get: getData
}

async function getData(req, res) {
	const app = req.app.app;

	let offset = 250 * (req.params.page - 1);
	if (offset < 0 || offset > 10000) return { package: { characters: [], entity_type: 'corporation' }, ttl: 3600 };

	const query = `select c.corporation_id id, c.name, unix_timestamp(m.joined) started, unix_timestamp() ended,
		date_format(m.joined, '%Y/%m/%d %H:%i') start_date
		from ew_corporations c
		left join ew_profile_stats s on s.entity_type = 'alliance' and s.entity_id = c.alliance_id
		left join ew_profile_members m on m.entity_type = s.entity_type and m.entity_id = s.entity_id
			and m.revision = s.published and m.member_id = c.corporation_id
		where c.alliance_id = ? order by c.name, c.corporation_id limit 250 offset ?`;
	const result = await app.mysql.query(query, [req.params.id, offset]);
	for (const row of result) row.duration = duration(row.started, row.ended);

	return {
		package: { characters: result, entity_type: 'corporation' },
		view: 'history_rows.pug',
		ttl: 3600  // 1 hour
	};
}
