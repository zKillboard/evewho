const {PLAYER_CORP_MIN_ID} = require('../classes/entity');

module.exports = {
    exec: f,
    span: 15
}

async function f(app) {
    let result;
    do {
        result = await app.mysql.query('select * from ew_corporations where recalc = 1 limit 100');
        for (let i = 0; i < result.length; i++) {
            let row = result[i];
            let activity = 0;
            let security = 0;
            if (!row.is_npc_corp && row.corporation_id >= PLAYER_CORP_MIN_ID) {
                const joins = await app.mysql.queryField('count', 'select count(*) count from ew_history where start_date >= current_date - interval 89 day and start_date <= now() and corporation_id = ?', [row.corporation_id]);
                activity = Math.min(9, Math.floor(Math.log(Math.max(1, joins))));
                security = await app.mysql.queryField('average', 'select avg(sec_status) average from ew_characters where corporation_id = ?', [row.corporation_id]);
            }

            // The local roster can be incomplete. Only ESI supplies the member count.
            await app.mysql.query(`update ew_corporations set avg_sec_status = ?, active = ?,
                diff = memberCount - mc_7, recalc = 0 where corporation_id = ?`,
                [security || 0, activity, row.corporation_id]);
            if (row.alliance_id > 0) await app.mysql.query('update ew_alliances set recalc = 1 where alliance_id = ?', [row.alliance_id]);
        }
    } while (result.length > 0);
}
