// Current tools keep only already verified in-memory work through temporary failures.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createAccountFixture}=require('./account-permissions-service.cjs');
const key='lakewood-commons-calendar-session-v1',root=path.resolve(__dirname,'../dist');
(async()=>{let fixture,browser;const errors=[],bodyRequests=[];
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),pathname=url.pathname;if(pathname==='/audit/session-body'){bodyRequests.push({method:req.method,kind:url.searchParams.get('kind')});res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':req.headers.origin||'*','Access-Control-Allow-Headers':'Authorization'});res.flushHeaders();res.write('{"user":');const timer=setTimeout(()=>res.destroy(),url.searchParams.get('kind')==='body-abort'?80:20000);res.on('close',()=>clearTimeout(timer));return;}if(['/data/calendar.json','/data/seats-sync.json'].includes(pathname)){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(pathname.includes('seats')?{endpoint:fixture.seatsEndpoint,accounts:true,pinAccess:true}:{endpoint:fixture.calendarEndpoint}));}let file=path.resolve(root,'.'+pathname);if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 try{
  fixture=await createAccountFixture(origin);fixture.calendarEndpoint=(await fixture.backend.ready).origin;fixture.seatsEndpoint=(await fixture.seats.ready).origin;
  const manager=await fixture.invite('ResilientManager',{messages:true,calendar:true,scheduleMessages:true}),scheduled=await fixture.invite('ResilientScheduler',{scheduleMessages:true});
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
  async function open(session,tool='messages',initial='normal'){
   const context=await browser.newContext({viewport:{width:375,height:850},serviceWorkers:'block'});
   await context.addInitScript(({session,key})=>{if(location.protocol!=='http:')return;localStorage.setItem('zmanim-nocount','1');localStorage.setItem(key,JSON.stringify(session));sessionStorage.setItem(key,JSON.stringify(session));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});},{session,key});
   await context.route('**/*',route=>[origin,fixture.calendarEndpoint,fixture.seatsEndpoint].some(host=>route.request().url().startsWith(host+'/'))?route.continue():route.abort());
   // This fixture tests owner-dialog preparation, not the separate TV project.
   if(session.user.role==='owner')await context.route(origin+'/tv/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><div class="tv-stage"></div><main id="admin"><h1>Synthetic TV fixture</h1></main>'}));
   // The private document must load only on explicit entry. Its own backend
   // checks are separate from the parent page's permission/lifecycle tests.
   let billingLoads=0;
   await context.route(origin+'/billing/',route=>{
    billingLoads++;
    return route.fulfill({contentType:'text/html',body:'<!doctype html><body><a href="#household/1">Household</a><a href="#accounts">Accounts</a><output></output><script>onhashchange=()=>document.querySelector("output").textContent=location.hash;setTimeout(()=>document.body.dataset.billingReady="",100)</script>'});
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let mode=initial,release=null,checks=0;
   // The access dialog may have finished preloading before the service rollout.
   // Keep the parent session current while the older permissions are served only to the frame.
   const accessLoads=[];
   if(initial.startsWith('stale-access'))page.on('request',request=>{
    const url=new URL(request.url());
    if(request.isNavigationRequest()&&url.pathname==='/messages/'&&url.searchParams.get('access')==='1')accessLoads.push(url.href);
   });
   await page.route(fixture.calendarEndpoint+'/api/session',async route=>{
    const staleFrame=mode==='stale-access-persistent'||(mode==='stale-access'&&accessLoads.length===1);
    if(staleFrame&&accessLoads.includes(route.request().frame().url())){
     const result=(await fixture.call('/api/session','GET',null,session.token)).body;
     delete result.user.permissions.officeDemo;
     return route.fulfill({status:200,json:result});
    }
    if(mode==='legacy'){
     const result=(await fixture.call('/api/session','GET',null,session.token)).body;
     delete result.user.permissions.billing;
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
    }
    if(route.request().frame()!==page.mainFrame())return route.continue();checks++;
    if(mode==='hold')await new Promise(resolve=>{release=resolve;});
    if(mode==='503')return route.fulfill({status:503,contentType:'application/json',body:'{"error":"Synthetic service interruption"}'});
    if(mode==='network')return route.abort('failed');
    if(['body-timeout','body-abort'].includes(mode))return route.continue({url:origin+'/audit/session-body?kind='+mode});
    if(mode==='invalid-json')return route.fulfill({status:200,contentType:'application/json',body:'{"incomplete":'});
    if(['401','403'].includes(mode))return route.fulfill({status:Number(mode),contentType:'application/json',body:'{"error":"Synthetic access ended"}'});
    if(['malformed','owner-change','identity-change','name','reorder','null'].includes(mode)){
     const result=(await fixture.call('/api/session','GET',null,session.token)).body;
     if(mode==='malformed')result.user.permissions.phoneBook='yes';
     if(mode==='owner-change')result.user.role='owner';
     if(mode==='identity-change')result.user.id='other-synthetic-account';
     if(mode==='name')result.user.name='Updated display name';
     if(mode==='reorder')result.user.permissions=Object.fromEntries(Object.entries(result.user.permissions).reverse());
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mode==='null'?null:result)});
    }
    return route.continue();
   });
   await page.goto(origin+'/tools/?tool='+tool);
   if(initial==='normal'&&tool)await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();else if(initial==='normal')await page.locator('[data-tools-links]').waitFor();
   return {context,page,setMode:value=>{mode=value;},release:()=>{mode='normal';release?.();},checks:()=>checks,billingLoads:()=>billingLoads,accessLoads};
  }
  const first=await open(manager),{page}=first;const field=page.frameLocator('.luach-tool-frame.is-current').locator('.cal-announcement-compose textarea');await field.fill('Keep this exact unsent message');
  await page.evaluate(()=>{window.originalFrame=document.querySelector('.luach-tool-frame.is-current');});
  const same=async()=>{assert(await page.evaluate(()=>window.originalFrame===document.querySelector('.luach-tool-frame.is-current')),'The original editor iframe must survive');assert.equal(await field.inputValue(),'Keep this exact unsent message');};
  const settled=(target,expected)=>target.page.waitForFunction(state=>
   document.querySelector('.luach-tools-page').dataset.toolsAccess===state &&
   !document.querySelector('[data-tools-connection-retry]').disabled,expected);
  const focus=async(target=first,expected='verified',mode)=>{
   // A re-opened tool may still be finishing its healthy focus check.
   // Arm the synthetic outage only after that check has settled.
   await settled(target,'verified');
   if(mode)target.setMode(mode);
   const before=target.checks(), tab=target.page;
   await Promise.all([
    tab.waitForRequest(req=>req.frame()===tab.mainFrame() && req.url()===fixture.calendarEndpoint+'/api/session'),
    tab.evaluate(()=>dispatchEvent(new Event('focus')))
   ]);
   await settled(target,expected);
   assert(target.checks()>before,'Each focus check must reach the session endpoint');
  };
  for(const mode of ['503','network','body-timeout','body-abort']){
   // Only shorten the deliberate stalled-body case. Real retries and healthy
   // authorization checks must retain the application's normal deadline.
   if(mode==='body-timeout')await page.evaluate(()=>{
    const timeout=AbortSignal.timeout;
    AbortSignal.timeout=ms=>timeout.call(AbortSignal,ms===10000?250:ms);
    window.restoreDeadline=()=>{AbortSignal.timeout=timeout;delete window.restoreDeadline;};
   });
   await focus(first,'stale',mode);if(mode.startsWith('body-'))assert.equal(await page.locator('.luach-tool-frame.is-current').count(),1,mode+' must preserve the verified active editor after HTTP200 body I/O fails');await page.locator('[data-tools-connection]:visible').waitFor();await same();assert.equal(await page.locator('.luach-tool-frame').count(),1,'Unused preparation is removed during stale authority');
   await page.evaluate(()=>{const a=document.createElement('a');a.href='/tools/?tool=calendar';a.textContent='Synthetic new tool';document.querySelector('.luach-tools-page').append(a);a.click();a.remove();});await same();assert.equal(new URL(page.url()).searchParams.get('tool'),'messages');
   await settled(first,'stale');
   if(mode==='body-timeout')await page.evaluate(()=>window.restoreDeadline());
   first.setMode('hold');await page.locator('[data-tools-connection-retry]').click();await page.waitForFunction(()=>document.querySelector('[data-tools-connection-retry]').disabled);await same();
   first.release();await page.locator('[data-tools-connection]').waitFor({state:'hidden'});await same();
  }
  for(const kind of ['body-timeout','body-abort'])assert(bodyRequests.some(request=>request.kind===kind&&request.method==='GET'),'The native fixture served a real HTTP200 partial body for '+kind);
  await fixture.grant(manager,{messages:true,scheduleMessages:true,phoneBook:true});first.setMode('normal');await focus();await same();
  await fixture.grant(manager,{messages:true,scheduleMessages:true});await focus();await same();
  for(const mode of ['name','reorder','normal']){first.setMode(mode);await focus();await same();}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await fixture.grant(manager,{});await focus();await page.waitForFunction(()=>document.querySelectorAll('.luach-tool-frame').length===0);assert.equal((await fixture.call('/api/session','GET',null,manager.token)).status,200,'Removing a grant need not end the login');await first.context.close();

  const role=await open(scheduled,'schedule-messages');const editor=role.page.frameLocator('.luach-tool-frame.is-current').locator('.tx-page textarea').first();await editor.fill('Keep a schedule draft across unrelated role labels');await role.page.evaluate(()=>window.originalFrame=document.querySelector('.luach-tool-frame.is-current'));
  for(const calendar of [true,false]){await fixture.grant(scheduled,{scheduleMessages:true,calendar});await focus(role);assert(await role.page.evaluate(()=>window.originalFrame===document.querySelector('.luach-tool-frame.is-current')));assert.equal(await editor.inputValue(),'Keep a schedule draft across unrelated role labels');}
  await role.context.close();
  const menu=await open(scheduled,'');const focused=menu.page.getByRole('link',{name:'Schedule messages',exact:true});await focused.focus();await menu.page.evaluate(()=>{window.originalLink=document.activeElement;});await focus(menu);assert(await menu.page.evaluate(()=>document.activeElement===window.originalLink&&window.originalLink.isConnected),'A healthy background recheck keeps the focused menu link');await menu.context.close();
  const owner=await open(fixture.owner);await owner.page.locator('h1').evaluate(heading=>{heading.tabIndex=-1;heading.focus({preventScroll:true});});
  for(const key of ['access','feedback']){const frame=owner.page.locator('.luach-tool-frame[data-home-tool-key="'+key+'"].is-ready');await frame.waitFor({state:'attached'});assert.equal(await frame.evaluate(el=>el.contentDocument.querySelectorAll('dialog[open]').length),0,'Prepared '+key+' dialog stays closed');assert(await owner.page.evaluate(()=>document.activeElement===document.querySelector('h1')),'Prepared '+key+' never steals parent focus');}
  await owner.page.getByRole('link',{name:'Back to My tools',exact:true}).click();await owner.page.getByRole('link',{name:'People & access',exact:true}).click();await owner.page.frameLocator('.luach-tool-frame.is-current').locator('.cal-access-dialog[open] [data-cal-person-open]').first().waitFor();await owner.context.close();
  for(const persistent of [false,true]){
   const staleAccess=await open(fixture.owner,'',persistent?'stale-access-persistent':'stale-access');
   await settled(staleAccess,'verified');
   const accessPage=staleAccess.page,accessFrame='iframe[data-home-tool-key=access]';
   await accessPage.getByRole('link',{name:'Shul office demo',exact:true}).waitFor();
   await accessPage.locator(accessFrame+'.is-ready').waitFor({state:'attached'});
   const prepared=accessPage.frameLocator(accessFrame);
   assert.equal(await prepared.locator('[data-account-permission=billing]').count(),1);
   assert.equal(await prepared.locator('[data-account-permission=officeDemo]').count(),0,'Preloaded invitation has the previous set of switches');
   assert.equal(staleAccess.accessLoads.length,1);
   await accessPage.getByRole('link',{name:'People & access',exact:true}).click();
   if(persistent){
    const warning=accessPage.locator('.luach-tool-opening').filter({hasText:'The list of tools is out of date.'});
    await warning.waitFor();
    assert.equal(staleAccess.accessLoads.length,2,'Only one automatic refresh is attempted');
    assert(await accessPage.locator(accessFrame).evaluate(el=>el.inert),'An incomplete permission list cannot be edited');
    staleAccess.setMode('normal');
    await warning.getByRole('button',{name:'Try again',exact:true}).click();
   }
   const refreshed=accessPage.frameLocator(accessFrame+'.is-current');
   await refreshed.locator('.cal-access-dialog[open] [data-cal-person-open="'+fixture.viewer.user.id+'"]').click();
   const loads=staleAccess.accessLoads;
   assert.equal(loads.length,persistent?3:2,'One automatic refresh plus any requested retry');
   assert.equal(new Set(loads).size,loads.length,'Each refresh bypasses previously cached document URLs');
   const demoSwitch=refreshed.locator('[data-account][data-account-permission=officeDemo]');
   await demoSwitch.waitFor();
   for(const grant of [true,false]){
    const saved=accessPage.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/permissions'));
    await demoSwitch.setChecked(grant);
    assert.equal((await saved).status(),200);
    const permissions=(await fixture.call('/api/session','GET',null,fixture.viewer.token)).body.user.permissions;
    assert.equal(permissions.officeDemo,grant);
    assert.equal(permissions.billing,false,'Demo access remains separate from billing');
   }
   await staleAccess.context.close();
  }
  const billingFrame='iframe[data-home-tool-key=billing]',billingLink={name:'Billing & balances',exact:true};
  const bookkeeper=await fixture.invite('OnlyBilling',{billing:true});
  for(const account of [fixture.owner,bookkeeper]){
   const target=await open(account,''),tab=target.page;
   await settled(target,'verified');await tab.getByRole('link',billingLink).waitFor();
   if(account===bookkeeper)assert.equal(await tab.locator('[data-tools-links] a').count(),1);
   assert.equal(target.billingLoads(),0);assert.equal(await tab.locator(billingFrame).count(),0);
   const enterBilling=async()=>{
    await tab.getByRole('link',billingLink).click();await tab.waitForURL('**/tools/?tool=billing');
    await tab.locator(billingFrame+'.is-current.is-ready').waitFor();
    assert.equal(await tab.locator(billingFrame).getAttribute('src'),'/billing/');
    assert.equal(await tab.locator('h1').innerText(),billingLink.name);
   };
   await enterBilling();
   const child=tab.frameLocator(billingFrame);
   for(const [name,hash] of [['Household','#household/1'],['Accounts','#accounts']]){
    await child.getByRole('link',{name,exact:true}).click();
    await child.getByText(hash,{exact:true}).waitFor();
    assert.equal(tab.url(),origin+'/tools/?tool=billing','Billing fragments stay inside the private document');
   }
   for(const width of [320,760,1280]){
    await tab.setViewportSize({width,height:850});assert.equal(await tab.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   }
   await tab.getByRole('link',{name:'Back to My tools',exact:true}).click();
   await tab.locator('[data-tools-links]').waitFor();assert.equal(await tab.locator(billingFrame).count(),0);
   // Reopen while the same account is rechecking its permissions. The
   // successful response must finish the check even with unchanged grants.
   await settled(target,'verified');
   target.setMode('hold');
   await Promise.all([
    tab.waitForRequest(req=>req.frame()===tab.mainFrame() && req.url()===fixture.calendarEndpoint+'/api/session'),
    tab.evaluate(()=>dispatchEvent(new Event('focus')))
   ]);
   await enterBilling();assert.equal(target.billingLoads(),2,'Reopening loads a fresh financial document');
   target.release();
   await settled(target,'verified');
   if(account===bookkeeper){
    assert.equal((await fixture.grant(bookkeeper,{})).status,200);
    await focus(target);assert.equal(await tab.getByRole('link',billingLink).count(),0);
   }else{
    await focus(target,'stale','503');
    assert.doesNotMatch(await tab.locator('[data-tools-connection]').innerText(),/open tool is kept/);
   }
   assert.equal(await tab.locator(billingFrame).count(),0,'Loss of verified billing access removes the entire frame');
   await target.context.close();
  }
  const denied=await open(fixture.viewer,'billing','check-denied');
  await settled(denied,'verified');assert.equal(denied.billingLoads(),0);
  assert.match(await denied.page.locator('[data-tools-menu]').innerText(),/not available/);await denied.context.close();
  const legacy=await open(fixture.owner,'billing','legacy');await settled(legacy,'verified');
  assert.equal(legacy.billingLoads(),0);assert.equal(await legacy.page.getByRole('link',billingLink).count(),0);
  await legacy.page.getByRole('link',{name:'People & access',exact:true}).click();
  const legacyTools=legacy.page.frameLocator('.luach-tool-frame.is-current');
  await legacyTools.locator('[data-cal-person-open="'+fixture.viewer.user.id+'"]').click();
  assert.equal(await legacyTools.locator('[data-account-permission=billing]').count(),0,'Old services hide the unsupported switch');
  const sent=legacy.page.waitForRequest(req=>req.method()==='POST'&&req.url().endsWith('/permissions'));
  await legacyTools.locator('[data-account][data-account-permission=phoneBook]').check();
  assert(!Object.hasOwn((await sent).postDataJSON().permissions,'billing'),'Do not send the new key to older services');
  await legacyTools.getByText('Access updated.',{exact:true}).waitFor();await legacy.context.close();
  const valid=await fixture.invite('DefinitiveManager',{messages:true});
  for(const mode of ['401','403','invalid-json','malformed','null','identity-change','owner-change']){
   const checked=await open(valid);checked.setMode(mode);await checked.page.evaluate(()=>dispatchEvent(new Event('focus')));await checked.page.waitForFunction(()=>document.querySelectorAll('.luach-tool-frame').length===0);await checked.context.close();
  }
  const expired=await open(valid);expired.setMode('503');await expired.page.evaluate(key=>{const value=JSON.parse(sessionStorage.getItem(key));value.expires=Date.now()+250;sessionStorage.setItem(key,JSON.stringify(value));localStorage.setItem(key,JSON.stringify(value));dispatchEvent(new Event('focus'));},key);await expired.page.waitForFunction(()=>document.querySelectorAll('.luach-tool-frame').length===0);await expired.context.close();
  const changed=await open(valid);await changed.page.evaluate(({session,key})=>{sessionStorage.setItem(key,JSON.stringify(session));dispatchEvent(new Event('focus'));},{session:fixture.viewer,key});await changed.page.waitForFunction(()=>document.querySelectorAll('.luach-tool-frame').length===0);await changed.context.close();
  const initial=await open(valid,'messages','503');await initial.page.getByText('Could not check access',{exact:true}).waitFor();assert.equal(await initial.page.locator('.luach-tool-frame').count(),0,'A failed first check never uses cached permission hints');await initial.context.close();
  assert.deepEqual(errors,[]);console.log('PASS refreshed demo permission, manual retry, grant and revocation, billing-only access, no financial preload, fresh documents on return, removal on verification loss, legacy services, exact tools/draft retention through temporary failures, HTTP200 body timeout/transport interruption, retry and unrelated grants/names/key order/role labels; prepared owner dialogs never steal focus and open on selection; blocked stale openings; definitive denial, completed malformed JSON/identity, revocation, token replacement, expiry and first-check gates.');
 }finally{await browser?.close();await fixture?.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
