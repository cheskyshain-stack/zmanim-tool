const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../dist');
const live = process.env.LIVE_ORIGIN;
// Pin the fund’s own destination independently of the campaign configuration.
const chasunahPaymentUrl = 'https://secure.cardknox.com/lakewoodcommonsweddingfund';
const campaignDetails = [
  'Aliyos · Hall · Ner tamid · Membership · Other',
  'Tzorchei Yom Tov · Ravs Fund · Kimcha Dpischa · Matanos Le’evyonim · Other',
  'Eiruv · Building Fund',
  'Community programs for our youth',
  'Learning programs for our youth',
];
const server = http.createServer((req, res) => {
  let file = path.resolve(root, '.' + req.url.split('?')[0]);
  if (!file.startsWith(root + path.sep)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});

(async () => {
  if (!live) await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = live || 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: true }
    : { channel: 'chrome', headless: true });
  const results = [], errors = [];
  try {
    for (const [width, height] of [[320, 568], [375, 812], [412, 915], [1440, 900]]) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', isMobile: width < 760 });
      await context.addInitScript(() => {
        try { localStorage.setItem('zmanim-nocount', '1'); } catch {}
      });
      let merchantLoads = 0;
      // Cardknox focuses a billing field below the fold during initialization.
      // Reproduce that in a separate origin without sending any payment data.
      await context.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith(origin + '/')) return route.continue();
        if (url.startsWith('https://secure.cardknox.com/')) {
          merchantLoads++;
          return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
            <body style="padding-top:95vh;height:200vh"><label>Name <input id="donor-name"></label>
            <script>document.querySelector('input').focus()</script>` });
        }
        return route.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/donate/?count=off&donation_check=' + Date.now());
      const campaigns = page.locator('.luach-campaign');
      const checkCardHeading = async campaign => {
        await campaign.locator('.luach-frame-load').waitFor({state:'detached'});
        await campaign.frameLocator('iframe').locator('#donor-name').waitFor();
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const position = await campaign.locator('.luach-campaign-toggle').evaluate(node => ({
          top: node.getBoundingClientRect().top, cap: document.querySelector('.luach-bar').getBoundingClientRect().bottom,
        }));
        assert(Math.abs(position.top - position.cap - 8) < 2,
          `${await campaign.locator('.luach-account-title').innerText()} after billing autofocus at ${width}px: ${JSON.stringify(position)}`);
        return position;
      };
      await campaigns.first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual(await campaigns.locator('.luach-account-title').allTextContents(),
        ['Bais Medrash', 'Ravs Fund', 'Eiruv / Building Fund', 'Neileich', 'Keren Zichron Zechariah', 'Chasunah Fund']);
      assert.equal(await page.locator('.luach-campaign-toggle[aria-expanded="true"]').count(), 0);
      assert.equal(await page.locator('.luach-payment-tab:visible').count(), 0, 'Payment choices start collapsed');
      assert.equal(await page.locator('.luach-campaign-more:visible').count(), 0, 'More details adds nothing to the collapsed campaign rows');
      assert.equal(await page.locator('.luach-campaign-more[open]').count(), 0, 'Campaign descriptions start hidden');
      assert.equal(await page.locator('.luach-frame').count(), 0, 'No merchant forms load before a method is selected');
      assert.equal(await page.locator('[data-method="zelle"]').count(), 2);
      assert.equal(await campaigns.nth(1).locator('[data-method="zelle"],.is-zelle').count(), 0, 'Ravs Fund Zelle is temporarily unavailable');
      assert(!(await page.content()).includes('donations@baismedrashoflakewoodcommons.org'), 'The paused address is absent from the page');
      if (process.env.ARTIFACT_DIR && width === 375) await page.screenshot({ path: path.join(process.env.ARTIFACT_DIR, 'campaigns-collapsed.png'), fullPage: true });
      await page.evaluate(() => {
        window.copyWrites = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => window.copyWrites.push(text) } });
      });
      const layouts = [];
      for (let index = 0; index < campaignDetails.length; index++) {
        const campaign = campaigns.nth(index), toggle = campaign.locator('.luach-campaign-toggle');
        const card = campaign.locator('[data-method="card"]'), daf = campaign.locator('[data-method="shul"]');
        const title = await campaign.locator('.luach-account-title').innerText();
        await toggle.evaluate(node => node.scrollIntoView({block:'center',behavior:'instant'}));
        const beforeTop = await toggle.evaluate(node => node.getBoundingClientRect().top);
        await toggle.click();
        assert.equal(await campaign.locator('.luach-campaign-details').evaluate(node => node.getAnimations().length), 0, 'Reduced motion skips the opening animation');
        const afterTop = await toggle.evaluate(node => node.getBoundingClientRect().top);
        if (index === 0) assert(Math.abs(afterTop - beforeTop) < 2, 'Opening a campaign keeps it in place: ' + JSON.stringify({width,title,beforeTop,afterTop}));
        assert.equal(await page.locator('.luach-campaign-toggle[aria-expanded="true"]').count(), 1);
        assert.equal(await page.locator('.luach-payment-tab:visible').count(), index === 3 ? 3 : 2);
        assert.equal(await campaign.locator('.luach-payment-panel:visible').count(), 0, 'Details wait for the payment-method click');
        const more = campaign.locator('.luach-campaign-more'), moreToggle = more.locator('summary');
        assert.equal(await more.getAttribute('open'), null);
        assert(!await more.locator('p').isVisible(), 'Opening a campaign does not reveal its actual details');
        await moreToggle.scrollIntoViewIfNeeded();
        const detailBefore = await moreToggle.boundingBox(), loadsBefore = merchantLoads;
        await moreToggle.click();
        assert.equal(await more.locator('p').innerText(), campaignDetails[index]);
        assert(await more.locator('p').isVisible());
        assert.equal(merchantLoads, loadsBefore, 'Reading campaign details never loads a merchant page');
        assert((await moreToggle.boundingBox()).height >= 44);
        assert(Math.abs((await moreToggle.boundingBox()).y - detailBefore.y) < 2, 'More details keeps its control in place');
        assert(await moreToggle.evaluate(node => node === document.activeElement));
        if (process.env.ARTIFACT_DIR && width === 375) await page.screenshot({ path: path.join(process.env.ARTIFACT_DIR, `campaign-details-${index}.png`), fullPage: true });
        await page.keyboard.press('Enter');
        assert.equal(await more.getAttribute('open'), null, 'Keyboard can close campaign details');
        assert(!await more.locator('p').isVisible());
        await moreToggle.click();
        await toggle.click();
        assert.equal(await more.getAttribute('open'), null, 'Closing a campaign resets its details');
        await toggle.click();
        assert(!await more.locator('p').isVisible(), 'Reopening a campaign requires another explicit More details click');
        if (index === 0) {
          await moreToggle.click();
          await campaigns.nth(1).locator('.luach-campaign-toggle').click();
          assert.equal(await more.getAttribute('open'), null, 'Switching campaigns resets previously opened details');
          await toggle.click();
          assert(!await more.locator('p').isVisible(), 'Returning to a previous campaign keeps its details collapsed');
        }
        assert.equal(merchantLoads, loadsBefore, 'Reopening or switching campaigns with details does not load payment forms');
        assert.equal(await card.innerText(), 'Card · ACH');
        await card.click();
        const position = await checkCardHeading(campaign);
        const frame = page.frameLocator('.luach-frame');
        assert.equal(await page.locator('.luach-frame').count(), 1);
        assert.equal(await campaign.locator('iframe').getAttribute('src'), await campaign.locator('.luach-give-go').getAttribute('href'));
        assert.equal(await campaign.locator('iframe').getAttribute('title'), title + ' donation form');
        assert.equal(await campaign.locator('iframe').getAttribute('allow'), 'payment');
        if (index === 3) assert.equal(await campaign.locator('.luach-frame-website').getAttribute('href'), 'https://www.neileich.org/');
        assert.match(await campaign.locator('.luach-frame-where').innerText(), /secure\.cardknox\.com/);
        await frame.locator('#donor-name').fill('Preserved ' + title);
        await campaign.locator('iframe').evaluate(node => window.savedDonationFrame = node);
        await moreToggle.click();
        await moreToggle.click();
        assert.equal(await frame.locator('#donor-name').inputValue(), 'Preserved ' + title, 'Reading details preserves entered donor fields');
        assert(await campaign.locator('iframe').evaluate(node => node === window.savedDonationFrame));
        await daf.click();
        const dafPanel = campaign.locator('.luach-payment-panel:not([hidden])');
        assert.equal(await dafPanel.count(), 1);
        assert.match(await dafPanel.innerText(), new RegExp('Designate your gift for ' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        const providers = dafPanel.locator('.luach-daf-provider');
        assert.deepEqual(await providers.locator('img').evaluateAll(images => images.map(img => img.alt)),
          ['The Donors Fund', 'Pledger', 'OJC Fund', 'Matbia']);
        await page.waitForFunction(id => [...document.getElementById(id).querySelectorAll('.luach-daf-provider img')].every(img => img.complete && img.naturalWidth > 0), await dafPanel.getAttribute('id'));
        const rows = await providers.evaluateAll(links => links.map(link => {
          const row = link.getBoundingClientRect(), logo = link.querySelector('img').getBoundingClientRect(), arrow = link.querySelector('svg').getBoundingClientRect();
          return { height:row.height, fits:logo.left >= row.left && logo.right <= arrow.left - 16 && arrow.right <= row.right };
        }));
        assert(rows.every(row => row.height >= 44 && row.height <= 57 && row.fits));
        for (const provider of await providers.all()) {
          assert.equal(await provider.getAttribute('target'), '_blank');
          assert.equal(await provider.getAttribute('data-tax-id'), '26-4527675');
        }
        const provider = providers.last();
        assert.equal(await provider.getAttribute('href'), 'https://app.matbia.org/welcomebox');
        await provider.evaluate(link => link.addEventListener('click', event => event.preventDefault(), {once:true}));
        await provider.click();
        const einCopy = dafPanel.locator('.luach-copy-btn');
        assert.equal(await einCopy.innerText(), 'Copy EIN');
        await einCopy.click();
        await page.waitForFunction(id => document.getElementById(id).querySelector('.luach-copy-btn').textContent === 'Copied', await dafPanel.getAttribute('id'));
        assert((await einCopy.boundingBox()).height >= 44);
        if (index === 3) {
          const zelle = campaign.locator('[data-method="zelle"]');
          await zelle.click();
          const panel = campaign.locator('.luach-payment-panel.is-zelle');
          assert(await panel.isVisible());
          assert.equal(await panel.locator('.luach-zelle-recipient').innerText(), 'Bais Medrash of Lakewood Commons');
          const zelleEmail = 'donations@neileich.org';
          assert.equal(await panel.locator('.luach-copy-value').innerText(), zelleEmail);
          assert.equal(await panel.locator('.luach-copy-btn').getAttribute('data-copy'), zelleEmail);
          assert.equal(await panel.locator('.luach-payment-note').innerText(), 'Please include the purpose in your Zelle note.');
          const copy = panel.locator('.luach-copy-btn');
          assert.equal(await copy.innerText(), 'Copy email');
          await copy.click();
          assert((await copy.boundingBox()).height >= 44);
          assert(await panel.locator('.luach-copy-value').evaluate(node => {
            const text = document.createRange(); text.selectNodeContents(node);
            const bounds = node.closest('.luach-copy').getBoundingClientRect();
            return [...text.getClientRects()].every(rect => rect.left >= bounds.left && rect.right <= bounds.right);
          }));
          if (process.env.ARTIFACT_DIR) await page.screenshot({path:path.join(process.env.ARTIFACT_DIR, `neileich-zelle-${width}.png`),fullPage:true});
        }
        await card.click();
        assert.equal(await frame.locator('#donor-name').inputValue(), 'Preserved ' + title);
        assert(await campaign.locator('iframe').evaluate(node => node === window.savedDonationFrame));
        if (width === 375) {
          await page.setViewportSize({width:812,height:375});
          assert.equal(await frame.locator('#donor-name').inputValue(), 'Preserved ' + title);
          await page.setViewportSize({width,height});
          assert.equal(await frame.locator('#donor-name').inputValue(), 'Preserved ' + title);
        }
        await card.focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await daf.getAttribute('aria-expanded'), 'true');
        await page.keyboard.press('Home');
        assert.equal(await card.getAttribute('aria-expanded'), 'true');
        assert(await card.evaluate(node => node === document.activeElement));
        await campaign.getByRole('button', {name:'Close the donation form'}).click();
        assert.equal(await page.locator('.luach-frame').count(), 0);
        assert(await campaign.locator('.luach-give-go').evaluate(node => node === document.activeElement));
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        layouts.push({title, position, methods:index === 3 ? 3 : 2});
      }
      const chasunah = campaigns.last(), loadsBeforeChasunah = merchantLoads;
      await chasunah.getByRole('button', {name:'Chasunah Fund'}).click();
      const methods = ['Card', 'DAF', 'Zelle'];
      assert.deepEqual(await page.locator('.luach-payment-tab:visible').allTextContents(), methods);
      assert.equal(await chasunah.locator('.luach-campaign-more, iframe').count(), 0);
      assert.equal(await chasunah.locator('.luach-payment-panel:visible').count(), 0);
      assert.equal(merchantLoads, loadsBeforeChasunah);
      const chasunahCard = chasunah.getByRole('button', {name:'Card', exact:true});
      const openForm = chasunah.locator('.luach-give-go');
      assert.equal(await openForm.getAttribute('href'), chasunahPaymentUrl);
      assert.equal(await openForm.textContent(), 'Open secure card form');
      const destinations = await campaigns.locator('.luach-give-go').evaluateAll(links => links.map(link => link.href));
      assert.equal(destinations.filter(url => url === chasunahPaymentUrl).length, 1, 'The fund needs its own payment page');
      if (process.env.ARTIFACT_DIR) await page.screenshot({path:path.join(process.env.ARTIFACT_DIR, `chasunah-options-${width}.png`)});
      await chasunahCard.click();
      await checkCardHeading(chasunah);
      const chasunahFrame = chasunah.locator('iframe');
      assert.equal(await chasunahFrame.getAttribute('src'), chasunahPaymentUrl);
      assert.equal(await chasunahFrame.getAttribute('title'), 'Chasunah Fund donation form');
      assert.equal(await chasunahFrame.getAttribute('allow'), 'payment');
      assert.equal(await chasunah.locator('.luach-frame-out').getAttribute('href'), chasunahPaymentUrl);
      assert.equal(await chasunah.locator('.luach-frame-help a').getAttribute('href'), chasunahPaymentUrl);
      const testField = chasunah.frameLocator('iframe').locator('#donor-name');
      await testField.fill('Chasunah draft');
      assert.equal(merchantLoads, loadsBeforeChasunah + 1);
      await chasunah.getByRole('button', {name:'DAF',exact:true}).click();
      const chasunahDaf = chasunah.locator('.luach-payment-panel:has(.luach-daf-providers)');
      assert(await chasunahDaf.isVisible());
      assert.equal(await chasunahDaf.getByRole('heading').innerText(), 'The Donors Fund');
      assert.equal(await chasunahDaf.locator('.luach-payment-intro').innerText(),
        'When making your donation, select “Bais Medrash of Lakewood Commons-Wedding Fund”.');
      assert.equal(await chasunahDaf.locator('a').count(), 1);
      const donorsFund = chasunahDaf.getByRole('link', {name:'The Donors Fund', exact:true});
      assert.equal(await donorsFund.getAttribute('href'), 'https://www.thedonorsfund.org/portal/sign-in');
      assert.equal(await donorsFund.getAttribute('target'), '_blank');
      assert.equal(await donorsFund.getAttribute('data-tax-id'), '26-4527675');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await chasunahDaf.getByRole('button', {name:'Copy EIN'}).getAttribute('data-copy'), '26-4527675');
      if (process.env.ARTIFACT_DIR) await page.screenshot({path:path.join(process.env.ARTIFACT_DIR, `chasunah-daf-${width}.png`)});
      const panel = chasunah.locator('.luach-payment-panel.is-zelle');
      assert(!await panel.isVisible());
      await chasunah.getByRole('button', {name:'Zelle'}).click();
      assert(!await chasunahDaf.isVisible());
      assert(await panel.isVisible());
      assert.equal(await panel.locator('.luach-copy-value').innerText(), 'lcsimchas@gmail.com');
      assert.equal(await panel.locator('.luach-zelle-recipient').count(), 0, 'No unconfirmed account name for this address');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.ARTIFACT_DIR) await page.screenshot({path:path.join(process.env.ARTIFACT_DIR, `chasunah-zelle-${width}.png`)});
      await panel.getByRole('button', {name:'Copy email'}).click();
      await panel.getByRole('button', {name:'Copied',exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.copyWrites), ['26-4527675','donations@neileich.org','lcsimchas@gmail.com']);
      await chasunahCard.click();
      assert.equal(await testField.inputValue(), 'Chasunah draft');
      assert.equal(merchantLoads, loadsBeforeChasunah + 1, 'Switching methods keeps the original Chasunah form');
      await chasunah.getByRole('button', {name:'Close the donation form'}).click();
      assert.equal(await chasunahFrame.count(), 0);
      await chasunah.getByRole('button', {name:'Zelle'}).click();
      assert(await panel.isVisible());
      await campaigns.first().locator('.luach-campaign-toggle').click();
      assert(!await panel.isVisible(), 'Switching campaigns hides the Zelle address');
      await page.reload();
      await campaigns.first().waitFor();
      assert.equal(await page.locator('.luach-payment-tab:visible').count(),0);
      assert.equal(await page.locator('.luach-campaign-more[open]').count(),0);
      await campaigns.first().locator('.luach-campaign-toggle').click();
      await campaigns.first().locator('[data-method="shul"]').click();
      const copy = campaigns.first().locator('.luach-copy-btn').filter({hasText:'Copy EIN'});
      await page.evaluate(() => {
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('blocked');}}});
        document.execCommand = () => false;
      });
      await copy.click();
      const retry = campaigns.first().getByRole('button',{name:'Try again',exact:true});
      await retry.waitFor();
      await page.evaluate(() => {
        window.retryWrites=[];
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.retryWrites.push(text)}});
      });
      await retry.click();
      await campaigns.first().getByRole('button',{name:'Copied',exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.retryWrites),['26-4527675']);
      if (process.env.ARTIFACT_DIR && width === 375) {
        await page.reload();
        await campaigns.first().waitFor();
        const neileich = campaigns.nth(3);
        await neileich.locator('.luach-campaign-toggle').click();
        await page.screenshot({path:path.join(process.env.ARTIFACT_DIR,'neileich-payment-choices.png')});
        await neileich.locator('[data-method="zelle"]').click();
        const top = await neileich.locator('.luach-campaign-toggle').evaluate(node => node.getBoundingClientRect().top);
        assert(Math.abs(top - 72) < 2);
        await page.screenshot({path:path.join(process.env.ARTIFACT_DIR,'neileich-zelle-screen.png')});
      }
      results.push({width,height,layouts,details:'optional copy, keyboard, no scroll or merchant load; entered fields retained',clipboard:'EIN once, Zelle and retry verified',forms:'method switching retains entries',chasunahMethods:methods});
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ origin, results, errors }));
  } finally {
    await browser.close();
    if (!live) server.close();
  }
})().catch(error => { console.error(error); if (!live) server.close(); process.exitCode = 1; });
