// Real Chrome checks with only local public files. No accounts or production writes.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { pathToFileURL } = require('node:url'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const screenshots = process.env.HOME_OPENING_SCREENSHOTS || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'home-opening-'));
let documentOverride = null;
let streamNext = false, releaseDocument;
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  if (name === '/' && documentOverride) {
    res.setHeader('Content-Type', 'text/html');
    if (streamNext) {
      streamNext = false;
      const split = documentOverride.indexOf('<script data-home-opening>');
      res.write(documentOverride.slice(0, split));
      releaseDocument = () => res.end(documentOverride.slice(split));
      return;
    }
    return res.end(documentOverride);
  }
  let file = path.resolve(root, '.' + decodeURIComponent(name));
  if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  const source = name => import(pathToFileURL(path.resolve(__dirname, '..', name)));
  const [{ buildHomeOpening, homeOpeningScript }, { nextMinyan, todaysCandleLighting, clock, meridiem, howFar, candleCountdown }, { createHomeCard }, { escAttr, hebrewLang }, { shulNow }] = await Promise.all([
    source('scripts/home-opening.mjs'), source('js/upcoming.js'), source('js/home-card.js'), source('js/util.js'), source('js/zmanim/solar.js'),
  ]);
  const read = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data', name + '.json')));
  const config = read('published'), tables = { parshaChutz: read('parsha_chutz'), parshaEY: read('parsha_ey'), parshaNames: read('parsha_names'), specialDays: read('special_days') };
  const base = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const fixtures = [
    ['weekday', '2026-12-02T14:12:00Z'],
    ['Friday', '2026-12-04T17:00:00Z'],
    ['Shabbos', '2026-12-05T20:00:00Z'],
    ['Chanukah-Sunday', '2026-12-06T17:10:00Z'],
    ['DST-spring', '2027-03-14T07:01:00Z'],
    ['Yom-Tov-eve', '2027-04-21T17:00:00Z'],
    ['DST-fall-first-hour', '2027-11-07T05:30:00Z'],
    ['DST-fall-second-hour', '2027-11-07T06:30:00Z'],
  ];
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const errors = [];
  fs.mkdirSync(screenshots, { recursive: true });
  try {
    for (const [name, time] of fixtures) {
      const now = new Date(time), fixture = buildHomeOpening(config, tables, now);
      const script = await homeOpeningScript(fixture.data);
      documentOverride = base.replace(/<script data-home-opening>[\s\S]*?<\/script>/, '<script data-home-opening>' + script + '</script>');
      const items = [nextMinyan(now, fixture.state, fixture.settings), todaysCandleLighting(now, fixture.state, fixture.settings)];
      const expected = createHomeCard({ clock, meridiem, howFar, candleCountdown, escAttr, hebrewLang }).nextUpHtml(items);
      for (const width of [320, 375, 1440]) {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block' });
        await context.addInitScript(() => localStorage.setItem('zmanim-nocount', '1'));
        await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith('data:') ? route.continue() : route.abort());
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.clock.setFixedTime(now);
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        await page.route('**/js/luach.js?*', async route => { await gate; await route.continue(); });
        const dataRequests = [];
        page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/data/')) dataRequests.push(request.url()); });
        await page.goto(origin + '/', { waitUntil: 'commit' });
        await page.locator('#main[data-home-opening="1"]').waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(30);
        assert.equal(await page.locator('#main').getAttribute('data-home-ready'), null);
        assert.equal(await page.locator('.luach-header-info').isVisible(), true);
        assert.deepEqual(dataRequests, [], 'The opening view makes no data requests');
        const day = fixture.data.days.find(day => day.serial === shulNow(now, fixture.settings).serial);
        assert.equal(await page.locator('.luach-home-date').innerText(), day.label);
        const cardText = await page.locator('.luach-next').innerText();
        assert.equal(cardText, await page.evaluate(html => { const box = document.createElement('div'); box.innerHTML = html; document.body.append(box); const text = box.innerText; box.remove(); return text; }, expected));
        const bounds = () => page.locator('#main .luach-menu a').evaluateAll(links => links.map(link => ({ x: link.getBoundingClientRect().x, y: link.getBoundingClientRect().y, width: link.getBoundingClientRect().width, height: link.getBoundingClientRect().height })));
        const before = await bounds();
        await page.evaluate(() => { window.openingButtons = [...document.querySelectorAll('#main .luach-menu a')]; });
        if (width === 375 && ['weekday', 'Friday'].includes(name)) await page.screenshot({ path: path.join(screenshots, name + '-opening.png'), fullPage: true });
        const earlyInfo = name === 'weekday' && width !== 320;
        if (earlyInfo) {
          await page.locator('.luach-header-info').click();
          await page.locator('[data-info-section="Rav"] > summary').click();
          assert.match(await page.locator('[data-info-section="Rav"]').innerText(), /Tuesday nights, 9:00/);
          await page.locator('[data-info-search]').fill('Englander');
          assert.equal(await page.locator('[data-info-section="Rav"] .luach-info-person:visible').count(), 1);
          await page.locator('[data-info-search]').fill('');
          await page.evaluate(() => { window.openingDialog = document.querySelector('.luach-info-dialog'); });
        }
        release();
        await page.locator('#main[data-home-ready="1"]').waitFor();
        assert.equal(await page.locator('.luach-home-date').innerText(), day.label, 'The loaded date and parsha agree with the opening view');
        const after = await bounds();
        for (let index = 0; index < before.length; index++) for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(before[index][key] - after[index][key]) <= 1, `${name} ${width}px button ${index} ${key}: ${before[index][key]} -> ${after[index][key]}`);
        assert.equal(await page.evaluate(() => openingButtons.every((button, index) => button === document.querySelectorAll('#main .luach-menu a')[index])), true);
        assert.equal(await page.locator('.luach-next').innerText(), cardText, 'The loaded app agrees with the opening card');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (earlyInfo) {
          assert.equal(await page.evaluate(() => openingDialog === document.querySelector('.luach-info-dialog') && openingDialog.open), true, 'Hydration preserves the open Info dialog');
          assert.equal(await page.locator('[data-info-section="Rav"]').getAttribute('open'), '');
          await page.keyboard.press('Escape');
          assert.equal(await page.locator('.luach-header-info').evaluate(button => document.activeElement === button), true);
        }
        if (width === 375 && ['weekday', 'Friday'].includes(name)) await page.screenshot({ path: path.join(screenshots, name + '-loaded.png'), fullPage: true });
        await context.close();
        console.log(name + ' ' + width + 'px: same date, times, buttons and geometry');
      }
    }
    // A slow HTML response must not paint buttons before their next-minyan card.
    streamNext = true;
    const streamContext = await browser.newContext({ viewport: { width: 375, height: 900 }, serviceWorkers: 'block' });
    await streamContext.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const streaming = await streamContext.newPage();
    await streaming.clock.setFixedTime(new Date(fixtures.at(-1)[1]));
    await streaming.route('**/js/luach.js?*', route => route.abort());
    await streaming.goto(origin + '/', { waitUntil: 'commit' });
    await streaming.locator('#main .luach-cap-photo').waitFor({ state: 'visible' });
    assert.equal(await streaming.locator('#main .luach-menu').count(), 0, 'The delayed HTML has not exposed an unfinished menu');
    await streaming.evaluate(() => {
      window.unfinishedButtons = false;
      new MutationObserver(() => {
        if (document.querySelector('#main .luach-menu') && !document.querySelector('.luach-next')) window.unfinishedButtons = true;
      }).observe(document.getElementById('main'), { childList: true, subtree: true });
    });
    releaseDocument();
    await streaming.locator('#main .luach-menu').waitFor({ state: 'visible' });
    assert.equal(await streaming.evaluate(() => window.unfinishedButtons), false);
    assert.equal(await streaming.locator('.luach-next').isVisible(), true);
    await streamContext.close();
    console.log('Streamed HTML: the buttons first appear with the complete opening view');
    // A saved page older than its public opening window must never quote an old time.
    documentOverride = base;
    const staleContext = await browser.newContext({ serviceWorkers: 'block' });
    await staleContext.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const stale = await staleContext.newPage();
    await stale.clock.setFixedTime(new Date('2099-01-01T14:00:00Z'));
    await stale.route('**/js/luach.js?*', route => route.abort());
    await stale.goto(origin + '/');
    assert.equal(await stale.locator('.luach-next').count(), 0);
    assert.equal(await stale.locator('[data-community-calendar]').isVisible(), true);
    assert.match(await stale.locator('.luach-home-date').innerText(), /January 1/);
    await staleContext.close();
    assert.deepEqual(errors, []);
    console.log('Expired schedule stays hidden. Screenshots: ' + screenshots);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
