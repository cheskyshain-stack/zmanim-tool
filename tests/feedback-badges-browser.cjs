// Browser checks use an isolated service and synthetic notes only.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { randomUUID } = require('node:crypto'), { chromium } = require('playwright');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const root = path.resolve(__dirname, '../dist'), output = '/workspace/artifacts/feedback-badges';
  fs.mkdirSync(output, { recursive: true });
  let fixture, browser, page, stage = 'setup';
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    let file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port, key = 'lakewood-commons-calendar-session-v1';
  fixture = await createMessagesFixture(origin); await fixture.pause(); fixture.endpoint = (await fixture.backend.ready).origin;
  const { backend, owner, viewer, call } = fixture, errors = [], checks = [];
  let expected = 35;
  try {
    for (let index = 0; index < expected; index++) {
      const response = await backend.dispatchFetch(fixture.endpoint + '/api/feedback', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.' + (index + 1) }, body: JSON.stringify({ id: randomUUID(), message: 'Synthetic suggestion ' + index }) });
      assert.equal(response.status, 201);
    }
    browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
    const contextFor = async (width, session) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(({ key, session }) => {
        localStorage.setItem('zmanim-nocount', '1');
        if (session) localStorage.setItem(key, JSON.stringify(session));
        if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true, configurable: true });
      }, { key, session: session || null });
      await context.route('**/*', route => {
        const url = route.request().url();
        return url.startsWith(origin + '/') || url.startsWith(fixture.endpoint + '/') ? route.continue() : route.abort();
      });
      return context;
    };
    const openHome = async () => {
      await page.goto(origin + '/'); await page.locator('#main[data-home-ready="1"]').waitFor();
      if (await page.locator('.luach-announce[open]').count()) await page.locator('.luach-announce-close').click();
    };
    const countIs = async number => {
      await page.waitForFunction(number => {
        const target = document.querySelector('[data-home-tools],[data-tools-feedback]');
        const label = target?.matches('[data-home-tools]') ? 'My tools' : 'Comments and suggestions';
        return target?.getAttribute('aria-label') === `${label}, ${number} unread suggestion${number === 1 ? '' : 's'}`;
      }, number);
      assert.equal(await page.locator('[data-home-tools] .site-feedback-count,[data-tools-feedback] .site-feedback-count').innerText(), number > 99 ? '99+' : String(number));
      assert.equal(await page.locator('[data-site-info] .site-feedback-count,[data-site-feedback] .site-feedback-count').count(),0,'Info contains no administrative unread counts');
    };
    const overflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.luach-info-content')].every(el => el.scrollWidth <= el.clientWidth + 1)), 'No horizontal overflow');
    for (const width of [320, 375, 1440]) {
      stage = 'owner-' + width;
      const context = await contextFor(width, owner); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      if (width === 320) await page.clock.install();
      const summaryRequests = [], bodies = [];
      page.on('request', request => { if (request.url().includes('/api/feedback/summary')) summaryRequests.push(request); });
      page.on('response', async response => { if (response.url().includes('/api/feedback/summary') && response.ok()) bodies.push(await response.json()); });
      await openHome(); await countIs(expected); await overflow();
      assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null, 'Counting alone does not pin a remembered login');
      if (width === 320) {
        assert.equal((await call('/api/feedback', 'POST', { id: randomUUID(), message: 'Synthetic later suggestion' })).status, 201);
        expected++;
        await page.clock.fastForward(61000); await countIs(expected);
      }
      assert(summaryRequests.every(request => request.method() === 'GET' && request.headers().authorization === 'Bearer ' + owner.token));
      assert.equal(await page.locator('[data-feedback-form]').count(), 0, 'Counting does not load the form');
      await page.screenshot({ path: path.join(output, 'home-' + width + '.png') });
      await page.locator('[data-site-info]').click();
      assert.equal(await page.locator('[data-site-feedback] .site-feedback-count').count(),0);
      await page.locator('[data-site-feedback]').click(); await page.locator('[data-feedback-form]').waitFor();
      assert.equal(await page.locator('[data-feedback-inbox-panel],[data-feedback-view],.site-feedback-card').count(),0,'Even owners can only write in Info');
      await page.locator('.luach-info-dialog').screenshot({ path: path.join(output, 'info-' + width + '.png') });
      await page.keyboard.press('Escape'); assert(await page.locator('[data-site-info]').evaluate(el => el === document.activeElement));
      await page.locator('[data-home-tools]').click(); await countIs(expected); await page.locator('[data-tools-feedback]').click();
      await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
      const inbox = page.frameLocator('.luach-tool-frame.is-current'); await inbox.locator('.site-feedback-card').first().waitFor();
      assert.equal(await inbox.locator('[data-feedback-form],[data-feedback-view]').count(),0,'Only received notes appear in the Tools inbox');
      assert.equal((await call('/api/feedback/summary', 'GET', null, owner.token)).body.unread, expected, 'Opening Info or the inbox does not mark notes read');
      const read = inbox.locator('[data-feedback-read]').first();
      await read.scrollIntoViewIfNeeded(); const before = await read.boundingBox();
      await read.click(); await countIs(expected - 1);
      const after = await read.boundingBox(); assert(Math.abs(before.y - after.y) < 2, 'Badge refresh preserves the clicked control position');
      assert(await read.evaluate(el => el === document.activeElement), 'Badge refresh preserves focus');
      await read.click(); await countIs(expected);
      page.once('dialog', dialog => dialog.accept()); await inbox.locator('[data-feedback-delete]').first().click();
      expected--; await countIs(expected); await overflow();
      assert(bodies.every(body => Object.keys(body).sort().join(',') === 'total,unread'), 'Homepage requests aggregates only');
      await page.getByRole('link',{name:'Back to My tools',exact:true}).click(); await countIs(expected);
      await page.getByRole('link',{name:'Back to Home',exact:true}).click(); await countIs(expected);
      if (width === 375) {
        await page.route(fixture.endpoint + '/api/feedback/summary', route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': origin }, json: { error: 'Synthetic service outage' } }));
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(() => !document.querySelector('.site-feedback-count'));
        await page.unroute(fixture.endpoint + '/api/feedback/summary');
        await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await countIs(expected);
        await page.route(fixture.endpoint + '/api/feedback/summary', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': origin }, json: { total: 120, unread: 120 } }));
        await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await countIs(120);
        await page.unroute(fixture.endpoint + '/api/feedback/summary');
        await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await countIs(expected);
        await page.locator('[data-site-info]').click(); await page.locator('[data-site-feedback]').click();
        await page.locator('[name=message]').fill('Synthetic owner note'); await page.locator('[type=submit]').click();
        expected++; await countIs(expected);
      }
      checks.push(stage); await context.close();
    }
    stage = 'tools-navigation';
    {
      const context = await contextFor(375, owner); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      const toolsCountIs = async number => {
        await page.waitForFunction(number => document.querySelector('[data-tools-feedback]')?.getAttribute('aria-label') === `Comments and suggestions, ${number} unread suggestion${number === 1 ? '' : 's'}`, number);
        assert.equal(await page.locator('[data-tools-feedback] .site-feedback-count').innerText(), String(number));
      };
      await openHome(); await countIs(expected);
      assert.equal((await call('/api/feedback', 'POST', { id: randomUUID(), message: 'Suggestion just before entering My tools' })).status, 201); expected++;
      await page.locator('[data-home-tools]').click(); await toolsCountIs(expected);
      assert.equal((await call('/api/feedback/summary', 'GET', null, owner.token)).body.unread, expected, 'The menu count does not mark notes read');
      await overflow(); await page.screenshot({ path: path.join(output, 'my-tools-unread-375.png') });
      const id = randomUUID(), text = 'New suggestion after My tools was opened';
      assert.equal((await call('/api/feedback', 'POST', { id, message: text })).status, 201); expected++;
      await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await toolsCountIs(expected);
      await page.locator('[data-tools-feedback]').click(); await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
      const inbox = page.frameLocator('.luach-tool-frame.is-current'); await inbox.getByText(text, { exact: true }).waitFor();
      assert.equal((await call('/api/feedback/summary', 'GET', null, owner.token)).body.unread, expected, 'Opening the prepared inbox keeps notes unread');
      await inbox.locator('[data-feedback-read="' + id + '"]').click(); expected--; await toolsCountIs(expected);
      await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await toolsCountIs(expected);
      // A direct inbox entry has no parent menu badge until the owner goes back.
      await page.goto(origin + '/tools/?tool=suggestions'); await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
      const direct = page.frameLocator('.luach-tool-frame.is-current');
      const unread = direct.locator('[data-feedback-read][data-read="false"]').first(); await unread.waitFor();
      const deleting = await unread.getAttribute('data-feedback-read'); page.once('dialog', dialog => dialog.accept());
      await direct.locator('[data-feedback-delete="' + deleting + '"]').click(); await direct.locator('[data-id="' + deleting + '"]').waitFor({ state: 'detached' }); expected--;
      await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); await toolsCountIs(expected);
      await page.getByRole('link', { name: 'Back to Home', exact: true }).click(); await countIs(expected);
      checks.push(stage); await context.close();
    }
    stage = 'pinned-viewer-account';
    {
      const context = await contextFor(375, owner);
      await context.addInitScript(({ key, viewer }) => sessionStorage.setItem(key, JSON.stringify(viewer)), { key, viewer });
      page = await context.newPage(); const reads = [];
      page.on('request', request => { if (request.url().includes('/api/feedback/summary')) reads.push(request.url()); });
      await openHome();
      assert.equal(reads.length, 0, 'A valid viewer tab does not adopt an owner login remembered by another tab');
      assert.equal(await page.locator('.site-feedback-count').count(), 0);
      assert.equal(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).token, key), viewer.token);
      checks.push(stage); await context.close();
    }
    for (const session of [null, viewer, { ...viewer, user: { ...viewer.user, role: 'owner' } }]) {
      stage = !session ? 'guest' : session.user.role === 'viewer' ? 'viewer' : 'server-rejects-forged-owner-role';
      const context = await contextFor(375, session); page = await context.newPage();
      const reads = []; page.on('request', request => { if (request.url().includes('/api/feedback/summary')) reads.push(request.url()); });
      const denied = stage === 'server-rejects-forged-owner-role' ? page.waitForResponse(response => response.url().includes('/api/feedback/summary') && response.status() === 403) : null;
      await openHome(); await page.locator('[data-site-info]').click(); await page.locator('[data-site-feedback]').click(); await page.locator('[data-feedback-form]').waitFor();
      assert.equal(await page.locator('.site-feedback-count').count(), 0);
      if (stage !== 'server-rejects-forged-owner-role') assert.equal(reads.length, 0, 'Guest and viewer do not request a private count');
      else await denied;
      checks.push(stage); await context.close();
    }
    stage = 'late-response-after-signout';
    {
      const context = await contextFor(375, owner); page = await context.newPage();
      let release, entered; const ready = new Promise(resolve => entered = resolve);
      await page.route(fixture.endpoint + '/api/feedback/summary', async route => {
        entered(); await new Promise(resolve => release = resolve);
        await route.fulfill({ headers: { 'Access-Control-Allow-Origin': origin }, json: { total: expected, unread: expected } }).catch(() => {});
      });
      await openHome(); await ready;
      await page.evaluate(key => { const oldValue = localStorage.getItem(key); localStorage.removeItem(key); window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null, storageArea: localStorage })); }, key);
      release(); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      assert.equal(await page.locator('.site-feedback-count').count(), 0, 'Late private counts cannot reappear after signout');
      assert.equal(await page.evaluate(key => sessionStorage.getItem(key), key), null);
      checks.push(stage); await context.close();
    }
    stage = 'expiry-and-empty-inbox';
    {
      const context = await contextFor(375, owner); page = await context.newPage(); await openHome(); await countIs(expected);
      await page.evaluate(key => { const session = JSON.parse(localStorage.getItem(key)); session.expires = Date.now() - 1; localStorage.setItem(key, JSON.stringify(session)); window.dispatchEvent(new Event('focus')); }, key);
      await page.waitForFunction(() => !document.querySelector('.site-feedback-count'));
      await context.close();
      let cursor;
      do {
        const result = (await call('/api/feedback' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''), 'GET', null, owner.token)).body;
        for (const note of result.messages) await call('/api/feedback/' + note.id, 'PUT', { read: true }, owner.token);
        cursor = result.nextCursor;
      } while (cursor);
      const empty = await contextFor(375, owner); page = await empty.newPage();
      const loaded = page.waitForResponse(response => response.url().includes('/api/feedback/summary') && response.ok());
      await openHome(); await loaded;
      assert.equal(await page.locator('.site-feedback-count').count(), 0, 'Zero unread notes has no badge');
      await page.locator('[data-site-info]').click(); assert.equal(await page.locator('[data-site-feedback]').getAttribute('aria-label'), null);
      checks.push(stage); await empty.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors, output }));
  } catch (error) {
    console.error('Feedback badge stage:', stage);
    if (page && !page.isClosed()) await page.screenshot({ path: path.join(output, 'failure.png') });
    throw error;
  } finally { await browser?.close(); await fixture.backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
