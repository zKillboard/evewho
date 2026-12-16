module.exports = {
    exec: f,
    span: 1
}
const { HEADERS } = require('../classes/constants.js');
const characters = require('../classes/characters.js');

async function f(app) {
    if (app.util.isDowntime() || app.pause420 == true) return;

    const chars = await app.mysql.query(`
        (select character_id, corporation_id from ew_characters where recent_change = 1 limit 10)
        union
        (select character_id, corporation_id from ew_characters order by lastUpdated limit 10)`);
    await Promise.all(chars.map(({character_id, corporation_id}) => {
        if (corporation_id == 1000001) {
            return app.mysql.query('update ew_characters set lastUpdated = now(), recent_change = 0 where character_id = ?', character_id);
        }
        return refreshCharacter(app, character_id);
    }));
}

async function refreshCharacter(app, id) {
    const url = 'https://esi.evetech.net/characters/' + id;
    let res;
    try {
        res = await fetch(url, HEADERS);
    } catch (error) {
        console.error(url, error);
    }
    // Rotate failed fetches as before. Successful responses advance the timestamp in the transaction.
    if (!res || (res.status != 200 && res.status != 404)) {
        await app.mysql.query('update ew_characters set lastUpdated = now() where character_id = ?', id);
    }
    if (res) await characters.parse(app, res, id, url);
}
