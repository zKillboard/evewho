const number = value => Number(value).toLocaleString('en-US');

function membership(details, snapshots) {
	const counts = Array(90).fill(null);
	for (const {age, member_count} of snapshots) {
		if (age >= 0 && age < counts.length) counts[age] = Number(member_count);
	}
	if (details.memberCount != null) counts[0] = Number(details.memberCount);
	const first = counts.reverse().findIndex(count => count != null);
	return first < 0 ? [] : counts.slice(first);
}

async function activity(mysql, type, details, days) {
	const key = type + '_id';
	const snapshots = await mysql.query(
		`select datediff(current_date, snapshot_date) age, member_count, avg_sec_status status,
		    date_format(snapshot_date, '%Y/%m/%d') date
		 from ew_member_counts where entity_type = ? and entity_id = ?
		 and snapshot_date between current_date - interval 89 day and current_date`,
		[type, details[key]]);
	const security = snapshots.filter(row => row.status != null).sort((a, b) => b.age - a.age);
	return {days, members: membership(details, snapshots), security};
}

function addMembership(totals, {id, name, days, closed}) {
	const entry = totals.get(id) || {id, name, days: null};
	if (closed) entry.closed = true;
	if (days != null) entry.days = (entry.days ?? 0) + Number(days);
	totals.set(id, entry);
}

function longest(totals) {
	return [...totals.values()].filter(row => row.days != null).sort((a, b) => b.days - a.days).slice(0, 5);
}

function career(history) {
	const corps = new Map();
	const alliances = new Map();
	let first;
	for (const row of history) {
		if (row.start_date && (!first || row.start_date < first)) first = row.start_date;
		addMembership(corps, row);
		for (const alliance of row.alliances) addMembership(alliances, alliance);
	}
	return {
		first: first && first.slice(0, 10),
		corporations: number(corps.size),
		alliances: number(alliances.size),
		longest: longest(corps),
		longestAlliances: longest(alliances)
	};
}

module.exports = {activity, career, membership};
