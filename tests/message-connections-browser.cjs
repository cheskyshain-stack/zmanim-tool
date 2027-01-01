// Local accounts and synthetic SMS only. Keep share links out of logs, screenshots and the system clipboard.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createSiteUXFixture } = require('./site-ux-fixture.cjs');

async function verify() {
  const site = await createSiteUXFixture();
  const { fixture, origin } = site;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/chromium', args: ['--no-sandbox'] });
    const context = await site.context(browser, { session: fixture.owner, width: 320 });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        async writeText(value) {
          window.copiedTextLink = value === document.querySelector('[data-text-link]')?.value;
          window.copiedJsonLink = value === document.querySelector('[data-json-link]')?.value;
        },
      } });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ url }) => {
        window.sharedTextLink = url === document.querySelector('[data-text-link]')?.value;
      } });
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.name));
    const toolURL = origin + '/tools/?tool=message-links';
    const tool = page.getByRole('link', { name: 'Message links', exact: true });
    let requests = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/messages/forwarded/') requests++;
    });
    await page.goto(origin + '/tools/');
    await tool.waitFor();
    await page.locator('.luach-tool-frame.is-ready').first().waitFor({ state: 'attached' });
    assert.equal(requests, 0, 'Preparing other tools should not open the link manager');
    await tool.click();
    await page.waitForURL(toolURL);
    const active = page.locator('.luach-tool-frame.is-current.is-ready');
    await active.waitFor();
    const frame = await (await active.elementHandle()).contentFrame();
    assert.equal(new URL(frame.url()).pathname, '/messages/forwarded/');
    assert.equal(requests, 1);
    const form = frame.locator('[data-connect-form]');
    await form.waitFor();
    assert(!await form.locator('input[name=name]').evaluate(input => input.required));
    await form.getByRole('button', { name: 'Create link', exact: true }).click();
    const issued = frame.locator('[data-issued]'), revoke = frame.locator('[data-connections] [data-revoke]');
    await issued.waitFor();
    await revoke.waitFor();
    const link = async (selector, suffix) => {
      const value = await frame.locator('textarea[readonly]' + selector).inputValue();
      assert(URL.canParse(value), 'Expected an absolute feed link');
      const url = new URL(value);
      assert(url.origin === fixture.endpoint && url.pathname === '/api/v1/forwarded-messages' + suffix);
      assert(!url.hash && !url.username && !url.password && url.searchParams.size === 1 && url.searchParams.get('link'));
      const secret = url.searchParams.get('link');
      assert(secret !== fixture.owner.token);
      assert(await frame.evaluate(secret => !JSON.stringify([localStorage, sessionStorage, location.href, parent.location.href]).includes(secret), secret));
      return value;
    };
    const plain = await link('[data-text-link]', '.txt'), json = await link('[data-json-link]', '');
    const fits = () => document.documentElement.scrollWidth <= innerWidth;
    assert(await page.evaluate(fits) && await frame.evaluate(fits), 'The tool and issued links should fit a 320px screen');
    await frame.locator('[data-copy-link]').click();
    await frame.waitForFunction(() => window.copiedTextLink === true);
    await frame.getByText('Link copied.', { exact: true }).waitFor();
    await frame.locator('[data-share]').click();
    await frame.waitForFunction(() => window.sharedTextLink === true);
    await frame.getByText('For automatic updates', { exact: true }).click();
    await frame.locator('[data-copy-json]').click();
    await frame.waitForFunction(() => window.copiedJsonLink === true);
    await frame.getByText('JSON link copied.', { exact: true }).waitFor();
    assert(await frame.evaluate(fits));

    // Use just the copied URL, with no browser cookies, session token or authorization header.
    const read = url => fixture.backend.dispatchFetch(url);
    const empty = await read(json);
    assert.equal(empty.status, 200);
    assert.deepEqual((await empty.json()).messages, []);
    const sms = await fixture.call('/api/sms-import', 'POST', { revision: 0 }, fixture.owner.token);
    const text = 'מזל טוב <b>Test message</b>';
    const receipt = await fixture.backend.dispatchFetch(fixture.endpoint + '/api/sms-import/receive', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Calendar-SMS-Key': sms.body.key },
      body: JSON.stringify({ id: 'display-test-sms', text, receivedAt: new Date().toISOString() }),
    });
    assert.equal(receipt.status, 201);
    const plainResponse = await read(plain), jsonResponse = await read(json);
    assert.equal(plainResponse.status, 200);
    assert.match(plainResponse.headers.get('content-type'), /^text\/plain/);
    assert.equal(await plainResponse.text(), text);
    assert.equal(jsonResponse.status, 200);
    assert.deepEqual((await jsonResponse.json()).messages.map(row => row.text), [text]);

    const guest = await site.context(browser, { session: null });
    const recipient = await guest.newPage();
    assert.equal((await recipient.goto(plain)).status(), 200);
    assert.equal(await recipient.locator('body').textContent(), text);
    assert.equal(await recipient.locator('b').count(), 0);
    page.once('dialog', prompt => prompt.dismiss());
    await revoke.click();
    assert.equal((await read(plain)).status, 200);
    page.once('dialog', prompt => prompt.accept());
    await revoke.click();
    await revoke.waitFor({ state: 'detached' });
    await issued.waitFor({ state: 'hidden' });
    assert.equal((await read(plain)).status, 401);
    assert.equal((await read(json)).status, 401);
    assert.equal((await recipient.reload()).status(), 401);
    await guest.close();
    await page.getByRole('link', { name: 'Back to My tools', exact: true }).click();
    await page.waitForURL(origin + '/tools/');
    await tool.waitFor();
    assert.equal(await active.count(), 0);
    await context.close();

    const viewer = await site.context(browser, { session: fixture.viewer, width: 320 });
    const reader = await viewer.newPage();
    reader.on('pageerror', error => errors.push(error.name));
    await reader.goto(toolURL);
    await reader.getByText('This tool is not available to your account.', { exact: true }).waitFor();
    assert.equal(await reader.getByRole('link', { name: 'Message links', exact: true }).count(), 0);
    assert.equal(await reader.locator('.luach-tool-frame.is-current').count(), 0);
    await reader.goto(origin + '/messages/');
    await reader.locator('[data-cal-message-options]').click();
    await reader.locator('dialog[open] [data-cal-signout]').waitFor();
    assert.equal(await reader.getByRole('button', { name: 'Connect a system' }).count(), 0);
    await viewer.close();
    assert.deepEqual(errors, []);
    console.log('PASS owner Message links, 320px layout, copy, signed-out text and JSON polling, revocation, back navigation and viewer restrictions');
  } finally { await browser?.close(); await site.dispose(); }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
