// Local Workerd accounts and served build only. Never write production test records.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), { chromium } = require('playwright');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
const root = path.resolve(__dirname, '../dist');
const output = process.env.TRAFFIC_AUDIENCE_OUTPUT || fs.mkdtempSync('/tmp/traffic-audience-');
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (file !== root && !file.startsWith(root + '/')) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
function websiteReport(url) {
  const start = url.searchParams.get('start'), end = url.searchParams.get('end'), snapshotAt = url.searchParams.get('asOf');
  const byDay = [];
  for (let date = start; date <= end; date = new Date(Date.parse(date + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10)) byDay.push({ date, views: 2, visits: 1, status: 'complete' });
  return { schemaVersion: 2, timezone: 'America/New_York', range: { start, end, since: start + 'T05:00:00.000Z', until: snapshotAt },
    snapshotAt, fetchedAt: snapshotAt, totals: { views: byDay.length * 2, visits: byDay.length }, byDay,
    coverage: { status: 'complete', detailStatus: 'partial', coveredHours: byDay.length * 24, expectedHours: byDay.length * 24 },
    groups: {}, collection: { status: 'ok', errors: [] }, archive: 'on' };
}
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const fixture = await createMessagesFixture(origin), { backend, call, owner, viewer, password } = fixture;
  const endpoint = (await backend.ready).origin;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const errors = [], checks = [];
  try {
    const other = (await call('/api/register', 'POST', { name: 'Synthetic other reader', email: 'other-reader@example.test', password })).body;
    for (let i = 0; i < 2; i++) assert.equal((await call('/api/announcements', 'POST', { id: 'synthetic-stat-message-' + i, text: 'Synthetic message ' + i }, owner.token)).status, 201);
    for (const [account, id] of [[owner, 'synthetic-owner-visit'], [viewer, 'synthetic-viewer-one'], [viewer, 'synthetic-viewer-two'], [viewer, 'synthetic-viewer-three'], [other, 'synthetic-other-one']]) {
      assert.equal((await call('/api/announcements/open', 'POST', { id, recordOnly: true }, account.token)).status, 200);
    }
    const operationsBefore = (await call('/api/activity?days=7', 'GET', null, owner.token)).body.counts;
    for (const width of [375, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce' });
      await context.addInitScript(session => {
        localStorage.setItem('zmanim-nocount', '1');
        localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
        localStorage.setItem('lakewood-commons-calendar-session-v1', JSON.stringify(session));
      }, owner);
      let release; const websiteGate = new Promise(resolve => release = resolve);
      let websiteReleased = false, failWebsite = false, websiteMultiplier = 1, wrongSnapshot = false;
      const websiteQueries = [];
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin && url.pathname === '/data/calendar.json') return route.fulfill({ json: { endpoint } });
        if (url.hostname === 'zmanim-traffic.cheskyshain.workers.dev') {
          websiteQueries.push(url.search);
          if (!websiteReleased) await websiteGate;
          const value = websiteReport(url);
          value.totals.views *= websiteMultiplier;
          value.byDay.forEach(day => { day.views *= websiteMultiplier; });
          if (wrongSnapshot) value.snapshotAt = new Date(Date.parse(value.snapshotAt) - 60000).toISOString();
          return route.fulfill({ status: failWebsite ? 503 : 200, headers: { 'Access-Control-Allow-Origin': origin },
            json: failWebsite ? { error: 'Synthetic website statistics unavailable' } : value });
        }
        if (url.origin === origin || url.origin === endpoint) return route.continue();
        return route.abort();
      });
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/admin/#traffic', { waitUntil: 'domcontentloaded' });
      await page.locator('.traffic-audience-grid').waitFor();
      assert.equal(await page.locator('#traffic-body').getAttribute('aria-busy'), 'true', 'Message summary loads before a stalled website report');
      websiteReleased = true; release(); await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      await page.evaluate(() => document.fonts.ready);
      const numbers = () => page.locator('.traffic-audience-grid .traffic-total-n').allTextContents();
      assert.deepEqual(await numbers(), ['2', '4', '2']);
      for (const selector of ['.traffic-website-details', '.traffic-custom-dates', '.traffic-message-details']) assert(!(await page.locator(selector).evaluate(element => element.open)), selector + ' starts collapsed');
      assert.equal(await page.locator('.traffic-total-n:visible').count(), 3, 'Only the three main statistics are visible');
      assert(await page.locator('.traffic-audience-note').isVisible(), 'The new attribution start and historical limit are visible');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: path.join(output, 'summary-' + width + '.png'), fullPage: true });
      await page.locator('.traffic-website-details > summary').click();
      const websiteNumber = () => page.locator('#traffic-body [aria-label="Page views"] .traffic-total-n').textContent();
      const firstTotal = await websiteNumber(), firstSnapshot = new URLSearchParams(websiteQueries[0]).get('asOf');
      await page.locator('[data-traffic-preset="today"]').click();
      await page.locator('.traffic-audience-grid').waitFor();
      await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      assert.equal(await websiteNumber(), '2');
      assert(await page.locator('.traffic-website-details').evaluate(element => element.open), 'The chosen details panel survives date changes');
      websiteMultiplier = 10;
      const beforeReturn = websiteQueries.length;
      await page.locator('[data-traffic-preset="7"]').click();
      await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      assert.equal(websiteQueries.length, beforeReturn, 'A held partial report must not be re-queried when returning to its range');
      assert.equal(await websiteNumber(), firstTotal, 'A changed provider estimate cannot silently replace figures under a held snapshot');
      await page.locator('[data-traffic-preset="today"]').click();
      await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      assert.equal(await websiteNumber(), '2');
      await page.locator('[data-tab="home"]').evaluate(link => link.click());
      await page.locator('[data-tab="traffic"]').evaluate(link => link.click());
      await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      assert.equal(websiteQueries.length, beforeReturn, 'Reopening the statistics tab keeps the same report');
      assert.equal(await websiteNumber(), '2');
      await page.locator('.traffic-website-details > summary').click();
      await page.locator('#traffic-refresh').click();
      await page.locator('#traffic-body[aria-busy="false"]').waitFor({ state: 'attached' });
      assert.equal(await websiteNumber(), '20', 'Explicit Refresh gets the revised provider report');
      assert.notEqual(new URLSearchParams(websiteQueries.at(-1)).get('asOf'), firstSnapshot);
      await page.screenshot({ path: path.join(output, 'held-website-' + width + '.png'), fullPage: true });
      await page.locator('.traffic-custom-dates > summary').click();
      const date = await page.locator('#traffic-range-form [name=end]').inputValue();
      await page.locator('#traffic-range-form [name=start]').fill(date);
      await page.locator('#traffic-range-form').evaluate(form => form.requestSubmit());
      await page.locator('.traffic-audience-grid').waitFor(); assert.deepEqual(await numbers(), ['2', '4', '2']);
      failWebsite = true; await page.locator('#traffic-refresh').click();
      await page.locator('.traffic-audience-grid').waitFor();
      await page.locator('#traffic-body').getByText('Statistics could not be loaded', { exact: true }).waitFor();
      assert.deepEqual(await numbers(), ['2', '4', '2'], 'Website service errors do not hide or zero message totals');
      failWebsite = false; wrongSnapshot = true; await page.locator('#traffic-refresh').click();
      await page.locator('#traffic-body').getByText('Statistics could not be loaded', { exact: true }).waitFor();
      assert.match(await page.locator('#traffic-body').textContent(), /snapshot/i, 'Reject values from a different report timestamp');
      assert.equal(await page.locator('#traffic-body .traffic-total-n').count(), 0);
      checks.push({ width, visitors: 2, opens: 4, posted: 2, independentSources: true });
      await context.close();
    }
    // A forged owner label in browser storage cannot read private totals with a viewer token.
    const context = await browser.newContext();
    await context.addInitScript(session => {
      localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
      localStorage.setItem('lakewood-commons-calendar-session-v1', JSON.stringify({ ...session, user: { ...session.user, role: 'owner' } }));
    }, viewer);
    await context.route('**/data/calendar.json', route => route.fulfill({ json: { endpoint } }));
    await context.route('https://zmanim-traffic.cheskyshain.workers.dev/**', route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': origin }, json: { error: 'Synthetic unavailable' } }));
    const page = await context.newPage(); await page.goto(origin + '/admin/#traffic');
    await page.locator('#traffic-calendar-activity a[href="#calendar"]').waitFor();
    assert.equal(await page.locator('.traffic-audience-grid').count(), 0); await context.close();
    assert.deepEqual((await call('/api/activity?days=7', 'GET', null, owner.token)).body.counts, operationsBefore, 'Reading statistics creates no audience operations');
    assert.deepEqual(errors, []); console.log(JSON.stringify({ checks, output }, null, 2));
  } finally { await browser.close(); await backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
