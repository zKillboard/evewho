const {queries} = require('../util/corporationRankings');

module.exports = {
    exec: f,
    span: Number(process.env.HOME_REFRESH_SECONDS) || 7200
}

async function f(app) {
    for (const [key, query] of Object.entries(queries)) {
        await setRedisResult(app, key, query);
    }

    await setRedisResult(app, 'alli:most_corporations', "select alliance_id id, name, corp_count memberCount, diff from ew_alliances where name != '' order by corp_count desc limit 10");
    await setRedisResult(app, 'alli:top_10_alliances', "select alliance_id id, name, memberCount, diff from ew_alliances where name != '' order by memberCount desc limit 10");
    await setRedisResult(app, 'alli:shrinking_alliances', "select alliance_id id, name, memberCount, diff from ew_alliances where name != '' order by diff limit 10");
    await setRedisResult(app, 'alli:growing_alliances', "select alliance_id id, name, memberCount, diff from ew_alliances where name != '' order by diff desc limit 10");
    await setRedisResult(app, 'alli:pirate_alliances', "select alliance_id id, name, memberCount, avg_sec_status from ew_alliances where memberCount != 0 order by avg_sec_status * log(memberCount) limit 10");
    await setRedisResult(app, 'alli:carebear_alliances', "select alliance_id id, name, memberCount, avg_sec_status from ew_alliances where memberCount != 0 order by avg_sec_status * log(memberCount) desc limit 10");
    await setRedisResult(app, 'alli:dead_alliances', "select alliance_id id, name, 0 corp_count, diff from ew_alliances where (memberCount = 0 or corp_count = 0) order by diff limit 10");
    await setRedisResult(app, 'alli:newest_alliances', "select alliance_id id, name, memberCount, diff from ew_alliances where alliance_id < 99990000 and corp_count > 0 order by alliance_id desc limit 10");
}

async function setRedisResult(app, key, query) {
    try {
        let result = await app.mysql.query(query);
        await app.redis.set(key, JSON.stringify(result));
    } catch (e) { 
        console.error('[' + new Date().toISOString() + '] Error in setRedisResult:', e, query);
    }
}
