const {playerFilter} = require('../classes/entity');
module.exports = {
	exec: daily,
	span: 86400
}

async function daily(app) {
	const mysql = app.mysql;

	// Catch joins that aged out of the 90 calendar days since the last daily run.
	const previous = await mysql.queryField('cutoff', `select date_format(max(snapshot_date) - interval 89 day, '%Y-%m-%d') cutoff
		from ew_member_counts`);
	if (previous) {
		await mysql.query(`update ew_corporations join (
			select distinct corporation_id from ew_history
			where start_date >= ? and start_date < current_date - interval 89 day
		) expired using (corporation_id)
		set recalc = 1 where active > 0 and ${playerFilter}`, [previous]);
	} else {
		await mysql.query(`update ew_corporations set recalc = 1 where active > 0 and ${playerFilter}`);
	}

	// Record closing entities once, without writing daily zeros for inactive ones.
	for (const type of ['alliance', 'corporation']) {
		const filter = type === 'corporation' ? 'AND ' + playerFilter : '';
		await mysql.query(`
			INSERT INTO ew_member_counts (entity_type, entity_id, snapshot_date, member_count, avg_sec_status)
			SELECT ?, ${type}_id, CURRENT_DATE, memberCount, IF(memberCount > 0, avg_sec_status, NULL)
			FROM ew_${type}s
			WHERE memberCount IS NOT NULL AND (memberCount > 0 OR mc_2 > 0) ${filter}
			ON DUPLICATE KEY UPDATE member_count = VALUES(member_count), avg_sec_status = VALUES(avg_sec_status)`, [type]);
	}

	// Bound each delete transaction when a large batch ages out.
	for (const [table, date, today] of [
		['ew_member_counts', 'snapshot_date', 'CURRENT_DATE'],
		['ew_security_history', 'observed', 'UTC_DATE()'],
		['ew_combat', 'occurred', 'UTC_DATE()']
	]) {
		let expired;
		do {
			expired = await mysql.query(`
				DELETE FROM ${table}
				WHERE ${date} < ${today} - INTERVAL 89 DAY
				LIMIT 10000`);
		} while (expired.affectedRows === 10000);
	}

	await mysql.query("update ew_alliances set corp_count = 0 where memberCount = 0");
	//    await mysql.query("update ew_corporations set recalc = 1");
	//    await mysql.query("update ew_alliances set recalc = 1");

	await mysql.query(`
  UPDATE ew_alliances
  SET memberCount = COALESCE(memberCount, 0)
`);
	await mysql.query(`
  UPDATE ew_corporations
  SET memberCount = COALESCE(memberCount, 0)
`);
	
	await mysql.query(`
  UPDATE ew_alliances
  SET
    mc_7 = COALESCE(mc_6, mc_7),
    mc_6 = COALESCE(mc_5, mc_6),
    mc_5 = COALESCE(mc_4, mc_5),
    mc_4 = COALESCE(mc_3, mc_4),
    mc_3 = COALESCE(mc_2, mc_3),
    mc_2 = COALESCE(memberCount, mc_2)
`);

	await mysql.query(`
  UPDATE ew_corporations
  SET
    mc_7 = COALESCE(mc_6, mc_7),
    mc_6 = COALESCE(mc_5, mc_6),
    mc_5 = COALESCE(mc_4, mc_5),
    mc_4 = COALESCE(mc_3, mc_4),
    mc_3 = COALESCE(mc_2, mc_3),
    mc_2 = COALESCE(memberCount, mc_2)
`);

	await mysql.query(`
  UPDATE ew_corporations
  SET diff = -1 * (COALESCE(mc_7, memberCount) - memberCount)
`);

	await mysql.query(`
  UPDATE ew_alliances
  SET diff = -1 * (COALESCE(mc_7, memberCount) - memberCount)
`);
}
