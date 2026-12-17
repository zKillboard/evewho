const {pilotTies} = require('../util/membershipStays');

const DAY = 86400;
const limits = [30, 90, 365];

// Read older records only for current and recent members. A continuous stay
// may start before the 90-day cutoff. Merge adjacent and overlapping periods.
async function membershipStays(mysql, type, id) {
	const alliance = type === 'alliance';
	const key = type + '_id';
	const member = alliance ? 'corporation_id' : 'character_id';
	const entities = alliance ? 'ew_corporations' : 'ew_characters';
	const history = alliance ? 'ew_corporation_alliance_history' : 'ew_history';
	const end = alliance ? 'h.end_date' : 'coalesce(h.end_date, if(c.corporation_id = 1000001, c.recycled_at, null))';
	const rows = await mysql.query(
		`with candidates as (
			select distinct ${key}, ${member} from ${history}
			where ${key} = ? and (end_date is null or end_date > now() - interval 90 day)
		)
		select h.${member} id, c.name, c.${key} = h.${key} affiliated,
			unix_timestamp(h.start_date) started, unix_timestamp(${end}) ended,
			unix_timestamp(now()) observed, unix_timestamp(current_date) midnight
		from candidates join ${history} h using (${key}, ${member})
		left join ${entities} c on c.${member} = h.${member}
		where h.start_date <= now() and (h.end_date is null or h.end_date > h.start_date)
		order by ${alliance ? '' : pilotTies + ','} h.${member}, h.start_date, h.record_id`, [id]);
	const stays = [];
	for (const row of rows) {
		const previous = stays.at(-1);
		if (previous?.id === row.id && (previous.ended == null || previous.ended >= row.started)) {
			if (previous.ended != null) previous.ended = row.ended == null ? null : Math.max(previous.ended, row.ended);
		} else stays.push(row);
	}
	return stays;
}

function summarizeRoster(rows) {
	// Use exact timestamps within a day. Stable sorting preserves birthday/name ties.
	const current = rows.filter(row => row.days != null).sort((a, b) => b.days - a.days || (a.started ?? 0) - (b.started ?? 0));
	const n = current.length;
	const middle = Math.floor(n / 2);
	const ranges = [
		{label: 'Under 30 days', limit: 30, count: 0},
		{label: '30–89 days', limit: 90, count: 0},
		{label: '90–364 days', limit: 365, count: 0},
		{label: '1 year or more', limit: Infinity, count: 0}
	];
	for (const row of current) ranges.find(range => row.days < range.limit).count++;

	// A return after leaving is a new stay, not uninterrupted retention.
	const retention = [30, 90].map(days => {
		const cohort = rows.filter(row => row['prior' + days]);
		const retained = cohort.filter(row => row.days != null && row.days >= days).length;
		return {days, total: cohort.length, retained, percent: cohort.length ? Math.round(1000 * retained / cohort.length) / 10 : null};
	});
	return {
		current, total: n, ranges, retention,
		mean: n ? Math.round(current.reduce((sum, row) => sum + row.days, 0) / n) : null,
		median: n ? (current[middle].days + current[Math.floor((n - 1) / 2)].days) / 2 : null,
		longest: current.slice(0, 5)
	};
}

function buildSummary(stays) {
	const days = Array.from({length: 30}, () => ({joined: 0, departed: 0}));
	const members = new Map();
	// At most 365 entries, regardless of roster size. Store only days when
	// a tenure bucket or a retention cohort changes without a new update.
	const transitions = {};
	function change(day, index, amount) {
		if (day <= 0) return;
		// Three moves between tenure bands, followed by two cohort size changes.
		const delta = transitions[day] ??= [0, 0, 0, 0, 0];
		delta[index] += amount;
	}
	for (const {id, name, started, ended, observed, midnight, affiliated} of stays) {
		if (!members.has(id)) members.set(id, {id, name});
		const member = members.get(id);
		const startAge = Math.floor((observed - started) / DAY);
		const endAge = ended == null ? -Infinity : Math.floor((observed - ended) / DAY);
		const joined = days[29 + Math.floor((started - midnight) / DAY)];
		const departed = ended == null ? null : days[29 + Math.floor((ended - midnight) / DAY)];
		if (joined) joined.joined++;
		if (departed) departed.departed++;
		// A former member with no known departure cannot be placed in a retention cohort.
		if (!affiliated && ended == null) continue;
		for (let i = 0; i < 2; i++) {
			const cutoff = limits[i];
			if (startAge >= cutoff && endAge < cutoff) member['prior' + cutoff] = true;
			change(cutoff - startAge, 3 + i, 1);
			if (ended != null) change(cutoff - endAge, 3 + i, -1);
		}
		if (!affiliated || ended != null) continue;
		member.started = started;
		member.days = startAge;
		limits.forEach((limit, i) => change(limit - startAge, i, 1));
	}
	const {current, ...roster} = summarizeRoster([...members.values()]);
	return {current, summary: {roster, days, transitions}};
}

async function refresh(mysql, job) {
	const {entity_type: type, entity_id: id, revision} = job;
	const stays = await membershipStays(mysql, type, id);
	const {current, summary} = buildSummary(stays);
	if (type === 'alliance') {
		summary.roster.largest = await mysql.query(
			`select corporation_id id, name, memberCount size from ew_corporations
			 where alliance_id = ? and memberCount > 0 order by memberCount desc, corporation_id limit 5`, [id]);
	}
	// Stage bounded batches. Readers see only the revision selected by the summary.
	await mysql.query('delete from ew_profile_members where entity_type = ? and entity_id = ? and revision = ?',
		[type, id, revision]);
	for (let offset = 0; offset < current.length; offset += 500) {
		const values = current.slice(offset, offset + 500).map((member, index) => [
			type, id, revision, member.id, member.started,
			type === 'corporation' && current.length > 1
				? Math.round(100 * (current.length - 1 - offset - index) / (current.length - 1)) : null,
			type === 'corporation' ? offset + index + 1 : null
		]);
		await mysql.query(`insert into ew_profile_members (entity_type, entity_id, revision, member_id, joined, seniority, seniority_rank)
			values ${values.map(() => '(?, ?, ?, ?, from_unixtime(?), ?, ?)').join(',')}`, values.flat());
	}
	await mysql.query(`update ew_profile_stats set summary = ?, published = ?, generated_at = coalesce(from_unixtime(?), now()),
		due_at = if(revision = ?, null, now() + interval 1 day) where entity_type = ? and entity_id = ?`,
		[JSON.stringify(summary), revision, stays[0]?.observed ?? null, revision, type, id]);
	await mysql.query('delete from ew_profile_members where entity_type = ? and entity_id = ? and revision < ?',
		[type, id, revision]);
}

async function run(app) {
	const jobs = await app.mysql.query(`select entity_type, entity_id, revision from ew_profile_stats
		where due_at <= now() order by due_at limit 20`);
	for (const job of jobs) {
		if (app.bailout) break;
		try {
			// A second worker or a restart can pick up an expired claim.
			const claim = await app.mysql.query(`update ew_profile_stats set due_at = now() + interval 5 minute
				where entity_type = ? and entity_id = ? and revision = ? and due_at <= now()`,
				[job.entity_type, job.entity_id, job.revision]);
			if (claim.affectedRows) await refresh(app.mysql, job);
		} catch (error) {
			console.error('Profile refresh failed', job, error);
			await app.mysql.query(`update ew_profile_stats set due_at = now() + interval 5 minute
				where entity_type = ? and entity_id = ? and due_at is not null`, [job.entity_type, job.entity_id]);
		}
	}
}

module.exports = {exec: run, span: 1, summarizeRoster, buildSummary, membershipStays};
