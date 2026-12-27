// The actual static build, sign-in service and private SQLite worker. No live data.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const {billingFixture} = require('./billing-service.cjs');
const pw = require('playwright');

async function test() {
    const root = path.resolve(__dirname,'../dist');
    const engine = process.env.BROWSER_ENGINE || 'chromium';
    let fixture, browser;
    const server = http.createServer((req,res) => {
        const route=new URL(req.url,'http://localhost').pathname;
        if (route==='/data/calendar.json') {
            res.setHeader('Content-Type','application/json');
            return res.end(JSON.stringify({endpoint:fixture.url}));
        }
        let file=path.resolve(root,'.'+route);
        if (file!==root && !file.startsWith(root+path.sep)) return res.writeHead(403).end();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file=path.join(file,'index.html');
        if (!fs.existsSync(file)) return res.writeHead(404).end();
        res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css',
            '.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');
        res.end(fs.readFileSync(file));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    try {
        fixture=await billingFixture(origin);
        browser=await pw[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}:{});
        const errors=[];
        const open=async session=>{
            const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
            page.on('pageerror',err=>errors.push(err.message));
            page.setDefaultTimeout(9000);
            await page.route('**/*',r=>[origin,fixture.url].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
            if(session) await page.addInitScript(value=>{
                sessionStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(value));
                localStorage.setItem('zmanim-nocount','1');
            },session);
            return page;
        };
        for(const session of [null,fixture.clerk]){
            const page=await open(session);
            await page.goto(origin+'/billing/');
            await page.locator('.account-gate').waitFor();
            assert.equal(await page.locator('#screen').count(),0);
            await page.close();
        }
        await fixture.grant(true);
        const page=await open(fixture.clerk);
        await page.goto(origin+'/tools/');
        const link=page.getByRole('link',{name:'Billing & balances',exact:true});
        await link.waitFor();
        assert.equal(await page.locator('[data-home-tool-key=billing]').count(),0);
        await fixture.age(fixture.clerk,31);
        await link.click();
        const frame=page.frameLocator('iframe[data-home-tool-key=billing]');
        const el=s=>frame.locator(s).first();
        const click=s=>el(s).click();
        const fill=(name,value)=>el('#bulk-setup [name='+name+']').fill(value);
        const shot=async(name,width=390,height=844)=>{
            await page.setViewportSize({width,height});
            await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            assert.ok(await el('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1));
            if(process.env.BILLING_PREVIEW)await page.screenshot({path:path.join(process.env.BILLING_PREVIEW,name+'.png')});
        };
        await el('dialog [type=password]').waitFor();
        assert.equal(await el('#search').count(),0);
        await el('dialog [type=password]').fill(fixture.password);
        await click('dialog[open] [type=submit]');
        await el('#search').waitFor();
        assert.equal(await el('a[download]').isVisible(),false);
        await click('a[href="#import"]');
        await fill('names',Array.from({length:400},(_,i)=>'Sample family '+String(i+1).padStart(3,'0')).join('\n'));
        const review=async()=>{await click('#review');await el('#bulk-review h1').waitFor();};
        const approve=async()=>{assert.ok(await el('#commit').isDisabled());await click('#approve input');await click('#commit');};
        await review();
        await fixture.age(fixture.clerk,6);
        await approve();
        await el('dialog [type=password]').fill('incorrect password');
        await click('dialog[open] [type=submit]');
        await el('dialog[open] [role=alert]:not(:empty)').waitFor();
        await el('dialog [type=password]').fill(fixture.password);
        await click('dialog[open] [type=submit]');
        await click('#bill-imported');
        assert.equal(await el('#group-count').innerText(),'400 of 400 selected');
        await click('#group-clear');
        await click('#group-select');
        await fill('amount','120');
        await el('h1').evaluate(h=>h.ownerDocument.defaultView.scrollTo(0,0));
        await shot('monthly-phone',390,1660);
        await shot('monthly-desktop',1280,1024);
        await review();
        assert.match(await el('#bulk-review').innerText(),/400 households included/);
        assert.match(await el('#bulk-review').innerText(),/\$48,000/);
        assert.match(await el('#bulk-review').innerText(),/\$576,000/);
        await shot('review-desktop',1280,1024);
        await shot('review-phone',390,1330);
        await approve();
        await el('.complete').waitFor();
        assert.match(await el('.complete').innerText(),/400 invoices issued/);
        await shot('issued-phone');
        await click('#nav-accounts');
        await el('#search').waitFor();
        await shot('households-phone');
        await click('a[href="#group"]');
        await click('#group-select');
        await el('[name=preset]').selectOption('annual');
        assert.equal(await el('[name=description]').inputValue(),'');
        await fill('description','Annual seat reservation');
        await fill('amount','180');
        await fill('start',String(new Date().getUTCFullYear()+1)+'-09-01');
        await review();
        await shot('annual-desktop',1280,1010);
        assert.equal(await frame.locator('.bill-totals dd').last().innerText(),'$0');
        await approve();
        await el('.complete').waitFor();
        assert.match(await el('.complete').innerText(),/No bills were issued today/);
        await click('#nav-schedules');
        await el('#schedule-search').fill('Sample family 372');
        assert.equal(await frame.locator('.schedule').count(),2);
        await shot('schedules-tablet',768,980);
        await page.getByRole('link',{name:'Back to My tools',exact:true}).click();
        await link.waitFor();
        await link.click();
        await el('#search').waitFor();
        await fixture.grant(false);
        await click('#nav-funds');
        await el('.account-gate').waitFor();
        assert.equal(await el('#screen').count(),0);
        const owner=await open(fixture.owner);
        await owner.goto(origin+'/billing/');
        await owner.locator('a[download]').waitFor();
        await owner.locator('#search').waitFor();
        assert.match(await owner.locator('main').innerText(),/\$48,000/);
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'website, sign in, 400 monthly and annual schedules, password prompt, owner and clerk, access removal.');
    } finally {
        if (browser) await browser.close();
        if (fixture) await fixture.backend.dispose();
        server.close();
    }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
