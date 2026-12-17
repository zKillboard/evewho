const {trend} = require('../../util/siteStats');

module.exports = {
	paths: '/stats/',
	get: getData
};

async function getData(req) {
	const {mysql} = req.app.app;
	// Only send the full JSON for the latest snapshot across the connection.
	const rows = await mysql.query(`
		select date_format(snapshot_date, '%Y-%m-%d') date,
			json_extract(summary, '$.character_count') character_count,
			json_extract(summary, '$.recruiting_corporation_count') recruiting_corporation_count,
			json_extract(summary, '$.populated_alliance_count') populated_alliance_count,
			if(snapshot_date = (select max(snapshot_date) from ew_site_stats), summary, null) latest
		from ew_site_stats
		where snapshot_date >= utc_date() - interval 89 day
		order by snapshot_date`);
	const stats = {title: 'Stats', generated_at: null, trends: {}};
	if (rows.length) {
		const {latest} = rows[rows.length - 1];
		Object.assign(stats, typeof latest === 'string' ? JSON.parse(latest) : latest);
		stats.trends.character = trend(rows, 'character_count');
		stats.trends.corporation = trend(rows.filter(row => row.recruiting_corporation_count != null), 'recruiting_corporation_count');
		stats.trends.alliance = trend(rows, 'populated_alliance_count');
	}
	return {view: 'stats.pug', package: stats, ttl: rows.length ? 3600 : 60};
}
