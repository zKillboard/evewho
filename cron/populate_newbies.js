module.exports = {
    exec: f,
    span: 15
}

const { HEADERS } = require('../classes/constants.js');
const entity = require('../classes/entity.js');

let max_char_id = undefined;

async function f(app) {
	if (process.env.NODE_ENV == 'dev') return;
	
    try {
        if (max_char_id == null) {
            max_char_id = await app.mysql.queryField('char_id', 'select max(character_id) char_id from ew_characters where character_id > 2112000000 and character_id < 2200000000');
        }
        if (max_char_id == null) return; // Wait for a recent character from the live feeds.
        let delta = Math.floor(Math.random() * 100) + 1;
        let next_id = max_char_id + delta;

		let res = await fetch('https://esi.evetech.net/characters/' + next_id, HEADERS);
        if (res.status == 200) {
			for (let i = max_char_id + 1; i <= next_id; i++) {
                await entity.add(app, 'char', i);
            }
			max_char_id = next_id;
			console.log(`Added ${delta} new characters, max char id is now ${max_char_id}`);
        }
    } catch (e) {
        console.log(e);
    }
}
