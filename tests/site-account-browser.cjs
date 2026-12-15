// Shared account actions with isolated Workerd records only. Never log in to production.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
const key = 'lakewood-commons-calendar-session-v1';
(async () => {
  const root = path.resolve(__dirname, '../dist'), output = '/workspace/artifacts/info-account';
  fs.mkdirSync(output, { recursive: true });
  let fixture, browser, heldApp = null, blockApp = false;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    let file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    const serve = () => {
      if (res.writableEnded) return;
      res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
      let body = fs.readFileSync(file);
      if (path.extname(file) === '.html') body = body.toString().replace('</head>', '<script type="module" src="https://analytics.example.test/beacon.min.js"></script></head>');
      res.end(body);
    };
    if (blockApp && pathname === '/js/luach.js') heldApp = serve;
    else serve();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, errors = [], checks = [];
  try {
    fixture = await createMessagesFixture(origin); fixture.endpoint = (await fixture.backend.ready).origin;
    browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
    async function contextFor(width, session) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(({ key, session }) => {
        try {
          localStorage.setItem('zmanim-nocount', '1');
          if (session) localStorage.setItem(key, JSON.stringify(session));
        } catch { /* A new page's initial about:blank document has no storage origin. */ }
        if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true, configurable: true });
      }, { key, session });
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url === 'https://analytics.example.test/beacon.min.js') return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
        return url.startsWith(origin + '/') || url.startsWith(fixture.endpoint + '/') ? route.continue() : route.abort();
      });
      context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
      return context;
    }
    async function openInfo(page, early = false) {
      if (!early && new URL(page.url()).pathname === '/') await page.locator('#main[data-home-ready="1"]').waitFor();
      if (await page.locator('.luach-announce[open]').count()) await page.locator('.luach-announce-close').click();
      await page.locator('[data-site-info]').click();
      assert(await page.locator('[data-site-account]').isVisible());
    }
    for (const [width, returnPath] of [[320, '/'], [375, '/donate/'], [1440, '/']]) {
      const context = await contextFor(width), page = await context.newPage(), reads = [];
      page.on('request', request => { if (/\/api\/(announcements\/read|events\?)/.test(request.url())) reads.push(request.url()); });
      await page.goto(origin + returnPath); await openInfo(page);
      assert.equal(await page.locator('[data-site-account]').innerText(), 'Sign in');
      await page.locator('[data-site-account]').click();
      await page.locator('.cal-login form').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('return'), returnPath);
      await page.locator('[name=email]').fill(width === 1440 ? 'owner@example.test' : 'viewer@example.test');
      await page.locator('[name=password]').fill(fixture.password);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page.waitForURL(origin + returnPath); await openInfo(page);
      assert.equal(await page.locator('[data-site-account]').innerText(), 'Sign out');
      assert.deepEqual(reads, [], 'Signing in from Info returns without opening or marking private feeds');
      const session = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), key);
      assert.equal((await fixture.call('/api/session', 'GET', null, session.token)).status, 200);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 375) await page.locator('.luach-info-dialog').screenshot({ path: path.join(output, 'signed-in-info-375.png') });
      let second;
      if (width === 375) {
        second = await context.newPage(); await second.goto(origin + '/messages/'); await second.locator('.cal-updates').waitFor();
      }
      await page.locator('[data-site-account]').click();
      await page.waitForFunction(() => document.querySelector('[data-site-account]')?.textContent === 'Sign in');
      assert.equal((await fixture.call('/api/session', 'GET', null, session.token)).status, 401, 'Info sign-out revokes the actual server session');
      assert.deepEqual(await page.evaluate(key => [sessionStorage.getItem(key), localStorage.getItem(key)], key), [null, null]);
      if (returnPath === '/') assert(!await page.locator('[data-home-tools]').isVisible(), 'Sign-out immediately hides My tools');
      if (second) await second.locator('.cal-login').waitFor();
      await page.reload(); await openInfo(page);
      assert.equal(await page.locator('[data-site-account]').innerText(), 'Sign in');
      await page.keyboard.press('Escape');
      assert(await page.locator('[data-site-info]').evaluate(node => node === document.activeElement));
      checks.push('login-return-logout-' + width); await context.close();
    }
    // Exercise the serialized opening script, with a remembered-only owner and an external first module.
    const owner = (await fixture.call('/api/session', 'POST', { email: 'owner@example.test', password: fixture.password })).body;
    const context = await contextFor(375, owner), page = await context.newPage();
    blockApp = true;
    await page.goto(origin + '/', { waitUntil: 'commit' }); await openInfo(page, true);
    assert.equal(await page.locator('#main').getAttribute('data-home-ready'), null);
    assert.equal(await page.locator('[data-site-account]').innerText(), 'Sign out');
    assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null, 'Opening Info does not pin a remembered login');
    await page.locator('[data-site-account]').click();
    await page.waitForFunction(() => document.querySelector('[data-site-account]')?.textContent === 'Sign in');
    assert.equal((await fixture.call('/api/session', 'GET', null, owner.token)).status, 401);
    assert(!await page.locator('[data-home-tools]').isVisible());
    blockApp = false; const release = heldApp; heldApp = null; release();
    await page.locator('#main[data-home-ready="1"]').waitFor();
    assert(await page.locator('.luach-info-dialog[open]').isVisible());
    assert.equal(await page.locator('[data-site-account]').innerText(), 'Sign in');
    await context.close(); checks.push('early-remembered-signout-and-hydration');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors, output }));
  } finally { heldApp?.(); await browser?.close(); await fixture?.backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
