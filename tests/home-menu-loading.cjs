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
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  fs.mkdirSync(screenshots, { recursive: true });
  const errors = [];
  try {
    for (const width of [320, 375, 393, 759, 760, 980, 1440]) for (const mode of ['modules', 'data', 'no-javascript']) {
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
      assert.equal(await button.locator('.luach-item-title').innerText(), 'Shul Updates');
      assert.equal(await button.locator('svg.luach-item-icon path').count(), 2, 'Message bubble is present before application code');
      assert.equal(await page.locator('#main a[href="/calendar/"], #main a[href="/privacy/google-calendar/"]').count(), 0);
      assert.equal(await page.locator('#main .luach-menu a.luach-item').count(), 4);
      const cards = await page.locator('#main .luach-menu a.luach-item').evaluateAll(items => items.map(item => { const r = item.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height }; }));
      if (width >= 760) {
        assert(Math.abs(cards[0].y - cards[1].y) <= 1 && Math.abs(cards[2].y - cards[3].y) <= 1, 'Four cards form two complete rows');
        assert(Math.abs(cards[0].x - cards[2].x) <= 1 && Math.abs(cards[1].x - cards[3].x) <= 1, 'Both rows share their column edges');
      } else assert(cards.slice(1).every((card,index) => card.y >= cards[index].y + cards[index].height), 'Phone cards remain stacked');
      assert(cards.every(card => Math.abs(card.width - cards[0].width) <= 1), 'All four cards have equal widths');
      const hall = page.locator('#main .luach-menu > [data-lecture-library] + .luach-hall');
      const summary = hall.locator('summary'), sms = hall.locator('a');
      assert.equal((await summary.innerText()).trim(), 'Hall Rentals');
      const banner = await hall.boundingBox();
      assert(banner.y >= cards[3].y + cards[3].height && banner.height >= 44 && banner.height <= 56);
      assert(Math.abs(banner.width - (await page.locator('#main .luach-menu').boundingBox()).width) <= 1);
      assert.equal(await sms.isVisible(), false);
      await summary.click();
      const locations = await hall.locator('dl > div').allInnerTexts();
      assert.deepEqual(locations.map(row => row.replace(/\s+/g, ' ')),
        ['44 Coles Way Up to 150 guests', '347 Coles Way Up to 100 guests']);
      assert.equal(await sms.innerText(), 'Text (732) 674-2425');
      assert.equal(await sms.getAttribute('href'), 'sms:+17326742425');
      assert.equal(await sms.isVisible(), true);
      for (const selector of ['.luach-item-title','.luach-item-description']) {
        const sizes = await page.locator('#main .luach-menu ' + selector).evaluateAll(items => items.map(item => getComputedStyle(item).fontSize));
        assert.equal(new Set(sizes).size,1,'All four cards use the same size for ' + selector);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const initial = await page.locator('#main .luach-menu').evaluate(menu => menu.outerHTML);
      if (mode === 'modules') {
        await page.clock.fastForward(46000);
        assert.equal(await button.isVisible(), true, 'The fallback timer cannot replace the menu');
      }
      if ([375, 980].includes(width)) await page.screenshot({ path: path.join(screenshots, mode + '-' + width + '.png'), fullPage: true });
      if (mode === 'no-javascript') {
        await button.click();
        await page.waitForURL('**/messages/');
        assert.equal(await page.locator('.cal-site-title').innerText(), 'Shul Updates', 'The initial link works without the application');
      } else {
        release();
        await page.locator('#main[data-home-ready="1"]').waitFor();
        assert.equal(await page.locator('#main .luach-menu').evaluate(menu => menu.outerHTML), initial, 'The same menu survives application startup');
        assert(await sms.isVisible(), 'An expanded banner stays open while the app loads');
        assert.equal(await page.locator('#main .luach-next').count(), 1);
        await page.evaluate(() => document.querySelector('.luach-announce[open]')?.close());
        await summary.press('Space');
        assert.equal(await sms.isVisible(), false);
        if ([375, 980].includes(width)) await page.screenshot({ path: path.join(screenshots, 'loaded-' + mode + '-' + width + '.png'), fullPage: true });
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
