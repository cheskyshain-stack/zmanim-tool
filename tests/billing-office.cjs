const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, firefox, webkit } = require('playwright');

// Run against the same isolated, local-only demo shipped to the reviewer.
async function main() {
    const { demoServer } = await import('../worker/billing/demo.mjs');
    const engine = process.env.BROWSER_ENGINE || 'chromium';
    const browser = await ({ chromium, firefox, webkit })[engine].launch(
        engine === 'chromium' && process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {}
    );
    const server = demoServer();
    await new Promise(resolve=>server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    try {
        const errors = [];
        for (const width of [320,768,1280,390]) {
            const page = await browser.newPage({viewport:{width,height:844},hasTouch:width<768});
            page.setDefaultTimeout(5000);
            page.on('pageerror',e=>errors.push(e.message));
            page.on('request',r=>{ if(new URL(r.url()).origin!==origin) errors.push('Unexpected external request'); });
            const action = name => page.locator('[data-action="'+name+'"]').first().click();
            const field = (name,value) => page.locator('form [name="'+name+'"]').fill(value);
            const save = async()=>{
                await page.click('#save');
                await page.waitForSelector('dialog',{state:'hidden'});
                await page.waitForSelector('[aria-busy]',{state:'hidden'});
            };
            const state = async()=> (await fetch(origin+'/api/households/1')).json();
            const fits = async()=>assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth &&
                [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth)), 'Overflow at '+width);
            await page.goto(origin+'/');
            await page.waitForSelector('#search');
            await fits();
            await page.click('#nav-funds');
            await page.waitForSelector('.fund-row');
            assert.equal(await page.locator('.fund-row').count(),6);
            await fits();
            await page.click('#nav-accounts');
            await page.fill('#search','Gre');
            assert.equal(await page.locator('#results a').count(),1);
            await page.click('#results a');
            await page.waitForSelector('.entry');
            await fits();
            await action('payInvoice');
            await field('amount','20');
            await field('reference','EX-MOBILE');
            await fits();
            if (width!==390) {
                await page.close();
                continue;
            }
            // Drop the reply AFTER a successful save to verify the retry.
            let key;
            await page.route('**/api/commands', async route=>{
                key=route.request().postDataJSON().key;
                assert((await route.fetch()).ok());
                await route.abort();
            },{times:1});
            await page.click('#save');
            await page.waitForSelector('#save:has-text("Retry same request")');
            assert.equal((await state()).open,23000);
            const retry=page.waitForRequest(r=>r.url().endsWith('/api/commands'));
            await save();
            assert.equal((await retry).postDataJSON().key,key);
            assert.equal((await state()).open,23000);
            await action('hold');
            await field('reason','Review');
            await save();
            assert.equal((await state()).invoices[0].held,true);
            await action('payment');
            await page.selectOption('[name=fund]','split');
            await field('amount','26.15');
            await field('reference','EX-SPLIT');
            await page.fill('[data-invoice="1"]','20');
            await page.fill('[data-invoice="2"]','6.15');
            await save();
            assert.equal((await state()).open,20385);
            await page.locator('[data-action=return]').last().click();
            await field('reason','Check returned');
            await save();
            assert.equal((await state()).open,23000);
            await page.locator('[data-action=voidPayment]').last().click();
            await field('reason','Incorrect entry');
            await save();
            assert.equal((await state()).open,25000);
            await action('schedule');
            await field('description','Monthly dues');
            await field('amount','47');
            await save();
            await page.click('#nav-schedules');
            await action('run');
            await save();
            assert.equal((await state()).open,29700);
            await action('stop');
            await field('reason','Replaced');
            await save();
            assert((await state()).schedules[0].stopped);
            await page.click('#nav-accounts');
            await action('household');
            await field('householdName','Sample & <i>family</i>');
            await save();
            await page.waitForSelector('h1:has-text("Sample &")');
            assert.equal(await page.locator('h1 i').count(),0);
            const download = page.waitForEvent('download');
            await page.click('a[download]');
            assert.match(fs.readFileSync(await (await download).path(),'utf8'),/amount_cents/);
            await page.close();
        }
        assert.deepEqual(errors,[]);
        console.log(engine+' passed the billing office checks.');
    } finally {
        server.close();
        await browser.close();
    }
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
