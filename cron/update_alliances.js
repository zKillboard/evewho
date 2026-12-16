const {queueProfiles, withTransaction} = require('../classes/profileQueue');
module.exports = {
    exec: f,
    span: 15
}

const { HEADERS } = require('../classes/constants.js');
const entity = require('../classes/entity.js');

async function f(app) {
    let allis = await app.mysql.query('select alliance_id from ew_alliances where alliance_id > 100 and lastUpdated < date_sub(now(), interval 1 day) order by lastUpdated limit 1');
    for (let i = 0; i < allis.length; i++ ){
        if (app.bailout == true || app.error_count > 0) break;
        if (app.util.isDowntime()) return;
        if (app.pause420 == true) return;

        let row = allis[i];
        let alli_id = row.alliance_id;

        await app.mysql.query('update ew_alliances set lastUpdated = now() where alliance_id = ?', alli_id);
		let url = 'https://esi.evetech.net/alliances/' + alli_id;
		const res = await fetch(url, HEADERS);
		await parse(app, res, alli_id, url);

		let corpurl = 'https://esi.evetech.net/alliances/' + alli_id + '/corporations'
		const res2 = await fetch(corpurl, HEADERS);
		await parse_corps(app, res2, alli_id, corpurl);
    }
}

async function parse(app, res, alli_id, url) {
  try {
	  if (res.status == 200) {
        var body = await res.json();

        let r = await app.mysql.query('update ew_alliances set date_founded = coalesce(?, date_founded), faction_id = ?, name = ?, ticker = ?, executor_corp = ? where alliance_id = ?', [body.date_founded ? body.date_founded.slice(0, 10) : null, body.faction_id || 0, entity.latin1(body.name), entity.latin1(body.ticker), body.executor_corporation_id || 0, alli_id]);
        if (r.changedRows > 0) {
            await app.mysql.query('update ew_alliances set recalc = 1, lastUpdated = now() where alliance_id = ?', [alli_id]);
        } else {
            await app.mysql.query('update ew_alliances set lastUpdated = now() where alliance_id = ?', [alli_id]);
        }
        await entity.add(app, 'corp', body.executor_corporation_id);
        await entity.add(app, 'char', body.creator_id);
    } else {
        app.error_count++;
		  if (res.status != 502) console.log(res.status + ' ' + url);
        setTimeout(function() { app.error_count--; }, 1000);

		  if (res.status == 420) {
            app.pause420 = true;
            await app.sleep(120000);
            app.pause420 = false;
        }
    }
  } catch (e) { 
    console.log(url + ' ' + e);
  }
}

async function parse_corps(app, res, alli_id, url) {
    try {
        if (res.status == 200) {
            var body = await res.json();
            const existing = await app.mysql.query(`select corporation_id, alliance_id from ew_corporations
                where alliance_id = ? or corporation_id in (?)`, [alli_id, body.length ? body : [-1]]);
            const incoming = new Set(body);
            const previous = new Map(existing.map(row => [row.corporation_id, row.alliance_id]));
            const joined = body.filter(id => previous.get(id) !== alli_id);
            const departed = existing.filter(row => !incoming.has(row.corporation_id)).map(row => row.corporation_id);
            if (joined.length || departed.length) {
                await withTransaction(app.mysql, async connection => {
                    if (joined.length) {
                        await connection.query(`insert ignore into ew_corporations (corporation_id, alliance_id, is_npc_corp)
                            values ? on duplicate key update alliance_id = values(alliance_id)`,
                            [joined.map(id => [id, alli_id, Number(id < entity.PLAYER_CORP_MIN_ID)])]);
                    }
                    if (departed.length) {
                        await connection.query('update ew_corporations set alliance_id = 0 where alliance_id = ? and corporation_id in (?)',
                            [alli_id, departed]);
                    }
                    await queueProfiles(connection, 'alliance', [alli_id, ...joined.map(id => previous.get(id))]);
                });
            }
            if (body.length) {
                await app.mysql.query('update ew_characters set lastAffUpdated = "1970-01-01 00:00:01" where alliance_id != ? and corporation_id in (?)', [alli_id, body]);
            }
            await app.mysql.query('update ew_characters set lastAffUpdated = "1970-01-01 00:00:01" where alliance_id = ? and corporation_id not in (?)',
                [alli_id, body.length ? body : [-1]]);
        } else {
			console.log(res.status + ' ' + url);
        }
    } catch (e) {
        console.log(url + ' ' + e);
    }
}
