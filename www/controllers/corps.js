const {queries, readRanking} = require('../../util/corporationRankings');

module.exports = {
	paths: '/corp/',
	get: getData
}


async function getData(req) {
	const app = req.app.app;
	const o = {};
	for (const key of Object.keys(queries)) {
		o[key.slice(5)] = await readRanking(app, key);
	}
	o.title = 'Corporations';
	return {
		package: o,
		view: 'corps.pug',
		ttl: 3600  // 1 hour
	};
}
