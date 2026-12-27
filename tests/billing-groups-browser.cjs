// Real website build and an isolated account Worker, with a fresh synthetic ledger per run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const playwright = require('playwright');
const { billingFixture } = require('./billing-service.cjs');

function fictionalHouseholds() {
    const names = [
        'Adler, Dovid & Chaya', 'Alpert, Yaakov & Miriam', 'Appel, Shmuel & Sarah',
        'Atlas, Avi & Leah', 'Baum, Meir & Devorah', 'Beck, Yosef & Rivka',
        'Bender, Moshe & Tamar', 'Berg, Yehuda & Esther', 'Berman, Chaim & Rachel',
        'Blau, Yisroel & Elisheva',
    ];
    const families = ('Bloom Braun Breuer Cohen Davis Deutsch Eisen Epstein Falk Feldman Fine Fischer ' +
        'Frank Friedman Geller Gold Gordon Green Gross Haas Halpern Hirsch Hoffman Isaac Katz Keller ' +
        'Klein Kramer Landau Levy Lewis Lieber Linden Marcus Meyer Miller Moskovitz Newman Perl ' +
        'Rosen Roth Rubin Schwartz Shapiro Silver Stein Stern Weiss Winter Wolf').split(' ');
    const couples = ['Ari & Dina','Binyamin & Sara','Daniel & Chana','Eli & Leah','Isaac & Naomi',
        'Moshe & Rivka','Reuven & Esther','Shimon & Chaya'];
    for (const family of families) for (const couple of couples) names.push(family+', '+couple);
    return names.slice(0,400);
}

async function test() {
    const engine = process.env.BROWSER_ENGINE || 'chromium';
    const root = path.resolve(__dirname,'../dist');
    const output = process.env.BILLING_PREVIEW;
    if (output) fs.mkdirSync(output,{recursive:true});
    let fixture, browser;
    const server = http.createServer((req,res)=>{
        const route = new URL(req.url,'http://localhost').pathname;
        if (route==='/data/calendar.json') {
            res.setHeader('Content-Type','application/json');
            return res.end(JSON.stringify({endpoint:fixture.url}));
        }
        let file = path.resolve(root,'.'+route);
        if (!file.startsWith(root+path.sep)) return res.writeHead(403).end();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file,'index.html');
        if (!fs.existsSync(file)) return res.writeHead(404).end();
        res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css',
            '.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');
        res.end(fs.readFileSync(file));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin = 'http://127.0.0.1:'+server.address().port;
    try {
        fixture = await billingFixture(origin);
        await fixture.grant(true);
        const api = async (route,data)=>{
            const res = await fixture.call('billing/'+route,data?'POST':'GET',data,fixture.clerk.token);
            assert.equal(res.status,200,res.body?.error);
            return res.body;
        };
        const seed = {type:'importHouseholds',names:fictionalHouseholds()};
        const {review} = await api('preview',seed);
        const imported = await api('commands',{...seed,review,key:'sample-households'});
        assert.equal(imported.created,400);
        const {today,households} = await api('office');
        const [year,month] = today.split('-').map(Number);
        const cycle = offset=>new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,7);
        const groupName = 'Family membership';
        const [leaving,skipping] = households;
        const errors = [];
        browser = await playwright[engine].launch(engine==='chromium'?{executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}:{});
        const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
        page.setDefaultTimeout(15000);
        page.on('pageerror',error=>errors.push(error.message));
        await page.route('**/*',r=>[origin,fixture.url].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
        await page.addInitScript(session=>{
            sessionStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));
            localStorage.setItem('zmanim-nocount','1');
        },fixture.clerk);
        const frame = page.frameLocator('iframe[data-home-tool-key=billing]');
        const el = selector=>frame.locator(selector);
        const click = selector=>el(selector).click();
        const capture = async (name,phoneHeight=844,desktopHeight=900)=>{
            for (const [device,width,height] of [['desktop',1366,desktopHeight],['phone',390,phoneHeight]]) {
                await page.setViewportSize({width,height});
                await el('body').evaluate(async b=>{
                    const win = b.ownerDocument.defaultView;
                    if (b.ownerDocument.activeElement!==b) b.ownerDocument.activeElement.blur();
                    win.scrollTo(0,0);
                    await b.ownerDocument.fonts.ready;
                    await new Promise(resolve=>win.requestAnimationFrame(()=>win.requestAnimationFrame(resolve)));
                });
                assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' shell at '+width);
                assert.ok(await el('body').evaluate(b=>b.scrollWidth<=b.clientWidth+1),name+' at '+width);
                if (output) await page.screenshot({path:path.join(output,name+'-'+device+'.png'),animations:'disabled'});
            }
        };
        const post = async (endpoint,button)=>{
            const [response] = await Promise.all([
                page.waitForResponse(r=>r.url()===fixture.url+'/api/billing/'+endpoint && r.request().method()==='POST'),
                click(button),
            ]);
            const result = await response.json();
            assert.equal(response.status(),200,result.error);
            return {body:response.request().postDataJSON(),result};
        };
        const preview = async ()=>{
            const {body,result} = await post('preview','#review');
            await el('#bulk-review h1').waitFor();
            assert.ok(await el('#commit').isDisabled());
            return {body,result};
        };
        const commit = async draft=>{
            await el('#approve input').check();
            const {body,result} = await post('commands','#commit');
            const {key,review,...actual} = body;
            assert.ok(key);
            assert.equal(review,draft.result.review);
            assert.deepEqual(actual,draft.body,'The saved change must match its preview');
            await el('.complete').waitFor();
            await click('#view-group');
            await el('#cycle').waitFor();
            return result;
        };
        await page.goto(origin+'/tools/?tool=billing');
        await el('#search').waitFor();
        await click('#nav-groups');
        await click('#new-group');
        await el('[name=groupName]').fill(groupName);
        await click('#group-select');
        assert.equal(await el('#group-count').innerText(),'400 of 400 selected');
        await el('[name=amount]').fill('120');
        await el('[name=start]').fill(today);
        await capture('group-setup',1680,1120);
        const creation = await preview();
        assert.equal(creation.body.type,'createGroup');
        assert.equal(creation.body.name,groupName);
        assert.equal(creation.result.now,4800000);
        assert.equal(creation.result.total,57600000);
        assert.equal((await api('office')).groups.length,0,'Review must not save a group');
        await capture('group-preview',1290,975);
        await commit(creation);
        const saved = await api('office');
        assert.equal(saved.groups.length,1);
        const [group] = saved.groups;
        assert.equal(group.name,groupName);
        assert.equal(group.members.length,400);
        assert.ok(saved.households.every(h=>h.open===12000));
        assert.equal(await el('#cycle').inputValue(),cycle(1),'An issued first bill should open at the next billing date');
        await capture('group-members');
        // Some households owe both monthly dues and another recurring bill.
        for (const [name,fund,amount,frequency,size,offset] of [
            ['Building pledges','building',3600,'quarterly',85,1],
            ['High Holiday seats','bais',18000,'yearly',152,8],
        ]) {
            const plan={type:'createGroup',name,description:name,fund,amount,frequency,
                householdIds:households.slice(0,size).map(h=>h.id),start:cycle(offset)+'-01',terms:10,occurrences:4};
            const check=await api('preview',plan);
            assert.equal(check.eligible.length,size);
            assert.equal((await api('commands',{...plan,review:check.review,key:'more-groups-'+offset})).generated,0);
        }
        const otherGroups=(await api('office')).groups.slice(1);
        const joining = {name:'Berk, Yossi & Rachel'};
        const added = await api('commands',{type:'household',key:'new-household',...joining});
        joining.id = added.id;
        const openGroup = async ()=>{
            await click('#nav-groups');
            await el('a[href="#groups/'+group.id+'"]').first().click();
            await el('#cycle').waitFor();
        };
        await openGroup();
        const change = async (action,person,offset)=>{
            const billingMonth = cycle(offset);
            await el('#cycle').selectOption(billingMonth);
            await click('[data-change='+action+']');
            await el('#group-change #group-search').fill(person.name);
            await el('#choices input[value="'+person.id+'"]').check();
            if (action==='remove') await capture('group-change',1030);
            const before = (await api('office')).groups;
            const draft = await preview();
            assert.deepEqual(draft.body,{type:'groupChange',groupId:group.id,householdIds:[person.id],action,month:billingMonth});
            assert.equal(draft.result.effectiveDate.slice(0,7),billingMonth);
            assert.equal(draft.result.now,0,'No bill changes today');
            assert.equal(draft.result.total,12000*(action==='skip'?1:12-offset));
            assert.deepEqual((await api('office')).groups,before,'Changes need approval');
            await capture(action+'-preview',1090);
            const committed = await commit(draft);
            assert.equal(committed.changed,1);
            assert.equal(committed.generated,0);
        };
        await change('skip',skipping,1);
        await change('remove',leaving,1);
        await change('add',joining,2);
        await page.reload();
        await el('#search').waitFor();
        await openGroup();
        const roster = async (offset,count,included,excluded)=>{
            await el('#cycle').selectOption(cycle(offset));
            assert.match(await el('#member-count').innerText(),new RegExp(count+' households'));
            assert.equal(await el('#member-list [data-member]').count(),count);
            const search = el('#member-search');
            for (const person of [...included,...excluded]) {
                await search.fill(person.name);
                assert.equal(await el('#member-list [data-member="'+person.id+'"]').count(),Number(included.includes(person)),person.name+' in '+cycle(offset));
            }
            await search.fill('');
        };
        await roster(0,400,[leaving,skipping],[joining]);
        assert.ok(await el('#cycle-prev').isDisabled());
        assert.ok(await el('[data-change=skip]').isDisabled());
        assert.ok(await el('[data-change=remove]').isDisabled());
        await click('#cycle-next');
        assert.equal(await el('#cycle').inputValue(),cycle(1));
        await roster(1,398,[],[leaving,skipping,joining]);
        const differences = async (people,shot)=>{
            await click('#roster-diff > details > summary');
            await click('#roster-diff .review-list > summary');
            const text = await el('#roster-diff').innerText();
            for (const person of people) assert.ok(text.includes(person.name));
            await capture(shot,1060,955);
        };
        await differences([leaving,skipping],'scheduled-changes');
        await roster(2,400,[skipping,joining],[leaving]);
        await differences([skipping,joining],'scheduled-additions');
        await roster(11,400,[skipping,joining],[leaving]);
        assert.ok(await el('#cycle-next').isDisabled());
        const final = await api('office');
        assert.deepEqual(final.groups.slice(1),otherGroups,'Changing membership cannot change building pledges or seats');
        assert.deepEqual(final.households.filter(h=>h.id!==joining.id),saved.households,'Future changes preserve every issued balance');
        assert.equal(final.households.find(h=>h.id===joining.id).open,0,'No retroactive bill');
        await click('#nav-groups');
        await el('#new-group').waitFor();
        assert.match(await el('#group-list').innerText(),/398 households/);
        await el('#group-filter').fill('nonexistent');
        assert.equal(await el('#group-list a').count(),0);
        await el('#group-filter').fill('pledges');
        assert.equal(await el('#group-list a').count(),1);
        assert.match(await el('#group-list').innerText(),/85 households/);
        await el('#group-filter').fill('');
        assert.equal(await el('#group-list a').count(),3);
        await capture('groups');
        // A previously scheduled departure still takes effect when two
        // households subsequently ask to skip the preceding bill.
        const departure={type:'groupChange',action:'remove',month:cycle(3),householdIds:[skipping.id],groupId:group.id};
        const planned=await api('preview',departure);
        await api('commands',{...departure,key:'later-removal',review:planned.review});
        await openGroup();
        await el('#cycle').selectOption(cycle(2));
        await click('[data-change=skip]');
        for (const h of [skipping,joining]) {
            await el('#group-search').fill(h.name);
            await el('#choices input[value="'+h.id+'"]').check();
        }
        const mixed=await preview();
        assert.equal(mixed.result.total,24000);
        const details=await el('#bulk-review .review-list').innerText();
        assert.match(details,/Billing resumes on/);
        assert.match(details,/No further bills/);
        await commit(mixed);
        await roster(2,398,[],[skipping,joining,leaving]);
        await roster(3,399,[joining],[skipping,leaving]);
        assert.deepEqual((await api('office')).households,final.households);
        assert.deepEqual(errors,[]);
        console.log('PASS',engine,'400-household named group, review, issue, scheduled skip, removal, addition, retained balances and saved rosters at desktop and phone widths.');
    } finally {
        await browser?.close();
        await fixture?.backend.dispose();
        server.close();
    }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
