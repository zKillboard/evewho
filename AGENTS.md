# EveWho

## Scope
- KISS. YAGNI. Make the smallest change that fully solves the request.
- Leave unrelated issues and existing work alone. Mention them only if they affect the task.
- Read-only Git commands are fine. Use other Git commands only when explicitly instructed.
- Don't add npm or system dependencies unless explicitly requested.

## Code and UI
- Follow the surrounding file's spacing, naming, and control flow. Avoid unrelated formatting and broad refactors.
- Reuse existing code. Keep one-off logic inline and avoid constants used only once.
- Keep cron-specific logic in its job. Only add a new module under `classes/` for cron data shared by multiple jobs.
- Don't add feature versions or backward compatibility layers.
- Prefer Bootstrap 4 classes in Pug templates. Keep custom CSS minimal.

## Cron and databases
- Design for eventual consistency. Temporary differences between live data and snapshots are expected. Let routine refreshes reconcile them over several days.
- Keep jobs idempotent where practical. Call out increases in cron work, database load, or external API calls.
- Avoid new network calls in hot paths unless requested.
- Keep MySQL and Redis operations read-only unless explicitly instructed to make changes.
- Record schema and index changes in `setup/evewho.ddl` and add a migration through `setup/migrate.js`. Leave completed migrations unchanged.
- Starting `bin/cron.js` applies pending migrations. Don't start it just to check a change.

## Verification
- For changing data, test data integrity, retries, and convergence across refreshes. Avoid requiring exact agreement between sources refreshed at different times.
- Run focused checks when practical. Use `node --check path/to/file.js` or `node --test test/profile.test.js` with the relevant test file.
- Use a disposable MySQL server for tests that create and drop databases.
- Skip broad or slow suites unless requested or clearly necessary.
- Use the existing local site for browser checks. Don't start an extra web server.
