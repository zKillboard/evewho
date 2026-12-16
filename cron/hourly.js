const {latin1, PLAYER_CORP_MIN_ID} = require('../classes/entity');
const {HEADERS} = require('../classes/constants');
module.exports = {
    exec: f,
    span: 3600
}

async function f(app) {
    let mysql = app.mysql;
    let redis = app.redis;
    await mysql.query('update ew_corporations set is_npc_corp = 1 where corporation_id < ? and is_npc_corp = 0', [PLAYER_CORP_MIN_ID]);

    await mysql.query("update ew_characters set name_phonetic = soundex(name) where name_phonetic is null");
    await mysql.query("update ew_corporations set name_phonetic = soundex(name) where name_phonetic is null");
    await mysql.query("update ew_alliances set name_phonetic = soundex(name) where name_phonetic is null");

    await mysql.query('delete from ew_characters where character_id = 0');
    await mysql.query('delete from ew_corporations where corporation_id = 0');
    await mysql.query('delete from ew_alliances where alliance_id = 0');

    let charsCount = await mysql.query("select count(*) count from ew_characters");
    let corpsCount = await mysql.query("select count(*) count from ew_corporations");
    let allisCount = await mysql.query("select count(*) count from ew_alliances");

    await redis.set('evewho:chars_count', charsCount[0].count);
    await redis.set('evewho:corps_count', corpsCount[0].count);
    await redis.set('evewho:allis_count', allisCount[0].count);

    if (!app.pause420 && !app.util.isDowntime()) {
        const res = await fetch('https://esi.evetech.net/universe/factions/', HEADERS);
        if (res.ok) {
            const factions = await res.json();
            const names = factions.map(f => [f.faction_id, latin1(f.name)]);
            if (names.length) await mysql.query('insert into ew_factions (faction_id, name) values ? on duplicate key update name = values(name)', [names]);
        }
    }
}
