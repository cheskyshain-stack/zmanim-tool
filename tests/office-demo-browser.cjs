const assert = require('node:assert/strict');
const {once} = require('node:events');
const {chromium, firefox, webkit} = require('playwright');

// The fixture is a signed-in fictional manager with its own in-memory database.
// It must never use the authenticated site, live contacts or a payment gateway.
async function main() {
    const {labServer} = await import('../worker/billing/lab-server.mjs');
    const engine = process.env.BROWSER_ENGINE || 'chromium';
    const executablePath = process.env.CHROME_BIN || process.env.CHROME_PATH;
    const browser = await ({chromium, firefox, webkit})[engine].launch(
        engine === 'chromium' && executablePath ? {executablePath} : {});
    const server = labServer();
    try {
        server.listen(0,'127.0.0.1');
        await once(server,'listening');
        const origin = 'http://127.0.0.1:' + server.address().port;
        const context = await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});
        const errors = [];
        await context.route('**/*',route=>{
            const url = new URL(route.request().url());
            if (url.origin === origin) return route.continue();
            errors.push('Blocked external request to ' + url.origin);
            return route.abort();
        });
        await context.routeWebSocket('**/*',socket=>{
            errors.push('Unexpected websocket');
            return socket.close();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        page.on('pageerror',e=>errors.push(e.message));
        const api = async path=>{
            const result = await fetch(origin+'/api/commons/'+path);
            assert(result.ok,'Fixture read failed for '+path);
            return result.json();
        };
        const state = ()=>api('lab/payments');
        const account = ()=>api('households/1');
        const el = s=>page.locator(s);
        const fits = async()=>{
            const width = page.viewportSize().width;
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
                [...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth+1)),
                'Horizontal overflow on '+page.url()+' at '+width+'px');
        };
        const open = async (path,selector)=>{
            await Promise.all([
                page.waitForResponse(r=>r.url()===origin+'/api/commons/office'),
                page.goto(origin+'/#'+path),
            ]);
            await page.waitForSelector('main[aria-busy]',{state:'hidden'});
            await el(selector).first().waitFor();
            await fits();
        };
        const review = async()=>{
            const before = await state();
            await el('#pay-review').click();
            await el('#pay-confirm').waitFor();
            await fits();
            assert.deepEqual(await state(),before,'Review must not post a payment or create a plan');
        };
        const confirm = async()=>{
            await el('#pay-confirm').click();
            await el('.plab-receipt').waitFor();
            await fits();
            return (await state()).receipts[0];
        };

        await open("manager",".manager-grid");
        assert.match(await el(".manager-grid").innerText(),/400/);
        await open("desk",".desk-stats");
        assert.equal(await el(".desk-stats a").count(),4);

        // The contact editor must reset consent when its destination changes.
        await open('contacts','#contact-search');
        const original = (await api('lab/profiles'))[1];
        await el('#contact-search').fill(original.email);
        assert.equal(await el('#contact-list tbody tr').count(),1);
        await el('#contact-list a[href="#contacts/1"]').click();
        const consent = el('#contact-form [name=emailOptIn]');
        assert(await consent.isChecked());
        await el('#contact-form .group-grid [name=email]').fill('changed@example.test');
        assert.equal(await consent.isChecked(),false);
        await el('#save-contact').click();
        await el('#contact-form [role=status]').filter({hasText:/saved/i}).waitFor();
        const changed = (await api('lab/profiles'))[1];
        assert.equal(changed.email,'changed@example.test');
        assert.equal(changed.emailOptIn,false);
        assert.deepEqual(changed.relatives,original.relatives);
        await fits();
        await open('notices/1','#preview-notice');
        await el('#preview-notice').click();
        await el('#notice-review h2').waitFor();
        assert.doesNotMatch(await el('#notice-review').innerText(),/changed@example\.test/);

        // Exercise the selected household's actual invoice, including partial
        // payment, overpayment protection and separate transaction review.
        await open('member/1','#lab-cards');
        const before = await account();
        const bill = before.invoices.find(i=>i.open>1800 && !i.held);
        assert(bill,'Fixture requires a payable invoice');
        const pay = 'a[href="#member/1/pay/'+bill.id+'"]';
        const amount = el('#pay-form [name=amount]');
        await el(pay).click();
        await amount.fill(((bill.open+1)/100).toFixed(2));
        await el('#pay-review').click();
        await el('#pay-error:not(:empty)').waitFor();
        assert.equal(await el('#pay-confirm').count(),0);
        await amount.fill('18');
        await review();
        // Lose just the reply after the local ledger has accepted the charge.
        // Repeating this confirmation must reuse the exact same command.
        const paymentsUrl = origin+'/api/commons/lab/payments';
        let accepted;
        await page.route(paymentsUrl,async route=>{
            const response = await route.fetch({maxRedirects:0});
            if (response.ok()) accepted = route.request().postDataJSON();
            await route.abort();
        },{times:1});
        await el('#pay-confirm').click();
        await el('dialog[open] [role=alert]:not(:empty)').waitFor();
        assert(accepted?.key);
        assert.equal((await account()).open,before.open-1800);
        const retry = page.waitForRequest(r=>r.method()==='POST' && r.url()===paymentsUrl);
        const receipt = await confirm();
        assert.deepEqual((await retry).postDataJSON(),accepted);
        assert.equal(receipt.status,'approved');
        assert.equal(receipt.invoiceId,bill.id);
        assert.equal(receipt.amount,1800);
        assert.equal((await account()).open,before.open-1800);
        assert(await el('[data-print-receipt]').isVisible());
        await open('member/2/receipt/'+receipt.id,'#screen h1');
        assert.equal(await el('[data-print-receipt]').count(),0,'Do not display another household’s receipt');

        // A declined gift creates an attempt only. An approved gift settles
        // its own invoice and must leave the member's existing balance intact.
        await page.setViewportSize({width:1280,height:900});
        await open('donations','[data-fund="chasunah"]');
        assert.equal(await el('#screen [data-fund]').count(),6);
        await el('[data-fund="chasunah"]').click();
        await el('[data-give="36"]').click();
        const declined = (await state()).cards.find(c=>c.householdId===1 && c.profile==='declined');
        await el('#pay-form [name=cardId]').selectOption(String(declined.id));
        const prior = await account();
        await review();
        const attempt = await confirm();
        assert.equal(attempt.status,'declined');
        assert.equal(attempt.paymentId,null);
        assert.equal(await el('[data-print-receipt]').count(),0);
        assert.deepEqual(await account(),prior);
        await open('member/1/donate','#pay-form');
        await el('#pay-form [name=fund]').selectOption('chasunah');
        await amount.fill('36.75');
        await el('#pay-form [name=frequency]').selectOption('monthly');
        await el('#pay-form [name=occurrences]').fill('3');
        await review();
        const gift = await confirm();
        assert.equal(gift.status,'approved');
        assert.equal(gift.kind,'donation');
        assert.equal(gift.fund,'chasunah');
        assert.equal(gift.amount,3675);
        assert.equal((await account()).open,prior.open);
        const plan = (await state()).schedules.find(s=>s.id===gift.scheduleId);
        assert(plan.nextDate && plan.processed===1);

        await open('payments','#payment-status');
        await el('#payment-status').selectOption('declined');
        await el('#payment-fund').selectOption('chasunah');
        assert.equal(await el('#payment-history tbody tr').count(),1);
        assert(await el('a[href="#payments/receipt/'+attempt.id+'"]').isVisible());
        const cancel = el('[data-cancel-plan="'+plan.id+'"]');
        await cancel.click();
        await el('#pay-confirm').click();
        await cancel.waitFor({state:'detached'});
        assert((await state()).schedules.find(s=>s.id===plan.id).canceled);
        assert.equal((await state()).receipts[0].id,gift.id);
        await open('invoices','#lr-query');
        await open('reports/receipts','#lr-meta');
        await page.setViewportSize({width:390,height:844});
        await open('payments','#payment-search');
        await open('donations','[data-fund="chasunah"]');
        assert.match(await el('[data-fund="chasunah"]').innerText(),/\$36\.75/);
        assert.deepEqual(errors,[]);
        console.log(engine+' passed the isolated office demo browser checks.');
    } finally {
        await browser.close();
        server.close();
    }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
