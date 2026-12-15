// Real browser, isolated Workerd accounts. Never generate production activity.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright'), { createMessagesFixture } = require('./shul-messages-service.cjs');
const key = 'lakewood-commons-calendar-session-v1';
(async () => {
  const root = path.resolve(__dirname, '../dist'), output = '/workspace/artifacts/account-presence'; fs.mkdirSync(output, { recursive: true });
  let fixture, browser;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    if (pathname === '/presence-probe' || pathname === '/presence-frame') {
      res.setHeader('Content-Type', 'text/html');
      return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' + (pathname === '/presence-frame' ? '<iframe src="/presence-probe"></iframe>' : '<script type="module" src="/js/account-presence.js"></script>'));
    }
    let file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, errors = [], checks = [];
  try {
    fixture = await createMessagesFixture(origin); fixture.endpoint = (await fixture.backend.ready).origin;
    await fixture.call('/api/access', 'POST', { name: 'Pending member', email: 'pending@example.test' }, fixture.owner.token);
    browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
    async function open(session, width = 375, mode = '') {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(({ key, session, mode }) => {
        try { localStorage.setItem('zmanim-nocount', '1'); if (session) localStorage.setItem(key, JSON.stringify(session)); } catch {}
        if (mode === 'hidden') Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        if (mode === 'prerender') Object.defineProperty(document, 'prerendering', { configurable: true, value: true });
        if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { configurable: true, value: true });
      }, { key, session, mode });
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith(fixture.endpoint + '/') ? route.continue() : route.abort());
      const page = await context.newPage(), posts = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => { if (request.url().endsWith('/api/presence') && request.method() === 'POST') posts.push({ token: request.headers().authorization, body: request.postDataJSON() }); });
      return { context, page, posts };
    }
    const next = page => page.waitForResponse(response => response.url().endsWith('/api/presence') && response.request().method() === 'POST' && response.status() === 200);
    {
      const { context, page, posts } = await open(fixture.viewer); await page.clock.install();
      let sent = next(page); await page.goto(origin + '/presence-probe'); await sent;
      assert.deepEqual(posts, [{ token: 'Bearer ' + fixture.viewer.token, body: {} }]);
      assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null, 'Presence never pins a remembered account');
      sent = next(page); await page.clock.fastForward(61000); await sent; assert.equal(posts.length, 2);
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
      await page.clock.fastForward(120000); assert.equal(posts.length, 2, 'A hidden tab does not keep reporting');
      sent = next(page); await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }); await sent;
      await page.evaluate(key => { localStorage.removeItem(key); dispatchEvent(new Event('storage')); }, key);
      await page.clock.fastForward(120000); assert.equal(posts.length, 3, 'Sign-out stops reports');
      await context.close(); checks.push('visible-minute-return-signout-and-passive-login');
    }
    for (const [session, mode, url] of [[null, '', '/presence-probe'], [fixture.viewer, 'hidden', '/presence-probe'], [fixture.viewer, 'prerender', '/presence-probe'], [fixture.viewer, '', '/presence-probe?website-preview=1'], [fixture.viewer, '', '/presence-frame']]) {
      const { context, page, posts } = await open(session, 375, mode); await page.goto(origin + url);
      await page.waitForTimeout(150); assert.equal(posts.length, 0, mode || url);
      if (mode === 'hidden' || mode === 'prerender') {
        const sent = next(page);
        await page.evaluate(mode => { Object.defineProperty(document, mode === 'hidden' ? 'visibilityState' : 'prerendering', { configurable: true, value: mode === 'hidden' ? 'visible' : false }); document.dispatchEvent(new Event(mode === 'hidden' ? 'visibilitychange' : 'prerenderingchange')); }, mode);
        await sent; assert.equal(posts.length, 1);
      }
      await context.close(); checks.push('skip-' + (mode || url));
    }
    for (const url of ['/', '/donate/', '/messages/']) {
      const { context, page, posts } = await open(fixture.viewer); const sent = next(page); await page.goto(origin + url); await sent;
      assert.equal(posts.length, 1, 'Visible public entry reports its visit');
      assert.equal(posts[0].token, 'Bearer ' + fixture.viewer.token);
      assert.equal(await page.locator('[data-cal-last-active]').count(), 0, 'Members see no activity times');
      await context.close(); checks.push('entry-' + url);
    }
    for (const width of [320, 375, 1440]) {
      const { context, page } = await open(fixture.owner, width); await page.goto(origin + '/tools/?tool=access');
      await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
      const frame = await (await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();
      await frame.locator('.cal-access-more > summary').click(); await frame.getByRole('button', { name: 'Sign-in history', exact: true }).click();
      await frame.locator('[data-cal-last-active]').first().waitFor();
      const viewer = frame.locator('.cal-activity-account').filter({ hasText: 'viewer@example.test' });
      const row = (await fixture.call('/api/access/activity', 'GET', null, fixture.owner.token)).body.users.find(user => user.id === fixture.viewer.user.id);
      assert.equal(await viewer.locator('time[data-cal-last-active]').getAttribute('datetime'), row.lastActiveAt);
      assert((await viewer.innerText()).includes('Last sign-in:'));
      const pending = frame.locator('.cal-activity-account').filter({ hasText: 'pending@example.test' });
      assert.equal(await pending.locator('[data-cal-last-active]').innerText(), 'Not recorded yet');
      assert(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 375) await page.screenshot({ path: path.join(output, 'owner-last-active-375.png'), fullPage: true });
      await context.close(); checks.push('owner-report-' + width);
    }
    assert.deepEqual(errors, []); console.log(JSON.stringify({ checks, errors, output }));
  } finally { await browser?.close(); await fixture?.backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
