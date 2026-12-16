const {latin1} = require('../classes/entity');
const {queueProfiles, withTransaction} = require('../classes/profileQueue');
module.exports = {
	exec: f,
	span: 1
}

const { HEADERS } = require('../classes/constants.js');

const sql = `
(SELECT character_id, corporation_id, name FROM ew_characters
  WHERE lastEmploymentChange >= DATE_SUB(NOW(), INTERVAL 5 YEAR) 
    AND lastNameUpdate < DATE_SUB(NOW(), INTERVAL 1 DAY) 
  LIMIT 1000)
UNION ALL
(SELECT character_id, corporation_id, name FROM ew_characters
  WHERE lastEmploymentChange < DATE_SUB(NOW(), INTERVAL 5 YEAR) 
    AND lastNameUpdate < DATE_SUB(NOW(), INTERVAL 3 MONTH) 
  LIMIT 1000)
LIMIT 1000;
`;


async function f(app) {
	if (app.namesRetryAt > Date.now()) return;
	const rows = await app.mysql.query(sql);
	if (!rows.length) return;
	const previous = new Map(rows.map(row => [row.character_id, row]));
	await update_names(app, [...previous.keys()], previous);
}

async function update_names(app, characterIDs, previous) {
	let res, names;
	try {
		res = await fetch('https://esi.evetech.net/universe/names', {
			method: 'POST',
			headers: {
				...HEADERS.headers,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(characterIDs)
		});
		names = await res.json();
	} catch {
		// Network errors and unreadable responses use the same batch backoff below.
	}
	if (res?.status === 404 && /\b(IDs? (?:are valid|not found)|invalid IDs?)\b/i.test(names?.error)) {
		if (characterIDs.length === 1) {
			// A confirmed missing ID can wait for its normal lookup interval.
			await app.mysql.query('UPDATE ew_characters SET lastNameUpdate = NOW() WHERE character_id = ?', [characterIDs[0]]);
			return;
		}
		await app.sleep(1000);
		const middle = Math.ceil(characterIDs.length / 2);
		await update_names(app, characterIDs.slice(0, middle), previous);
		if (app.namesRetryAt > Date.now()) return;
		return update_names(app, characterIDs.slice(middle), previous);
	}
	if (!res?.ok || !Array.isArray(names)) {
		app.namesRetryAt = Date.now() + 5 * 60 * 1000;
		return;
	}

	// A database error must leave the name due for retry, without splitting the ESI batch.
	await Promise.all(names.map(async entry => {
		const old = previous.get(entry.id);
		if (entry.category !== 'character' || !old) return;
		const name = latin1(entry.name);
		if (old.name === name) {
			await app.mysql.query('update ew_characters set name_phonetic = soundex(name), lastNameUpdate = now() where character_id = ?', [entry.id]);
			return;
		}
		await withTransaction(app.mysql, async connection => {
			// Leave concurrent affiliation or name changes for a fresh lookup.
			const [result] = await connection.query(`update ew_characters
				set name = ?, name_phonetic = soundex(?), lastNameUpdate = now()
				where character_id = ? and corporation_id = ? and name = ?`,
				[name, name, entry.id, old.corporation_id, old.name]);
			if (result.affectedRows) await queueProfiles(connection, 'corporation', [old.corporation_id]);
		});
	}));
}
