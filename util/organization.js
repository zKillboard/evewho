const {age} = require('./career');
const {activity} = require('./profile');
const {organizationCombat} = require('./combat');

// Apply the precomputed day transitions without loading a roster or any history.
function advanceSummary(summary, elapsed, calendarDays) {
	const {roster, days, transitions} = summary;
	if (elapsed > 0) {
		if (roster.total) {
			roster.mean += elapsed;
			roster.median += elapsed;
			for (const entry of roster.longest) entry.days += elapsed;
		}
		for (const [day, delta] of Object.entries(transitions)) {
			if (Number(day) > elapsed) continue;
			for (let i = 0; i < 3; i++) {
				roster.ranges[i].count -= delta[i];
				roster.ranges[i + 1].count += delta[i];
			}
			for (let i = 0; i < 2; i++) {
				const cohort = roster.retention[i];
				cohort.retained += delta[i];
				cohort.total += delta[3 + i];
				cohort.percent = cohort.total ? Math.round(1000 * cohort.retained / cohort.total) / 10 : null;
			}
		}
	}
	// Movement buckets follow calendar dates even before a full day has elapsed.
	if (calendarDays > 0) {
		days.splice(0, calendarDays);
		while (days.length < 30) days.push({joined: 0, departed: 0});
	}
	roster.net = days.reduce((sum, day) => sum + day.joined - day.departed, 0);
	return {roster, days};
}

async function organization(mysql, type, details) {
	const alliance = type === 'alliance';
	const id = details[type + '_id'];
	const [saved] = await mysql.query(
		`select summary, timestampdiff(day, generated_at, now()) elapsed,
		 datediff(current_date, generated_at) calendarDays from ew_profile_stats
		 where entity_type = ? and entity_id = ? and published is not null`, [type, id]);
	const {roster, days} = saved
		? advanceSummary(typeof saved.summary === 'string' ? JSON.parse(saved.summary) : saved.summary, saved.elapsed, saved.calendarDays)
		: {roster: {total: 0, retention: [], longest: []}};
	roster.age = age(details.founded, Math.floor(Date.now() / 1000));
	if (alliance) roster.largest ??= [];
	const movement = await activity(mysql, type, details, days);
	const combat = await organizationCombat(mysql, alliance, id);
	return {roster, activity: movement, security: movement.security, combat};
}

module.exports = {organization, advanceSummary};
