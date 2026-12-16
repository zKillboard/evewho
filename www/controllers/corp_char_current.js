const {PLAYER_CORP_MIN_ID} = require('../../classes/entity');
const {pilotTies} = require('../../util/membershipStays');
module.exports = {
	paths: '/list/corp/char/current/:id/:page',
	get: getData
}

async function getData(req, res) {
	const app = req.app.app;

	let offset = 250 * (req.params.page - 1);
	if (offset < 0 || offset > 10000) return { package: { characters: [], entity_type: 'character' }, ttl: 86400 };
	if (req.params.id < PLAYER_CORP_MIN_ID) return { package: { characters: [], entity_type: 'character' }, ttl: 86400 }; // Ignore NPC corps

	const query = `select c.character_id id, c.name, date_format(m.joined, '%Y/%m/%d %H:%i') start_date
		from ew_characters c
		left join ew_profile_stats s on s.entity_type = 'corporation' and s.entity_id = c.corporation_id
		left join ew_profile_members m on m.entity_type = s.entity_type and m.entity_id = s.entity_id
			and m.revision = s.published and m.member_id = c.character_id
		where c.corporation_id = ? order by m.joined desc, ${pilotTies} limit 250 offset ?`;
	const result = await app.mysql.query(query, [req.params.id, offset]);

	return {
		package: { characters: result, entity_type: 'character' },
		view: 'history_rows.pug',
		ttl: 86400  // 1 day
	};
}
