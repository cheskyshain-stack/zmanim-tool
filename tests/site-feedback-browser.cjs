// Real browser and isolated Workerd comments only. No production feedback or accounts.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { randomUUID } = require('node:crypto'), { chromium } = require('playwright');
const { createMessagesFixture } = require('./shul-messages-service.cjs');
(async () => {
  const root = path.resolve(__dirname, '../dist'), output = process.env.FEEDBACK_OUTPUT || '/workspace/artifacts/site-feedback';
  fs.mkdirSync(output, { recursive: true });
  let fixture, browser, page, stage = 'setup', blockApp = false, releaseApp;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    let file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    const serve = () => {
      res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' })[path.extname(file)] || 'application/octet-stream');
      let body = fs.readFileSync(file);
      // Counted members have an analytics module in the head before the app's module.
      // Serve an inert equivalent so tests never send real analytics.
      if (path.extname(file) === '.html') body = body.toString().replace('</head>', '<script type="module" src="https://analytics.example.test/beacon.min.js"></script></head>');
      res.end(body);
    };
    if (blockApp && pathname === '/js/luach.js') releaseApp = serve;
    else serve();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  fixture = await createMessagesFixture(origin); await fixture.pause(); fixture.endpoint = (await fixture.backend.ready).origin;
  const { backend, owner, viewer, call } = fixture, errors = [], posts = [], checks = [];
  try {
    for (let index = 0; index < 31; index++) {
      const response = await backend.dispatchFetch(fixture.endpoint + '/api/feedback', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.' + (index + 1) }, body: JSON.stringify({ id: randomUUID(), message: 'Synthetic older suggestion ' + index }) });
      assert.equal(response.status, 201);
    }
    browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
    const contextFor = async (width, session) => {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(session => {
        localStorage.setItem('zmanim-nocount', '1');
        if (session) localStorage.setItem('lakewood-commons-calendar-session-v1', JSON.stringify(session));
        if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { value: true, configurable: true });
      }, session || null);
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url === 'https://analytics.example.test/beacon.min.js') return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
        return url.startsWith(origin + '/') || url.startsWith(fixture.endpoint + '/') ? route.continue() : route.abort();
      });
      return context;
    };
    const info = async () => {
      if (!blockApp) {
        await page.locator('#main[data-home-ready="1"]').waitFor();
        if (await page.locator('.luach-announce[open]').count()) await page.locator('.luach-announce-close').click();
      }
      await page.locator('[data-site-info]').click();
      if (page.viewportSize().width === 375) await page.locator('.luach-info-dialog').screenshot({ path: path.join(output, 'info-entry-375.png') });
      await page.locator('[data-site-feedback]').click(); await page.locator('[data-feedback-form]').waitFor();assert.equal(await page.locator('[data-feedback-view],[data-feedback-inbox-panel],.site-feedback-card').count(),0,'Info is writing-only for every account');
    };
    const overflow = async (scope = page) => assert(await scope.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.luach-info-content,.site-feedback-card')].every(el => el.scrollWidth <= el.clientWidth + 1)), 'No phone or inbox horizontal overflow');
    const openInbox = async () => {
      await page.goto(origin + '/tools/?tool=suggestions'); await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
      const frame = await(await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();
      await frame.locator('.site-feedback-card').first().waitFor();
      assert.equal(await frame.locator('[data-feedback-form],[data-feedback-view]').count(),0,'The Tools inbox contains only received suggestions');
      return frame;
    };
    const message = 'Please keep these exact words.\nתודה <img src=x onerror=alert(1)>\n' + 'LongSuggestionWithoutSpaces'.repeat(12);
    for (const width of [320, 375, 1440]) {
      stage = 'anonymous-' + width;
      const context = await contextFor(width); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      let loseReceipt = width === 320;
      await page.route(fixture.endpoint + '/api/feedback', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        const body = route.request().postDataJSON(); posts.push(body);
        assert(!route.request().headers().authorization, 'Sending a suggestion needs no account');
        const response = await route.fetch();
        if (loseReceipt) { loseReceipt = false; return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic lost receipt. Please try again.' }), headers: { 'Access-Control-Allow-Origin': origin } }); }
        return route.fulfill({ response });
      });
      if (width === 320) {
        blockApp = true;
        await page.goto(origin + '/', { waitUntil: 'commit' });
        await info();
        assert.equal(await page.locator('#main').getAttribute('data-home-ready'), null, 'Suggestions work before the full app loads');
      } else { await page.goto(origin + '/'); await info(); }
      assert.equal(await page.locator('[data-feedback-view="inbox"]').isVisible(), false);
      assert.equal(await page.locator('[data-feedback-delete]').count(), 0);
      await page.locator('[name=message]').fill(message);
      await page.locator('[name=name]').fill('Synthetic member ' + width);
      await page.locator('[name=contact]').fill('example@example.test');
      await overflow();
      await page.locator('.luach-info-dialog').screenshot({ path: path.join(output, 'form-' + width + '.png') });
      await page.getByRole('button', { name: 'Send suggestion', exact: true }).click();
      if (width === 320) {
        await page.getByText('Synthetic lost receipt. Please try again.', { exact: true }).waitFor();
        assert.equal(await page.locator('[name=message]').inputValue(), message);
        await page.getByRole('button', { name: 'Send suggestion', exact: true }).click();
        assert.equal(posts[0].id, posts[1].id, 'Retry reuses its ID');
      }
      await page.getByText('Thank you. Your suggestion has been sent.', { exact: true }).waitFor();
      assert.equal(await page.locator('[name=message]').inputValue(), '');
      assert.equal(await page.evaluate(() => localStorage.getItem('lakewood-commons-calendar-session-v1')), null);
      if (width === 320) { blockApp = false; releaseApp(); await page.locator('#main[data-home-ready="1"]').waitFor(); assert(await page.locator('[data-feedback-form]').isVisible(), 'Hydration retains the open form'); }
      await page.getByRole('button', { name: 'Back to Info' }).click();
      assert(await page.locator('.luach-info-search').isVisible());
      assert.equal(await page.locator('.luach-info-section[open]').count(), 0);
      if (width === 375) {
        await page.locator('.luach-info-section > summary').nth(0).click();
        await page.locator('.luach-info-section > summary').nth(1).click();
        assert.equal(await page.locator('.luach-info-section[open]').count(), 1);
        await page.locator('[data-info-search]').fill('8483003565');
        assert.equal(await page.locator('.luach-info-person:visible').count(), 1);
        assert.equal(await page.locator('[data-site-feedback]').isVisible(), false);
        await page.locator('[data-info-search]').fill('');
        assert.equal(await page.locator('.luach-info-section[open]').count(), 1);
        await page.locator('.luach-info-about > summary').click();
        assert.equal(await page.locator('.luach-info-section[open]').count(), 0);
      }
      await page.locator('[data-site-info-close]').click();
      assert(await page.locator('[data-site-info]').evaluate(el => el === document.activeElement));
      checks.push(stage); await context.close();
    }
    for (const width of [375,1440]) {
      stage='verified-account-'+width;
      const sender=await contextFor(width,viewer);page=await sender.newPage();page.on('pageerror',error=>errors.push(error.message));
      if(width===1440)await page.addInitScript(session=>sessionStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session)),viewer);
      let submitted;
      await page.route(fixture.endpoint+'/api/feedback',async route=>{if(route.request().method()==='POST'){submitted=route.request().postDataJSON();assert.equal(route.request().headers().authorization,'Bearer '+viewer.token,'Send with the existing current or remembered sign-in');}return route.continue();});
      await page.goto(origin+'/');await info();await page.locator('[data-feedback-form]').waitFor();
      const pinnedBefore=await page.evaluate(()=>sessionStorage.getItem('lakewood-commons-calendar-session-v1'));
      await page.locator('[name=message]').fill('Verified sender fixture '+width);await page.locator('[name=name]').fill('Name typed into form');
      assert.equal(await page.locator('[data-feedback-account]').count(),0,'The sender sees only the writing form');
      await page.getByRole('button',{name:'Send suggestion',exact:true}).click();await page.getByText('Thank you. Your suggestion has been sent.',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('lakewood-commons-calendar-session-v1')),pinnedBefore,'Submitting does not pin a remembered sign-in');
      const recorded=(await call('/api/feedback','GET',null,owner.token)).body.messages.find(row=>row.id===submitted.id);assert.deepEqual(recorded.account,{name:viewer.user.name,email:viewer.user.email});assert.equal(recorded.name,'Name typed into form');await sender.close();
      const admin=await contextFor(width,owner);page=await admin.newPage();page.on('pageerror',error=>errors.push(error.message));const inbox=await openInbox();
      const card=inbox.locator('.site-feedback-card[data-id="'+submitted.id+'"]');await card.locator('[data-feedback-account]').waitFor();assert.match(await card.locator('[data-feedback-account]').innerText(),/Signed-in account/);assert((await card.locator('[data-feedback-account]').innerText()).includes(viewer.user.email));assert.equal(await card.locator('.site-feedback-meta strong').textContent(),'Name typed into form');await overflow(inbox);await page.screenshot({path:path.join(output,'verified-account-'+width+'.png')});
      assert.equal((await call('/api/feedback/'+submitted.id,'DELETE',null,owner.token)).status,200);await admin.close();checks.push(stage);
    }
    stage = 'donate-info';
    {
      const context = await contextFor(375); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/donate/');
      await page.locator('[data-site-info]').click(); await page.locator('[data-site-feedback]').click();
      await page.locator('[data-feedback-form]').waitFor(); await overflow();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.luach-info-dialog[open]').count(), 0);
      checks.push(stage); await context.close();
    }
    for (const width of [375, 1440]) {
      stage = 'owner-' + width;
      const context = await contextFor(width, owner); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/'); await info();
      const inbox = await openInbox();
      await inbox.locator('.site-feedback-card').first().waitFor();
      assert.equal(await inbox.locator('.site-feedback-card').count(), 30);
      assert((await inbox.locator('.site-feedback-message').allTextContents()).includes(message), 'Source text stays exact');
      assert.equal(await inbox.locator('.site-feedback-card img,.site-feedback-card script').count(), 0, 'Comments are plain text');
      await overflow(inbox);
      await page.screenshot({ path: path.join(output, 'inbox-' + width + '.png') });
      const button = inbox.locator('[data-feedback-read]').first();
      const read = await button.getAttribute('data-read') === 'true' ? 'false' : 'true';
      await button.scrollIntoViewIfNeeded(); const before = await button.boundingBox();
      await button.click(); await inbox.waitForFunction(read => document.querySelector('[data-feedback-read]')?.dataset.read === read, read);
      const after = await button.boundingBox(); assert(Math.abs(before.y - after.y) < 2, 'Read status keeps the button in place');
      await inbox.locator('[data-feedback-refresh]').click();
      await inbox.waitForFunction(() => !document.querySelector('[data-feedback-refresh]')?.disabled);
      assert.equal(await inbox.locator('[data-feedback-read]').first().getAttribute('data-read'), read);
      await inbox.locator('[data-feedback-older]').click();
      await inbox.locator('[data-feedback-newer]').waitFor();
      assert.equal(await inbox.locator('.site-feedback-card').count(), 4);
      await inbox.locator('[data-feedback-newer]').click(); await inbox.waitForFunction(() => document.querySelectorAll('.site-feedback-card').length === 30);
      await page.evaluate(() => {
        const key = 'lakewood-commons-calendar-session-v1', oldValue = localStorage.getItem(key);
        localStorage.removeItem(key);
        window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null, storageArea: localStorage }));
      });
      await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
      assert.equal(await page.locator('.luach-tool-frame').count(),0,'Signing out clears the received suggestions');
      checks.push(stage); await context.close();
    }
    for (const session of [owner, viewer]) {
      stage = 'message-account-' + session.user.role;
      const context = await contextFor(375, session); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      const modules = []; page.on('request', request => { if (new URL(request.url()).pathname.endsWith('/site-feedback.js')) modules.push(request.url()); });
      await page.goto(origin + '/messages/');
      await page.locator('.cal-announcement-feed').waitFor();
      assert.equal(modules.length, 0, 'Feedback stays out of normal message loading');
      await page.locator('[data-cal-message-options]').click();
      const entry = page.locator('[data-cal-feedback-inbox]');
      assert.equal(await entry.count(), 0, 'The inbox is in My tools, outside the account menu');
      await page.locator('dialog[open] [data-cal-close]').click();
      if (session.user.role === 'owner') {
        await page.goto(origin + '/messages/?inbox=1'); await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
        const inbox = page.frameLocator('.luach-tool-frame.is-current'); await inbox.locator('.site-feedback-card').first().waitFor(); await overflow();
        assert(await inbox.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({ path: path.join(output, 'messages-owner-inbox.png') });
        await page.getByRole('link', { name: 'Back to My tools', exact: true }).click(); assert.equal(await page.locator('.luach-tool-frame.is-current').count(), 0);
      }
      checks.push(stage); await context.close();
    }
    assert.equal((await call('/api/feedback', 'GET', null, owner.token)).body.messages.length, 30);
    for (const width of [375, 1440]) {
      stage = 'delete-feedback-' + width;
      const context = await contextFor(width, owner); page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      const inbox = await openInbox();
      await inbox.locator('.site-feedback-card').first().waitFor();
      const card = inbox.locator('.site-feedback-card').first(), id = await card.getAttribute('data-id');
      const selected = inbox.locator('.site-feedback-card[data-id="' + id + '"]');
      const button = selected.locator('[data-feedback-delete]');
      if (width === 375) {
        const deletions = []; page.on('request', request => { if (request.method() === 'DELETE') deletions.push(request.url()); });
        page.once('dialog', dialog => dialog.dismiss()); await button.click();
        assert.equal(deletions.length, 0, 'Cancel does not send a delete request');
        assert.equal(await selected.count(), 1);
        let tries = 0;
        await page.route(fixture.endpoint + '/api/feedback/' + id, async route => {
          if (route.request().method() !== 'DELETE') return route.continue();
          tries++;
          if (tries === 2) await route.fetch();
          if (tries <= 2) return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': origin }, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic delete error. Please try again.' }) });
          return route.continue();
        });
        for (let index = 0; index < 2; index++) {
          page.once('dialog', dialog => dialog.accept()); await button.click();
          await selected.getByText('Synthetic delete error. Please try again.', { exact: true }).waitFor();
          assert.equal(await selected.count(), 1, 'The note stays visible until deletion is acknowledged');
          await inbox.waitForFunction(id => !document.querySelector('[data-feedback-delete="' + id + '"]')?.disabled, id);
        }
      } else {
        assert.deepEqual((await call('/api/feedback/' + id, 'DELETE', null, owner.token)).body, { deleted: true }, 'Another device can delete the same note first');
      }
      await button.scrollIntoViewIfNeeded(); await overflow(inbox);
      await page.screenshot({ path: path.join(output, 'delete-' + width + '.png') });
      page.once('dialog', dialog => dialog.accept()); await button.click();
      await selected.waitFor({ state: 'detached' });
      assert.equal(await inbox.locator('.site-feedback-card').count(), 29, 'Only the selected visible note is removed');
      await inbox.locator('[data-feedback-refresh]').click();
      await inbox.waitForFunction(() => !document.querySelector('[data-feedback-refresh]')?.disabled);
      assert.equal(await selected.count(), 0, 'Deletion survives refreshing the inbox');
      if (width === 1440) {
        await inbox.locator('[data-feedback-older]').click(); await inbox.locator('[data-feedback-newer]').waitFor();
        assert.equal(await inbox.locator('.site-feedback-card').count(), 2);
        const oldest = await inbox.locator('.site-feedback-card').last().getAttribute('data-id');
        await call('/api/feedback/' + oldest, 'DELETE', null, owner.token);
        await inbox.locator('[data-feedback-refresh]').click();
        await inbox.waitForFunction(() => document.querySelectorAll('.site-feedback-card').length === 1 && !document.querySelector('[data-feedback-refresh]')?.disabled);
        page.once('dialog', dialog => dialog.accept()); await inbox.locator('[data-feedback-delete]').click();
        await inbox.waitForFunction(() => document.querySelectorAll('.site-feedback-card').length === 30 && !document.querySelector('[data-feedback-newer]'));
        const remaining = (await call('/api/feedback', 'GET', null, owner.token)).body.messages;
        for (const message of remaining.slice(1)) assert.equal((await call('/api/feedback/' + message.id, 'DELETE', null, owner.token)).status, 200);
        await inbox.locator('[data-feedback-refresh]').click();
        await inbox.waitForFunction(() => document.querySelectorAll('.site-feedback-card').length === 1 && !document.querySelector('[data-feedback-refresh]')?.disabled);
        page.once('dialog', dialog => dialog.accept()); await inbox.locator('[data-feedback-delete]').click();
        await inbox.getByText('No suggestions yet.', { exact: true }).waitFor();
        assert.equal(await inbox.locator('.site-feedback-card').count(), 0, 'Deleting the final note leaves a clear empty inbox');
      }
      checks.push(stage); await context.close();
    }
    assert.equal((await call('/api/feedback', 'GET', null, owner.token)).body.messages.length, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, posts: posts.length, errors, output }));
  } catch (error) {
    console.error('Feedback browser stage:', stage);
    if (page && !page.isClosed()) { await page.screenshot({ path: path.join(output, 'failure.png') }); console.error((await page.locator('body').innerText()).slice(-3000)); }
    throw error;
  } finally { if (releaseApp && blockApp) releaseApp(); await browser?.close(); await fixture.backend.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
