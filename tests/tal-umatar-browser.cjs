const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist'), output = process.env.TAL_UMATAR_OUTPUT;
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + req.url.split('?')[0]);
  if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors = [], checks = [];
  if (output) fs.mkdirSync(output, { recursive: true });
  try {
    for (const width of [320, 375, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
      await context.addInitScript(() => {
        localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
        localStorage.setItem('zmanim-nocount', '1');
        if (!localStorage.getItem('zmanim-poster-bar-v1')) localStorage.setItem('zmanim-poster-bar-v1', JSON.stringify({ year: 5787, sheet: 'talumatar', design: 'new', margin: 0.2, marginDefault: 0.15 }));
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      const settle = () => page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      const check = async (design, lines) => {
        await settle();
        const notice = page.locator('.poster.is-rain-notice');
        assert.deepEqual(await notice.locator('.rain-notice p').allTextContents(), lines);
        const hebrewNight = lines.includes('מוצאי שבת');
        assert.equal(await notice.locator('.rain-night').getAttribute('lang'), hebrewNight ? 'he' : 'en');
        assert.equal(await notice.locator('.rain-night').getAttribute('dir'), hebrewNight ? 'rtl' : 'ltr');
        const stackedNight = design === 'new' && hebrewNight;
        assert.deepEqual(await notice.locator('.rain-night > span').allTextContents(), stackedNight ? ['מוצאי', 'שבת'] : []);
        if (stackedNight) {
          const words = await notice.locator('.rain-night > span').evaluateAll(nodes => nodes.map(node => {
            const range = document.createRange(); range.selectNodeContents(node); const r = range.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, center: r.left + r.width / 2 };
          }));
          assert(words[0].bottom < words[1].top, 'The two words occupy distinct lines');
          assert(Math.abs(words[0].center - words[1].center) < 1, 'Both lines stay centered');
        }
        assert.equal(await notice.locator('.page-header .header-icon').count(), design === 'new' ? 1 : 0);
        assert.equal(await notice.locator('.poster-rule').count(), design === 'old' ? 1 : 0);
        assert.equal(await notice.locator('.rain-footer').count(), design === 'new' ? 1 : 0);
        assert.equal(await page.locator('#poster-break-even,#poster-break-day').count(), 0);
        const metrics = await notice.evaluate(sheet => {
          const rect = sheet.getBoundingClientRect(), css = getComputedStyle(sheet), zoom = rect.width / sheet.offsetWidth;
          const boxes = [...sheet.querySelectorAll('.rain-notice p,.rain-footer p')].map(line => {
            const range = document.createRange(); range.selectNodeContents(line); return range.getBoundingClientRect();
          });
          const words = sheet.querySelector('.rain-words'), range = document.createRange(); range.selectNodeContents(words);
          const highlight = words.getBoundingClientRect(), text = range.getBoundingClientRect();
          const footer = sheet.querySelector('.rain-footer');
          return { width: sheet.offsetWidth, height: sheet.offsetHeight,
            highlightPadding: (highlight.width - text.width) / zoom,
            footerGap: footer ? (footer.getBoundingClientRect().top - highlight.bottom) / zoom : null,
            overflow: sheet.scrollWidth > sheet.clientWidth || sheet.scrollHeight > sheet.clientHeight,
            outside: boxes.some(box => box.left < rect.left + parseFloat(css.paddingLeft) * zoom - 1
              || box.right > rect.right - parseFloat(css.paddingRight) * zoom + 1
              || box.bottom > rect.bottom - parseFloat(css.paddingBottom) * zoom + 1),
            overlap: boxes.some((box, i) => i && box.top < boxes[i - 1].bottom),
            framed: getComputedStyle(sheet, '::before').content !== 'none',
            rule: !!sheet.querySelector('.page-header') && parseFloat(getComputedStyle(sheet.querySelector('.page-header')).borderBottomWidth) > 0 };
        });
        assert.equal(metrics.width, 816); assert.equal(metrics.height, 1056);
        assert(!metrics.overflow && !metrics.outside && !metrics.overlap, JSON.stringify({ width, design, metrics }));
        assert.equal(metrics.framed, design === 'old');
        if (design === 'new') {
          assert(metrics.rule);
          assert(metrics.highlightPadding >= 20 && metrics.highlightPadding <= 26, 'Highlight hugs the text: ' + JSON.stringify(metrics));
          assert(metrics.footerGap > 12, 'Footer stays clear of the notice');
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        return notice;
      };
      const print = async (name, lines, count = 1) => {
        await page.emulateMedia({ media: 'print' }); await settle();
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, count);
        assert((pdf.toString('latin1').match(/\/MediaBox \[[^\]]+\]/g) || []).every(box => box === '/MediaBox [0 0 612 792]'));
        const text = execFileSync('pdftotext', ['-raw', '-', '-'], { input: pdf, encoding: 'utf8' });
        for (const line of lines.filter(line => /^[A-Za-z]/.test(line))) assert(text.replace(/\s+/g, ' ').includes(line));
        if (lines.includes('מוצאי שבת')) {
          assert(!/Motzai|Shabbos/.test(text), 'The starting night is printed in Hebrew');
          const plain = text.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
          for (const word of ['מוצאי', 'שבת']) assert(plain.includes(word) || plain.includes([...word].reverse().join('')), 'Hebrew starting-night wording reaches paper');
        }
        if (await page.locator('.rain-footer').count()) {
          assert(text.includes('Bais Medrash of Lakewood Commons') && text.includes('44 Coles Way Lakewood, NJ 08701'), 'The standard shul footer reaches paper');
        }
        assert(!/A reminder|Beginning with|Please remember|Shemoneh|December|2026|לברכה/.test(text), 'Only the original notice wording reaches paper');
        if (output) fs.writeFileSync(path.join(output, width + '-' + name + '.pdf'), pdf);
        await page.emulateMedia({ media: 'screen' }); await settle();
        checks.push({ width, name, pages: count });
      };
      const thisYear = ['Starting', 'מוצאי שבת', 'ותן טל ומטר'];
      await page.goto(origin + '/admin/#posters/talumatar');
      await page.locator('.is-rain-notice').waitFor();
      assert.equal(await page.locator('#poster-group').inputValue(), 'ותן טל ומטר');
      assert.equal(await page.locator('#poster-group optgroup[label="Other schedules"] option[value="ותן טל ומטר"]').count(), 1);
      for (const design of ['new', 'old']) {
        await page.locator('label[for=poster-design-' + design + ']').click();
        const notice = await check(design, thisYear);
        if (output) await notice.screenshot({ path: path.join(output, width + '-' + design + '.png') });
        await print(design, thisYear);
      }
      await page.locator('label[for=poster-design-new]').click();
      await page.locator('#poster-year').selectOption('5786');
      await check('new', ['Starting', 'Thursday night', "(אור ליום ו')", 'ותן טל ומטר']);
      await page.locator('label[for=poster-design-old]').click();
      await check('old', ['Starting', 'Thursday night', "(אור ליום ו')", 'ותן טל ומטר']);
      await page.locator('label[for=poster-design-new]').click();
      for (const year of ['5787', '5788']) {
        await page.locator('#poster-year').selectOption(year);
        await page.locator('.special-print-settings').evaluate(el => el.open = true);
        for (const margin of ['0.15', '0.75']) {
          await page.locator('#poster-margin').selectOption(margin);
          const lines = year === '5787' ? thisYear : ['Starting', 'Sunday night', "(אור ליום ב')", 'ותן טל ומטר'];
          await check('new', lines); await print(year + '-margin-' + margin, lines);
        }
      }
      await page.locator('#poster-year').selectOption('5787');
      await page.locator('label[for=poster-ink-mono]').click(); await settle();
      assert(await page.locator('.is-rain-notice').evaluate(sheet => sheet.classList.contains('is-mono')));
      await page.reload(); await page.locator('.is-rain-notice').waitFor(); await check('new', thisYear);
      await page.locator('[data-job-action=page]').first().click();
      await page.locator('[data-add-group]').selectOption('עשרה בטבת');
      await page.locator('.special-add-page button[type=submit]').click(); await settle();
      await check('new', thisYear);
      await page.emulateMedia({ media: 'print' }); await settle();
      const mixed = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      assert.equal((mixed.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 2);
      await page.emulateMedia({ media: 'screen' });
      await page.goto(origin + '/schedules/?count=off&website-preview=2026-11-29T15%3A00%3A00.000Z');
      await page.locator('.is-rain-notice').waitFor();
      await check('new', thisYear);
      assert.equal(await page.locator('.is-rain-notice [data-time-explain]').count(), 0);
      checks.push({ width, name: 'saved-selection-mixed-job-public', pages: 2 });
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors, output }));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
