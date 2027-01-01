// Isolated Workerd accounts, synthetic imports and local API requests only.
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { createMessagesFixture } = require('./shul-messages-service.cjs');

// Reproduce the previous release's untyped records for freshly registered accounts.
// Load them into the isolated fixture, then restore the real worker for every request.
async function seedExistingKeys({ backend, configure }, accounts) {
  const { convertV4MiniflareOptions } = require(require.resolve('miniflare', { paths: [__dirname + '/../worker/calendar'] }));
  const records = {};
  const keys = accounts.map(({ user }, index) => {
    const key = 'lcforward_' + randomBytes(32).toString('hex');
    const digest = createHash('sha256').update(key).digest('hex');
    const id = randomBytes(16).toString('hex'), name = 'Existing display ' + index, createdAt = new Date().toISOString();
    records['forwarded-account:' + user.id + ':' + id] = { id, name, createdAt, digest };
    records['forwarded-key:' + digest] = { userId: user.id, version: 1 };
    return { key, connection: { id, name, createdAt, type: 'key' } };
  });
  await backend.setOptions(convertV4MiniflareOptions({
    name: 'shul-messages-test', modules: true, compatibilityDate: '2026-10-01',
    durableObjects: { CALENDAR: { className: 'CommunityCalendar', useSQLite: true } },
    script: `import { DurableObject } from 'cloudflare:workers';
      export class CommunityCalendar extends DurableObject {
        async seed(records) { await this.ctx.storage.put(records); }
      }
      export default {};`,
  }));
  const ns = await backend.getDurableObjectNamespace('CALENDAR');
  await ns.get(ns.idFromName('lakewood-commons')).seed(records);
  await configure({});
  return keys;
}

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
  const fixture = await createMessagesFixture('http://127.0.0.1:8999');
  const { backend, call, owner, viewer, password } = fixture;
  try {
    const register = async email => (await call('/api/register', 'POST', { name: 'Member', email, password })).body;
    const removed = await register('removed@example.test'), another = await register('another@example.test');
    const [member, resetGrant, last, previous, ...ownerKeys] = await seedExistingKeys(fixture,
      [viewer, viewer, removed, another, ...Array(5).fill(owner)]);
    const endpoint = (await backend.ready).origin;
    const connections = '/api/message-connections', browser = '/api/forwarded-messages', api = '/api/v1/forwarded-messages';
    const read = (key, path = api, method = 'GET') => backend.dispatchFetch(endpoint + path, {
      method, headers: key ? { Authorization: 'Bearer ' + key } : {},
    });
    async function issue(name, expectedName = name?.trim() || 'Message link') {
      const { status, body } = await call(connections, 'POST', { type: 'link', name }, owner.token);
      assert.equal(status, 201);
      const { connection, jsonUrl } = body;
      assert.deepEqual(Object.keys(body).sort(), ['connection', 'jsonUrl']);
      assert.deepEqual(Object.keys(connection).sort(), ['createdAt', 'id', 'name', 'type']);
      assert.equal(connection.type, 'link');
      assert.equal(connection.name, expectedName);
      assert.match(connection.id, /^[a-f0-9]{32}$/);
      assert(Number.isFinite(Date.parse(connection.createdAt)));
      const token = new URL(jsonUrl).searchParams.get('link');
      assert.match(token, /^lcshare_[a-f0-9]{64}$/);
      assert.equal(jsonUrl, endpoint + api + '?link=' + token);
      return { ...body, token };
    }
    // The receiving system polls the exact returned URL without a session or headers.
    async function poll(link) {
      const response = await backend.dispatchFetch(link.jsonUrl);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('Content-Type'), /^application\/json(?:;|$)/);
      assert.match(response.headers.get('Cache-Control'), /no-store/);
      assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
      assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
      return response.json();
    }
    async function receive(path, auth, body) {
      const result = await backend.dispatchFetch(endpoint + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify(body),
      });
      assert(result.ok, 'The local import should be accepted');
      return result.json();
    }

    assert.equal((await call('/api/info')).body.messageLinks, true);
    assert.equal((await call(connections)).status, 401);
    assert.equal((await call(connections, 'POST', { type: 'link' })).status, 401);
    assert.equal((await call(connections, 'POST', { type: 'link' }, viewer.token)).status, 403);
    for (const invalid of [{ name: 'Old form' }, { type: 'link', name: 'a'.repeat(61) }, { type: 'link', days: 30 }]) {
      assert.equal((await call(connections, 'POST', invalid, owner.token)).status, 400);
    }
    assert.equal((await call(browser)).status, 401);
    const share = await issue(), separate = await issue('  ' + 'a'.repeat(60) + '  ');
    assert.notEqual(share.token, separate.token);
    async function list(token) {
      const { status, body } = await call(connections, 'GET', null, token);
      assert.equal(status, 200);
      assert.equal(body.endpoint, endpoint + api);
      assert.doesNotMatch(JSON.stringify(body), /lcforward_|lcshare_|digest/);
      return body;
    }
    const listed = await list(viewer.token);
    assert.equal(listed.canCreateLinks, false);
    assert.deepEqual(new Set(listed.connections), new Set([member.connection, resetGrant.connection]));
    const owned = await list(owner.token);
    assert.equal(owned.canCreateLinks, true);
    assert.deepEqual(new Set(owned.connections), new Set([share.connection, separate.connection, ...ownerKeys.map(item => item.connection)]));
    const memberPath = connections + '/' + member.connection.id;
    const sharePath = connections + '/' + share.connection.id;
    assert.equal((await call(sharePath, 'DELETE')).status, 401);
    assert.equal((await call(memberPath, 'DELETE', null, owner.token)).status, 404);
    assert.equal((await call(sharePath, 'DELETE', null, viewer.token)).status, 404);

    const legacy = (await call('/api/message-feeds', 'POST', { name: 'Weekly feed' }, owner.token)).body;
    for (const key of [null, legacy.key, owner.token, viewer.token, share.token]) assert.equal((await read(key)).status, 401);
    for (const key of [member.key, share.token]) {
      assert.equal((await read(key, '/api/v1/messages')).status, 401);
      assert.equal((await read(null, '/api/v1/messages?key=' + key)).status, 401);
      for (const route of [browser, connections, '/api/session', '/api/announcements', '/api/access']) {
        assert.equal((await call(route, 'GET', null, key)).status, 401, route);
      }
    }
    for (const key of [legacy.key, member.key, owner.token, '', share.token.slice(1), 'lcshare_' + '0'.repeat(64)]) {
      assert.equal((await read(null, api + '?link=' + key)).status, 401);
    }
    for (const extra of ['&days=30', '&key=' + legacy.key, '&link=' + share.token, '&link=']) {
      assert.equal((await backend.dispatchFetch(share.jsonUrl + extra)).status, 400);
    }
    for (const key of [member.key, owner.token, share.token]) {
      assert.equal((await backend.dispatchFetch(share.jsonUrl, { headers: { Authorization: 'Bearer ' + key } })).status, 401);
    }
    assert.equal((await backend.dispatchFetch(share.jsonUrl, { method: 'POST' })).status, 405);
    assert.equal((await backend.dispatchFetch(share.jsonUrl, { headers: { Origin: 'https://another.example' } })).status, 403);
    assert.equal((await read(viewer.token, browser)).status, 403);
    const crossOrigin = await backend.dispatchFetch(endpoint + api, {
      headers: { Origin: 'https://another.example', Authorization: 'Bearer ' + member.key },
    });
    assert.equal(crossOrigin.status, 403);
    assert([400, 401].includes((await read(null, api + '?key=' + member.key)).status));
    assert([400, 401].includes((await read(member.key, api + '?days=30')).status));
    assert.equal((await read(member.key, api, 'POST')).status, 405);
    assert.deepEqual((await (await read(member.key)).json()).messages, []);
    assert.deepEqual((await poll(share)).messages, []);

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
    const result = await poll(share);
    assert.equal(result.schemaVersion, 1);
    assert.equal(result.timezone, 'America/New_York');
    assert(Number.isFinite(Date.parse(result.generatedAt)));
    assert.deepEqual(result.range, { start: shiftDate(civilDate(Date.now()), -9), end: civilDate(Date.now()) });
    assert.deepEqual(result.messages.map(item => item.text), [wording, 'Forwarded LC Text']);
    assert.equal(result.messages[0].id, imported.announcementId);
    assert.equal(result.messages[0].postedAt, new Date(cutoff).toISOString());
    assert.notEqual(result.messages[0].id, result.messages[1].id);
    for (const row of result.messages) {
      assert(row.id);
      assert.deepEqual(Object.keys(row).sort(), ['id', 'postedAt', 'revision', 'text', 'updatedAt']);
      assert.equal(row.revision, 1);
      assert(Number.isFinite(Date.parse(row.postedAt)));
      assert(Number.isFinite(Date.parse(row.updatedAt)));
    }
    for (const secret of [share.token, member.key, owner.user.email, viewer.token, viewer.user.email, LC_TEXT_MAILBOX, 'txt.voice.google.com', 'private-source-id', 'Private review']) {
      assert(!JSON.stringify(result).includes(secret));
    }
    assert.deepEqual((await (await read(member.key)).json()).messages, result.messages);
    for (const actor of [viewer, owner]) {
      const firstParty = await call(browser, 'GET', null, actor.token);
      assert.equal(firstParty.status, 200);
      assert.deepEqual(firstParty.body.messages, result.messages);
    }
    // New links are JSON-only. Existing bearer connections keep both formats.
    assert.equal((await read(null, api + '.txt?link=' + share.token)).status, 401);
    assert.equal((await read(share.token, api + '.txt')).status, 401);
    const plain = await read(member.key, api + '.txt');
    assert.equal(plain.status, 200);
    assert.match(plain.headers.get('Content-Type'), /^text\/plain/);
    assert.match(plain.headers.get('Cache-Control'), /no-store/);
    assert.equal(plain.headers.get('Referrer-Policy'), 'no-referrer');
    assert.equal(await plain.text(), wording + '\n\nForwarded LC Text');
    assert.equal(await unread(), before);
    assert((await (await read(legacy.key, '/api/v1/messages')).json()).messages.some(row => row.text === manual.text));

    const post = '/api/announcements/' + imported.announcementId;
    assert.equal((await call(post, 'PUT', { revision: 1, operationId: 'test-correction', text: 'Corrected' }, owner.token)).status, 200);
    const corrected = (await poll(share)).messages[0];
    assert.equal(corrected.text, 'Corrected');
    assert.equal(corrected.id, result.messages[0].id);
    assert.equal(corrected.revision, 2);
    assert.equal(corrected.postedAt, result.messages[0].postedAt);
    assert(Date.parse(corrected.updatedAt) > Date.parse(result.messages[0].updatedAt));
    assert.equal((await call(post, 'DELETE', null, owner.token)).status, 200);
    assert.deepEqual((await poll(share)).messages, [result.messages[1]]);
    assert.equal(await (await read(member.key, api + '.txt')).text(), 'Forwarded LC Text');
    assert.equal((await call(memberPath, 'DELETE', null, viewer.token)).status, 200);
    assert.equal((await read(member.key)).status, 401);

    // Reset invalidates a grant even after the same account chooses a new password.
    const resetKey = resetGrant.key;
    assert.equal((await read(resetKey)).status, 200);
    const account = '/api/access/' + viewer.user.id;
    const reset = await call(account, 'POST', {}, owner.token);
    assert.equal((await read(resetKey)).status, 401);
    const reclaimed = await call('/api/invitations/claim', 'POST', { token: reset.body.token, password });
    assert.equal(reclaimed.status, 200);
    assert.equal((await read(resetKey)).status, 401);
    assert.deepEqual((await list(reclaimed.body.token)).connections, []);
    assert.equal((await call('/api/session', 'DELETE', null, removed.token)).status, 200);
    assert.equal((await read(last.key)).status, 200, 'Normal website sign-out preserves a connected system');
    assert.equal((await call('/api/access/' + removed.user.id, 'DELETE', null, owner.token)).status, 200);
    assert.equal((await read(last.key)).status, 401);

    assert.equal((await read(previous.key)).status, 200);
    assert.equal((await call('/api/access/' + another.user.id + '/role', 'POST', { role: 'editor' }, owner.token)).status, 200);
    assert.equal((await read(previous.key)).status, 401);
    const login = await call('/api/session', 'POST', { email: another.user.email, password });
    const editor = await list(login.body.token);
    assert.equal(editor.canCreateLinks, false);
    assert.deepEqual(editor.connections, []);
    assert.equal((await call(connections, 'POST', { type: 'link' }, login.body.token)).status, 403);

    // Existing owner keys and new links share the same limit. Revoking one frees one slot.
    await issue('   ', 'Message link 2');
    for (let i = owned.connections.length + 1; i < 20; i++) await issue('Display ' + i);
    assert.equal((await list(owner.token)).connections.length, 20);
    assert.equal((await call(connections, 'POST', { type: 'link' }, owner.token)).status, 409);
    assert.equal((await call('/api/session', 'DELETE', null, owner.token)).status, 200);
    assert.equal((await call(connections, 'GET', null, owner.token)).status, 401);
    assert.deepEqual((await poll(share)).messages, [result.messages[1]]);
    const signedIn = await call('/api/session', 'POST', { email: owner.user.email, password });
    assert.equal(signedIn.status, 200);
    owner.token = signedIn.body.token;
    assert.equal((await call(sharePath, 'DELETE', null, owner.token)).status, 200);
    assert.equal((await backend.dispatchFetch(share.jsonUrl)).status, 401);
    assert.deepEqual((await poll(separate)).messages, [result.messages[1]]);
    assert.equal((await read(ownerKeys[0].key)).status, 200);
    assert.equal((await read(legacy.key, '/api/v1/messages')).status, 200);
    await issue('Replacement');
    assert.equal((await list(owner.token)).connections.length, 20);
    console.log('PASS owner-only JSON message links, signed-out polling, legacy keys, forwarded texts, date range, edits, deletion, revocation and account resets');
  } finally { await backend.dispose(); }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
