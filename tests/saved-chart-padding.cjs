// Exercise real saved copies, including pairs made before linkedSheetId was stored.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist');
const output = process.env.CHART_PADDING_OUTPUT || fs.mkdtempSync('/tmp/saved-chart-padding-');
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
const clocks = text => (text.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || []).sort();
const settle = page => page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
});
async function frames(page) {
  return page.evaluate(() => {
    const host = document.querySelector('#pages'), pages = [...host.querySelectorAll('.page')];
    const elements = [host, ...pages], styles = elements.map(element => element.getAttribute('style'));
    try {
      elements.forEach(element => element.style.setProperty('zoom', '1', 'important'));
      return pages.map(page => {
        const box = page.getBoundingClientRect(), css = getComputedStyle(page);
        const table = page.querySelector('table').getBoundingClientRect();
        return { height: box.height, paddingY: parseFloat(css.paddingTop), paddingX: parseFloat(css.paddingLeft),
          top: table.top - box.top, left: table.left - box.left, right: box.right - table.right,
          bottom: box.bottom - [...page.querySelectorAll('table')].at(-1).getBoundingClientRect().bottom };
      });
    } finally {
      elements.forEach((element, index) => styles[index] === null ? element.removeAttribute('style') : element.setAttribute('style', styles[index]));
    }
  });
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('zmanim-app-state-v1')));
function withoutPadding(sheet) {
  const copy = structuredClone(sheet); delete copy.style.paddingY; delete copy.style.paddingX; return copy;
}
(async () => {
  const { buildAutomaticCharts } = await import('../js/publish.js');
  const { alignPageSizesTo } = await import('../js/pagination.js');
  const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/published.json')));
  const tables = Object.fromEntries(['parshaChutz', 'parshaEY', 'parshaNames', 'specialDays'].map((key, index) =>
    [key, JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/' + ['parsha_chutz', 'parsha_ey', 'parsha_names', 'special_days'][index] + '.json')))]));
  const fixtures = ['legacy-pair', 'different-margins', 'weekday-only'].map(kind => {
    const state = buildAutomaticCharts(config, tables, new Date('2026-12-01T12:00:00Z'));
    state.sheets.forEach(sheet => { sheet.style = { ...sheet.style }; sheet.columnWidths = {}; });
    const year = kind === 'different-margins' ? 5787 : 5786;
    const shabbos = state.sheets.find(sheet => sheet.season === 'choref' && sheet.hebrewYear === year);
    const weekday = state.sheets.find(sheet => sheet.linkedSheetId === shabbos.id);
    if (kind === 'legacy-pair') {
      const first = Math.floor(shabbos.weeks.length / 3);
      shabbos.pageSizes = [first, first, shabbos.weeks.length - first * 2];
      weekday.pageSizes = alignPageSizesTo(shabbos.weeks, shabbos.pageSizes, weekday.weeks);
      delete weekday.linkedSheetId;
    }
    Object.assign(weekday.style, { fontFamily: 'David', fontSizePt: 11, headerScale: 0.9 });
    if (kind === 'different-margins') {
      Object.assign(shabbos.style, { paddingY: 0.35, paddingX: 0.5 });
      Object.assign(weekday.style, { paddingY: 0.65, paddingX: 0.7 });
    }
    const primary = kind === 'weekday-only' ? weekday : shabbos;
    primary.overrides = { [primary.weeks[0].serial]: { C: '<u>1:23</u> / 3:44' } };
    const unrelated = state.sheets.find(sheet => sheet.season === 'kayitz' && sheet.hebrewYear === year - 1);
    state.sheets = kind === 'weekday-only' ? [weekday, unrelated] : [shabbos, weekday, unrelated];
    state.rules = []; state.seeded = {}; state.own = [];
    return { kind, state, id: primary.id, targetIds: kind === 'weekday-only' ? [weekday.id] : [shabbos.id, weekday.id],
      count: primary.pageSizes.length * (kind === 'weekday-only' ? 1 : 2) };
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true });
  const results = [], errors = [];
  try {
    for (const width of [375, 1440]) for (const fixture of fixtures) {
      const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce' });
      await context.addInitScript(state => {
        localStorage.setItem('zmanim-nocount', '1');
        localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
        if (!localStorage.getItem('zmanim-app-state-v1')) localStorage.setItem('zmanim-app-state-v1', JSON.stringify(state));
      }, fixture.state);
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/admin/#saved');
      const open = () => page.locator(`.saved-list tr[data-id="${fixture.id}"] .open-btn`).click();
      const initial = await saved(page); await open(); await settle(page);
      assert.deepEqual((await saved(page)).sheets, initial.sheets, 'Opening a saved copy does not change its margins');
      const originalFrames = await frames(page), originalClocks = clocks(await page.locator('#pages').innerText());
      const originalSheets = (await saved(page)).sheets;
      assert.equal(originalFrames.length, fixture.count);
      if (fixture.kind === 'different-margins') {
        assert(await page.locator('#chart-pad-y-original').isEnabled(), 'Reset remains available for the companion margin');
        assert(await page.locator('#chart-pad-x-original').isEnabled());
      }
      await page.locator('#chart-settings-help').evaluate(element => element.open = true);
      const change = async (id, value) => {
        const control = page.locator('#' + id); await control.scrollIntoViewIfNeeded(); await control.focus();
        const before = await control.boundingBox(); await control.selectOption(value); await settle(page);
        const after = await control.boundingBox();
        assert(Math.abs(after.y - before.y) < 1, 'Padding control stays in place');
        assert.equal(await page.evaluate(() => document.activeElement.id), id, 'Keyboard focus stays on the control');
        assert(await page.locator('#chart-settings-help').evaluate(element => element.open));
      };
      const verify = async (y, x) => {
        const current = await saved(page), geometry = await frames(page);
        for (const sheet of current.sheets) {
          const original = originalSheets.find(candidate => candidate.id === sheet.id);
          if (!fixture.targetIds.includes(sheet.id)) { assert.deepEqual(sheet, original); continue; }
          if (y !== null) assert.equal(sheet.style.paddingY, y);
          if (x !== null) assert.equal(sheet.style.paddingX, x);
          assert.deepEqual(withoutPadding(sheet), withoutPadding(original), 'Keep fonts, weeks, overrides and other saved styles');
        }
        assert(geometry.every(frame => Math.abs(frame.height - 816) < 0.01));
        assert(Math.max(...geometry.map(frame => frame.top)) - Math.min(...geometry.map(frame => frame.top)) <= 1);
        if (y !== null) assert(geometry.every(frame => Math.abs(frame.paddingY - y * 96) < 0.01));
        if (x !== null) assert(geometry.every(frame => Math.abs(frame.left - x * 96) < 0.6 && Math.abs(frame.right - x * 96) < 0.6));
        assert.deepEqual(clocks(await page.locator('#pages').innerText()), originalClocks);
        assert(await page.locator('#page-overflow-warning').isHidden());
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        return geometry;
      };
      await change('chart-pad-y', '0.15');
      const narrow = await verify(0.15, null);
      assert(narrow.every((frame, index) => frame.top < originalFrames[index].top - 10), 'Reducing padding moves the printed chart upwards');
      await change('chart-pad-x', '0.15'); await verify(0.15, 0.15);
      for (const [name, margin] of [['small', 0.15], ['large', 0.75]]) {
        if (margin === 0.75) { await change('chart-pad-y', '0.75'); await change('chart-pad-x', '0.75'); }
        await verify(margin, margin);
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, fixture.count);
        const text = execFileSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
        assert.deepEqual(clocks(text), originalClocks, 'Every clock remains selectable in the printed PDF');
        assert.equal((text.match(/44 Coles Way/g) || []).length, fixture.count);
        const boxes = execFileSync('pdftotext', ['-bbox', '-', '-'], { input: pdf, encoding: 'utf8' });
        const words = [...boxes.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)];
        assert(words.length > 100);
        assert(words.every(word => Number(word[1]) >= margin * 72 - 2 && Number(word[3]) <= 792 - margin * 72 + 2
          && Number(word[2]) >= margin * 72 - 2 && Number(word[4]) <= 612 - margin * 72 + 2),
        'Native PDF text stays inside the selected margins on every physical page');
        fs.writeFileSync(path.join(output, `${fixture.kind}-${width}-${name}.pdf`), pdf);
        await page.screenshot({ path: path.join(output, `${fixture.kind}-${width}-${name}.png`), fullPage: true });
      }
      assert(await page.locator('#chart-pad-y-more').isDisabled());
      assert(await page.locator('#chart-pad-x-more').isDisabled());
      await page.locator('#chart-pad-y-less').click(); await settle(page); await verify(0.7, 0.75);
      await page.locator('#chart-pad-x-less').click(); await settle(page); await verify(0.7, 0.7);
      await page.locator('#chart-pad-y-original').click(); await settle(page); await verify(0.35, 0.7);
      await page.locator('#chart-pad-x-original').click(); await settle(page); await verify(0.35, 0.5);
      assert(await page.locator('#chart-pad-y-original').isDisabled()); assert(await page.locator('#chart-pad-x-original').isDisabled());
      const final = await saved(page);
      await page.locator('#back-btn').click(); await open(); await settle(page); await verify(0.35, 0.5);
      await page.reload(); await open(); await settle(page); await verify(0.35, 0.5);
      assert.deepEqual((await saved(page)).sheets, final.sheets, 'Padding persists when reopening and reloading the saved copy');
      results.push({ width, kind: fixture.kind, pages: fixture.count, topBefore: originalFrames[0].top, topAfter: narrow[0].top });
      await context.close();
    }
    assert.deepEqual(errors, []); console.log(JSON.stringify({ results, output }, null, 2));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
