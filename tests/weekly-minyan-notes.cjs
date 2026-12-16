// Real local weekly page and future generated schedules, without production requests.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist'), output = '/workspace/artifacts/weekly-minyan-notes';
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  fs.mkdirSync(output, { recursive: true }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, errors = [], checks = [];
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  try {
    for (const width of [320, 375, 393, 655, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.clock.install({ time: new Date('2026-12-16T13:00:00Z') });
      await page.goto(origin + '/week/'); await page.locator('.weekly-reader').waitFor();
      await page.locator('.reader-nav button').last().click();
      const sunday = page.locator('.reader-agenda-day').filter({ hasText: 'Tenth of Teves' });
      await sunday.waitFor(); await sunday.evaluate(node => { node.open = true; });
      await page.evaluate(() => document.fonts.ready);
      const first = sunday.locator('[data-reader-clock="6:40"]'), note = first.locator('.reader-time-note');
      assert.equal(await note.innerText(), 'סליחות קודם שחרית');
      assert.equal(await sunday.locator('.reader-time-note').count(), 1, 'Only the first minyan carries this note');
      assert.match(await first.getAttribute('aria-label'), /סליחות קודם שחרית/);
      const bounds = await first.evaluate(button => {
        const box = button.getBoundingClientRect(), digits = button.querySelector('.reader-digits').getBoundingClientRect(), note = button.querySelector('.reader-time-note').getBoundingClientRect();
        const next = button.parentElement.querySelector('[data-reader-clock="7:00"]').getBoundingClientRect();
        return { box: box.toJSON(), digits: digits.toJSON(), note: note.toJSON(), next: next.toJSON(), pageWidth: document.documentElement.scrollWidth, viewport: innerWidth };
      });
      assert(bounds.note.top >= bounds.digits.bottom - 1, 'The note is below 6:40');
      assert(Math.abs((bounds.note.left + bounds.note.right - bounds.digits.left - bounds.digits.right) / 2) < 2, 'The note is centered under its own clock');
      assert(bounds.note.left >= bounds.box.left - 1 && bounds.note.right <= bounds.box.right + 1);
      if (Math.abs(bounds.box.top - bounds.next.top) < 2) assert(bounds.note.right <= bounds.next.left - 4, 'The note stays clear of 7:00');
      assert(bounds.pageWidth <= bounds.viewport, JSON.stringify(bounds));
      if (width === 375) await sunday.screenshot({ path: path.join(output, 'sunday-640-375.png') });
      await first.click(); await page.locator('.reader-room-dialog[open]').waitFor();
      assert.equal(await page.locator('#reader-room-title').innerText(), 'Main Bais Medrash');
      await page.getByRole('button', { name: 'Close room details' }).click();
      checks.push({ width, note: bounds.note, next: bounds.next });
      if (width === 393) {
        const future = await page.evaluate(async () => {
          const [{ buildAsaraBTevesPoster }, { dateFromSerial }, { excelWeekday }, { buildAutomaticCharts }, { resolveSettings }, { loadTables }, { renderWeeklyReader, readerWeekIndex }] = await Promise.all([
            import('/js/posters/asarabteves.js'), import('/js/zmanim/solar.js'), import('/js/hebrew-calendar.js'), import('/js/publish.js'), import('/js/settings.js'), import('/js/data-loader.js'), import('/js/ui/weekly-reader.js'),
          ]);
          const config = await (await fetch('/data/published.json')).json(), tables = await loadTables(), checks = [];
          for (const [year, earlySunrise] of [[5788, false], [5795, false], [5805, false], [5787, true]]) {
            const settings = { ...resolveSettings(config.settings), ...(earlySunrise ? { latitude: 0 } : {}) };
            const poster = buildAsaraBTevesPoster(year, settings), now = new Date(dateFromSerial(poster.span.from - 1).toISOString().slice(0, 10) + 'T12:00:00Z');
            const state = buildAutomaticCharts({ ...config, settings }, tables, now), index = readerWeekIndex(state), showing = poster.span.from + 7 - excelWeekday(poster.span.from);
            const host = document.createElement('div'); document.getElementById('main').append(host);
            renderWeeklyReader(host, { showing, index, state, settings, serials: [...index.keys()].sort((a, b) => a - b), onSerialChange: () => {}, now });
            const expected = poster.sets.find(set => set.calc === 'shacharis').lines.flat().filter(time => time.timeNote).map(time => time.timeNote);
            const actual = [...host.querySelectorAll('.reader-time-note')].map(note => note.textContent);
            checks.push({ year, earlySunrise, expected, actual }); host.remove();
          }
          return checks;
        });
        for (const check of future) assert.deepEqual(check.actual, check.expected, JSON.stringify(check));
        checks.push(...future);
      }
      await context.close();
    }
    assert.deepEqual(errors, []); console.log(JSON.stringify({ checks, errors, output }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
