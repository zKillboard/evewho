const {PLAYER_CORP_MIN_ID} = require('../../classes/entity');
const {organization} = require('../../util/organization');
module.exports = {
	paths: '/corporation/:id',
	get: getData
}


const utf8 = require('utf8');

async function getData(req, res) {
	const app = req.app.app;

	const o = {};
	let details = await app.mysql.query(`select corp.*, date_format(corp.date_founded, '%Y/%m/%d') founded, al.name alli_name, f.name faction
		from ew_corporations corp left join ew_alliances al on corp.alliance_id = al.alliance_id
		left join ew_factions f on f.faction_id = corp.faction_id where corp.corporation_id = ?`, req.params.id);

	if (details.length == 0) {
		req.params.id = utf8.encode(req.params.id.replace(/\+/g, ' '));
		details = await app.mysql.query('select corporation_id from ew_corporations where name = CONVERT(? USING latin1)', [req.params.id]);
		if (details.length == 0) details = await app.mysql.query('select corporation_id from ew_corporations where name = CONVERT(? USING latin1)', [req.params.id + '.']);
		if (details.length > 0) return '/corporation/' + details[0].corporation_id;
	}

	if (details.length == 0) {
		return {
			status_code: 404,
			view: '404.pug',
			package: { title: 'Not Found', requested_path: req.originalUrl },
			ttl: 60
		};
	}

	o.details = details[0];
	if (!Number(o.details.is_npc_corp) && o.details.corporation_id >= PLAYER_CORP_MIN_ID) {
		Object.assign(o, await organization(app.mysql, 'corporation', o.details));
	}

	o.alliance_history = await app.mysql.query(
		`select h.record_id, h.alliance_id, h.is_deleted,
		date_format(h.start_date, "%Y/%m/%d %H:%i") start_date,
		date_format(h.end_date, "%Y/%m/%d %H:%i") end_date,
		datediff(coalesce(h.end_date, current_date), h.start_date) days, a.name alliance_name
		from ew_corporation_alliance_history h
		left join ew_alliances a on a.alliance_id = h.alliance_id
		where h.corporation_id = ? and h.alliance_id != 0
		order by h.record_id desc`,
		[req.params.id]
	);

	if (o.details.memberCount > 0 && o.details.ceoID > 1) {
		const ceo = await app.mysql.query('select character_id, name from ew_characters where character_id = ?', o.details.ceoID);
		if (ceo.length) o.details.ceo_name = ceo[0].name;
	}

	o.title = o.details.name;

	return {
		package: o,
		view: 'corporation.pug',
		ttl: 3600  // 1 hour
	};
}
