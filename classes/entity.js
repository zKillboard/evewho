const PLAYER_CORP_MIN_ID = 1999999;
const playerFilter = `is_npc_corp = 0 and corporation_id >= ${PLAYER_CORP_MIN_ID}`;
module.exports = {add, latin1, PLAYER_CORP_MIN_ID, playerFilter};

function latin1(value) {
    return value?.replace(/[^\x00-\xff]/gu, '_');
}

async function add(app, type, id) {
    if (id === undefined || id === null || id < 10000) return;

    let query;
    switch (type) {
        case 'char':
            query = 'insert ignore into ew_characters (character_id) values (?)';
            break;
        case 'corp':
            return app.mysql.query('insert ignore into ew_corporations (corporation_id, is_npc_corp) values (?, ?)',
                [id, Number(id < PLAYER_CORP_MIN_ID)]);
        case 'alli':
            query = 'insert ignore into ew_alliances (alliance_id) values (?)';
            break;
        default:
            throw 'Unknown type: ' + type;
    }

    let ret = await app.mysql.query(query, [id]);
    // if (ret.affectedRows > 0) console.log('Added type ' + type + ': ' + id);
    return ret;
}
