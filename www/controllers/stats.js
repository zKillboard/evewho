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
			json_extract(summary, '$.corporation_count') corporation_count,
			json_extract(summary, '$.alliance_count') alliance_count,
			if(snapshot_date = (select max(snapshot_date) from ew_site_stats), summary, null) latest
		from ew_site_stats
		where snapshot_date >= utc_date() - interval 89 day
		order by snapshot_date`);
	const stats = {title: 'Stats', generated_at: null, trends: {}};
	if (rows.length) {
		const {latest} = rows[rows.length - 1];
		Object.assign(stats, typeof latest === 'string' ? JSON.parse(latest) : latest);
		for (const type of ['character', 'corporation', 'alliance']) {
			stats.trends[type] = trend(rows, type + '_count');
		}
	}
	return {view: 'stats.pug', package: stats, ttl: rows.length ? 3600 : 60};
}
