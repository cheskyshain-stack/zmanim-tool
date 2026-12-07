// Synthetic comments in isolated Workerd storage only. Never submit live feedback.
const assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const origin = 'http://127.0.0.1:8796', fixture = await createMessagesFixture(origin);
  const { call, backend, owner, viewer, password } = fixture;
  try {
    await fixture.pause();
    assert.equal((await call('/api/info')).body.siteFeedback, true);
    assert.equal((await call('/api/info')).body.siteFeedbackDeletion, true);
    assert.equal((await call('/api/info')).body.siteFeedbackSummary, true);
    assert.equal((await call('/api/feedback/summary')).status,401);
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:0,unread:0});
    const invite = (await call('/api/access', 'POST', { name: 'Synthetic editor', email: 'feedback-editor@example.test' }, owner.token)).body;
    const editor = (await call('/api/invitations/claim', 'POST', { token: invite.token, password })).body;
    const activity = (await call('/api/activity', 'GET', null, owner.token)).body.counts;
    const post = async (body, ip = '192.0.2.1', source = origin, raw = false) => {
      const response = await backend.dispatchFetch((await backend.ready).origin + '/api/feedback', {
        method: 'POST', headers: { Origin: source, 'CF-Connecting-IP': ip, 'Content-Type': 'application/json' }, body: raw ? body : JSON.stringify(body),
      });
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      return { status: response.status, body: await response.json() };
    };
    const first = { id: randomUUID(), message: 'Please keep the wording.\nתודה <img src=x onerror=alert(1)>', name: 'A member', contact: 'member@example.test' };
    assert.equal((await post(first)).status, 201);
    assert.deepEqual((await post(first)).body, { received: true });
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:1,unread:1});
    assert.equal((await call('/api/feedback')).status, 401);
    for (const token of [viewer.token, editor.token]) {
      assert.equal((await call('/api/feedback', 'GET', null, token)).status, 403);
      assert.equal((await call('/api/feedback/summary','GET',null,token)).status,403);
      assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: true }, token)).status, 403);
      assert.equal((await call('/api/feedback/' + first.id, 'DELETE', null, token)).status, 403);
    }
    assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: true })).status, 401);
    assert.equal((await call('/api/feedback/' + first.id, 'DELETE')).status, 401);
    let inbox = (await call('/api/feedback', 'GET', null, owner.token)).body;
    assert.equal(inbox.messages.length, 1);
    assert.equal(inbox.messages[0].message, first.message);
    assert.equal(inbox.messages[0].readAt, null);
    assert.equal(inbox.messages[0].contact, first.contact);
    const read = (await call('/api/feedback/' + first.id, 'PUT', { read: true }, owner.token)).body.message;
    assert(Number.isFinite(Date.parse(read.readAt)));
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:1,unread:0});
    assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: true }, owner.token)).body.message.readAt, read.readAt);
    assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: false }, owner.token)).body.message.readAt, null);
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:1,unread:1});
    for (const body of [{ id: randomUUID(), message: '' }, { id: randomUUID(), message: 'x'.repeat(3001) }, { id: randomUUID(), message: 'Okay', name: 'n'.repeat(81) }, { id: randomUUID(), message: 'Okay', contact: 'c'.repeat(161) }, { id: randomUUID(), message: 'Okay', role: 'owner' }, { id: 'invalid', message: 'Okay' }, { id: randomUUID(), message: ['Wrong type'] }]) assert.equal((await post(body)).status, 400);
    assert.equal((await post('{', '192.0.2.1', origin, true)).status, 400);
    assert.equal((await post(JSON.stringify({ id: randomUUID(), message: 'x'.repeat(25000) }), '192.0.2.1', origin, true)).status, 413);
    assert.equal((await post({ id: randomUUID(), message: 'Wrong site' }, '192.0.2.1', 'https://unrelated.example')).status, 403);
    assert.equal((await call('/api/feedback?before=not-a-cursor', 'GET', null, owner.token)).status, 400);
    assert.equal((await call('/api/feedback/' + randomUUID(), 'PUT', { read: true }, owner.token)).status, 404);
    const ids = new Set([first.id]);
    for (let i = 0; i < 60; i++) {
      const id = randomUUID(); ids.add(id);
      assert.equal((await post({ id, message: 'Synthetic suggestion ' + i }, '198.51.100.' + (i + 1))).status, 201);
    }
    let before = '', received = [];
    do {
      inbox = (await call('/api/feedback' + (before ? '?before=' + encodeURIComponent(before) : ''), 'GET', null, owner.token)).body;
      assert(inbox.messages.length <= 30);
      received.push(...inbox.messages); before = inbox.nextCursor;
    } while (before);
    assert.equal(received.length, 61);
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:61,unread:61});
    assert.deepEqual(new Set(received.map(row => row.id)), ids, 'Pagination returns every private comment exactly once');
    assert(received.every((row, i) => !i || row.createdAt <= received[i - 1].createdAt), 'Newest first');
    assert.equal(received.find(row => row.id !== first.id).name, '', 'Anonymous comments need no account or contact details');
    const deniedDelete = await backend.dispatchFetch((await backend.ready).origin + '/api/feedback/' + first.id, { method: 'DELETE', headers: { Origin: 'https://unrelated.example', Authorization: 'Bearer ' + owner.token } });
    assert.equal(deniedDelete.status, 403);
    assert.equal((await call('/api/feedback/' + randomUUID(), 'DELETE', null, owner.token)).status, 404);
    assert.equal((await call('/api/feedback/bad', 'DELETE', null, owner.token)).status, 400);
    assert.deepEqual((await call('/api/feedback/' + first.id, 'DELETE', null, owner.token)).body, { deleted: true });
    assert.deepEqual((await call('/api/feedback/' + first.id, 'DELETE', null, owner.token)).body, { deleted: true }, 'Deletion can be safely retried');
    assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: true }, owner.token)).status, 404);
    assert.equal((await post(first)).status, 200, 'A late sender retry is acknowledged without restoring deleted content');
    let afterDelete = [], afterCursor = '';
    do {
      const result = (await call('/api/feedback' + (afterCursor ? '?before=' + encodeURIComponent(afterCursor) : ''), 'GET', null, owner.token)).body;
      afterDelete.push(...result.messages); afterCursor = result.nextCursor;
    } while (afterCursor);
    assert.equal(afterDelete.length, 60);
    assert.deepEqual((await call('/api/feedback/summary','GET',null,owner.token)).body,{total:60,unread:60});
    assert.deepEqual(new Set(afterDelete.map(row => row.id)), new Set([...ids].filter(id => id !== first.id)), 'Only the chosen comment is removed from the complete inbox');
    for (let i = 0; i < 4; i++) assert.equal((await post({ id: randomUUID(), message: 'Rate limit fixture' })).status, 201);
    assert.equal((await post({ id: randomUUID(), message: 'Too many' })).status, 429);
    assert.equal((await post(first)).status, 200, 'A retry is acknowledged even when the limit is reached');
    await fixture.pause(false);
    assert.equal((await call('/api/feedback', 'GET', null, owner.token)).body.messages.length, 30, 'Comments persist across service restarts');
    assert.equal((await call('/api/session', 'GET', null, owner.token)).body.user.id, owner.user.id);
    assert.deepEqual((await call('/api/activity', 'GET', null, owner.token)).body.counts, activity, 'Feedback does not post messages, create accounts or record sign-ins');
    assert.equal((await call('/api/feedback/' + first.id, 'PUT', { read: true }, owner.token)).status, 404, 'Deleted text stays removed after a restart and sender retries');
    console.log('Feedback service passed: owner-only inbox/read/deletion, no resurrection on retries, complete content removal, pagination, submission safeguards and retained accounts.');
  } finally { await backend.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
