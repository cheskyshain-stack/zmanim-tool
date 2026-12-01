// Exercise the served HTML before the application or its schedule data can arrive.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const screenshots = process.env.HOME_MENU_SCREENSHOTS || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'home-menu-loading-'));
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  fs.mkdirSync(screenshots, { recursive: true });
  const errors = [];
  try {
    for (const width of [375, 1440]) for (const mode of ['modules', 'data', 'no-javascript']) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: mode !== 'no-javascript', serviceWorkers: 'block' });
      await context.addInitScript(() => localStorage.setItem('zmanim-nocount', '1'));
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith('data:') ? route.continue() : route.abort());
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      if (mode !== 'no-javascript') {
        const delayed = mode === 'modules' ? '**/js/luach.js?*' : '**/data/published.json';
        await page.route(delayed, async route => { await gate; await route.continue(); });
      }
      if (mode === 'modules') await page.clock.install();
      await page.goto(origin + '/', { waitUntil: 'commit' });
      const button = page.locator('#main [data-community-calendar]');
      await button.waitFor({ state: 'visible' });
      assert.equal(await button.getAttribute('href'), '/messages/');
      assert.equal(await button.locator('.luach-item-title').innerText(), 'Shul Messages');
      assert.equal(await button.locator('svg.luach-item-icon path').count(), 2, 'Message bubble is present before application code');
      assert.equal(await page.locator('#main a[href="/calendar/"], #main a[href="/privacy/google-calendar/"]').count(), 0);
      assert.equal(await page.locator('#main .luach-menu a').count(), 3);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const initial = await page.locator('#main .luach-menu').evaluate(menu => menu.outerHTML);
      if (mode === 'modules') {
        await page.clock.fastForward(46000);
        assert.equal(await button.isVisible(), true, 'The fallback timer cannot replace the menu');
      }
      if (width === 375) await page.screenshot({ path: path.join(screenshots, mode + '-375.png'), fullPage: true });
      if (mode === 'no-javascript') {
        await button.click();
        await page.waitForURL('**/messages/');
        assert.equal(await page.locator('.cal-site-title').innerText(), 'Shul Messages', 'The initial link works without the application');
      } else {
        release();
        await page.locator('#main .luach-header-info:not([hidden])').waitFor();
        assert.equal(await page.locator('#main .luach-menu').evaluate(menu => menu.outerHTML), initial, 'The same menu survives application startup');
        assert.equal(await page.locator('#main .luach-next').count(), 1);
        if (width === 375) await page.screenshot({ path: path.join(screenshots, 'loaded-' + mode + '-375.png'), fullPage: true });
      }
      await context.close();
      console.log(mode + ' at ' + width + 'px passed');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
