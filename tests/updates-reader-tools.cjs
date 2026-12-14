// Real isolated accounts, calendar records and messages. No production writes.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { chromium } = require('playwright'), { createAccountFixture } = require('./account-permissions-service.cjs');
(async () => {
  const root = path.resolve(__dirname, '../dist'); let fixture;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/data/calendar.json') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ endpoint: fixture.endpoint })); }
    let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + path.sep)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' })[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  fixture = await createAccountFixture(origin); fixture.endpoint = (await fixture.backend.ready).origin;
  const manager = await fixture.invite('BothManager', { calendar: true, messages: true });
  const calendar = await fixture.invite('CalendarManager', { calendar: true });
  const messages = await fixture.invite('MessagesManager', { messages: true });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  assert.equal((await fixture.call('/api/announcements', 'POST', { id: 'reader-tool-message', text: 'A message for every member' }, messages.token)).status, 201);
  const event = { id: 'reader-tool-event', title: 'Shared event', type: 'kiddush', date: today, endDate: today, congregationDetails: 'Public event information', adminDetails: 'Management-only note', visibility: 'everyone', revision: 0 };
  assert.equal((await fixture.call('/api/events/' + event.id, 'PUT', event, fixture.owner.token)).status, 201);
  assert.equal((await fixture.call('/api/events/private-tool-event', 'PUT', { ...event, id: 'private-tool-event', congregationDetails: '', adminDetails: 'Private management meeting', visibility: 'admins' }, fixture.owner.token)).status, 201);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium' }), errors = [];
  try {
    for (const [name, session, canCalendar, canMessages, width] of [
      ['owner', fixture.owner, true, true, 375], ['both', manager, true, true, 1280],
      ['calendar', calendar, true, false, 375], ['messages', messages, false, true, 375], ['reader', fixture.viewer, false, false, 375]
    ]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.addInitScript(session => { localStorage.setItem('zmanim-nocount', '1'); localStorage.setItem('lakewood-commons-calendar-session-v1', JSON.stringify(session)); if (navigator.connection) Object.defineProperty(navigator.connection, 'saveData', { get: () => true }); }, session);
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') || route.request().url().startsWith(fixture.endpoint + '/') ? route.continue() : route.abort());
      const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
      const eventRequests = [], reads = [], requests = [];
      page.on('request', request => { requests.push(request); const url = new URL(request.url()); if (url.pathname === '/api/events') eventRequests.push(url); if (url.pathname === '/api/announcements/read') reads.push(url); });
      await page.goto(origin + '/messages/?manage=messages&management=calendar');
      await page.locator('[data-announcement-id="reader-tool-message"]').waitFor();
      assert.equal(await page.locator('.cal-announcement-compose').isVisible(), false, name + ' reads without a composer');
      assert.equal(await page.locator('[data-cal-edit-announcement]:visible,[data-cal-delete-announcement]:visible,.cal-announcement-intro:visible').count(), 0);
      assert(await page.locator('[data-cal-message-alerts]').isVisible(), 'Reading keeps phone alerts');
      await page.locator('[data-cal-message-options]').click();
      assert.equal(await page.locator('dialog[open] [data-cal-view],dialog[open] [data-cal-add],dialog[open] a').count(), 0);
      assert(await page.locator('dialog[open] [data-cal-signout]').isVisible());
      await page.locator('dialog[open] [data-cal-close]').click();
      await page.locator('[data-updates-tab=calendar]').click(); await page.locator('.cal-day').first().waitFor();
      assert(eventRequests.length && eventRequests.every(url => url.searchParams.get('view') === 'congregation'), name + ' fetches the congregation calendar');
      await page.locator('[data-cal-day="' + today + '"]').click(); await page.locator('dialog[open] .cal-event-card').first().waitFor();
      const publicDetails = await page.locator('dialog[open]').innerText(); assert(publicDetails.includes('Public event information')); assert(!publicDetails.includes('Management-only note')); assert(!publicDetails.includes('Private management meeting'));
      assert.equal(await page.locator('dialog[open] [data-cal-edit],dialog[open] [data-cal-delete],dialog[open] [data-cal-add]').count(), 0);
      await page.locator('dialog[open] [data-cal-close]').click();
      await page.locator('[data-cal-options]').click(); assert.equal(await page.locator('dialog[open] [data-cal-view],dialog[open] [data-cal-add],dialog[open] [data-cal-google]').count(), 0);
      await page.locator('dialog[open] [data-cal-close]').click();
      assert(reads.every(url => url.searchParams.get('view') === 'congregation'));
      for (const [tool, permitted] of [['calendar', canCalendar], ['messages', canMessages]]) {
        await page.goto(origin + '/tools/?tool=' + tool);
        if (!permitted) { await page.getByText('This tool is not available to your account.', { exact: true }).waitFor(); assert.equal(await page.locator('.luach-tool-frame.is-current').count(), 0); continue; }
        await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
        if (name === 'owner') { await page.reload(); await page.locator('.luach-tool-frame.is-current.is-ready').waitFor(); }
        assert.equal(await page.locator('.luach-tools-page h1').innerText(), 'Manage ' + tool);
        const frame = page.frameLocator('.luach-tool-frame.is-current');
        const child = await(await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();
        assert.equal(await frame.locator('[data-updates-tab],[role=tablist]').count(), 0, 'Management opens one focused tool');
        assert.equal(await frame.locator('.cal-updates-panel').count(), 1);
        assert.equal(await frame.locator('.cal-updates-panel').getAttribute('aria-label'), 'Manage ' + tool);
        if (tool === 'calendar') {
          assert.equal(await frame.locator('.cal-messages-page,#updates-messages-panel').count(), 0);
          assert(!requests.some(request => request.frame() === child && new URL(request.url()).pathname.startsWith('/api/announcements')), 'Manage calendar does not fetch a message feed');
          await frame.locator('[data-cal-day="' + today + '"]').click();
          await frame.getByText('Management-only note', { exact: true }).waitFor();
          await frame.locator('dialog[open] [data-cal-add]').click();
          await frame.locator('dialog[open] textarea[name=details]').fill('Tool calendar entry ' + name);
          await frame.locator('dialog[open] [type=submit]').click();
          await frame.locator('dialog[open]').waitFor({ state: 'detached' });
          const records = await fixture.call('/api/events?from=' + today + '&to=' + today, 'GET', null, session.token);
          assert(records.body.events.some(item => [item.title,item.description].join('\n').includes('Tool calendar entry ' + name)), 'Manage calendar saves through the real service');
        } else {
          assert.equal(await frame.locator('.shul-calendar,#updates-calendar-panel').count(), 0);
          assert(!requests.some(request => request.frame() === child && new URL(request.url()).pathname === '/api/events'), 'Manage messages does not fetch a calendar');
          const text = 'Tool message entry ' + name;
          await frame.locator('.cal-announcement-compose textarea').fill(text); await frame.locator('.cal-announcement-compose [type=submit]').click();
          const posted = frame.locator('.cal-announcement-message').filter({ has: frame.getByText(text, { exact: true }) }); await posted.waitFor();
          const card = frame.locator('[data-announcement-id="' + await posted.getAttribute('data-announcement-id') + '"]');
          await card.locator('[data-cal-edit-announcement]').click(); await card.locator('textarea[name=text]').fill(text + ' updated'); await card.getByRole('button', { name: 'Save changes', exact: true }).click(); await card.getByText(text + ' updated', { exact: true }).waitFor();
          page.once('dialog', dialog => dialog.accept()); await card.locator('[data-cal-delete-announcement]').click(); await card.waitFor({ state: 'detached' });
          await frame.locator('[data-cal-options]').click(); assert.equal(await frame.locator('dialog[open] [data-cal-add]').count(), 0);
          assert.equal(await frame.locator('[data-cal-message-connections] button').count(), name === 'owner' ? 3 : 0, 'Message connections belong to the owner message tool');
        }
      }
      await context.close(); console.log(name + ': ordinary reading, private-detail filtering and assigned management tools passed');
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await fixture.dispose(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
