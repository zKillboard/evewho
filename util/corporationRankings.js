const {PLAYER_CORP_MIN_ID, playerFilter} = require('../classes/entity');

// The ID check also covers older rows awaiting hourly NPC classification.
// Apply both checks before sorting so NPCs cannot consume any of the ten slots.
const queries = {};
for (const side of [1, 2]) {
    const affiliation = side === 1 ? 'alliance_id = 0' : 'alliance_id != 0';
    const named = side === 1 ? "name != '' and " : '';
    function rank(name, order, filter = '', metric = 'diff') {
        queries['corp:' + name + side] = `select corporation_id id, name, memberCount, ${metric}
            from ew_corporations where ${playerFilter} and ${affiliation}
            ${filter ? 'and ' + filter : ''} order by ${order} limit 10`;
    }
    rank('top_member_count', 'memberCount desc', named + 'active != 0');
    rank('highest_activity', 'log(memberCount) * log(active) desc, diff desc, memberCount, name', named + 'memberCount > 25');
    const security = 'memberCount != 0 and active != 0';
    rank('pirate_corporations', 'avg_sec_status * log(memberCount)', security, 'avg_sec_status');
    rank('carebear_corporations', 'avg_sec_status * log(memberCount) desc', security, 'avg_sec_status');
    const newest = 'memberCount > 25 and corporation_id < 99965262';
    rank('newest_25_members', 'corporation_id desc', newest);
    rank('newest_recruiting', 'corporation_id desc', newest + ' and diff > 5');
    rank('growing_corporations', 'diff desc');
    rank('shrinking_corporations', 'diff');
}

async function readRanking(app, key) {
    const rows = JSON.parse(await app.redis.get(key)) || [];
    const players = rows.filter(row => row.id >= PLAYER_CORP_MIN_ID && !Number(row.is_npc_corp));
    if (players.length === rows.length) return rows;

    // Replace contaminated cached top tens even before the next scheduled refresh.
    try {
        const fresh = await app.mysql.query(queries[key]);
        await app.redis.set(key, JSON.stringify(fresh));
        return fresh;
    } catch (error) {
        console.error('Could not refresh ' + key, error.message);
        return players;
    }
}

module.exports = {queries, readRanking};
