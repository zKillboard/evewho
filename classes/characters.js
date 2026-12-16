const {queueProfiles, rosterChanged, saveHistory, withTransaction} = require('./profileQueue');
const entity = require('./entity');

let parse = async function(app, res, char_id, url) {
	try {
		if (res.status == 200 || res.status == 404) {
			const body = res.status == 200 ? await res.json() : null;
			await withTransaction(app.mysql, async connection => {
				const [[previous]] = await connection.query(`
					select corporation_id, alliance_id, name, date_format(birthday, '%Y-%m-%d') birthday
					from ew_characters where character_id = ? for update`, [char_id]);
				if (!previous) return;
				if (res.status == 404) {
					const fallbackName = `Character ${char_id}`;
					await connection.query(`
						update ew_characters
						set name_phonetic = if(name = '', soundex(?), name_phonetic),
							name = if(name = '', ?, name),
							history_added = 1, lastUpdated = now(), lastNameUpdate = now(),
							recycled_at = if(corporation_id = 1000001, recycled_at, now()),
							recent_change = 0, faction_id = 0, alliance_id = 0, corporation_id = 1000001
						where character_id = ?
					`, [fallbackName, fallbackName, char_id]);
					if (previous.alliance_id) await connection.query('update ew_alliances set recalc = 1 where alliance_id = ?', [previous.alliance_id]);
					await rosterChanged(connection, [previous.corporation_id]);
					return;
				}

				const name = entity.latin1(body.name);
				const birthday = body.birthday ? body.birthday.slice(0, 10) : null;
				await connection.query(`update ew_characters set lastUpdated = now(), recent_change = 0,
					birthday = coalesce(?, birthday) where character_id = ?`, [birthday, char_id]);
				if (Number.isFinite(body.security_status)) {
					await connection.query(`insert into ew_security_history (character_id, observed, status)
						values (?, utc_date(), ?) on duplicate key update status = values(status)`, [char_id, body.security_status]);
				}
				const [result] = await connection.query('update ew_characters set name = ?, sec_status = ? where character_id = ?',
					[name, body.security_status || 0, char_id]);
				if (result.changedRows > 0) {
					await connection.query('update ew_characters set history_added = 0 where character_id = ?', [char_id]);
					await connection.query('update ew_corporations set recalc = 1 where corporation_id = ?', [body.corporation_id || 0]);
					await connection.query('update ew_alliances set recalc = 1 where alliance_id = ?', [body.alliance_id || 0]);
				}
				if (body.corporation_id > 100) await entity.add({mysql: connection}, 'corp', body.corporation_id);
				if (body.alliance_id > 10000) await entity.add({mysql: connection}, 'alli', body.alliance_id);
				if (previous.name !== name || (birthday && previous.birthday !== birthday)) {
					await queueProfiles(connection, 'corporation', [previous.corporation_id]);
				}
			});
        } else {
            app.error_count++;
            setTimeout(function() { app.error_count--; }, 1000);
			if (res.status != 502) console.log(res.status + ' ' + url);

			if (res.status == 420) {
                app.pause420 = true;
                await app.sleep(120000);
                app.pause420 = false;
            }
        }
    } catch (e) { 
		console.error(url, res.status, e);
    }
}

let corps_set = new Set();
setInterval(() => corps_set.clear(), 9600);
let parse_corps = async function (app, res, row, url) {
	let char_id = row.character_id;
	try {
        if (res.status == 200) {
			var raw = await res.text();
			var body = JSON.parse(raw);

            for (let i = 0; i < body.length; i++) {
                let row = body[i];
                if (!corps_set.has(row.corporation_id)) {
                    await entity.add(app, 'corp', row.corporation_id);
                    corps_set.add(row.corporation_id);
                }
            }
			await saveHistory(app.mysql, 'corporation', char_id, body);
			console.log('Updated history for ' + row.name);
        } else {
			if (res.status != 502) console.log(res.status + ' ' + url);
        }
    } catch (e) {
            app.error_count++;
            setTimeout(function() { app.error_count--; }, 1000);
			console.error(url, res.status, e);
			throw e;
    }
}

let failed = async function(e, char_id) {
    console.error(char_id, e);
}


module.exports.parse = parse;
module.exports.parse_corps = parse_corps;
module.exports.failed = failed;
