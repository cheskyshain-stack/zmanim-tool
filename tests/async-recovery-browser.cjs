// Local synthetic services and real browser engines. Never create production activity.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const playwright=require('playwright'),{createLectureFixture,ROOT}=require('./lecture-service.cjs');
const engine=process.env.BROWSER_ENGINE||'chromium',root=path.resolve(__dirname,'../dist');
const out=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','async-recovery',engine);
let fixture,browser,configHold='',configRequests=0;
const held=new Set(),errors=[],checks=[];
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/data/calendar.json'){
  configRequests++;
  if(configHold){if(configHold==='body'){res.writeHead(200,{'Content-Type':'application/json'});res.flushHeaders();}held.add(res);return;}
  res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));
 }
 let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg','.wasm':'application/wasm'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const releaseConfig=()=>{configHold='';for(const res of held){if(!res.destroyed){if(!res.headersSent)res.setHeader('Content-Type','application/json');res.end(JSON.stringify({endpoint:fixture.endpoint}));}}held.clear();};
(async()=>{
 fs.mkdirSync(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 try{
  fixture=await createLectureFixture(origin);const data=await fixture.settled(),album=data.albums.find(a=>a.folderId===ROOT);
  assert.equal((await fixture.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision},fixture.owner.token)).status,200);
  assert.equal((await fixture.call('/api/announcements','POST',{id:'synthetic-recovery-message',text:'Synthetic recovery message'},fixture.owner.token)).status,201);
  assert(['chromium','firefox','webkit'].includes(engine),'Choose a supported Playwright engine');
  browser=await playwright[engine].launch({headless:true,...(engine==='chromium'?{executablePath:process.env.CHROME_BIN||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']}:{})});
  async function open({session=null,fallback=false,short=false}={}){
   const context=await browser.newContext({viewport:{width:375,height:900},serviceWorkers:'block'});
   await context.addInitScript(({session,fallback,short})=>{try{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lecture-flow-speech-cleanup','off');if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));}catch{}if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});if(fallback)Object.defineProperty(AbortSignal,'any',{value:undefined});if(short){const native=AbortSignal.timeout.bind(AbortSignal);window.recoveryDeadlines=[];AbortSignal.timeout=ms=>{window.recoveryDeadlines.push(ms);return native(Math.min(ms,500));};}}, {session,fallback,short});
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith(fixture.endpoint+'/')?route.continue():route.abort());
   const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',error=>errors.push(error.message));return {context,page};
  }
  for(const mode of ['headers','body']){
   configHold=mode;const start=configRequests,{context,page}=await open({short:true});
   await page.goto(origin+'/lectures/');await page.evaluate(()=>window.originalRecoveryAudio=document.getElementById('audio'));
   await page.getByRole('button',{name:'Try again',exact:true}).waitFor();assert.match(await page.locator('#message').innerText(),/timed out/);
   assert.equal(configRequests-start,1,'The configuration entry has one bounded request');assert((await page.evaluate(()=>window.recoveryDeadlines)).includes(10000));
   releaseConfig();await page.getByRole('button',{name:'Try again',exact:true}).click();await page.locator('.track-button').first().waitFor();
   assert(await page.evaluate(()=>document.activeElement?.matches('#featured-title,#library-heading')),'An explicit successful retry restores focus to the loaded library');
   assert(await page.evaluate(()=>document.getElementById('audio')===window.originalRecoveryAudio));checks.push('configuration-'+mode+'-retry');await context.close();
  }
  {
   const {context,page}=await open({fallback:true});let attempts=0;
   await page.route(fixture.endpoint+'/api/lectures/library',route=>{attempts++;if(attempts===1)return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},contentType:'application/json',body:'{"error":"Synthetic outage"}'});if(attempts===2)return route.fulfill({headers:{'Access-Control-Allow-Origin':origin},contentType:'application/json',body:'{"lectures":[],"albums":null}'});return route.continue();});
   await page.goto(origin+'/lectures/');await page.evaluate(()=>window.originalRecoveryAudio=document.getElementById('audio'));
   await page.getByRole('button',{name:'Try again',exact:true}).click();await page.locator('#message').filter({hasText:'could not be read'}).waitFor();
   assert.equal(await page.evaluate(()=>document.activeElement?.id),'lecture-retry','An explicit failed retry keeps a usable focused retry action');
   await page.getByRole('button',{name:'Try again',exact:true}).click();await page.locator('.track-button').first().waitFor();assert.equal(attempts,3);assert.equal(await page.locator('#lecture-retry').count(),0);
   assert(await page.evaluate(()=>document.activeElement?.matches('#featured-title,#library-heading')));
   await page.locator('.track-button').first().click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return !a.paused&&a.duration>90;});await page.locator('#player-play').click();
   await page.locator('#player-open').click();const before=await page.locator('#audio').evaluate(a=>a.currentTime);await page.locator('#player-forward').click();
   const after=await page.locator('#audio').evaluate(a=>a.currentTime);assert(Math.abs(after-before-15)<1,'Retry must not install duplicate skip handlers');
   assert(await page.evaluate(()=>document.getElementById('audio')===window.originalRecoveryAudio));assert.equal(await page.locator('audio').count(),1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:path.join(out,'recovered-player.png')});checks.push('catalog-503-schema-retry-same-audio-single-handler-fallback');await context.close();
  }
  {
   const {context,page}=await open();await page.route(fixture.endpoint+'/api/lectures/library',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':origin},contentType:'application/json',body:'{"lectures":[],"albums":[]}'}));
   await page.goto(origin+'/lectures/');await page.locator('#message').filter({hasText:'No lectures have been published yet'}).waitFor();assert.equal(await page.locator('#lecture-retry').count(),0);checks.push('honest-empty-catalog');await context.close();
  }
  {
   // A real isolated Drive scan changes the catalog while the same listening page stays open.
   const {context,page}=await open();
   const library=fixture.endpoint+'/api/lectures/library';
   const recordings=fixture.folders.get(ROOT).entries;
   await page.clock.install();
   await page.goto(origin+'/lectures/?view=albums');
   const count=page.locator('.album-card-count');
   await count.filter({hasText:'1 lecture'}).waitFor();
   await page.locator('.album-card-link').focus();
   recordings.push({id:'synthetic-count-second',title:'2 Second lecture.wav'});
   await fixture.sync();
   await page.clock.fastForward(120000);
   await count.filter({hasText:'2 lectures'}).waitFor();
   assert(await page.evaluate(()=>document.activeElement.matches('.album-card-link')));
   await page.locator('.album-card-link').click();
   // Firefox on a headless host can play the native media timeline without a sound device when muted.
   if(engine==='firefox')await page.locator('#audio').evaluate(a=>{a.muted=true;});
   await page.locator('.track-button').last().click();
   await page.waitForFunction(()=>!document.getElementById('audio').paused && document.getElementById('audio').duration>90);
   assert(await page.locator('#player-next').isDisabled());
   await page.evaluate(()=>{
    const audio=document.getElementById('audio');
    window.playingAudio=audio;
    audio.currentTime=30;
   });
   const search=page.locator('#filter');
   await search.fill('lecture ');
   recordings.push({id:'synthetic-count-third',title:'3 Third lecture.wav'});
   await fixture.sync();
   const outage=page.waitForResponse(r=>r.url()===library && r.status()===503);
   await page.route(library,route=>route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin}}),{times:1});
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await outage;
   assert.equal(await page.locator('.hero-count').innerText(),'2 lectures');
   assert.equal(await page.locator('#lecture-retry').count(),0);
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   await page.locator('.hero-count').filter({hasText:'3 lectures'}).waitFor();
   assert.equal(await page.locator('.track-button').count(),3);
   assert.equal(await search.inputValue(),'lecture ');
   assert(await page.evaluate(()=>document.activeElement.id==='filter'));
   assert(await page.locator('#audio').evaluate(a=>a===window.playingAudio && !a.error && !a.paused && a.currentTime>=29 && a.src.includes('synthetic-count-second')));
   assert(await page.locator('#player-next').isEnabled());
   await page.locator('#browse-albums').click();
   assert.equal(await count.innerText(),'3 lectures');
   await page.locator('#audio').evaluate(a=>{a.currentTime=a.duration-0.3;});
   await page.waitForFunction(()=>window.playingAudio.src.includes('synthetic-count-third') && !window.playingAudio.paused);
   checks.push('live-album-counts-preserve-search-playback-and-autoplay');await context.close();
  }
  {
   const {context,page}=await open({session:fixture.owner,fallback:true});await page.goto(origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();await page.evaluate(()=>document.querySelector('.luach-announce[open]')?.close());
   await page.locator('.luach-menu a[href="/week/"]').click();await page.locator('#week-host').waitFor();assert.equal(new URL(page.url()).pathname,'/week/');
   await page.goto(origin+'/donate/');await page.locator('.luach-give-page').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.goto(origin+'/messages/');await page.locator('.cal-announcement-message').first().waitFor();await page.locator('[data-updates-tab="calendar"]').click();await page.locator('.cal-day').first().waitFor();assert(await page.locator('[data-cal-options]').isVisible());
   await page.goto(origin+'/tools/?tool=messages');await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();let frame=await (await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();
   await frame.locator('.cal-announcement-compose textarea').fill('Keep this synthetic browser draft');await page.locator('.luach-tool-frame.is-current').evaluate(node=>window.recoveryFrame=node);
   let unavailable=false;await page.route(fixture.endpoint+'/api/session',route=>unavailable&&route.request().method()==='GET'&&!route.request().frame().parentFrame()?route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},contentType:'application/json',body:'{"error":"Synthetic unavailable"}'}):route.continue());
   // Opening a tool can start another session check. Focus events are coalesced
   // while it runs, so wait for the parent to settle before simulating an outage.
   const settled=state=>page.waitForFunction(expected=>
    document.querySelector('.luach-tools-page')?.dataset.toolsAccess===expected &&
    document.querySelector('[data-tools-connection-retry]')?.disabled===false,state);
   const checkAccess=async(offline,expected)=>{
    unavailable=offline;
    await Promise.all([
     page.waitForResponse(response=>response.url()===fixture.endpoint+'/api/session' &&
      response.request().method()==='GET' && response.frame()===page.mainFrame() &&
      response.status()===(offline?503:200)),
     page.evaluate(()=>window.dispatchEvent(new Event('focus')))
    ]);
    await settled(expected);
   };
   await settled('verified');
   await checkAccess(true,'stale');
   assert(await page.locator('.luach-tool-frame.is-current').evaluate(node=>node===window.recoveryFrame));assert.equal(await frame.locator('.cal-announcement-compose textarea').inputValue(),'Keep this synthetic browser draft');
   await checkAccess(false,'verified');
   assert(await page.locator('.luach-tool-frame.is-current').evaluate(node=>node===window.recoveryFrame));checks.push('public-messages-calendar-tools-fallback-and-transient-draft');await context.close();
  }
  {
   const {context,page}=await open({session:fixture.owner});await page.goto(origin+'/lectures/statistics/');await page.locator('[data-ls-total]').waitFor();
   let release;const heldReport=new Promise(resolve=>release=resolve);
   await page.route(fixture.endpoint+'/api/lectures/statistics?**',async route=>{await heldReport;return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic late report failure'}});});
   const requested=page.waitForRequest(request=>request.url().startsWith(fixture.endpoint+'/api/lectures/statistics?'));await page.locator('[data-ls-refresh]').click();await requested;
   await page.evaluate(async session=>{const api=await import('/js/calendar/api.js');api.calendarSession(session);},fixture.viewer);
   release();await page.waitForFunction(()=>!document.querySelector('[data-ls-total]'),null,{timeout:2000});
   assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('lakewood-commons-calendar-session-v1')).token),fixture.viewer.token);
   await page.locator('.account-gate').waitFor();checks.push('private-report-actor-cancellation-clears-immediately-preserves-B');await context.close();
  }
  {
   const {context,page}=await open({session:fixture.owner});await page.goto(origin+'/tools/?tool=lecture-statistics');await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();
   const frame=await (await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();await frame.locator('[data-ls-total]').waitFor();
   let release;const heldReport=new Promise(resolve=>release=resolve);
   // A definitive report denial closes the controller. A fresh successful access
   // check then leaves an explicit reopen gate under the actual parent interceptors.
   const hold=async route=>{await heldReport;return route.fulfill({status:403,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic report access denial'}});};
   await page.route(fixture.endpoint+'/api/lectures/statistics?**',hold);
   const requested=page.waitForRequest(request=>request.url().startsWith(fixture.endpoint+'/api/lectures/statistics?'));await frame.locator('[data-ls-refresh]').click();await requested;
   release();await frame.getByRole('link',{name:'Reload this page',exact:true}).waitFor();assert.equal(await frame.locator('[data-ls-total]').count(),0);
   await page.unroute(fixture.endpoint+'/api/lectures/statistics?**',hold);
   await Promise.all([frame.waitForNavigation({waitUntil:'domcontentloaded'}),frame.getByRole('link',{name:'Reload this page',exact:true}).click()]);
   await frame.locator('[data-ls-total]').waitFor();assert.equal(await frame.evaluate(()=>JSON.parse(sessionStorage.getItem('lakewood-commons-calendar-session-v1')).token),fixture.owner.token);
   checks.push('embedded-freshly-authorized-reload-action-really-navigates');await context.close();
  }
  {
   assert.equal((await fixture.call('/api/feedback','POST',{id:'12345678-1234-4123-8123-123456789abc',message:'Synthetic private recovery suggestion',name:'Synthetic QA',contact:''})).status,201);
   for(const action of ['refresh','read']){
    const {context,page}=await open({session:fixture.owner});await page.goto(origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();await page.evaluate(()=>document.querySelector('.luach-announce[open]')?.close());
    await page.evaluate(async()=>{const {mountSiteFeedback}=await import('/js/site-feedback.js');const host=document.createElement('div');host.id='synthetic-private-inbox';document.body.append(host);mountSiteFeedback(host,{inbox:true});});
    await page.locator('#synthetic-private-inbox .site-feedback-card').waitFor();
    let release;const heldInbox=new Promise(resolve=>release=resolve);
    await page.route(fixture.endpoint+'/api/feedback**',async route=>{await heldInbox;return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic late inbox failure'}});});
    const requested=page.waitForRequest(request=>request.url().startsWith(fixture.endpoint+'/api/feedback'));
    await page.locator(action==='refresh'?'#synthetic-private-inbox [data-feedback-refresh]':'#synthetic-private-inbox [data-feedback-read]').click();await requested;
    await page.evaluate(async session=>{const api=await import('/js/calendar/api.js');api.calendarSession(session);},fixture.viewer);
    release();await page.waitForFunction(()=>!document.querySelector('#synthetic-private-inbox .site-feedback-card'),null,{timeout:2000});
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('lakewood-commons-calendar-session-v1')).token),fixture.viewer.token);
    checks.push('private-inbox-'+action+'-actor-cancellation-clears-immediately-preserves-B');await context.close();
   }
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({engine,userAgent:await (await browser.newPage()).evaluate(()=>navigator.userAgent),checks,errors},null,2));
  console.log('PASS '+engine+': configuration headers/body deadlines, retry, catalog recovery, one audio/controller, unsupported-any fallback and public/private navigation.');
 }finally{releaseConfig();await browser?.close();await fixture?.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
