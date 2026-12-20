const {accountEmailDnsOutbound}=require('./account-email-dns-fixture.cjs');
// Only isolated, synthetic accounts. No deployed service or real messages are used.
const path = require('node:path'), assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const runtime = path.resolve(__dirname, '../worker/calendar');
const { build } = require(require.resolve('esbuild', { paths: [runtime] }));
const { Miniflare, convertV4MiniflareOptions } = require(require.resolve('miniflare', { paths: [runtime] }));
(async () => {
  const origin = 'http://127.0.0.1:8998', setupToken = randomBytes(32).toString('hex');
  const digest = value => createHash('sha256').update(value).digest('hex');
  const bundle = await build({ entryPoints: [path.join(runtime, 'worker.js')], bundle: true, format: 'esm', platform: 'browser', write: false, external: ['cloudflare:workers'] });
  const backend = new Miniflare(convertV4MiniflareOptions({outboundService:accountEmailDnsOutbound, name: 'audience-local', modules: true, script: bundle.outputFiles[0].text,
    compatibilityDate: '2026-10-01', bindings: { ALLOWED_ORIGIN: origin, CALENDAR_EVENTS_ENABLED: 'false',
      BOOTSTRAP_SHA256: digest(setupToken), STATISTICS_EXCLUDED_EMAIL_HASHES: JSON.stringify([digest('syntheticself@gmail.com')]) },
    durableObjects: { CALENDAR: { className: 'CommunityCalendar', useSQLite: true } } }));
  await backend.ready;
  const call = async (route, method = 'GET', body, token) => {
    const response = await backend.dispatchFetch((await backend.ready).origin + route, { method,
      headers: { Origin: origin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  try {
    const password = 'Synthetic audience password 2026';
    const owner = (await call('/api/setup', 'POST', { setupToken, name: 'Synthetic owner', email: 'owner@example.test', password })).body;
    const register = async (name, email) => (await call('/api/register', 'POST', { name, email, password })).body;
    const self = await register('Synthetic self alias', 'Synthetic.Self+phone@gmail.com');
    const readerA = await register('Synthetic reader A', 'reader-a@example.test');
    const readerB = await register('Synthetic reader B', 'reader-b@example.test');
    assert.equal(owner.user.statisticsExcluded, true); assert.equal(self.user.statisticsExcluded, true);
    assert.equal(readerA.user.statisticsExcluded, false);
    assert.equal((await call('/api/info')).body.audienceStatistics, true);
    assert.equal((await call('/api/activity')).status, 401);
    assert.equal((await call('/api/activity', 'GET', null, readerA.token)).status, 403);
    const report = async () => (await call('/api/activity?days=1', 'GET', null, owner.token)).body;
    const before = await report();
    const open = async (account, id) => {
      const response = await call('/api/announcements/open', 'POST', { id, recordOnly: true }, account.token);
      assert.equal(response.status, 200);
    };
    await open(owner, 'synthetic-owner-open'); await open(owner, 'synthetic-owner-open');
    await open(self, 'synthetic-self-phone');
    const selfDesktop = (await call('/api/session', 'POST', { email: 'synthetic.self+phone@gmail.com', password })).body;
    await open(selfDesktop, 'synthetic-self-desktop');
    await Promise.all([open(readerA, 'synthetic-reader-first'), open(readerA, 'synthetic-reader-first')]);
    await open(readerA, 'synthetic-reader-repeat');
    const desktop = (await call('/api/session', 'POST', { email: 'reader-a@example.test', password })).body;
    await open(desktop, 'synthetic-reader-desktop'); await open(readerB, 'synthetic-second-reader');
    const after = await report();
    assert.equal(after.audience.visitors, 2); assert.equal(after.audience.opens, 4);
    assert.equal(after.audience.excludedOpens, 3);
    assert.equal(after.counts.announcementOpens - before.counts.announcementOpens, 7, 'Operational history is preserved separately');
    assert.equal((await call('/api/session', 'GET', null, self.token)).body.user.statisticsExcluded, true);
    assert(!JSON.stringify(after).includes('reader-a@example.test'));
    assert(!JSON.stringify(after).includes(readerA.user.id));
    const historic = (await call('/api/activity?start=2020-01-01&end=2020-01-01', 'GET', null, owner.token)).body;
    assert.equal(historic.audience.visitors, null); assert.equal(historic.audience.coverage, 'not-tracked');
    console.log('Audience: owner and self aliases excluded on every device; two visitors, four opens; retries once; old history and private access preserved.');
  } finally { await backend.dispose(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
