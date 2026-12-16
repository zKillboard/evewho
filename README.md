# <img src="https://image.eveonline.com/Character/1_64.jpg" width="32" height="32" align="center"> EveWho

> Track EVE Online corporations, alliances, and character memberships in real-time

EveWho provides comprehensive visibility into EVE Online's organizational structure, allowing you to view current members of corporations and alliances. This information is not readily available within the game itself.

[![Part of zz Suite](https://img.shields.io/badge/zz-Suite-blueviolet?style=flat-square)](https://zzeve.com)

## ✨ Features

- 📊 **Real-time Membership Data** - View current members of any corporation or alliance
- 📈 **Historical Tracking** - Monitor membership changes over time with delta calculations
- 🔍 **Smart Search** - Autocomplete search for characters, corporations, and alliances
- 📱 **Responsive Design** - Works seamlessly on desktop and mobile devices
- 🌐 **Public API** - CORS-enabled API for integration with your tools

## 🔌 API

EveWho provides a simple, CORS-enabled API for accessing character and organization data.

### Endpoints

```bash
# Character information and history
GET https://evewho.com/api/character/1633218082

# Corporation member list
GET https://evewho.com/api/corplist/98330748
GET https://evewho.com/api/corplist/98330748/page/2

# Alliance member list
GET https://evewho.com/api/allilist/99006319
GET https://evewho.com/api/allilist/99006319/page/2

# Corporation member change histories
GET https://evewho.com/api/corpdeparted/98330748
GET https://evewho.com/api/corpdeparted/98330748/page/2
GET https://evewho.com/api/corpjoined/98330748
GET https://evewho.com/api/corpjoined/98330748/page/2

```

List endpoints return a `pagination` object with `page`, `limit`, `total`,
`pages`, `has_next`, and `has_previous`. Pages contain 500 rows.

### Rate Limiting

To ensure fair usage and prevent abuse:
- **Limit**: 10 requests per 30-second window
- **User-Agent Required**: CloudFlare may block requests without a user-agent header

> 💡 **Tip**: For more detailed ESI data, use [EVE Online's ESI API](https://developers.eveonline.com/api-explorer)


## 🛠️ Tech Stack

- **Backend**: Node.js with [Fundamen](https://www.npmjs.com/package/fundamen) framework
- **Database**: MySQL
- **Cache**: Redis
- **Frontend**: jQuery, Bootstrap 4, Pug templates
- **Deployment**: PM2 process manager

## 🚀 Getting Started

### Run locally with Docker

With Bash, Docker Engine, tar and curl installed, run from the repository root.

```bash
./scripts/start-docker-containers.sh
```

Open [EveWho](http://127.0.0.1:3002/). The scripts prompt for `sudo`
if Docker denies access.

The web server and Fundamen cron scheduler run in separate containers.
The scheduler discovers alliances through EVE ESI, polls zKillboard R2
and collects live corporation, character and membership data. Set
`EVEWHO_USER_AGENT` to identify your instance and include a contact address.
Only the web port is published, on loopback. No Compose or `.env` is needed.

On first start, MySQL loads only `setup/evewho.ddl`. The site starts empty.
Rankings refresh every minute locally. Rosters and history will be incomplete
while the jobs discover and update entities. Upstream downtime or rate
limits can delay collection. Check the worker logs for progress.

```bash
# Rebuild and restart after edits, optionally choosing a different port
EVEWHO_PORT=8081 ./scripts/start-docker-containers.sh

# Follow the scheduler or web logs
docker logs -f evewho-local-cron
docker logs -f evewho-local-www

# Stop and remove the containers, keeping MySQL data
./scripts/stop-docker-containers.sh
```

MySQL 8.4 persists in `evewho-live-mysql`. Redis 7 starts empty on every
container start, so cron schedules reset and cached data rebuilds.
The old `evewho-live-redis` volume is left untouched.
The previous `evewho-local-data` volume is left untouched and unused.
Cron applies pending migrations before the local web container starts.

### Manual prerequisites

```bash
node >= 12.x
mysql >= 5.7
redis >= 5.0
```

### Installation

```bash
# Clone the repository
git clone https://github.com/zKillboard/evewho.git
cd evewho

# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your database and Redis credentials

# New, empty databases only. This dump drops existing tables.
mysql -u root -p evewho < setup/evewho.ddl

# Run the scheduler in a separate process
node bin/cron.js

# Start the application
npm start
```

### Production upgrades and Coolify

Run `node bin/cron.js` for the cron service. It takes a database-specific
MySQL lock, applies pending updates and records successful files in
`ew_migrations` before starting any jobs. The web service does not migrate.
For separate deployments, back up the database, stop the old scheduler
between daily jobs, deploy cron first and wait for `EveWho migrations complete`
before deploying WWW. For a migration-only release step, run
`node bin/cron.js --migrate-only` from the **new** release with the cron
environment. It exits without starting the scheduler.

Set `MYSQL_LOAD=true` and either `MYSQL_CONNECTION_URL` or `MYSQL_HOST`,
`MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_DB`. The cron account needs schema
and index alteration permissions as well as its normal read/write access.
Include `setup/migrate.js` and the seven SQL files in the deployment.
The order is `member_counts.sql`, `character_stats.sql`,
`organization_stats.sql`, `site_stats.sql`, `profile_indexes.sql`,
`profile_snapshots.sql`, then `profile_corrections.sql`. The index migration builds five indexes on the two membership history tables.
Allow time and disk space for the index builds on large installations.
Do not run the installation dump on production.

If a migration fails, cron exits with an error. MySQL can commit individual
schema changes before the failure. Correct the cause and restart cron.
The runner checks for existing changes before retrying an unfinished file.
For future updates, append a new SQL file to the list in `setup/migrate.js`
with a check for each statement, separated in SQL by `-- next step`.
Keep completed migration files unchanged.

To test migrations, set `EVEWHO_TEST_MYSQL_URL` to a disposable MySQL server
and run `node --test test/migrations.test.js`. The test creates and drops
a uniquely named database. It skips when the variable is unset.

### Site statistics

Every eight hours the Stats job updates the current UTC day's summary in
`ew_site_stats`. MySQL retains up to 90 calendar days, including the latest
summary and rankings. The Stats page reads these records directly. Gaps in
collection appear as gaps in the trend lines.
The Stats leaderboards compare current membership with the snapshot from
exactly seven days earlier. An em dash means that snapshot was unavailable.

### 90-day membership charts

The migration dates the existing weekly counts relative to the migration day.
The daily job records new counts and expires snapshots older than 89 days.
Profiles use the current count for today. Directory rankings still use the original delta.

Corporation counts come from ESI. Local roster updates recalculate security
and activity without changing the reported membership or its weekly baseline.
Existing counts converge as corporations refresh. Previous snapshots stay intact.

### Organization profile snapshots

The migration queues active organizations and recent closures once, prioritizing larger rosters. After that,
membership history, affiliation, ranking and size changes queue affected
organizations in `ew_profile_stats`. No daily scan is needed for this queue.
The worker takes up to 20 due organizations per second. It combines changes
for a minute and waits at least a day between successful builds for the same
organization. Failed builds retry after five minutes.

Cron merges continuous stays, computes retention and movement, and ranks pilots
once per corporation. It writes dated membership starts and seniority in batches
of 500 to `ew_profile_members`. Only the published revision is visible. The
previous summary remains available during refresh. The web server applies
precomputed day transitions to age the summary without scanning history.
Tenure and retention advance in whole days at the snapshot time.
A member crossing a cutoff between updates counts at the next daily transition.
Current lists still use live affiliations. Join dates and seniority may be
missing until the first refresh. Membership counts and average security keep
their separate daily 90-day history.

### R2Z2 polling

The poller discovers characters, corporations and alliances. It keeps its
sequence in memory and starts requests at least one second apart.

### Character profiles

Character refreshes store the ESI birthday and up to one security observation per
UTC day. Until the birthday is known the profile labels the earliest employment
date as an estimate. The daily job retains 90 days of observations and killmail
participation. The R2Z2 poller does not populate combat charts.
The universe job resolves ship and region names in the background.

Corporation seniority uses the start of each pilot's uninterrupted stay.
For identical start times, older pilots rank first. Pilots with the same
birthday rank alphabetically. Unknown birthdays follow known birthdays.
Only current pilots with known join dates enter the comparison.

Career statistics use recorded employment and alliance intervals. Current
stays count toward the mean and median. A change counts a new stay after the
first, including returns after a gap. Switching corporations within the same
alliance without a break continues that alliance stay. Time with no recorded
alliance in a player corporation counts as independent. The comparison excludes
the pilot and peers with unknown join dates. For recycled pilots, the first
observed move to Doomheim bounds an open stay. That end date is an estimate.
Without an observation, the end is unknown and the stay is excluded from tenure.

### Corporation and alliance profiles

Founding dates populate on ESI refresh. Daily member snapshots also store
average security. Tenure and retention use pilots for corporations and member
corporations for alliances. Retention is the share of the roster 30 or 90 days
ago that stayed continuously through today, based on dated membership records.

Combat attribution uses the corporation and alliance recorded on each killmail.
Reports collected before this migration lack that information and are excluded
from organization totals. Each killmail counts once per side per organization.
Ship rankings count participating pilots, and structure losses can count even
without a named pilot.

## 📖 FAQ

### What does Delta mean?

Delta represents the change in membership over the past 7 days. For example:
- Corp had 13 pilots 7 days ago
- Corp has 18 pilots today
- **Delta = +5** (5 new members)

### How do you get all this data? Is it scraped?

No scraping involved! All data collection complies with CCP's Terms of Service through:
- Official EVE Online ESI API
- Public character affiliation endpoints
- Historical tracking of membership changes

Learn more in the [official forum announcement](https://forums.eveonline.com/default.aspx?g=posts&t=25940).

### How is corporation activity calculated?

Activity is measured by recruitment activity in the last 90 days. While not perfect (doesn't account for kills/losses), it's a reliable indicator since most active corporations recruit regularly.

### How are Pirate and Carebear rankings determined?

Rankings use a weighted algorithm based on average security status:

```javascript
corp_security_level = avg(sec_status) * log(memberCount)
```

This balances individual pilot security status with corporation size.

### Can I remove my pilot/corporation from the site?

All data is owned by CCP Games and obtained through their official APIs. To request name changes or removal:
1. Contact [CCP Games](https://www.ccpgames.com/contact-us/)
2. Once changed in-game, it will automatically update via ESI
3. EveWho will reflect the changes within 24 hours

### Why am I getting blocked when using automated tools?

To prevent abuse and maintain performance:
- **Rate Limit**: 10 requests per 30 seconds
- **Solution**: Use the public API endpoints instead of scraping
- **Best Practice**: Implement proper rate limiting in your tools

## 📝 License

This project is part of the [zz Suite](https://zzeve.com) of EVE Online tools.

---

**EVE Online** and all associated logos and designs are the intellectual property of CCP hf.  
EveWho is not affiliated with or endorsed by CCP Games.
