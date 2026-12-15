// Only isolated Workerd accounts and timestamps. No production activity writes.
const assert = require('node:assert/strict');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const { recordAccountPresence } = await import('../worker/calendar/account-presence.js');
  const data = new Map(), store = { get: async key => data.get(key), put: async (key, value) => data.set(key, value) };
  const storage = { transaction: callback => callback(store) }, now = Date.now();
  await recordAccountPresence(storage, 'synthetic-account', now);
  assert.equal(data.get('account-presence:synthetic-account').at, new Date(now).toISOString());
  await recordAccountPresence(storage, 'synthetic-account', now + 59999);
  assert.equal(data.get('account-presence:synthetic-account').at, new Date(now).toISOString());
  await recordAccountPresence(storage, 'synthetic-account', now + 60000);
  assert.equal(data.get('account-presence:synthetic-account').at, new Date(now + 60000).toISOString());
  const fixture = await createMessagesFixture('http://127.0.0.1:8999');
  const { backend, call, owner, viewer } = fixture;
  try {
    const report = async () => (await call('/api/access/activity', 'GET', null, owner.token)).body.users;
    const account = async () => (await report()).find(user => user.id === viewer.user.id);
    assert((await account()).lastActiveAt, 'A successful sign-in is a recorded visit');
    assert.equal((await call('/api/presence', 'POST', {})).status, 401);
    assert.equal((await call('/api/access/activity')).status, 401);
    assert.equal((await call('/api/access/activity', 'GET', null, viewer.token)).status, 403);
    const invitation = await call('/api/access', 'POST', { name: 'Pending account', email: 'pending@example.test' }, owner.token);
    const pending = (await report()).find(user => user.email === 'pending@example.test');
    assert.equal(pending.lastActiveAt, null, 'No historical visit is invented for an invitation');
    const before = await account(), counts = (await call('/api/activity', 'GET', null, owner.token)).body.counts;
    await call('/api/session', 'GET', null, viewer.token);
    assert.equal((await account()).lastActiveAt, before.lastActiveAt, 'Passive session checks do not count as visits');
    assert.equal((await call('/api/presence', 'POST', {}, viewer.token)).status, 200);
    const after = await account();
    assert.equal(after.lastActiveAt, before.lastActiveAt, 'A recent sign-in already records this minute');
    assert.equal(after.signInCount, before.signInCount, 'Activity never increments sign-in totals');
    assert.deepEqual((await call('/api/activity', 'GET', null, owner.token)).body.counts, counts, 'Presence does not change site statistics');
    for (let index = 0; index < 3; index++) await call('/api/presence', 'POST', {}, viewer.token);
    assert.equal((await account()).lastActiveAt, after.lastActiveAt, 'Concurrent tabs coalesce writes for one minute');
    assert.equal((await call('/api/presence', 'POST', { userId: owner.user.id, at: '2099-01-01T00:00:00Z' }, viewer.token)).status, 400);
    for (const route of ['/api/session', '/api/announcements/status', '/api/info']) {
      assert(!JSON.stringify((await call(route, 'GET', null, viewer.token)).body).includes('lastActiveAt'), 'Other members cannot receive activity times');
    }
    const editor = (await call('/api/invitations/claim', 'POST', { token: invitation.body.token, password: fixture.password })).body;
    assert.equal((await call('/api/access/activity', 'GET', null, editor.token)).status, 403);
    await call('/api/session', 'DELETE', null, viewer.token);
    assert.equal((await call('/api/presence', 'POST', {}, viewer.token)).status, 401, 'A signed-out session cannot report activity');
    assert.equal((await account()).lastActiveAt, after.lastActiveAt);
    console.log('PASS owner-only last active, server timestamps and account identity, missing history, passive requests, write coalescing, unchanged sign-in/site totals and revoked sessions.');
  } finally { await backend.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
