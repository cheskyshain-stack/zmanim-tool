const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist'), output = process.env.WEEKLY_NAV_OUTPUT;
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + req.url.split('?')[0]);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const dayMs = 86400000;
const dateOf = serial => new Date((serial - 25569) * dayMs);
const serialOf = date => Date.parse(date) / dayMs + 25569;
const weekOf = serial => serial + 6 - dateOf(serial).getUTCDay();
const heading = serial => 'Week of ' + dateOf(serial - 6).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const fixtures = [
  ['2026-11-30T17:00:00Z', 1],
  ['2026-12-07T17:00:00Z', 2],
  ['2026-12-14T17:00:00Z', 1],
  ['2026-09-21T16:00:00Z', 1],
  ['2026-09-28T16:00:00Z', 2],
  ['2026-10-05T16:00:00Z', 1],
  ['2027-04-21T16:00:00Z', null],
  ['2029-12-10T17:00:00Z', null],
];
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const checks = [], errors = [];
  if (output) fs.mkdirSync(output, { recursive: true });
  try {
    for (const width of [375, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.addInitScript(() => localStorage.setItem('zmanim-nocount', '1'));
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      for (const [date, chartCount] of fixtures) {
        await page.clock.setFixedTime(new Date(date));
        await page.goto(origin + '/chart/');
        await page.locator('#chart-host .page').first().waitFor();
        // Read the chart's displayed date ranges, including its Weekday page's tail.
        const labels = await page.locator('#chart-host .week-nav-when').evaluateAll(nodes => nodes.map(node =>
          [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent).join('').trim()));
        if (chartCount !== null) assert.equal(labels.length, chartCount);
        const lastVisibleWeek = Math.max(...labels.map(label => weekOf(serialOf(label.split(' to ').at(-1) + ' UTC'))));
        await page.goto(origin + '/week/'); await page.locator('.weekly-reader').waitFor();
        const current = await page.evaluate(async () => {
          const { loadPublished } = await import('/js/publish.js'), { resolveSettings } = await import('/js/settings.js');
          const { currentReaderWeek } = await import('/js/ui/week-view.js');
          const state = await loadPublished({ automatic: true });
          return currentReaderWeek(state, resolveSettings(state.settings));
        });
        assert(current <= lastVisibleWeek, 'The current week is within the displayed charts for this fixture');
        assert.equal(await page.locator('.reader-heading p').textContent(), heading(current));
        assert(await page.locator('#reader-prev').isDisabled(), 'Past weeks remain unavailable');
        if (date.startsWith('2026-11-30')) {
          assert(await page.locator('#reader-next').isEnabled(), 'The screenshot week can reach the final charted week');
          assert.equal(heading(lastVisibleWeek), 'Week of Dec 6');
          if (output) await page.screenshot({ path: path.join(output, width + '-next-enabled.png'), fullPage: true });
        }
        const visited = [current];
        for (let next = current + 7; next <= lastVisibleWeek; next += 7) {
          assert(await page.locator('#reader-next').isEnabled(), date + ': Next reaches every week on the visible charts');
          await page.locator('#reader-next').click();
          assert.equal(await page.locator('.reader-heading p').textContent(), heading(next));
          assert.equal(await page.locator('a.schedule-link[href="/chart/"]').count(), 1, 'Holiday gaps retain their chart link');
          assert(await page.locator('#reader-prev').isEnabled());
          visited.push(next);
        }
        assert.equal(visited.at(-1), lastVisibleWeek);
        assert(await page.locator('#reader-next').isDisabled(), 'Navigation stops at the final visible chart week');
        if (visited.length > 1) {
          await page.locator('#reader-prev').click();
          assert.equal(await page.locator('.reader-heading p').textContent(), heading(lastVisibleWeek - 7));
        }
        await page.locator('#reader-today').click();
        assert.equal(await page.locator('.reader-heading p').textContent(), heading(current));
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        if (date.startsWith('2026-11-30')) {
          const edgeCases = await page.evaluate(async ({ lastVisibleWeek, current }) => {
            const { loadPublished } = await import('/js/publish.js'), { resolveSettings } = await import('/js/settings.js');
            const { renderWeek } = await import('/js/ui/week-view.js'), { liveChartRange } = await import('/js/ui/chart-view.js');
            const { unlockNav } = await import('/js/ui/nav-helpers.js');
            const state = await loadPublished({ automatic: true }), settings = resolveSettings(state.settings);
            const host = document.querySelector('#week-host');
            renderWeek(host, state, () => {}, lastVisibleWeek + 7, { luach: true });
            const stale = host.querySelector('.reader-heading p').textContent;
            const sheet = state.sheets.find(sheet => sheet.season === 'choref' && sheet.hebrewYear === 5787);
            const weekday = state.sheets.find(item => item.linkedSheetId === sheet.id);
            const first = sheet.weeks[0];
            const only = { ...state, sheets: [
              { ...sheet, weeks: [first], pageSizes: [1] },
              { ...weekday, weeks: [first, { ...first, serial: first.serial + 4 }], pageSizes: [2] },
            ] };
            const midweek = liveChartRange(only, settings);
            const empty = liveChartRange({ ...state, sheets: [] }, settings);
            renderWeek(host, state, () => {}, lastVisibleWeek);
            const adminNext = !host.querySelector('#week-next').disabled;
            unlockNav();
            renderWeek(host, state, () => {}, lastVisibleWeek, { luach: true });
            return { stale, midweekUntil: midweek.until, expectedMidweekUntil: first.serial + 8, empty, adminNext,
              unlockedNext: !host.querySelector('#reader-next').disabled };
          }, { lastVisibleWeek, current });
          assert.equal(edgeCases.stale, heading(current), 'An out-of-range selection returns to This week');
          assert.equal(edgeCases.midweekUntil, edgeCases.expectedMidweekUntil, 'Midweek rows include their full reader week');
          assert.equal(edgeCases.empty, null);
          assert(edgeCases.adminNext && edgeCases.unlockedNext, 'Admin and secret-unlocked browsing retain their full range');
        }
        checks.push({ width, date, charts: labels, visited: visited.map(serial => dateOf(serial).toISOString().slice(0, 10)) });
      }
      await context.close();
    }
    // The minute refresh expands Next as soon as the next chart is released.
    const context = await browser.newContext({ viewport: { width: 393, height: 950 }, reducedMotion: 'reduce' });
    await context.addInitScript(() => localStorage.setItem('zmanim-nocount', '1'));
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/week/'); await page.locator('.weekly-reader').waitFor();
    const boundary = await page.evaluate(async () => {
      const { loadPublished } = await import('/js/publish.js'), { resolveSettings } = await import('/js/settings.js');
      const { weekEndsMins } = await import('/js/upcoming.js'), { excelSerial } = await import('/js/zmanim/solar.js');
      const { websitePreviewInstant } = await import('/js/website-clock.js');
      const state = await loadPublished({ automatic: true }), settings = resolveSettings(state.settings);
      const minute = Math.ceil(weekEndsMins(excelSerial(new Date('2026-12-05T00:00:00Z')), state, settings));
      return websitePreviewInstant('2026-12-05', String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0'), settings.timezone.id).instant.toISOString();
    });
    await page.clock.install({ time: new Date(Date.parse(boundary) - 30000) });
    await page.goto(origin + '/week/'); await page.locator('.weekly-reader').waitFor();
    await page.locator('#reader-next').click();
    assert(await page.locator('#reader-next').isDisabled());
    await page.clock.fastForward(61000); await page.clock.runFor(100);
    assert(await page.locator('#reader-next').isEnabled(), 'The released chart adds its weeks without a reload');
    await page.locator('#reader-next').click();
    assert.equal(await page.locator('.reader-heading p').textContent(), 'Week of Dec 13');
    await context.close();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, releaseRollover: true, errors }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
