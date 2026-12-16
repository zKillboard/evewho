// Equal join times rank by age, then alphabetically. Unknown birthdays follow known dates.
const pilotTies = 'c.birthday is null, c.birthday, c.name, c.character_id';

async function pilotSeniority(mysql, corporationId, characterId) {
	const [pilot] = await mysql.query(
		`select m.seniority from ew_profile_stats s join ew_profile_members m
		 on m.entity_type = s.entity_type and m.entity_id = s.entity_id and m.revision = s.published
		 where s.entity_type = 'corporation' and s.entity_id = ? and m.member_id = ?`,
		[corporationId, characterId]);
	return pilot?.seniority ?? undefined;
}

module.exports = {pilotTies, pilotSeniority};
