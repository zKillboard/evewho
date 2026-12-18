const DAY = 86400;
const formatDate = seconds => new Date(seconds * 1000).toISOString().slice(0, 10).replace(/-/g, '/');
const days = ({start, end}) => Math.floor(end / DAY) - Math.floor(start / DAY);

function age(birthday, today) {
	if (!birthday) return;
	return duration(Date.parse(birthday.replace(/\//g, '-') + 'T00:00:00Z') / 1000, today, false);
}

function duration(start, end, includeTime = true) {
	if (start == null || end == null) return;
	const from = new Date(start * 1000);
	const now = new Date(end * 1000);
	if (!Number.isFinite(+from) || from > now) return;
	let months = (now.getUTCFullYear() - from.getUTCFullYear()) * 12 + now.getUTCMonth() - from.getUTCMonth();
	// Clamp month anniversaries (including leap birthdays) to the last valid day.
	function anniversary(offset) {
		const date = new Date(from);
		date.setUTCMonth(from.getUTCMonth() + offset + 1, 0);
		date.setUTCDate(Math.min(from.getUTCDate(), date.getUTCDate()));
		return date;
	}
	if (anniversary(months) > now) months--;
	const remaining = (now - anniversary(months)) / 1000;
	const years = Math.floor(months / 12);
	const days = Math.floor(remaining / DAY);
	if (!includeTime) return years + 'y ' + months % 12 + 'm ' + days + 'd';
	const hours = Math.floor(remaining % DAY / 3600);
	const minutes = Math.floor(remaining % 3600 / 60);
	return {
		days: Math.floor((end - start) / DAY),
		detail: [years && years + 'y', months % 12 && months % 12 + 'mo', days && days + 'd',
			hours && hours + 'h', minutes && minutes + 'm'].filter(Boolean).join(' ') || 'Less than a minute'
	};
}

// Keep separate alliance intervals even when the same alliance recurs during a job.
function employment(rows, recycled = false) {
	const jobs = new Map();
	for (const {record_id, alliance_id, alliance_name, alliance_closed, joined, departed, ...job} of rows) {
		if (!jobs.has(record_id)) {
			if (recycled && !job.end_date) {
				job.end_date = job.end == null ? 'Unknown' : formatDate(job.end) + ' (est.)';
			}
			jobs.set(record_id, {...job, duration: duration(job.start, job.end),
				days: job.start == null || job.end == null ? null : days(job), alliances: [], periods: []});
		}
		const row = jobs.get(record_id);
		if (!alliance_id || joined == null || departed == null || departed <= joined) continue;
		const name = alliance_name || 'Alliance ' + alliance_id;
		const period = {id: alliance_id, name, start: joined, end: departed};
		row.periods.push(period);
		let total = row.alliances.find(a => a.id === alliance_id);
		if (!total) {
			total = {id: alliance_id, name, days: 0};
			row.alliances.push(total);
		}
		if (alliance_closed) total.closed = true;
		total.days += days(period);
	}
	return [...jobs.values()];
}

function continuous(intervals) {
	const result = [];
	for (const interval of intervals) {
		const last = result[result.length - 1];
		if (last && last.id === interval.id && interval.start <= last.end) {
			last.end = Math.max(last.end, interval.end);
		} else result.push({...interval});
	}
	return result;
}

function timeline(periods, start, end, endLabel) {
	return periods.map(p => ({
		id: p.id, name: p.name, days: days(p),
		range: formatDate(p.start) + ' – ' + (p.end === end ? endLabel : formatDate(p.end)),
		left: 100 * (p.start - start) / Math.max(1, end - start),
		width: 100 * (p.end - p.start) / Math.max(1, end - start)
	}));
}

function statistics(history, details, now) {
	const dated = history.filter(j => j.start != null && j.id !== 1000001)
		.sort((a, b) => a.start - b.start || a.end - b.end);
	const first = dated.length ? formatDate(dated[0].start) : null;
	const birthday = details.birthday || first;
	const result = {birthday, estimated: !details.birthday && !!first, age: age(birthday, now)};
	const jobs = dated.filter(j => j.end != null && j.end >= j.start);
	if (!jobs.length) return result;
	const corps = continuous(jobs);
	const alliances = continuous(jobs.flatMap(j => j.periods).sort((a, b) => a.start - b.start));
	const current = corps[corps.length - 1];
	const ally = alliances[alliances.length - 1];
	if (current.id === details.corporation_id && current.end === now) {
		result.current = days(current);
		result.currentStart = current.start;
		if (ally && ally.id === details.alliance_id && ally.end === now) result.currentAlliance = days(ally);
	}
	const lengths = corps.map(days).sort((a, b) => a - b);
	const mid = Math.floor(lengths.length / 2);
	result.mean = Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length);
	result.median = (lengths[mid] + lengths[Math.floor((lengths.length - 1) / 2)]) / 2;
	result.longest = lengths[lengths.length - 1];
	result.corpChanges = corps.length - 1;
	result.allianceChanges = Math.max(0, alliances.length - 1);
	const seen = new Set(), rejoined = new Set();
	for (const job of corps) {
		if (seen.has(job.id)) rejoined.add(job.id);
		seen.add(job.id);
	}
	result.rejoined = rejoined.size;;
	result.recent = corps.slice(1).filter(c => c.start > now - 365 * DAY).length;
	const start = jobs[0].start;
	result.first = first;
	const recycled = details.corporation_id === 1000001;
	const end = recycled ? current.end : now;
	result.last = formatDate(end) + (recycled && end === details.recycled_at ? ' (est.)' : '');
	const endLabel = recycled ? result.last : 'Present';
	result.jobs = timeline(corps, start, end, endLabel);
	result.alliances = timeline(alliances, start, end, endLabel);

	const year = t => new Date(t * 1000).getUTCFullYear();
	const years = [];
	for (let i = year(start); i <= year(end); i++) years.push({year: i, corps: 0, alliances: 0});
	for (const c of corps.slice(1)) years[year(c.start) - year(start)].corps++;
	for (const a of alliances.slice(1)) years[year(a.start) - year(start)].alliances++;
	result.years = years;
	result.peak = Math.max(1, ...years.map(y => Math.max(y.corps, y.alliances)));

	let total = 0, npc = 0, allied = 0;
	for (const job of jobs) {
		total += job.end - job.start;
		if (job.npc) npc += job.end - job.start;
		else for (const p of job.periods) allied += p.end - p.start;
	}
	if (total) {
		const percent = seconds => Math.round(1000 * seconds / total) / 10;
		result.npc = percent(npc);
		result.player = percent(total - npc);
		result.allied = percent(allied);
		result.independent = percent(total - npc - allied);
	}
	return result;
}

module.exports = {age, duration, employment, statistics};
