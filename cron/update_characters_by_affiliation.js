const {rosterChanged, withTransaction} = require('../classes/profileQueue');
const entity = require('../classes/entity');
const {HEADERS} = require('../classes/constants');

module.exports = {
    exec: app => updateAffiliations(app, 'evewho:affiliates'),
    span: 60,
    updateAffiliations
}

async function updateAffiliations(app, bucket) {
    if (app.util.isDowntime() || app.pause420) return;

    const ids = await app.redis.spop(bucket, 1000);
    if (!ids.length) return;
    const res = await fetch('https://esi.evetech.net/characters/affiliation/', {
        method: 'POST',
        headers: {'User-Agent': process.env.USER_AGENT || 'evewho.com', 'Content-Type': 'application/json'},
        signal: HEADERS.signal,
        body: JSON.stringify(ids.map(Number))
    });
    if (!res.ok) throw new Error('ESI affiliation lookup failed (' + res.status + ')');

    for (const info of await res.json()) {
        const id = info.character_id;
        const corp = info.corporation_id || 0;
        const recycled = corp === 1000001;
        const alliance = recycled ? 0 : info.alliance_id || 0;
        const faction = recycled ? 0 : info.faction_id || 0;
        const [prev] = await app.mysql.query(`select c.corporation_id, c.alliance_id, c.faction_id,
            h.start_date, h.corporation_id lastCorp from ew_characters c
            left join ew_history h on h.record_id = (
                select record_id from ew_history where character_id = c.character_id order by record_id desc limit 1
            ) where c.character_id = ?`, [id]);
        if (!prev) continue;
        if (bucket === 'evewho:affiliates') {
            await entity.add(app, 'corp', corp);
            await entity.add(app, 'alli', alliance);
        }

        const moved = prev.corporation_id !== corp;
        const allianceChanged = prev.alliance_id !== alliance;
        const changed = moved || allianceChanged || prev.faction_id !== faction;
        const update = mysql => mysql.query(`update ew_characters set lastAffUpdated = now(),
            lastEmploymentChange = coalesce(?, lastEmploymentChange),
            recycled_at = if(?, now(), recycled_at),
            corporation_id = ?, alliance_id = ?, faction_id = ?,
            recent_change = if(?, 1, recent_change), history_added = if(?, 0, history_added)
            where character_id = ? and corporation_id = ? and alliance_id = ?`,
            [prev.lastCorp === corp ? prev.start_date : null, moved && recycled, corp, alliance, faction, changed && !recycled,
                !recycled && (changed || (prev.lastCorp || 0) !== corp), id, prev.corporation_id, prev.alliance_id]);

        if (moved || allianceChanged) {
            await withTransaction(app.mysql, async connection => {
                const [result] = await update(connection);
                if (!result.affectedRows) return;
                if (allianceChanged) {
                    await connection.query('update ew_alliances set recalc = 1 where alliance_id in (?, ?) and alliance_id > 0',
                        [prev.alliance_id, alliance]);
                }
                if (moved) await rosterChanged(connection, [prev.corporation_id, corp]);
            });
        } else {
            await update(app.mysql);
        }
    }
}
