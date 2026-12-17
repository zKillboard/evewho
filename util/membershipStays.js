// Equal join times rank by age, then alphabetically. Unknown birthdays follow known dates.
const pilotTies = 'c.birthday is null, c.birthday, c.name, c.character_id';

async function pilotSeniority(mysql, corporationId, characterId) {
	const [pilot] = await mysql.query(
		`select m.seniority percent, m.seniority_rank position,
		 cast(json_extract(s.summary, '$.roster.total') as unsigned) total
		 from ew_profile_stats s join ew_profile_members m
		 on m.entity_type = s.entity_type and m.entity_id = s.entity_id and m.revision = s.published
		 where s.entity_type = 'corporation' and s.entity_id = ? and m.member_id = ? and m.seniority is not null`,
		[corporationId, characterId]);
	return pilot;
}

module.exports = {pilotTies, pilotSeniority};
