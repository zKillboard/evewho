module.exports = {
	paths: '/char/',
	get: getData
}

async function getData(req) {
	const rankings = JSON.parse(await req.app.app.redis.get('char:career_rankings'));
	return {
		view: 'chars.pug',
		package: {title: 'Characters', rankings: rankings || {}},
		ttl: rankings ? 3600 : 60
	};
}
