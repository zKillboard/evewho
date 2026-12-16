const {PLAYER_CORP_MIN_ID, playerFilter} = require('./entity');

// Do not push back an existing deadline when several changes arrive together.
async function queueProfiles(mysql, type, ids) {
	const min = type === 'corporation' ? PLAYER_CORP_MIN_ID : 1;
	const values = [...new Set(ids.map(Number))].filter(id => id >= min).map(id => [type, id]);
	if (!values.length) return;
	await mysql.query(`insert into ew_profile_stats (entity_type, entity_id, due_at)
		values ${values.map(() => '(?, ?, now() + interval 1 minute)').join(',')}
		on duplicate key update revision = revision + 1,
		due_at = coalesce(due_at, greatest(now() + interval 1 minute,
			coalesce(generated_at + interval 1 day, now())))`, values.flat());
}

async function rosterChanged(connection, ids) {
	const players = ids.filter(id => id >= PLAYER_CORP_MIN_ID);
	if (!players.length) return;
	await connection.query(`update ew_corporations set recalc = 1 where corporation_id in (?) and ${playerFilter}`, [players]);
	await queueProfiles(connection, 'corporation', players);
}

// Compare complete intervals, including the previous record's end date.
// An unchanged ESI response should not requeue every organization in a career.
async function saveHistory(mysql, type, memberId, records) {
	const alliance = type === 'alliance';
	const table = alliance ? 'ew_corporation_alliance_history' : 'ew_history';
	const member = alliance ? 'corporation_id' : 'character_id';
	const key = type + '_id';
	const previous = await mysql.query(`select record_id, ${key} id, ${alliance ? 'is_deleted,' : ''}
		date_format(start_date, '%Y-%m-%d %H:%i:%s') started,
		date_format(end_date, '%Y-%m-%d %H:%i:%s') ended from ${table} where ${member} = ?`, [memberId]);
	const old = new Map(previous.map(row => [row.record_id, row]));
	const merged = new Map(old);
	for (const row of records) {
		merged.set(row.record_id, {
			record_id: row.record_id, id: row[key] || 0,
			started: row.start_date ? row.start_date.slice(0, 19).replace('T', ' ') : null,
			is_deleted: alliance ? Number(!!row.is_deleted) : undefined
		});
	}
	const sorted = [...merged.values()].sort((a, b) =>
		(alliance && (a.started || '').localeCompare(b.started || '')) || a.record_id - b.record_id);
	const changes = [], affected = [];
	const relevant = new Set();
	const cutoff = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
	let latest;
	for (const [i, row] of sorted.entries()) {
		if (row.started && (!latest || row.started >= latest.started)) latest = row;
		const ended = sorted[i + 1]?.started ?? null;
		const before = old.get(row.record_id);
		// A historical import for a long-dead organization cannot affect its
		// current roster, except when it connects to a more recent interval.
		if (!ended || ended > cutoff) relevant.add(row.id);
		if (before && (!before.ended || before.ended > cutoff)) relevant.add(before.id);
		if (before && before.id === row.id && before.started === row.started &&
			before.ended === ended && before.is_deleted === row.is_deleted) continue;
		changes.push([memberId, row.record_id, row.id, row.started, ended, ...(alliance ? [row.is_deleted] : [])]);
		affected.push(before?.id, row.id);
	}
	// Affiliation can change while ESI history is in flight.
	function finishCharacter(db) {
		if (alliance) return;
		return db.query(`update ew_characters set history_added = 1,
			lastEmploymentChange = if(corporation_id = ?, ?, lastEmploymentChange)
			where character_id = ?`, [latest?.id ?? null, latest?.started ?? null, memberId]);
	}
	if (!changes.length) return finishCharacter(mysql);
	await withTransaction(mysql, async connection => {
		await connection.query(`insert into ${table} (${member}, record_id, ${key}, start_date, end_date${alliance ? ', is_deleted' : ''})
			values ? on duplicate key update ${key} = values(${key}), start_date = values(start_date),
			end_date = values(end_date)${alliance ? ', is_deleted = values(is_deleted)' : ''}`, [changes]);
		await finishCharacter(connection);
		await queueProfiles(connection, type, affected.filter(id => relevant.has(id)));
	});
}

async function withTransaction(mysql, write) {
	const connection = await mysql.connection.promise().getConnection();
	try {
		await connection.beginTransaction();
		await write(connection);
		await connection.commit();
	} catch (error) {
		await connection.rollback();
		throw error;
	} finally {
		connection.release();
	}
}

module.exports = {queueProfiles, rosterChanged, saveHistory, withTransaction};
