const assert = require('node:assert/strict');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const fixture = await createMessagesFixture('https://updates.example.test');
  const { call, owner, viewer } = fixture;
  try {
    const event = { id: 'retained-updates-event', title: 'Existing kiddush', type: 'kiddush', date: '2026-12-19', endDate: '2026-12-19', time: '', endTime: '', description: 'Existing congregation information', visibility: 'everyone', revision: 0 };
    assert.equal((await call('/api/events/' + event.id, 'PUT', event, owner.token)).status, 201);
    assert.equal((await call('/api/events/private-updates-event', 'PUT', { ...event, id: 'private-updates-event', visibility: 'admins', description: 'Private admin information' }, owner.token)).status, 201);
    await fixture.pause();
    const message = { id: 'retained-updates-message', text: 'Original shul message remains available.' };
    assert.equal((await call('/api/announcements', 'POST', message, owner.token)).status, 201);
    await fixture.configure({ CALENDAR_EVENTS_ENABLED: 'true', CALENDAR_MESSAGE_IMPORT_ENABLED: 'false', CALENDAR_REMINDERS_ENABLED: 'false', GOOGLE_CALENDAR_ENABLED: 'false' });
    const info = (await call('/api/info')).body;
    assert.equal(info.calendarEnabled, true); assert.equal(info.simchaImport, false);
    assert.equal(info.googleCalendar, false); assert.equal(info.reminderSchedules, false); assert.equal(info.messageAlerts, true);
    for (const account of [owner, viewer]) {
      const session = await call('/api/session', 'GET', null, account.token);
      assert.equal(session.status, 200); assert.equal(session.body.user.id, account.user.id);
      assert.equal(session.body.reminderSchedules, false);
      const feed = await call('/api/announcements', 'GET', null, account.token);
      assert.equal(feed.status, 200); assert.equal(feed.body.messages[0].text, message.text);
    }
    const publicEvents = await call('/api/events?from=2026-12-01&to=2026-12-31', 'GET', null, viewer.token);
    assert.equal(publicEvents.status, 200); assert.deepEqual(publicEvents.body.events.map(event => event.id), [event.id]);
    assert.equal((await call('/api/events?from=2026-12-01&to=2026-12-31')).status, 401);
    assert.equal((await call('/api/events/not-allowed', 'PUT', { ...event, id: 'not-allowed' }, viewer.token)).status, 403);
    assert.equal((await call('/api/google-calendar/connect', 'POST', {}, owner.token)).status, 503);
    console.log('Shul Updates service passed: existing accounts, sessions, messages and events survive; both views require authentication; private details and editor permissions remain protected; event alerts and Google sync remain paused.');
  } finally { await fixture.backend.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
