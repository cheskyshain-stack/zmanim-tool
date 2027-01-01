// Isolated Workerd accounts, synthetic imports and local API requests only.
const assert = require('node:assert/strict');
const { createMessagesFixture } = require('./shul-messages-service.cjs');

async function verify() {
  const { civilDate, shiftDate, midnight } = await import('../worker/traffic-calendar.js');
  const { forwardedMessageRange } = await import('../worker/calendar/message-feed.js');
  for (const [now, start, end, hours] of [
    ['2027-01-01T04:59:59Z', '2026-12-22', '2026-12-31', 240],
    ['2027-01-01T05:00:00Z', '2026-12-23', '2027-01-01', 240],
    ['2026-03-09T18:00:00Z', '2026-02-28', '2026-03-09', 239],
    ['2026-11-02T18:00:00Z', '2026-10-24', '2026-11-02', 241],
  ]) {
    const range = forwardedMessageRange(Date.parse(now));
    assert.equal(range.start, start);
    assert.equal(range.end, end);
    assert.equal((Date.parse(range.until) - Date.parse(range.since)) / 3600000, hours);
  }
  const { LC_TEXT_MAILBOX, LC_TEXT_SUBJECT } = await import('../js/calendar/lc-text.js');
  const { backend, call, owner, viewer, password } = await createMessagesFixture('http://127.0.0.1:8999');
  try {
    const endpoint = (await backend.ready).origin;
    const connections = '/api/message-connections', browser = '/api/forwarded-messages', api = '/api/v1/forwarded-messages';
    const read = (key, path = api, method = 'GET') => backend.dispatchFetch(endpoint + path, {
      method, headers: key ? { Authorization: 'Bearer ' + key } : {},
    });
    async function issue(token, name) {
      const { status, body } = await call(connections, 'POST', { name }, token);
      assert.equal(status, 201);
      assert(body.key && body.key !== token);
      assert.equal(body.connection.name, name);
      return body;
    }
    async function receive(path, auth, body) {
      const result = await backend.dispatchFetch(endpoint + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body),
      });
      assert(result.ok, 'The local import should be accepted');
      return result.json();
    }

    assert.equal((await call(connections)).status, 401);
    assert.equal((await call(connections, 'POST', { name: 'Guest' })).status, 401);
    assert.equal((await call(connections, 'POST', { name: '   ' }, viewer.token)).status, 400);
    assert.equal((await call(browser)).status, 401);
    const member = await issue(viewer.token, 'Test display');
    const separate = await issue(owner.token, 'Other display');
    const listed = (await call(connections, 'GET', null, viewer.token)).body;
    assert.deepEqual(listed.connections.map(item => item.id), [member.connection.id]);
    assert.equal(listed.endpoint, member.endpoint);
    assert(!JSON.stringify(listed).includes(member.key));
    assert.deepEqual(Object.keys(listed.connections[0]).sort(), ['createdAt', 'id', 'name']);
    assert.deepEqual((await call(connections, 'GET', null, owner.token)).body.connections.map(item => item.id), [separate.connection.id]);
    const memberPath = connections + '/' + member.connection.id;
    assert.equal((await call(memberPath, 'DELETE', null, owner.token)).status, 404);
    assert.equal((await call(connections + '/' + separate.connection.id, 'DELETE', null, viewer.token)).status, 404);

    const legacy = (await call('/api/message-feeds', 'POST', { name: 'Weekly feed' }, owner.token)).body;
    for (const key of [null, legacy.key, owner.token, viewer.token]) assert.equal((await read(key)).status, 401);
    assert.equal((await read(member.key, '/api/v1/messages')).status, 401);
    for (const route of [browser, connections, '/api/session', '/api/announcements', '/api/access']) {
      assert.equal((await call(route, 'GET', null, member.key)).status, 401, route);
    }
    assert.equal((await read(viewer.token, browser)).status, 403);
    const crossOrigin = await backend.dispatchFetch(endpoint + api, {
      headers: { Origin: 'https://another.example', Authorization: 'Bearer ' + member.key },
    });
    assert.equal(crossOrigin.status, 403);
    assert([400, 401].includes((await read(null, api + '?key=' + member.key)).status));
    assert([400, 401].includes((await read(member.key, api + '?days=30')).status));
    assert.equal((await read(member.key, api, 'POST')).status, 405);
    assert.deepEqual((await (await read(member.key)).json()).messages, []);

    // Use the actual importers and the local New York midnight boundary, including DST.
    const cutoff = midnight(shiftDate(civilDate(Date.now()), -9));
    const smsKey = (await call('/api/sms-import', 'POST', { revision: 0 }, owner.token)).body.key;
    const sms = (id, text, at) => receive('/api/sms-import/receive', { 'X-Calendar-SMS-Key': smsKey },
      { id, text, receivedAt: new Date(at).toISOString() });
    const wording = 'מזל טוב\nExact text & punctuation!';
    assert((await sms('old-source', 'Outside history', cutoff - 1)).posted);
    const imported = await sms('private-source-id', wording, cutoff);
    assert(imported.posted);
    const email = await call('/api/email-import', 'POST', { revision: 0, includeExisting: true }, owner.token);
    const inboxKey = JSON.parse(email.body.script.match(/var LC_CALENDAR_CONFIG = ([\s\S]*?);\n/)[1]).key;
    const lcText = (sourceId, text, truncated = false) => receive('/api/email-import/receive', { 'X-Calendar-Inbox-Key': inboxKey }, {
      mailbox: LC_TEXT_MAILBOX, message: { sourceId, text, truncated, subject: LC_TEXT_SUBJECT,
        from: '15510001111.18483564187.synthetic@txt.voice.google.com', receivedAt: new Date().toISOString() },
    });
    assert((await lcText('aaa1111111', 'Forwarded LC Text')).posted);
    assert((await lcText('bbb2222222', 'Private review', true)).needsReview);
    const manual = { id: 'shul-sms-manual-entry', text: 'Posted manually' };
    assert.equal((await call('/api/announcements', 'POST', manual, owner.token)).status, 201);
    const unread = async () => (await call('/api/announcements/status', 'GET', null, viewer.token)).body.unread;
    const before = await unread();
    const response = await read(member.key);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    const result = await response.json();
    assert.deepEqual(result.range, { start: shiftDate(civilDate(Date.now()), -9), end: civilDate(Date.now()) });
    assert.deepEqual(result.messages.map(item => item.text), [wording, 'Forwarded LC Text']);
    for (const row of result.messages) {
      assert(row.id);
      assert(Object.keys(row).every(field => ['id', 'postedAt', 'revision', 'text', 'updatedAt'].includes(field)));
    }
    for (const secret of [member.key, viewer.token, viewer.user.email, LC_TEXT_MAILBOX, 'txt.voice.google.com', 'private-source-id', 'Private review']) {
      assert(!JSON.stringify(result).includes(secret));
    }
    for (const actor of [viewer, owner]) {
      const firstParty = await call(browser, 'GET', null, actor.token);
      assert.equal(firstParty.status, 200);
      assert.deepEqual(firstParty.body.messages, result.messages);
    }
    const plain = await read(member.key, api + '.txt');
    assert.match(plain.headers.get('Content-Type'), /^text\/plain/);
    assert.equal(await plain.text(), wording + '\n\nForwarded LC Text');
    assert.equal(await unread(), before);
    assert((await (await read(legacy.key, '/api/v1/messages')).json()).messages.some(row => row.text === manual.text));

    const post = '/api/announcements/' + imported.announcementId;
    assert.equal((await call(post, 'PUT', { revision: 1, operationId: 'test-correction', text: 'Corrected' }, owner.token)).status, 200);
    const corrected = (await (await read(member.key)).json()).messages[0];
    assert.equal(corrected.text, 'Corrected');
    assert.equal(corrected.id, result.messages[0].id);
    assert.equal((await call(post, 'DELETE', null, owner.token)).status, 200);
    assert.equal(await (await read(member.key, api + '.txt')).text(), 'Forwarded LC Text');
    assert.equal((await call(memberPath, 'DELETE', null, viewer.token)).status, 200);
    assert.equal((await read(member.key)).status, 401);

    // Reset invalidates a grant even after the same account chooses a new password.
    const resetKey = (await issue(viewer.token, 'Before reset')).key;
    const account = '/api/access/' + viewer.user.id;
    const reset = await call(account, 'POST', {}, owner.token);
    assert.equal((await read(resetKey)).status, 401);
    const reclaimed = await call('/api/invitations/claim', 'POST', { token: reset.body.token, password });
    assert.equal(reclaimed.status, 200);
    assert.equal((await read(resetKey)).status, 401);
    const last = await issue(reclaimed.body.token, 'Before removal');
    assert.equal((await call('/api/session', 'DELETE', null, reclaimed.body.token)).status, 200);
    assert.equal((await read(last.key)).status, 200, 'Normal website sign-out preserves a connected system');
    assert.equal((await call(account, 'DELETE', null, owner.token)).status, 200);
    assert.equal((await read(last.key)).status, 401);
    assert.equal((await read(separate.key)).status, 200);
    for (let i = 0; i < 4; i++) await issue(owner.token, 'Display ' + i);
    assert.equal((await call(connections, 'POST', { name: 'Over limit' }, owner.token)).status, 409);
    await call(connections + '/' + separate.connection.id, 'DELETE', null, owner.token);
    await issue(owner.token, 'Replacement');

    const another = (await call('/api/register', 'POST', { name: 'Member', email: 'another@example.test', password })).body;
    const previous = await issue(another.token, 'Old role');
    assert.equal((await call('/api/access/' + another.user.id + '/role', 'POST', { role: 'editor' }, owner.token)).status, 200);
    assert.equal((await read(previous.key)).status, 401);
    const login = await call('/api/session', 'POST', { email: another.user.email, password });
    assert.deepEqual((await call(connections, 'GET', null, login.body.token)).body.connections, []);
    console.log('PASS account isolation, forwarded texts, date range, edits, deletion, revocation and account resets');
  } finally { await backend.dispose(); }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
