const test = require('node:test');
const assert = require('node:assert/strict');

test('a fresh database waits for a recent character before probing new IDs', async t => {
    const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, {status: 404}));
    const app = {mysql: {queryField: async () => null}};
    const job = require('../cron/populate_newbies');
    await job.exec(app);
    assert.equal(request.mock.callCount(), 0);
});
