const {PLAYER_CORP_MIN_ID} = require('../../classes/entity');
const {pilotSeniority} = require('../../util/membershipStays');
const {career} = require('../../util/profile');
const {employment, statistics} = require('../../util/career');
const {combat} = require('../../util/combat');
module.exports = {
	paths: '/character/:id',
	get: getData
}


const utf8 = require('utf8');

async function getData(req, res) {
	const app = req.app.app;

	const o = {};
	let details = await app.mysql.query(`select ch.character_id, ch.name, ch.sec_status, unix_timestamp(ch.recycled_at) recycled_at,
		date_format(ch.birthday, '%Y/%m/%d') birthday, ch.faction_id, f.name faction,
		ch.corporation_id, corp.name corp_name, corp.is_npc_corp, ch.alliance_id, al.name alli_name
		from ew_characters ch
		left join ew_corporations corp on ch.corporation_id = corp.corporation_id
		left join ew_alliances al on ch.alliance_id = al.alliance_id
		left join ew_factions f on f.faction_id = ch.faction_id
		where ch.character_id = ?`, req.params.id);

	if (details.length == 0) {
		req.params.id = utf8.encode(req.params.id.replace(/\+/g, ' '));
		details = await app.mysql.query('select character_id from ew_characters where name = CONVERT(? USING latin1)', [req.params.id]);
		if (details.length == 0) details = await app.mysql.query('select character_id from ew_characters where name = CONVERT(? USING latin1)', [req.params.id + '.']);
		if (details.length > 0) return '/character/' + details[0].character_id;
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
	const id = o.details.character_id;
	const now = Math.floor(Date.now() / 1000);
	const recycled = o.details.corporation_id === 1000001;
	const openEnd = recycled ? o.details.recycled_at : now;
	const memberships = await app.mysql.query(
		`select eh.record_id, eh.corporation_id id, ec.name,
		(eh.corporation_id < ${PLAYER_CORP_MIN_ID} or coalesce(ec.is_npc_corp, 0)) npc,
		unix_timestamp(eh.start_date) start, least(coalesce(unix_timestamp(eh.end_date), ?), ?) as \`end\`,
		date_format(eh.start_date, '%Y/%m/%d %H:%i') start_date,
		date_format(eh.end_date, '%Y/%m/%d %H:%i') end_date,
		cah.alliance_id, al.name alliance_name, cah.is_deleted alliance_closed,
		unix_timestamp(greatest(eh.start_date, cah.start_date)) joined,
		least(coalesce(unix_timestamp(eh.end_date), ?), coalesce(unix_timestamp(cah.end_date), ?), ?) departed
		from ew_history eh
		left join ew_corporations ec on eh.corporation_id = ec.corporation_id
		left join ew_corporation_alliance_history cah on cah.corporation_id = eh.corporation_id
			and cah.alliance_id > 0
			and cah.start_date < coalesce(eh.end_date, now())
			and (cah.end_date is null or cah.end_date > eh.start_date)
		left join ew_alliances al on al.alliance_id = cah.alliance_id
		where eh.character_id = ?
		order by eh.record_id desc, cah.start_date desc`,
		[openEnd, now, openEnd, now, now, id]
	);
	o.history = employment(memberships, recycled);
	o.career = career(o.history);
	o.stats = statistics(o.history, o.details, now);
	const mysql = app.mysql;
	if (o.stats.currentStart && o.details.corporation_id >= PLAYER_CORP_MIN_ID && !o.details.is_npc_corp) {
		o.stats.seniority = await pilotSeniority(mysql, o.details.corporation_id, id);
	}
	o.leads = await mysql.query('select corporation_id, name from ew_corporations where ceoID = ? and memberCount > 0', [id]);
	o.security = await mysql.query(
		`select date_format(observed, '%Y/%m/%d') date, datediff(utc_date(), observed) age, status
		from ew_security_history where character_id = ? and observed >= utc_date() - interval 89 day order by observed`, [id]);
	const reports = await mysql.query(
		`select date_format(c.occurred, '%Y/%m/%d') date, c.loss, c.isk, c.ship_id, t.name ship, r.name region
		from ew_combat c
		left join ew_universe t on t.kind = 'types' and t.id = c.ship_id
		left join ew_universe s on s.kind = 'systems' and s.id = c.system_id
		left join ew_universe k on k.kind = 'constellations' and k.id = s.parent_id
		left join ew_universe r on r.kind = 'regions' and r.id = k.parent_id
		where c.character_id = ? and c.occurred >= utc_date() - interval 89 day order by c.occurred`, [id]);
	o.combat = combat(reports);
	if (recycled) {
		o.history.unshift({ id: 1000001, name: 'Doomheim (character recycled)' });
	}

	o.title = o.details.name;

	return {
		package: o,
		view: 'character.pug',
		ttl: 3600  // 1 hour
	};
}
