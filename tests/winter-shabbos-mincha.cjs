// Serve only the built site. All browser state and output belong to this local test.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const output = process.env.WINTER_MINCHA_OUTPUT || fs.mkdtempSync('/tmp/winter-mincha-');
fs.mkdirSync(output, { recursive: true });
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const serialOf = iso => Date.parse(iso + 'T00:00:00Z') / 86400000 + 25569;
const clocks = text => (text.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || []).sort();
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map(img => img.decode().catch(() => {})));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
async function checkCell(page, host, iso, expected, downstairs) {
  const cell = page.locator(`${host} .cell[data-col="C"][data-serial="${serialOf(iso)}"]:not([data-season="weekday"])`);
  assert.equal(await cell.count(), 1);
  assert.deepEqual(clocks(await cell.innerText()), [...expected].sort());
  assert.deepEqual((await cell.locator('u').allTextContents()).sort(), [...downstairs].sort());
  const fits = await cell.evaluate(el => {
    const bounds = el.closest('td').getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
      && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1);
  });
  assert(fits, 'Every time and underline fits within its cell');
}
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const results = [], errors = [];
  try {
    for (const width of [375, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.addInitScript(() => {
        localStorage.setItem('zmanim-nocount', '1');
        localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
      });
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/admin/#generate');
      await page.locator('label[for=season-choref]').click();
      await page.locator('input[name=hebrewYear]').fill('5787');
      await page.locator('#gen-form button[type=submit]').click();
      await page.locator('#page-form button[type=submit]').click();
      await page.locator('#pages .page').first().waitFor(); await settle(page);
      await checkCell(page, '#pages', '2026-12-12', ['1:20', '3:47', '4:02'], ['4:02']);
      await checkCell(page, '#pages', '2026-12-19', ['1:20', '3:34', '3:49', '4:04'], ['3:34', '4:04']);
      await checkCell(page, '#pages', '2027-03-13', ['1:20', '5:02', '5:17', '5:32'], ['5:02', '5:32']);
      const measurements = await page.locator('#pages .page').evaluateAll(pages => pages.map(page => ({
        width: page.offsetWidth, height: page.offsetHeight,
        font: parseFloat(getComputedStyle(page).getPropertyValue('--sheet-font-size')),
      })));
      assert.equal(measurements.length, 6);
      assert(measurements.every(page => page.width === 1056 && page.height === 816 && page.font >= 9.5));
      const screenClocks = clocks(await page.locator('#pages').innerText());
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 6);
      assert((pdf.toString('latin1').match(/\/MediaBox \[[^\]]+\]/g) || []).every(box => box === '/MediaBox [0 0 792 612]'));
      const pdfText = execFileSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
      assert.deepEqual(clocks(pdfText), screenClocks, 'Native printing retains every clock on all six pages');
      assert.equal((pdfText.match(/44 Coles Way/g) || []).length, 6, 'Each page retains its footer');
      fs.writeFileSync(path.join(output, `winter-5787-${width}.pdf`), pdf);
      await page.screenshot({ path: path.join(output, `admin-${width}.png`), fullPage: true });

      await page.clock.setFixedTime(new Date('2026-12-14T17:00:00Z'));
      await page.goto(origin + '/chart/');
      await page.locator('#chart-host .page').first().waitFor(); await settle(page);
      await checkCell(page, '#chart-host', '2026-12-19', ['1:20', '3:34', '3:49', '4:04'], ['3:34', '4:04']);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: path.join(output, `public-chart-${width}.png`), fullPage: true });

      await page.clock.setFixedTime(new Date('2026-12-19T17:00:00Z'));
      await page.goto(origin + '/week/');
      const added = page.locator('.reader-time[data-reader-clock="3:34"]');
      await added.waitFor(); assert.equal(await added.getAttribute('data-reader-room'), 'Downstairs');
      await added.click(); await page.locator('.reader-room-dialog[open]').waitFor();
      assert.equal(await page.locator('#reader-room-title').innerText(), 'Downstairs');
      await page.locator('.reader-room-close').click();
      await page.screenshot({ path: path.join(output, `weekly-${width}.png`), fullPage: true });

      await page.clock.setFixedTime(new Date('2026-12-19T20:33:00Z'));
      await page.goto(origin + '/'); await page.locator('.luach-next-time').waitFor();
      assert.match(await page.locator('.luach-next-time').first().innerText(), /3:34/);
      assert.equal(await page.locator('.luach-next-where').first().innerText(), 'למטה');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      results.push({ width, measurements, selectableClocks: screenClocks.length, downstairs: '3:34' });
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ results, output }, null, 2));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
