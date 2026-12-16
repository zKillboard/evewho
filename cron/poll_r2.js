module.exports = {
	exec: f,
	span: 99
}

const entity = require('../classes/entity.js');
const { HEADERS } = require('../classes/constants.js');

let sequence = 0;
let polls = 0;
let previous, oldest;

async function f(app) {
	if (sequence == 0) {
		const res = await fetch('https://r2z2.zkillboard.com/ephemeral/sequence.json', HEADERS);
		const body = await res.json();
		if (!body.sequence) return;
		sequence = body.sequence;
		// Only start the backtrack once, even if live polling resyncs.
		if (previous === undefined) {
			previous = sequence - 1;
			oldest = Math.max(1, sequence - 25000);
		}
		await app.sleep(1000);
	}

	try {
		// Yield to the scheduler before the one-hour job lock expires.
		for (let i = 0; i < 99; i++) {
			const live = await fetchReport(app, sequence);
			if (live?.sequence_id >= sequence) {
				sequence = live.sequence_id + 1;
				polls = 0;
			} else if (++polls > 20) {
				sequence = 0;
				polls = 0;
				break;
			}

			if (previous >= oldest) {
				const report = await fetchReport(app, previous);
				if (report === null) previous = 0;
				else previous--;
			}
			if (!live && previous < oldest) break;
		}
	} catch (e) {
		console.log(e);
	}
}

async function fetchReport(app, id) {
	const res = await fetch(`https://r2z2.zkillboard.com/ephemeral/${id}.json`, HEADERS);
	await app.sleep(previous >= oldest ? 500 : 1000);
	if (res.status === 404) return null;
	if (!res.ok) throw new Error('R2Z2 lookup failed (' + res.status + ')');
	const body = await res.json();
	if (body.esi) await saveKillmail(app, body.esi, body.zkb?.totalValue);
	return body;
}

async function saveKillmail(app, mail, isk) {
	const occurred = mail.killmail_time.slice(0, 10);
	const cutoff = new Date(Date.now() - 89 * 86400000).toISOString().slice(0, 10);
	const rows = [], ships = new Set();
	for (const block of [mail.victim, ...mail.attackers]) {
		await entity.add(app, 'alli', block.alliance_id);
		await entity.add(app, 'corp', block.corporation_id);
		await entity.add(app, 'char', block.character_id);

		if (occurred < cutoff) continue;
		// Player structures can participate without a pilot.
		if (!block.character_id && (block.corporation_id || 0) < entity.PLAYER_CORP_MIN_ID) continue;
		rows.push([block.character_id || 0, mail.killmail_id, occurred, Number(block === mail.victim),
			block.ship_type_id || null, mail.solar_system_id, isk ?? null, block.corporation_id || 0, block.alliance_id || 0]);
		if (block.ship_type_id) ships.add(block.ship_type_id);
	}
	if (!rows.length) return;
	await app.mysql.query(`insert ignore into ew_combat
		(character_id, killmail_id, occurred, loss, ship_id, system_id, isk, corporation_id, alliance_id)
		values ?`, [rows]);

	const names = [['systems', mail.solar_system_id]];
	for (const id of ships) names.push(['types', id]);
	await app.mysql.query(`insert ignore into ew_universe (kind, id, retry_after)
		values ${names.map(() => '(?, ?, now())').join(', ')}`, names.flat());
}

