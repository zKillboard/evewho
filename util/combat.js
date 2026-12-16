function combat(rows) {
	const ships = new Map(), regions = new Map(), dates = new Map();
	const result = {kills: 0, losses: 0, destroyed: null, lost: null, peak: 1};
	const count = (map, name, amount = 1) => map.set(name, (map.get(name) || 0) + amount);
	function top(map) {
		return [...map].sort((a, b) => b[1] - a[1]).slice(0, 5);
	}
	for (const row of rows) {
		const side = row.loss ? 'losses' : 'kills';
		const value = row.loss ? 'lost' : 'destroyed';
		const amount = Number(row.reports || 1);
		result[side] += amount;
		if (row.isk != null) result[value] = (result[value] || 0) + Number(row.isk);
		if (row.ship_id) count(ships, row.ship || 'Type ' + row.ship_id);
		if (row.region) count(regions, row.region, amount);
		const day = dates.get(row.date) || {date: row.date, kills: 0, losses: 0};
		day[side] += amount;
		result.peak = Math.max(result.peak, day[side]);
		dates.set(row.date, day);
	}
	result.ships = top(ships);
	result.regions = top(regions);
	// One grid position per UTC date, from 89 days ago through today.
	const today = Date.now();
	result.days = [];
	for (let age = 89; age >= 0; age--) {
		const date = new Date(today - age * 86400000).toISOString().slice(0, 10).replace(/-/g, '/');
		if (age === 89) result.start = date;
		if (age === 0) result.end = date;
		const day = dates.get(date);
		if (day) result.days.push({...day, column: 90 - age});
	}
	if (!result.kills) result.destroyed = 0;
	if (!result.losses) result.lost = 0;
	return result;
}


// Aggregate before joining universe names. A fleet can contribute many pilots
// to a single kill, but its value counts only once per organization and side.
async function organizationCombat(mysql, alliance, id) {
	const key = alliance ? 'alliance_id' : 'corporation_id';
	const filter = `${key} = ? and occurred between utc_date() - interval 89 day and utc_date()`;
	const reports = await mysql.query(
		`select date_format(m.occurred, '%Y/%m/%d') date, m.loss, count(*) reports,
			sum(m.isk) isk, r.name region
		 from (
			select killmail_id, loss, occurred, max(system_id) system_id, max(isk) isk
			from ew_combat where ${filter} group by occurred, killmail_id, loss
		 ) m
		 left join ew_universe s on s.kind = 'systems' and s.id = m.system_id
		 left join ew_universe k on k.kind = 'constellations' and k.id = s.parent_id
		 left join ew_universe r on r.kind = 'regions' and r.id = k.parent_id
		 group by m.occurred, m.loss, r.name`, [id]);
	const result = combat(reports);
	if (!reports.length) return result;
	const ships = await mysql.query(
		`select t.name, ships.ship_id, ships.appearances from (
			select ship_id, count(*) appearances from ew_combat where ${filter}
			and character_id > 0 and ship_id is not null group by ship_id
			order by appearances desc, ship_id limit 5
		 ) ships left join ew_universe t on t.kind = 'types' and t.id = ships.ship_id
		 order by ships.appearances desc, ships.ship_id`, [id]);
	result.ships = ships.map(row => [row.name || 'Type ' + row.ship_id, row.appearances]);
	const [participants] = await mysql.query(
		`select count(distinct character_id) pilots from ew_combat where ${filter} and character_id > 0`, [id]);
	result.pilots = participants.pilots;
	return result;
}

module.exports = {combat, organizationCombat};
