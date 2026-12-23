// Real local account service and browser history, without production requests.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright'), { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const root = path.resolve(__dirname, '../dist'); let fixture, browser;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    let file = path.resolve(root, '.' + pathname);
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
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', args: ['--no-sandbox'] });
    async function open(width) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(session => { try { localStorage.setItem('zmanim-nocount', '1'); localStorage.setItem('lakewood-commons-calendar-session-v1', JSON.stringify(session)); } catch {} if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { configurable: true, value: true }); }, fixture.owner);
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith(fixture.endpoint + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      return { page, context };
    }
    async function home(page) { await page.locator('#main.is-home [data-home-tools]').waitFor({ state: 'visible' }); if (await page.locator('.luach-announce[open]').count()) await page.locator('.luach-announce-close').click(); }
    async function menu(page) { await page.waitForURL(origin + '/tools/'); await page.locator('[data-tools-links]').waitFor({ state: 'visible' }); }
    async function tool(page) { await page.locator('.luach-tool-frame.is-current.is-ready').waitFor(); return (await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame(); }
    for (const width of [375, 1440]) {
      const { context, page } = await open(width);
      await page.goto(origin + '/'); await page.locator('#main[data-home-ready="1"]').waitFor(); await home(page);
      await page.locator('[data-home-tools]').click(); await menu(page);
      await page.getByRole('link', { name: 'Manage messages', exact: true }).click(); let frame = await tool(page);
      const length = await page.evaluate(() => history.length);
      await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await menu(page);
      assert.equal(await page.evaluate(() => history.length), length, 'A Back link must not push a new history entry');
      await page.goBack(); await home(page); assert.equal(new URL(page.url()).pathname, '/');
      await page.goForward(); await menu(page);
      await page.goForward(); frame = await tool(page); assert.equal(new URL(page.url()).searchParams.get('tool'), 'messages');
      await frame.locator('.cal-announcement-compose textarea').fill('Keep this unsent message');
      await page.locator('.luach-tool-frame.is-current').evaluate(node => { window.navigationDraftFrame = node; });
      for (let attempt = 0; attempt < 2; attempt++) {
        page.once('dialog', dialog => dialog.dismiss()); await page.goBack(); await page.waitForURL(origin + '/tools/?tool=messages');
        assert.equal(await frame.locator('.cal-announcement-compose textarea').inputValue(), 'Keep this unsent message');
        assert(await page.locator('.luach-tool-frame.is-current').evaluate(node => node === window.navigationDraftFrame));
        assert.equal(await page.evaluate(() => history.length), length, 'Canceling Back does not create another entry');
      }
      page.once('dialog', dialog => dialog.accept()); await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await menu(page);
      await page.goBack(); await home(page);
      await page.goForward(); await menu(page); await page.goForward(); await tool(page);
      await page.getByRole('link', { name: 'Home', exact: true }).click(); await home(page); assert.equal(new URL(page.url()).pathname, '/', 'Home goes directly to Home');
      await page.goForward(); await menu(page);
      await page.getByRole('link', { name: 'People & access', exact: true }).click(); await tool(page);
      await page.reload(); await tool(page);
      await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await menu(page);
      await page.goBack(); await home(page);
      checks.push('history-draft-forward-home-refresh-' + width); await context.close();
    }
    {
      const { context, page } = await open(375); await page.goto(origin + '/tools/?tool=messages'); await tool(page);
      const length = await page.evaluate(() => history.length);
      await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await menu(page);
      assert.equal(await page.evaluate(() => history.length), length, 'Direct-entry Back replaces its entry');
      await page.getByRole('link', { name: 'Back to Home', exact: true }).click(); await home(page);
      assert.equal(await page.evaluate(() => history.length), length, 'Direct-entry Home adds no duplicate Back step');
      await context.close(); checks.push('direct-entry-fallback');
    }
    {
      const { context, page } = await open(375); let release;
      const modules = new Promise(resolve => { release = resolve; });
      await page.route('**/js/luach.js?*', async route => { await modules; await route.continue().catch(() => {}); });
      await page.goto(origin + '/?app-theme=navy-v1', { waitUntil: 'commit' });
      await page.locator('[data-home-tools]').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#main').getAttribute('data-home-ready'), null);
      await page.locator('[data-home-tools]').click({ noWaitAfter: true }); await page.waitForURL(origin + '/tools/', { waitUntil: 'commit' });
      release(); await menu(page);
      assert.equal(await page.evaluate(() => sessionStorage.getItem('luachNavigationTransfer')), null, 'The early route breadcrumb is consumed once');
      await page.getByRole('link', { name: 'Back to Home', exact: true }).click(); await home(page);
      assert.equal(new URL(page.url()).searchParams.get('app-theme'), 'navy-v1', 'Back reuses the original installed-app Home entry');
      await page.goForward(); await menu(page); await context.close(); checks.push('early-link-and-installed-home');
    }
    assert.deepEqual(errors, []); console.log(JSON.stringify({ checks, errors }));
  } finally { await browser?.close(); await fixture?.backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
