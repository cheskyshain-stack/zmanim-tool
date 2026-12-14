// Exercise real navigation and the real clipboard while a native modal is open.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../dist'), origin = 'https://install-home.example.test';
const harness = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<script type="module">
import { openCalendarPhoneReminders } from '/js/ui/calendar-phone-reminders.js';
openCalendarPhoneReminders(html => {
  const el = document.createElement('dialog'); el.innerHTML = '<h2></h2>' + html;
  document.body.append(el); el.showModal();
  return { el, title: text => el.querySelector('h2').textContent = text };
}, '', false, 'messages');
</script>`;
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' });
  const errors = [];
  try {
    for (const device of [
      { name: 'desktop', ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/155.0.0.0 Safari/537.36' },
      { name: 'iphone16', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Mobile/15E148 Safari/604.1' },
      { name: 'android', ua: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/155.0.0.0 Mobile Safari/537.36' },
      { name: 'iphone', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 Version/26.1 Mobile/15E148 Safari/604.1' }
    ]) {
      const context = await browser.newContext({ userAgent: device.ua, viewport: { width: 393, height: 852 }, permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block' });
      await context.addInitScript(() => {
        localStorage.setItem('zmanim-nocount', '1'); delete window.PushManager;
        if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { get: () => true });
        const clipboard = navigator.clipboard;
        window.seedClipboard = text => clipboard.writeText(text);
        window.readClipboard = () => clipboard.readText();
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw Error('Clipboard API refused'); } } });
      });
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/_install-test/') return route.fulfill({ contentType: 'text/html', body: harness });
        let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
        if (file !== root && !file.startsWith(root + path.sep)) return route.abort();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ body: fs.readFileSync(file), contentType: ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream' });
      });
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      const openGuide = async platform => {
        await page.goto(origin + '/_install-test/?tab=calendar&private=do-not-copy#invite=do-not-copy');
        await page.locator('summary').click();
        await page.locator('[data-install-device="' + platform + '"]').click();
      };
      for (const platform of ['apple', 'android']) {
        await openGuide(platform);
        const steps = page.locator('[data-install-steps="' + platform + '"]');
        const home = steps.getByRole('link', { name: 'main page', exact: true });
        assert.equal(await home.getAttribute('href'), '/');
        const browserLink = steps.locator('[data-install-browser]'), href = await browserLink.getAttribute('href');
        assert(!href.includes('do-not-copy'));
        if (href === origin + '/') {
          await browserLink.click();
          await page.locator('#main[data-home-ready="1"]').waitFor();
          assert.equal(page.url(), origin + '/', device.name + ' browser fallback actually opens Home');
          await openGuide(platform);
        } else {
          assert.match(href, /^(intent|googlechromes|x-safari-https):/);
          if (href.startsWith('intent:')) {
            assert(href.startsWith('intent://' + new URL(origin).host + '/#Intent;'));
            assert(href.includes('S.browser_fallback_url=' + encodeURIComponent(origin + '/')));
          } else assert.equal(new URL(href).pathname, '/');
          // Keep native OS launches out of headless automation; verify the tap's copy fallback.
          await browserLink.evaluate(el => el.addEventListener('click', event => event.preventDefault(), { once: true }));
          await browserLink.click();
        }
        await page.locator('[data-install-browser-fallback]').evaluate(el => { el.hidden = false; });
        await page.evaluate(url => window.seedClipboard(url), origin + '/calendar/');
        await page.locator('[data-install-copy]').click();
        assert.equal(await page.evaluate(() => window.readClipboard()), origin + '/', device.name + ' real modal copy replaces the stale calendar link');
        assert.equal(await page.locator('[data-install-copy]').innerText(), 'Copied');
        await page.evaluate(() => { document.execCommand = () => false; });
        await page.locator('[data-install-copy]').click();
        const manual = page.locator('[data-install-url]');
        await manual.waitFor(); assert.equal(await manual.inputValue(), origin + '/');
        assert.equal(await manual.evaluate(el => el.selectionEnd - el.selectionStart), (origin + '/').length);
        assert.equal(await page.locator('[data-install-copy]').innerText(), 'Copy link');
        await steps.getByRole('link', { name: 'main page', exact: true }).click();
        await page.locator('#main[data-home-ready="1"]').waitFor();
        assert.equal(page.url(), origin + '/', device.name + ' main-page link actually opens Home');
        const manifest = await page.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
        assert.equal(manifest.id, '/'); assert.equal(new URL(manifest.start_url, origin).pathname, '/');
      }
      await context.close(); console.log(device.name + ': Home links, browser destination and real modal clipboard passed');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
