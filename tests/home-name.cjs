// The Hebrew logo must paint correctly without browser textPath or font shaping.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const name = 'בית מדרש דליקוואוד קאמענס', root = path.resolve(__dirname, '../dist');
const svg = fs.readFileSync(path.join(root, 'assets/shul-name.svg'), 'utf8');
assert(svg.includes('<title>' + name + '</title>'));
assert.match(svg, /viewBox="0 0 600 65"/);
assert(!/<(?:text|textPath|foreignObject|script|image)\b|@font-face|url\(/i.test(svg), 'The logo has no browser text layout or external image/font dependencies');
assert((svg.match(/<path\b/g) || []).length > 10);
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const out = process.env.HOME_NAME_ARTIFACTS || '/workspace/artifacts/iphone-hebrew'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
  const errors = [];
  try {
    for (const width of [320, 375, 393, 430, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 600, deviceScaleFactor: width < 600 ? 3 : 1, serviceWorkers: 'block' });
      await context.addInitScript(() => { localStorage.setItem('zmanim-nocount', '1'); if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { get: () => true }); });
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/'); await page.locator('#main[data-home-ready="1"]').waitFor();
      const logo = page.locator('#main .luach-approved-name');
      await logo.evaluate(async img => { if (!img.complete) await new Promise(resolve => img.addEventListener('load', resolve, { once: true })); await img.decode(); });
      assert.equal(await logo.getAttribute('alt'), name); assert.equal(await logo.getAttribute('width'), '600'); assert.equal(await logo.getAttribute('height'), '65');
      assert.equal(await page.locator('#main textPath').count(), 0);
      const box = await logo.boundingBox(); assert(box.x >= 0 && box.x + box.width <= width, 'The name fits the screen'); assert(Math.abs(box.width / box.height - 600 / 65) < 0.01, 'The curve keeps its proportions');
      const bounds = await logo.evaluate(img => {
        const canvas = document.createElement('canvas'); canvas.width = 600; canvas.height = 65;
        const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, 600, 65);
        const data = ctx.getImageData(0, 0, 600, 65).data;
        let left = 600, right = 0, top = 65, bottom = 0, pixels = 0;
        for (let y = 0; y < 65; y++) for (let x = 0; x < 600; x++) if (data[(y * 600 + x) * 4 + 3] > 100) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); pixels++; }
        return { left, right, top, bottom, pixels };
      });
      assert(bounds.pixels > 2000 && bounds.left > 0 && bounds.right < 599 && bounds.top > 0 && bounds.bottom < 64, 'All glyphs paint with clear margins: ' + JSON.stringify(bounds));
      await page.evaluate(() => document.querySelector('.luach-announce[open]')?.close());
      await logo.screenshot({ path: path.join(out, 'name-' + width + '.png') });
      if (width === 393) await page.screenshot({ path: path.join(out, 'home-iphone.png'), fullPage: true });
      await page.locator('#main .luach-menu a[href="/week/"]').click(); await page.locator('.reader-schedule-links').waitFor(); await page.locator('#main .luach-bar a[href="/"]').click(); await page.locator('#main[data-home-ready="1"]').waitFor();
      assert.equal(await page.locator('#main .luach-approved-name').getAttribute('alt'), name, 'Returning Home uses the same logo');
      await context.close();
    }
    // First paint remains readable with JavaScript off and all webfonts blocked.
    const early = await browser.newContext({ viewport: { width: 393, height: 852 }, javaScriptEnabled: false, serviceWorkers: 'block' });
    await early.route('**/*', route => route.request().url().startsWith(origin + '/') && !/\.woff2?(?:\?|$)/.test(route.request().url()) ? route.continue() : route.abort());
    const page = await early.newPage(); await page.goto(origin + '/');
    const logo = page.locator('#main .luach-approved-name'); assert.equal(await logo.getAttribute('alt'), name);
    assert(await logo.evaluate(img => img.complete && img.naturalWidth === 600), 'The initial HTML does not wait for fonts or scripts');
    await logo.screenshot({ path: path.join(out, 'name-no-fonts-or-js.png') }); await early.close();
    assert.deepEqual(errors, []);
    console.log('PASS fixed Hebrew vector masthead at 320/375/393/430/1280px, accessible exact name, unclipped glyphs, original proportions, Home return and initial HTML without fonts/JavaScript. ' + out);
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
