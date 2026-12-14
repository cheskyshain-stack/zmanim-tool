import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

// Exercise the exact generated loader with a fake DOM. No analytics requests are sent.
const adminHtml = await readFile(new URL('../admin/index.html', import.meta.url), 'utf8');
const publicHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const offlineHtml = await readFile(new URL('../offline/index.html', import.meta.url), 'utf8');
const seatsHtml = await readFile(new URL('../seats/index.html', import.meta.url), 'utf8');
const calendarHtml = await readFile(new URL('../messages/index.html', import.meta.url), 'utf8');
const messagesHtml = await readFile(new URL('../texts/index.html', import.meta.url), 'utf8');
const loader = (html) => {
  const code = html.match(/<!-- analytics: [^>]+-->\s*<script>(.*?)<\/script>/s)?.[1];
  assert.ok(code, 'Generated analytics loader must exist');
  return code;
};

function browser({ host = 'baismedrashoflakewoodcommons.org', search = '', hash = '', excluded = false, storageFails = false, page = adminHtml, user, crypto = webcrypto, prepared = false } = {}) {
  const records = new Map(excluded ? [['zmanim-nocount', '1']] : []);
  if (user) records.set('lakewood-commons-calendar-session-v1', JSON.stringify({ user }));
  const scripts = [], listeners = new Map();
  const localStorage = {
    getItem(key) { if (storageFails) throw new Error('Storage blocked'); return records.get(key) || null; },
    setItem(key, value) { if (storageFails) throw new Error('Storage blocked'); records.set(key, value); },
    removeItem(key) { if (storageFails) throw new Error('Storage blocked'); records.delete(key); },
  };
  const window = { frameElement:prepared ? {classList:{contains:() => true},dataset:{toolActive:'false'}} : null, addEventListener(name, fn, options) { listeners.set(name, { fn, options }); } };
  const document = {
    createElement(name) { return { name, attributes: {}, setAttribute(key, value) { this.attributes[key] = value; } }; },
    head: { appendChild(script) { scripts.push(script); } },
  };
  const ready = vm.runInNewContext(loader(page), { location: { hostname: host, search, hash }, URLSearchParams, localStorage, window, document, crypto, TextEncoder, alert() {} });
  return { scripts, records, ready, activate() { window.frameElement.dataset.toolActive = 'true'; return this.open('home-tool-activate'); }, open(event = 'zmanim-admin-open') { const listener = listeners.get(event); if (!listener) return; if (listener.options?.once) listeners.delete(event); return listener.fn(); } };
}

test('prepared tool documents count only when opened, once per document', async () => {
  for (const [page,event] of [[messagesHtml,null],[seatsHtml,'zmanim-seats-open'],[calendarHtml,'zmanim-calendar-open']]) {
    const b = browser({page,prepared:true,user:{role:'editor',email:'prepared@example.test'}});
    if (event) await b.open(event);
    assert.equal(b.scripts.length,0,'Preparing a tool is not a page view');
    await b.activate(); await b.activate();
    assert.equal(b.scripts.length,1,'Opening a prepared tool counts exactly once');
  }
});

test('admin tracking starts only after unlock and starts once per document', () => {
  const b = browser();
  assert.equal(b.scripts.length, 0, 'The PIN screen must not count');
  b.open(); b.open();
  assert.equal(b.scripts.length, 1);
  assert.equal(b.scripts[0].src, 'https://static.cloudflareinsights.com/beacon.min.js');
  assert.equal(JSON.parse(b.scripts[0].attributes['data-cf-beacon']).spa, false, 'Changing tabs must not add admin opens');
});

test('existing excluded browsers stay excluded from admin tracking', () => {
  const b = browser({ excluded: true }); b.open();
  assert.equal(b.scripts.length, 0);
  assert.equal(b.records.get('zmanim-nocount'), '1');
});

test('admin supports the existing count off and on controls', () => {
  const off = browser({ search: '?count=off' }); off.open();
  assert.equal(off.scripts.length, 0);
  assert.equal(off.records.get('zmanim-nocount'), '1');
  const on = browser({ search: '?count=on', excluded: true }); on.open();
  assert.equal(on.scripts.length, 1);
  assert.equal(on.records.has('zmanim-nocount'), false);
});

test('localhost, offline and preview hosts never load the admin beacon', () => {
  for (const host of ['localhost', '127.0.0.1', '', 'preview.example.org']) {
    const b = browser({ host }); b.open(); assert.equal(b.scripts.length, 0);
  }
  assert.doesNotMatch(offlineHtml, /static\.cloudflareinsights\.com|analytics: stamped/);
});

test('blocked browser storage does not break the admin', () => {
  const b = browser({ storageFails: true });
  assert.doesNotThrow(() => b.open());
  assert.equal(b.scripts.length, 1);
});

test('public page measurement retains its existing behavior and exclusion', () => {
  const normal = browser({ page: publicHtml });
  assert.equal(normal.scripts.length, 1);
  assert.equal(JSON.parse(normal.scripts[0].attributes['data-cf-beacon']).spa, undefined);
  assert.equal(browser({ page: publicHtml, excluded: true }).scripts.length, 0);
});

test('new private pages start measurement only after access, once per document', () => {
  for (const [page, event] of [[seatsHtml, 'zmanim-seats-open'], [calendarHtml, 'zmanim-calendar-open']]) {
    const normal = browser({ page }); assert.equal(normal.scripts.length, 0);
    normal.open(event); normal.open(event); assert.equal(normal.scripts.length, 1);
    assert.equal(JSON.parse(normal.scripts[0].attributes['data-cf-beacon']).spa, false);
    for (const options of [{ excluded: true }, { search: '?count=off' }, { search: '?website-preview=2026-11-05T12:00:00Z' }, { host: 'localhost' }]) {
      const excluded = browser({ ...options, page }); excluded.open(event); assert.equal(excluded.scripts.length, 0);
    }
  }
});
test('Schedule messages count opens without counting filter changes as new pages', () => {
  const normal = browser({ page: messagesHtml }); assert.equal(normal.scripts.length, 1);
  assert.equal(JSON.parse(normal.scripts[0].attributes['data-cf-beacon']).spa, false);
  assert.equal(browser({ page: messagesHtml, excluded: true }).scripts.length, 0);
});
test('one-time calendar account links never start the third-party beacon', () => {
  for (const hash of ['#setup=synthetic-private-token', '#invite=synthetic-private-token']) {
    const b = browser({ page: calendarHtml, hash }); b.open('zmanim-calendar-open'); assert.equal(b.scripts.length, 0);
  }
});

test('owner and server-confirmed self accounts opt this browser out before requesting the beacon', async () => {
  for (const user of [{ role: 'owner', email: 'synthetic-owner@example.test' }, { role: 'viewer', email: 'synthetic-self@example.test', statisticsExcluded: true }]) {
    for (const page of [publicHtml, adminHtml, calendarHtml]) {
      const b = browser({ page, user }); await b.ready;
      await b.open(page === calendarHtml ? 'zmanim-calendar-open' : 'zmanim-admin-open');
      assert.equal(b.scripts.length, 0); assert.equal(b.records.get('zmanim-nocount'), '1');
    }
  }
});

test('older stored Gmail aliases are normalized and checked before any beacon request', async () => {
  const hashes = JSON.parse(await readFile(new URL('../data/statistics-excluded-accounts.json', import.meta.url)));
  let calls = 0;
  const crypto = { subtle: { async digest(algorithm, input) {
    calls++; assert.equal(algorithm, 'SHA-256');
    assert.equal(new TextDecoder().decode(input), 'syntheticself@gmail.com');
    return Uint8Array.from(Buffer.from(hashes[0], 'hex')).buffer;
  } } };
  const b = browser({ page: publicHtml, user: { role: 'viewer', email: ' Synthetic.Self+phone@Googlemail.com ' }, crypto });
  assert.equal(b.scripts.length, 0, 'Do not start analytics while exclusion is being checked');
  await b.ready; assert.equal(calls, 1); assert.equal(b.scripts.length, 0);
  assert.equal(b.records.get('zmanim-nocount'), '1');
});

test('ordinary signed-in accounts still count, and a concurrent opt-out prevents delayed tracking', async () => {
  const user = { role: 'viewer', email: 'reader@example.test' };
  const normal = browser({ page: publicHtml, user }); await normal.ready; assert.equal(normal.scripts.length, 1);
  const excluded = browser({ page: publicHtml, user }); excluded.records.set('zmanim-nocount', '1');
  await excluded.ready; assert.equal(excluded.scripts.length, 0);
});
