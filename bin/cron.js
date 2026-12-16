#!/usr/bin/env node
require('dotenv').config();
const migrate = require('../setup/migrate');

async function start() {
    if (process.env.MYSQL_LOAD !== 'true') throw new Error('Cron requires MYSQL_LOAD=true');
    // Use the same connection settings as Fundamen, before starting any jobs.
    await migrate(process.env.MYSQL_CONNECTION_URL || {
        host: process.env.MYSQL_HOST,
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        database: process.env.MYSQL_DB
    });
    if (process.argv[2] !== '--migrate-only') {
        await require('fundamen')('cron', {cron: process.argv[2]});
    }
}

start().catch(error => {
    console.error('Cron startup failed:', error.message);
    process.exitCode = 1;
});
