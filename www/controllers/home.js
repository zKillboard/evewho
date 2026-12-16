const {readRanking} = require('../../util/corporationRankings');

module.exports = {
	paths: '/',
	get: getData
}


async function getData(req) {
	const app = req.app.app;
	const o = {
		title: 'Home',
		big_corporations: await readRanking(app, 'corp:top_member_count1'),
		growing_corporations: await readRanking(app, 'corp:growing_corporations1'),
		shrinking_corporations: await readRanking(app, 'corp:shrinking_corporations1'),
		big_alliances: JSON.parse(await app.redis.get('alli:top_10_alliances')) || [],
		growing_alliances: JSON.parse(await app.redis.get('alli:growing_alliances')) || [],
		shrinking_alliances: JSON.parse(await app.redis.get('alli:shrinking_alliances')) || []
	};
	return {
		view: 'home.pug',
		package: o,
		ttl: 3600  // 1 hour
	};
}
