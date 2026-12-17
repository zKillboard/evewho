const day = 86400000;

function trend(rows, key) {
	if (!rows.length) return null;
	if (rows.length === 1) {
		const point = {date: rows[0].date, x: 50, y: 50, value: Number(rows[0][key])};
		return {points: [point], segments: [], change: null};
	}
	const values = rows.map(row => Number(row[key]));
	const low = Math.min(...values);
	const high = Math.max(...values);
	const start = Date.parse(rows[0].date);
	const span = Date.parse(rows[rows.length - 1].date) - start;
	if (!span) return null;
	const segments = [];
	const points = rows.map(({date}, i) => {
		const x = 100 * (Date.parse(date) - start) / span;
		const y = high === low ? 50 : 93 - 86 * (values[i] - low) / (high - low);
		if (!i || Date.parse(date) - Date.parse(rows[i - 1].date) > day) segments.push([]);
		segments[segments.length - 1].push(x.toFixed(2) + ',' + y.toFixed(2));
		return {date, x, y, value: values[i]};
	});
	return {points, segments: segments.map(s => s.join(' ')), change: values[values.length - 1] - values[0]};
}

module.exports = {trend};
