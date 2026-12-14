import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const legacy = await readFile(new URL('../admin/calendar/index.html', import.meta.url), 'utf8');
const redirect = legacy.match(/<script>([\s\S]*?)<\/script>/)[1];
const origin = 'https://baismedrashoflakewoodcommons.org';

test('saved calendar addresses preserve event, message and account destinations', async () => {
  assert.equal(await readFile(new URL('../calendar/index.html', import.meta.url), 'utf8'), legacy);
  for (const path of ['/calendar/', '/calendar/index.html', '/admin/calendar/', '/admin/calendar/index.html']) {
    for (const suffix of ['', '?view=congregation', '?preview=congregation',
      '?view=congregation&simcha=2026-11-24&event=saved-event&post=1',
      '?messages=1', '#invite=synthetic-private-token', '#setup=synthetic-private-token',
      '#google-calendar=synthetic-private-state', '?next=https%3A%2F%2Funrelated.example#invite=private']) {
      const old = new URL(path + suffix, origin);
      let destination;
      vm.runInNewContext(redirect, { URL, location: { origin, search: old.search, hash: old.hash, replace(value) { destination = new URL(value); } } });
      assert.equal(destination.origin, origin);
      assert.equal(destination.pathname, '/messages/');
      assert.equal(destination.hash, old.hash);
      const expected = new URLSearchParams(old.search);
      if (expected.get('view') === 'congregation') expected.delete('view');
      if (expected.get('messages') !== '1' && !expected.has('tab') && !old.hash) expected.set('tab', 'calendar');
      assert.deepEqual([...destination.searchParams], [...expected]);
    }
  }
  assert.doesNotMatch(legacy, /cloudflareinsights|calendar-app\.js|http-equiv="refresh"/);
});

test('installed calendar identity stays the same while the starting address changes', async () => {
  const canonical = JSON.parse(await readFile(new URL('../calendar/site.webmanifest', import.meta.url), 'utf8'));
  const previous = JSON.parse(await readFile(new URL('../admin/calendar/site.webmanifest', import.meta.url), 'utf8'));
  assert.deepEqual(previous, canonical);
  assert.deepEqual(JSON.parse(await readFile(new URL('../messages/site.webmanifest', import.meta.url), 'utf8')), canonical);
  assert.equal(canonical.id, '/admin/calendar/');
  assert.equal(canonical.start_url, '/?app-theme=navy-v1');
  assert.equal(canonical.scope, '/');
  const home = JSON.parse(await readFile(new URL('../site.webmanifest', import.meta.url), 'utf8'));
  assert.equal(home.id, '/');
  assert.equal(home.start_url, '/?app-theme=navy-v1');
  assert.equal(home.scope, '/');
  assert.equal(home.display, 'standalone', 'The main Home Screen app can receive iPhone alerts');
  const messages = await readFile(new URL('../messages/index.html', import.meta.url), 'utf8');
  assert.match(messages, /rel="manifest" href="\/site\.webmanifest"/, 'New installs from Shul Updates use the main app identity');
  assert.match(messages, /rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png"/);
  assert.match(messages, /name="apple-mobile-web-app-title" content="LC Zmanim"/);
  const registration = await readFile(new URL('../js/ui/calendar-phone-reminders.js', import.meta.url), 'utf8');
  assert.match(registration, /const calendarPath = '\/admin\/calendar\/';/);
});
