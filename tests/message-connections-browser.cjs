// Use an isolated viewer login and a synthetic SMS. Never log or save a connection key.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createSiteUXFixture } = require('./site-ux-fixture.cjs');

async function verify() {
  const site = await createSiteUXFixture();
  const { fixture } = site;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', args: ['--no-sandbox'] });
    const context = await site.context(browser, { session: null, width: 320 });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.name));
    const path = '/messages/forwarded/';
    await page.goto(site.origin + path);
    await page.waitForURL(url => url.pathname === '/messages/' && url.searchParams.get('return') === path);
    await page.locator('.cal-login [name=email]').fill(fixture.viewer.user.email);
    await page.locator('.cal-login [name=password]').fill(fixture.password);
    const loaded = page.waitForResponse(fixture.endpoint + '/api/forwarded-messages');
    await page.locator('.cal-login [type=submit]').click();
    await page.waitForURL(site.origin + path);
    assert.deepEqual((await (await loaded).json()).messages, []);
    const messages = page.locator('[data-forwarded-list]'), connections = page.locator('[data-connections]');
    await messages.waitFor();
    await connections.waitFor();
    const form = page.locator('[data-connect-form]');
    await form.locator('[name=name]').fill('Synthetic display');
    await form.locator('[type=submit]').click();
    const issued = page.locator('[data-issued-key]'), revoke = connections.locator('[data-revoke]');
    await issued.waitFor();
    await revoke.waitFor();
    const key = await issued.inputValue(), feed = await page.locator('[data-feed-url]').inputValue();
    assert(key && key !== fixture.viewer.token);
    assert(feed === fixture.endpoint + '/api/v1/forwarded-messages');
    const read = () => fixture.backend.dispatchFetch(feed, { headers: { Authorization: 'Bearer ' + key } });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert(await fits(), 'The issued key should fit a 320px screen');
    assert(await page.evaluate(value => !JSON.stringify([localStorage, sessionStorage, location.href]).includes(value), key));

    const sms = await fixture.call('/api/sms-import', 'POST', { revision: 0 }, fixture.owner.token);
    const text = 'מזל טוב <b>Test message</b>';
    const receipt = await fixture.backend.dispatchFetch(fixture.endpoint + '/api/sms-import/receive', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Calendar-SMS-Key': sms.body.key },
      body: JSON.stringify({ id: 'display-test-sms', text, receivedAt: new Date().toISOString() }),
    });
    assert.equal(receipt.status, 201);
    assert.deepEqual((await (await read()).json()).messages.map(row => row.text), [text]);
    await page.clock.install();
    await page.route('**/api/forwarded-messages', route => route.abort(), { times: 1 });
    await page.locator('[data-refresh]').click();
    await page.getByText('Could not refresh.', { exact: false }).waitFor();
    await page.clock.fastForward(61000);
    await messages.getByText(text, { exact: false }).first().waitFor();
    await page.reload();
    await messages.getByText(text, { exact: false }).first().waitFor();
    assert.equal(await messages.locator('b').count(), 0, 'Display imported text literally');
    await revoke.waitFor();
    assert.equal(await issued.isVisible(), false);
    assert(!await issued.evaluateAll(fields => fields.some(field => field.value)));
    assert(await fits(), 'The message list should fit a 320px screen');
    page.once('dialog', prompt => prompt.accept());
    await revoke.click();
    await revoke.waitFor({ state: 'detached' });
    assert.equal((await read()).status, 401);
    assert.deepEqual(errors, []);
    console.log('PASS viewer sign-in and return, 320px layout, literal SMS text, one-time key and disconnection');
  } finally { await browser?.close(); await site.dispose(); }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
