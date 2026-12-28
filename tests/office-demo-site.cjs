// Exercise built site assets, the real tools shell and temporary local Worker databases.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const playwright=require('playwright');
const {billingFixture}=require('./billing-service.cjs');
const {empty}=require('./account-permissions-service.cjs');

async function test(){
    const engine=process.env.BROWSER_ENGINE||'chromium';
    const root=path.resolve(__dirname,'../dist');
    const output=process.env.OFFICE_DEMO_SCREENSHOTS;
    if(output)fs.mkdirSync(output,{recursive:true});
    let fixture,browser;
    const server=http.createServer((req,res)=>{
        const route=new URL(req.url,'http://localhost').pathname;
        if(route==='/data/calendar.json'){
            res.setHeader('Content-Type','application/json');
            return res.end(JSON.stringify({endpoint:fixture.url}));
        }
        let file=path.resolve(root,'.'+route);
        if(!file.startsWith(root+path.sep))return res.writeHead(403).end();
        if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
        if(!fs.existsSync(file))return res.writeHead(404).end();
        res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css',
            '.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');
        res.end(fs.readFileSync(file));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const errors=[],liveRequests=[],diagnostics=[];
    try{
        fixture=await billingFixture(origin);
        const {clerk,owner,call}=fixture;
        const grant=async officeDemo=>{
            const revision=(await call('session','GET',null,clerk.token)).body.user.accessRevision;
            const result=await call('access/'+clerk.user.id+'/permissions','POST',{revision,permissions:{...empty,officeDemo}},owner.token);
            assert.equal(result.status,200);
        };
        browser=await playwright[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}:{});
        const prepare=async session=>{
            const page=await browser.newPage({viewport:{width:1366,height:920},serviceWorkers:'block'});
            page.setDefaultTimeout(20000);
            page.on('pageerror',e=>errors.push(e.message));
            await page.route('**/*',route=>{
                const req=route.request(),url=new URL(req.url());
                if(url.pathname.startsWith('/api/billing/'))liveRequests.push(url.pathname);
                if(url.pathname.endsWith('/lab/issues')&&req.method()==='POST')diagnostics.push(req.postDataJSON());
                return [origin,fixture.url].includes(url.origin)?route.continue():route.abort();
            });
            await page.addInitScript(actor=>{
                localStorage.setItem('zmanim-nocount','1');
                if(actor)sessionStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(actor));
            },session);
            return page;
        };
        const guest=await prepare(null);
        await guest.goto(origin+'/office-demo/');
        await guest.locator('.account-gate').waitFor();
        assert.match(await guest.locator('.account-gate').innerText(),/Sign in/);
        await guest.close();

        const page=await prepare(owner);
        const frame=page.frameLocator('iframe[data-home-tool-key=officeDemo]');
        const el=selector=>frame.locator(selector);
        const click=selector=>el(selector).click();
        const show=async (name,selector)=>{
            await el(selector).waitFor();
            for(const [width,height] of [[390,844],[768,1024],[1366,920]]) {
                await page.setViewportSize({width,height});
                await el('body').evaluate(async b=>{
                    const win=b.ownerDocument.defaultView;
                    await new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
                });
                assert.ok(await el('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1),name+' overflow at '+width);
                if(output)await page.screenshot({path:path.join(output,name+'-'+width+'.png'),animations:'disabled'});
            }
        };
        await page.goto(origin+'/tools/?tool=office-demo');
        await show('overview','.desk-stats');
        await click('#nav-manager');
        await show('manager','.manager-grid');
        assert.match(await el('.manager-grid').innerText(),/400/);
        await click('#nav-books');
        await show('accounting','#books-ledger');
        assert.equal(await el('#books h1').innerText(),'General ledger');
        for(const [section,title] of [['chart','Chart of accounts'],['journal','Journal entry'],['trial','Trial balance'],
            ['balance','Balance sheet'],['income','Income statement'],['bank','Bank reconciliation'],['close','Close period']]){
            await click('#books nav a[href="#books/'+section+'"]');
            await el('#books h1').filter({hasText:title}).waitFor();
            await show('books-'+section,'#books-body');
            if(section==='journal'){
                const form=el('#books-journal');
                await form.locator('[name=fund]').selectOption('building');
                await form.locator('[name=description]').fill('Practice expense');
                const line=form.locator('.bk-line');
                await line.nth(0).locator('[name=code]').selectOption('5200');
                await line.nth(0).locator('[name=debit]').fill('12.50');
                await line.nth(1).locator('[name=code]').selectOption('1000');
                await line.nth(1).locator('[name=credit]').fill('12.40');
                await form.locator('[type=submit]').click();
                await form.locator('[role=alert]').filter({hasText:'balance'}).waitFor();
                await line.nth(1).locator('[name=credit]').fill('12.50');
                await form.locator('[type=submit]').click();
                await el('#status').filter({hasText:'Entry posted'}).waitFor();
                await el('#books-journal [name=description]').evaluate(e=>e.blur());
            }
        }
        await click('#nav-gateway');
        await show('gateway-activity','#screen h1:has-text("Gateway activity")');
        await click('#gw-add');
        await el('.gw-edit input[name=reference]').fill('TEST-WEB02');
        await click('.gw-edit button[type=submit]');
        await el('#gw-rows').filter({hasText:'Awaiting sync'}).waitFor();
        await click('#gw-sync');
        await el('#gw-rows').filter({hasText:'Needs review'}).waitFor();
        await click('#gw-sync');
        await el('#status').filter({hasText:'1 already on file'}).waitFor();
        assert.equal(await el('#gw-rows [data-event]').count(),1);
        await click('#nav-desk');
        await el('.desk-stats').waitFor();
        await click('#create');
        await click('#create-list button[data-form=invoice]');
        await el('dialog[open]').waitFor();
        await el('#bill-find').fill('Adler, Dovid');
        assert.equal(await el('select[name=householdId]').inputValue(),'1');
        await click('#cancel');
        await click('.desk-stat.warn');
        await el('#lr-filter').waitFor({state:'attached'});
        assert.equal(await el('#lr-filter').inputValue(),'overdue');
        await el('#quick-find').fill('Invoice #1');
        await click('#quick-results a[href="#invoices/1"]');
        await click('#lr-receive');
        assert.equal(await el('select[name=householdId]').inputValue(),'1');
        assert.equal(await el('input[name=amount]').inputValue(),'84.00');
        assert.equal(await el('input[data-invoice="1"]').inputValue(),'84.00');
        await el('select[name=method]').selectOption('cash');
        await el('input[name=amount]').fill('5.50');
        await click('#save');
        await el('#status').filter({hasText:'Payment recorded'}).waitFor();
        await el('.lr-document').filter({hasText:'$78.50'}).waitFor();
        await el('#quick-find').fill('Adler, Dovid');
        await click('#quick-results a[href="#household/1"]');
        await el('.family-links').waitFor();
        await click('#nav-issues');
        await el('#test-report').waitFor();
        const recorded=page.waitForResponse(r=>r.url().endsWith('/lab/issues')&&r.request().method()==='POST'&&r.status()===200);
        await el('body').evaluate(b=>{
            const w=b.ownerDocument.defaultView;
            w.dispatchEvent(new w.ErrorEvent('error',{message:'sensitive customer text',filename:'hidden-source.js',lineno:1}));
        });
        await recorded;
        assert.equal(diagnostics.length,1);
        assert.equal(diagnostics[0].code,'browser');
        assert.equal(diagnostics[0].section,'issues');
        assert.ok(diagnostics[0].blocks.length>0);
        assert.doesNotMatch(JSON.stringify(diagnostics),/sensitive|hidden-source|Adler|@|http/);
        await click('#test-report');
        await el('[data-report="2"]').waitFor();
        assert.equal(diagnostics[1].code,'test');
        await click('[data-report="1"]');
        await el('[data-report="1"]').filter({hasText:'Reopen'}).waitFor();
        await show('issues','.masked-layout >> nth=0');
        await click('#demo-day');
        await el('#advance-form input[type=checkbox]').check();
        await click('#advance');
        await el('#status').filter({hasText:'Through'}).waitFor();
        await click('#nav-settings');
        await click('#switch-office');
        await el('#org').filter({hasText:'Maple Hill'}).waitFor();
        await el('.desk-stats').waitFor();
        await page.close();

        await grant(true);
        const staff=await prepare(clerk);
        await staff.goto(origin+'/tools/');
        await staff.locator('[data-tools-links] a[href*="tool=office-demo"]').click();
        const testFrame=staff.frameLocator('iframe[data-home-tool-key=officeDemo]');
        await testFrame.locator('.desk-stats').waitFor();
        assert.equal(await testFrame.locator('#nav-issues').count(),0);
        assert.equal(await testFrame.locator('#nav-books,#nav-gateway').count(),0);
        assert.equal(await testFrame.locator('#journal').isVisible(),false);
        await grant(false);
        await testFrame.locator('#nav-invoices').click();
        await testFrame.locator('.account-gate').waitFor();
        assert.equal(await testFrame.locator('#screen').count(),0);
        assert.deepEqual(liveRequests,[]);
        assert.deepEqual(errors,[]);
        console.log(engine+' · Hosted demo, permission changes, mobile and desktop, owner reports, masked diagnostics, clock and workspace isolation passed.');
    }finally{
        await browser?.close();
        await fixture?.backend.dispose();
        server.close();
    }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
