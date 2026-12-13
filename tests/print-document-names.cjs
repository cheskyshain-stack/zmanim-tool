const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const server = http.createServer((req, res) => {
  if (req.url === '/__print-test__') {
    res.setHeader('Content-Type', 'text/html');
    return res.end('<!doctype html><title>Admin test</title><body><button id="print-btn">Print</button></body>');
  }
  let file = path.resolve(root, '.' + req.url.split('?')[0]);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
const checkButton = async (page, selector, expected) => {
  const original = await page.title();
  await page.evaluate(() => { window.print = () => {
    window.capturedPrintTitle = document.title;
    dispatchEvent(new Event('beforeprint'));
  }; });
  await page.locator(selector).click();
  if (await page.locator('.chart-print-dialog[open]').count()) await page.locator('[data-print-confirm]').click();
  const title = await page.title();
  assert.equal(title, await page.evaluate(() => window.capturedPrintTitle));
  if (typeof expected === 'string') assert.equal(title, expected);
  else assert.match(title, expected);
  assert(!title.endsWith('.pdf'), 'The browser adds the file extension');
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  assert.equal(await page.title(), original, 'The ordinary tab title returns after printing');
  return title;
};
const checkPdf = async (page, expected, count) => {
  const original = await page.title();
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const info = execFileSync('pdfinfo', ['-'], { input: pdf, encoding: 'utf8' });
  assert.equal(info.match(/^Title:\s*(.+)$/m)?.[1], expected, 'Native PDF metadata uses the selected document name');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, count);
  assert.equal(await page.title(), original);
};
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const errors = [], checks = [];
  try {
    const lifecycle = await browser.newPage();
    await lifecycle.goto(origin + '/__print-test__');
    const result = await lifecycle.evaluate(async () => {
      const { printDocumentName, printDocument, setPrintPage } = await import('/js/ui/print-page.js');
      const states = [];
      window.print = () => dispatchEvent(new Event('beforeprint'));
      let year = 5787;
      setPrintPage('letter portrait', () => printDocumentName('ותן טל ומטר', year));
      printDocument(); states.push(document.title);
      dispatchEvent(new Event('afterprint')); states.push(document.title);
      year = 5788;
      dispatchEvent(new Event('beforeprint')); states.push(document.title);
      dispatchEvent(new Event('afterprint')); states.push(document.title);
      printDocument('Another document 2026'); states.push(document.title);
      document.title = 'A different page';
      dispatchEvent(new Event('afterprint')); states.push(document.title);
      printDocument(); setPrintPage('letter landscape'); states.push(document.title);
      window.print = () => { throw new Error('print unavailable'); };
      try { printDocument('Failed job'); } catch {}
      states.push(document.title);
      return { states, safe: printDocumentName(' Test: a/b\\c?*.pdf', 5787),
        deduplicated: printDocumentName('Chanukah תשפ״ז', 5787) };
    });
    assert.deepEqual(result.states, ['ותן טל ומטר תשפ״ז', 'Admin test', 'ותן טל ומטר תשפ״ח', 'Admin test',
      'Another document 2026', 'A different page', 'A different page', 'A different page']);
    assert.equal(result.safe, 'Test a b c תשפ״ז');
    assert.equal(result.deduplicated, 'Chanukah תשפ״ז');
    await lifecycle.close(); checks.push('native title lifecycle and filename characters');

    for (const width of [375, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
      await context.addInitScript(() => {
        localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
        localStorage.setItem('zmanim-nocount', '1');
        localStorage.setItem('zmanim-poster-bar-v1', JSON.stringify({ year: 5787, sheet: 'talumatar', design: 'new', margin: 0.2, marginDefault: 0.15 }));
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/admin/#posters/talumatar');
      await page.locator('.is-rain-notice').waitFor(); await settle(page);
      for (const design of ['new', 'old']) {
        await page.locator('label[for=poster-design-' + design + ']').click(); await settle(page);
        await checkButton(page, '#print-btn', 'ותן טל ומטר תשפ״ז');
        await checkPdf(page, 'ותן טל ומטר תשפ״ז', 1);
      }
      await page.locator('#poster-year').selectOption('5788'); await settle(page);
      await checkButton(page, '#print-btn', 'ותן טל ומטר תשפ״ח');
      await checkPdf(page, 'ותן טל ומטר תשפ״ח', 1);
      await page.locator('#poster-year').selectOption('5787');
      await page.locator('label[for=poster-design-new]').click();
      await page.locator('[data-job-action=page]').first().click();
      await page.locator('[data-add-group]').selectOption('עשרה בטבת');
      await page.locator('.special-add-page button[type=submit]').click(); await settle(page);
      const mixedName = await checkButton(page, '#print-btn', /ותן טל ומטר \+ עשרה בטבת.*תשפ״ז$/);
      await checkPdf(page, mixedName, 2);
      checks.push({ width, name: 'selected page/year, both designs and mixed native PDFs' });

      await page.goto(origin + '/admin/#posters/category/roshchodesh');
      await page.locator('#print-btn').waitFor(); await settle(page);
      await checkButton(page, '#print-btn', 'All Rosh Chodesh תשפ״ז');

      await page.goto(origin + '/schedules/?website-preview=2026-11-29T15%3A00%3A00.000Z');
      await page.locator('.is-rain-notice').waitFor(); await settle(page);
      await checkButton(page, '#sheet-print', /ותן טל ומטר תשפ״ז/);
      checks.push({ width, name: 'collection and congregation schedule names' });

      await page.clock.setFixedTime(new Date('2026-12-07T17:00:00Z'));
      await page.goto(origin + '/chart/');
      await page.locator('[data-chart-previous] .page').first().waitFor(); await settle(page);
      const current = await checkButton(page, '#print-btn', /^Zmanim .*2026.*תשפ״ז$/);
      const previous = await checkButton(page, '#chart-previous-print', /^Zmanim .*2026.*תשפ״ז$/);
      assert.notEqual(current, previous, 'Current and previous charts use their own date ranges');
      await checkPdf(page, current, 2);
      checks.push({ width, name: 'current and previous chart print buttons and browser print' });

      await page.evaluate(async () => {
        const { renderSheet } = await import('/js/ui/sheet-view.js');
        const { loadPublished } = await import('/js/publish.js');
        const state = await loadPublished({ automatic: true });
        const sheet = state.sheets.find(sheet => sheet.season === 'choref' && sheet.hebrewYear === 5787);
        renderSheet(document.querySelector('main'), state, sheet, () => {});
      });
      await settle(page);
      await checkButton(page, '#print-btn', 'שבת חורף תשפ״ז');
      await page.evaluate(async () => {
        const { renderWeek } = await import('/js/ui/week-view.js');
        const { loadPublished } = await import('/js/publish.js');
        renderWeek(document.querySelector('main'), await loadPublished({ automatic: true }), () => {});
      });
      await settle(page);
      await page.locator('.week-print-panel').evaluate(el => el.open = true);
      await checkButton(page, '#print-btn', /^Weekly zmanim - .+ תשפ״ז$/);
      await checkButton(page, '#week-print-rest', 'Weekly schedules תשפ״ז');
      checks.push({ width, name: 'saved and weekly chart names' });
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
