const {queueProfiles, saveHistory, withTransaction} = require('../classes/profileQueue');
module.exports = {
    exec: f,
    span: 1
}

const { HEADERS } = require('../classes/constants.js');
const entity = require('../classes/entity.js');

async function f(app) {
    // Locked rows remain oldest until a successful refresh, so fetch extra candidates.
    let corps = await app.mysql.query('select corporation_id, alliance_id, memberCount, name from ew_corporations order by lastUpdated limit 25');
    const checks = [];
    for (let i = 0; i < corps.length; i++ ){
        if (checks.length >= 5) break;
        if (app.bailout == true || app.pause420 == true) break;
        if (app.error_count > 0) break;
        if (app.util.isDowntime()) break;

        let row = corps[i];
        let corp_id = row.corporation_id;
		if (await app.redis.set('check:' + corp_id, corp_id, 'nx', 'ex', 300) == null) { console.log('skipping corp', corp_id); continue; }
		checks.push(checkCorporation(app, row));
    }

    const results = await Promise.allSettled(checks);
    const failed = results.find(result => result.status == 'rejected');
    if (failed) throw failed.reason;
}

async function checkCorporation(app, previous) {
    const corp_id = previous.corporation_id;
    const url = 'https://esi.evetech.net/corporations/' + corp_id;
    const res = await fetch(url, HEADERS);
    try {
        if (res.status == 200) {
            const body = await res.json();
            const name = entity.latin1(body.name);
            const count = body.member_count ?? null;
            const sizeChanged = count != null && previous.memberCount !== count;
            const alliance = body.alliance_id || 0;
            await withTransaction(app.mysql, async connection => {
                const [result] = await connection.query(`update ew_corporations set
                    date_founded = coalesce(?, date_founded), alliance_id = ?, faction_id = ?, ceoID = ?,
                    memberCount = coalesce(?, memberCount), diff = memberCount - mc_7,
                    name = ?, ticker = ?, taxRate = ? where corporation_id = ?`, [
                    body.date_founded?.slice(0, 10) || null, alliance, body.faction_id || 0, body.ceo_id || 0,
                    count, name, entity.latin1(body.ticker), body.tax_rate || 0, corp_id
                ]);
                await connection.query(`update ew_corporations set creator_id = coalesce(?, creator_id),
                    recalc = greatest(recalc, ?), lastUpdated = now() where corporation_id = ?`,
                    [body.creator_id || null, result.changedRows > 0 ? 1 : 0, corp_id]);

                if (sizeChanged || previous.alliance_id !== alliance || previous.name !== name) {
                    await queueProfiles(connection, 'alliance', [previous.alliance_id, alliance]);
                }
                if (sizeChanged) await queueProfiles(connection, 'corporation', [corp_id]);
                if (count === 0) {
                    await connection.query('update ew_characters set lastAffUpdated = "1970-01-01 00:00:01" where corporation_id = ?', [corp_id]);
                }
            });
            await entity.add(app, 'alli', body.alliance_id);
            await entity.add(app, 'char', body.creator_id);
            await entity.add(app, 'char', body.ceo_id);

            await syncAllianceHistory(app, corp_id);
        } else {
            app.error_count++;
			if (res.status != 502) console.log(res.status + ' ' + url);
            setTimeout(function() { app.error_count--; }, 1000);

			if (res.status == 404) {
				await app.mysql.query('update ew_corporations set lastUpdated = now() where corporation_id = ?', corp_id);
			}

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

async function syncAllianceHistory(app, corp_id) {
    const url = 'https://esi.evetech.net/corporations/' + corp_id + '/alliancehistory';
    const res = await fetch(url, HEADERS);

    try {
        if (res.status == 200) {
            const body = await res.json();
            await saveHistory(app.mysql, 'alliance', corp_id, body);
        } else {
            if (res.status != 502) console.log(res.status + ' ' + url);
            if (res.status == 420) {
                app.pause420 = true;
                await app.sleep(120000);
                app.pause420 = false;
            }
        }
    } catch (e) {
        app.error_count++;
        setTimeout(function() { app.error_count--; }, 1000);
        console.error(url, res.status, e);
    }
}
