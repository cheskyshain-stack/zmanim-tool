// Real isolated services and browser storage. Never touches production records.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createAccountFixture,empty}=require('./account-permissions-service.cjs');
const key='lakewood-commons-calendar-session-v1',seatKey='lakewood-commons-seats-session-v1';
(async()=>{
 const root=path.resolve(__dirname,'../dist'),out=process.env.HOME_TOOLS_OUTPUT||path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','home-tools');fs.mkdirSync(out,{recursive:true});let fixture,tv;
 const tvSource=process.env.SHUL_TV_SOURCE,tvRoot=tvSource&&path.join(tvSource,'tv/dist');
 if(!tvRoot||!fs.existsSync(tvRoot))throw Error('Set SHUL_TV_SOURCE to a built feature/tv-display checkout for this full tools integration test.');
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(tv&&['/api/display/','/tv/controls/api/','/tv/api/'].some(prefix=>url.pathname.startsWith(prefix))){
   try{const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const response=await tv.dispatchFetch(origin+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});if(res.destroyed)return;res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()));
   }catch{if(!res.destroyed)res.writeHead(502).end();return;}
  }
  if(url.pathname==='/data/calendar.json'||url.pathname==='/data/seats-sync.json'){
   res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(url.pathname.includes('seats')?{endpoint:fixture.seatsEndpoint,accounts:true,pinAccess:true}:{endpoint:fixture.calendarEndpoint}));
  }
  const folder=tvRoot&&['/tv/','/display-assets/'].some(prefix=>url.pathname.startsWith(prefix))?tvRoot:root;
  let file=path.resolve(folder,'.'+decodeURIComponent(url.pathname));if(file!==folder&&!file.startsWith(folder+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createAccountFixture(origin,{pinNames:['Yoel Mordechai Gottlieb','Rosenberg']});fixture.calendarEndpoint=(await fixture.backend.ready).origin;fixture.seatsEndpoint=(await fixture.seats.ready).origin;
 if(tvSource){
  const runtime=path.resolve(__dirname,'../worker/calendar'),{build}=require(require.resolve('esbuild',{paths:[runtime]})),{Miniflare,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[runtime]}));
  const bundle=await build({entryPoints:[path.join(tvSource,'tv/src/worker.js')],bundle:true,format:'esm',platform:'browser',write:false});
  tv=new Miniflare(convertV4MiniflareOptions({name:'home-tools-tv-test',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-10-01',bindings:{LOCAL_DEVELOPMENT:'true'},d1Databases:{DB:'synthetic-home-tools-tv'},outboundService:request=>{
   if(new URL(request.url).hostname!=='zmanim-calendar.cheskyshain.workers.dev')return fetch(request);
   const headers=new Headers(request.headers);headers.set('Origin',origin);return fixture.backend.dispatchFetch(request.url,{method:request.method,headers});
  }}));await tv.ready;const db=await tv.getD1Database('DB');for(const file of fs.readdirSync(path.join(tvSource,'tv/migrations')).sort())if(file.endsWith('.sql'))await db.exec(fs.readFileSync(path.join(tvSource,'tv/migrations',file),'utf8').replace(/\n/g,' '));
 }
 const manager=await fixture.invite('HomeManager',{calendar:true,messages:true}),organizer=await fixture.invite('HomeSeating',{seating:true}),screenReader=await fixture.invite('HomeScreenReader',{tvView:true}),lecturer=await fixture.invite('HomeLectures',{lectures:true}),bookkeeper=await fixture.invite('HomeBilling',{billing:true});
 assert.equal((await fixture.call('/api/announcements','POST',{id:'prepared-tools-unread',text:'Prepared tools must leave this unread.'},fixture.owner.token)).status,201);
 assert.equal((await fixture.call('/api/feedback','POST',{id:require('node:crypto').randomUUID(),message:'A suggestion for the owner tools inbox.'})).status,201);
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}),errors=[],activationTimes=[];
 const open=async(session,width=375,pinned=null)=>{
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  await context.addInitScript(({session,key,pinned})=>{localStorage.setItem('zmanim-nocount','1');if(session)localStorage.setItem(key,JSON.stringify(session));if(pinned)sessionStorage.setItem(key,JSON.stringify(pinned));Object.defineProperty(navigator.connection,'saveData',{get:()=>true});},{session,key,pinned});
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));const calls=[];
  await context.route(origin+'/**',async route=>{if(route.request().isNavigationRequest()&&route.request().frame().parentFrame())await new Promise(resolve=>setTimeout(resolve,400));await route.continue();});
  await context.route('https://static.cloudflareinsights.com/**',route=>route.fulfill({contentType:'text/javascript',body:''}));
  page.on('request',request=>{if(request.url().startsWith(fixture.calendarEndpoint))calls.push({path:new URL(request.url()).pathname,method:request.method()});});
  return {page,context,calls};
 };
 const home=async page=>{await page.goto(origin+'/');try{await page.locator('#main[data-home-ready="1"]').waitFor();}catch(error){fs.writeFileSync(path.join(out,'home-failure.json'),JSON.stringify({url:page.url(),errors,body:await page.locator('body').innerText()},null,2));await page.screenshot({path:path.join(out,'home-failure.png'),fullPage:true});throw error;}await page.evaluate(()=>document.querySelector('.luach-announce[open]')?.close());};
 const passive=calls=>{assert(!calls.some(call=>call.method!=='GET'&&call.path!=='/api/presence'),'Home and My tools make no feed activity/read writes');assert(!calls.some(call=>call.path==='/api/announcements'||call.path==='/api/events'),'Home does not open private feeds');};
 try{
  const earlyTimes=[];
  for(const [name,session,shown,pinned]of [['owner',fixture.owner,true],['manager',manager,true],['seating',organizer,true],['screen',screenReader,true],['lectures',lecturer,true],['billing',bookkeeper,true],['reader',fixture.viewer,false],['guest',null,false],['expired',{...fixture.owner,expires:1},false],['pinned-reader',fixture.owner,false,fixture.viewer],['forged-hint',{...fixture.viewer,user:fixture.owner.user},true]]){
   const current=await open(session,375,pinned),{page}=current;let releaseModules,releaseAccount;
   const modules=new Promise(resolve=>releaseModules=resolve),account=new Promise(resolve=>releaseAccount=resolve);
   await page.route('**/js/luach.js?*',async route=>{await modules;await route.continue();});
   await page.route(fixture.calendarEndpoint+'/api/session',async route=>{await account;await route.continue();});
   await page.goto(origin+'/',{waitUntil:'commit'});await page.locator('script[data-home-tools-link]').waitFor({state:'attached'});
   const link=page.locator('[data-home-tools]');assert.equal(await link.isVisible(),shown,name+' link is correct before modules and account checks');
   assert.equal(await page.locator('#main').getAttribute('data-home-ready'),null);assert.equal(current.calls.length,0,'The early link makes no account/feed requests');
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),key),pinned?JSON.stringify(pinned):null,'Showing the link never pins the remembered login');
   if(shown)earlyTimes.push({name,ms:await page.evaluate(()=>Math.round(performance.now()))});
   if(name==='owner'){
    const validating=page.waitForRequest(request=>request.url()===fixture.calendarEndpoint+'/api/session');releaseModules();await validating;await page.locator('#main[data-home-ready="1"]').waitFor();assert(await link.isVisible(),'The link stays visible while account validation is pending');assert.equal(await page.evaluate(()=>document.querySelector('#main')._stopHomeToolsLink),null,'The full controller retires the early listeners');releaseAccount();
   }else if(name==='forged-hint'){
    await link.click({noWaitAfter:true});await page.waitForURL('**/tools/',{waitUntil:'commit'});releaseModules();await page.locator('.luach-tools-page').waitFor();assert.equal(await page.locator('.luach-tool-frame,[data-tools-links]').count(),0,'An early link cannot open private tools before server verification');releaseAccount();await page.getByText('No extra tools are assigned to this account.',{exact:true}).waitFor();assert.equal(await page.locator('.luach-tool-frame').count(),0,'Cached owner hints never grant owner access');
   }
   releaseModules();releaseAccount();await current.context.close();
  }
  fs.writeFileSync(path.join(out,'early-link-timings.json'),JSON.stringify(earlyTimes,null,2));console.log('My tools visible before any app module or account response:',earlyTimes);
  for(const [session,labels]of [[fixture.owner,['Manage calendar','Manage messages','Manage lectures','Schedule messages','Seating','Yahrzeit Calendar','Shul Screen View','Screen controls','Shul office demo','Billing & balances','People & access','Message links','Lecture statistics','Comments & suggestions']],[manager,['Manage calendar','Manage messages']],[organizer,['Seating']],[screenReader,['Shul Screen View']],[lecturer,['Manage lectures']],[bookkeeper,['Billing & balances']]]){
   const current=await open(session);const {page}=current;await home(page);await page.locator('[data-home-tools]:not([hidden])').waitFor();
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),key),null,'Passive home validation does not pin the remembered login');
   if(session===fixture.owner){
    for(const width of [320,375,655,760,1280]){
     await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('.luach-home-bar-inner button').count(),1);
    }
    await page.setViewportSize({width:375,height:850});await page.screenshot({path:path.join(out,'home-phone.png'),fullPage:true});
   }
   passive(current.calls);await page.evaluate(()=>window.homeContinuity='home-is-still-here');await page.locator('[data-home-tools]').click();await page.waitForURL('**/tools/');await page.locator('[data-tools-links]').waitFor();
   assert.equal(await page.locator('dialog[open]').count(),0,'My tools is a page, never a pop-up');assert.deepEqual(await page.locator('[data-tools-links] a span:first-of-type').allTextContents(),labels);
   const warmCount=labels.filter(label=>!['Billing & balances','Shul office demo','Message links'].includes(label)&&(tv||!['Shul Screen View','Screen controls'].includes(label))).length;
   await page.waitForFunction(count=>document.querySelectorAll('.luach-tool-frame.is-ready').length===count,warmCount);
   assert.equal(await page.locator('[data-home-tool-key=billing],[data-home-tool-key=officeDemo],[data-home-tool-key=messageLinks]').count(),0,'No hidden financial or message link tool');
   assert(!current.calls.some(call=>call.method!=='GET'&&call.path!=='/api/presence'),'Preparing permitted pages makes no feed activity/read writes');
   assert.equal(await page.locator('.luach-tool-frame.is-current').count(),0,'Prepared pages stay hidden');
   for(const frame of page.frames().filter(frame=>frame.parentFrame()))await frame.evaluate(()=>window.preparedDocument=true);
   if(session===fixture.owner){
    await page.screenshot({path:path.join(out,'my-tools-page-phone.png'),fullPage:true});
    const enter=async name=>{
     await page.evaluate(()=>{window.toolActivation={clicked:null,ready:null};document.addEventListener('click',()=>{window.toolActivation.clicked=performance.now();const observer=new MutationObserver(()=>{if(document.querySelector('.luach-tool-frame.is-current.is-ready')){window.toolActivation.ready=performance.now();observer.disconnect();}});observer.observe(document.querySelector('[data-tool-screen]'),{attributes:true,subtree:true,childList:true});},{capture:true,once:true});});
     const started=Date.now();await(name==='Comments & suggestions'?page.locator('[data-tools-feedback]'):page.getByRole('link',{name,exact:true})).click();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();const elapsed=Date.now()-started,clickToReady=await page.evaluate(()=>window.toolActivation.ready-window.toolActivation.clicked);activationTimes.push({name,elapsed,clickToReady});fs.writeFileSync(path.join(out,'prepared-activation-timings.json'),JSON.stringify(activationTimes,null,2));assert(elapsed<350,'A prepared page opens before a cold 400ms document load could complete: '+JSON.stringify({name,elapsed,clickToReady}));assert.equal(await page.locator('.luach-tools-page-bar h1').innerText(),name);assert.equal(await page.title(),name+' · Lakewood Commons');assert.equal(await page.frameLocator('.luach-tool-frame.is-current').locator('body').evaluate(()=>window.preparedDocument),true,'Revealing a prepared tool preserves its browsing context');assert.equal(await page.evaluate(()=>window.homeContinuity),'home-is-still-here');assert.equal(new URL(page.url()).pathname,'/tools/');
     for(const width of [320,760,1280]){await page.setViewportSize({width,height:850});const box=await page.locator('.luach-tools-page').boundingBox();assert(box.x>=0&&box.x+box.width<=width+1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
     await page.setViewportSize({width:375,height:850});return page.frameLocator('.luach-tool-frame.is-current');
    };
    let tool=await enter('People & access');await tool.locator('[data-cal-person-open]').first().waitFor();assert.equal(await tool.locator('[data-cal-email-import],[data-cal-sms-import],[data-cal-message-feeds]').count(),0,'People & access contains no message connection shortcuts');assert.equal(await tool.locator('[data-account-permission]:visible').count(),0);await tool.locator('[data-cal-person-open="'+organizer.user.id+'"]').click();assert.deepEqual(await tool.locator('[data-account-permission]:visible').evaluateAll(inputs => inputs.map(input => input.dataset.accountPermission)),['calendar','messages','lectures','scheduleMessages','seating','yahrzeits','tvView','tv','phoneBook','officeDemo','billing']);await tool.locator('[data-cal-person-panel] [data-cal-people-back]').click();assert.equal(await tool.locator('.cal-editor-header').isVisible(),false);assert.equal(await tool.locator('.cal-access-dialog > header').isVisible(),false);
    assert.equal(await tool.locator('.cal-day').count(),0,'People & access skips its own calendar');
    assert(!current.calls.some(call=>['/api/announcements/open','/api/announcements/read'].includes(call.path)),'Owner access shortcut does not open/read Messages');await page.screenshot({path:path.join(out,'connected-people-phone.png')});
    await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    tool=await enter('Manage calendar');await tool.locator('.cal-day').first().waitFor();assert.equal(await tool.locator('[data-updates-tab],.cal-messages-page').count(),0,'Only calendar management opens');await page.screenshot({path:path.join(out,'connected-calendar-phone.png')});await page.goBack();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    tool=await enter('Manage messages');await tool.locator('.cal-messages-page').waitFor();assert.equal(await tool.locator('[data-updates-tab],.shul-calendar').count(),0,'Only message management opens');await tool.locator('.cal-announcement-compose textarea').fill('Unsent local browser draft');
    page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('link',{name:'Back to My tools',exact:true}).click();assert.equal(await tool.locator('.cal-announcement-compose textarea').inputValue(),'Unsent local browser draft');assert.equal(await page.locator('.luach-tool-frame.is-current').count(),1,'Cancel keeps the unsent message');
    const draftHistoryLength=await page.evaluate(()=>history.length);
    page.once('dialog',dialog=>dialog.dismiss());await page.goBack();await page.waitForURL(origin+'/tools/?tool=messages');assert.equal(await tool.locator('.cal-announcement-compose textarea').inputValue(),'Unsent local browser draft');assert.equal(await page.evaluate(()=>history.length),draftHistoryLength,'Canceling native Back restores the same entry without adding a history loop');
    page.once('dialog',dialog=>dialog.accept());await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    tool=await enter('Schedule messages');await tool.locator('.tx-page').waitFor();assert.equal(await tool.locator('.tx-site-header').isVisible(),false);assert.equal(await tool.locator('a[href="/messages/"]').count(),0,'Schedule messages has no old Messages shortcut');await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    tool=await enter('Yahrzeit Calendar');await tool.locator('.yr-card').waitFor();await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    tool=await enter('Seating');await tool.locator('.seats-start').waitFor();assert.equal(await tool.locator('a[href="/yahrzeits/"]').count(),0,'Seating has no shortcut to the separate Yahrzeit tool');assert.equal(await tool.locator('.seats-header').isVisible(),false);await tool.locator('[data-action=start-saved]').click();await tool.locator('#sharing-device-plans[aria-busy=false]').waitFor();await tool.getByRole('button',{name:'Close',exact:true}).click();
    await tool.locator('[data-action=start-create]').click();await tool.locator('#chart-name').waitFor();await tool.locator('#chart-name').fill('Retained tool chart');
    await page.goBack();await tool.locator('.seats-start').waitFor();assert.equal(new URL(page.url()).searchParams.get('tool'),'seating','The first native Back inside a chart returns to Seats home');
    await page.goForward();await tool.locator('#chart-name').waitFor();assert.equal(await tool.locator('#chart-name').inputValue(),'Retained tool chart','Forward restores the same seating chart');
    const inner=page.frames().find(frame=>new URL(frame.url()).pathname==='/seats/');await inner.evaluate(()=>window.print=()=>{dispatchEvent(new Event('beforeprint'));dispatchEvent(new Event('afterprint'));window.printedInsideTool=true;});
    await tool.locator('#print-options > summary').click();await tool.locator('[data-action=browser-print]').click();await inner.waitForFunction(()=>window.printedInsideTool===true);assert.equal(new URL(page.url()).pathname,'/tools/','Printing stays in the tool');
    await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});assert.match(await page.evaluate(()=>localStorage.getItem('lakewood-commons-seats-v1')),/Retained tool chart/,'Leaving the tool commits the current chart edit');
    await page.goBack();await page.locator('#main.is-home [data-home-tools]').waitFor({state:'visible'});assert.equal(new URL(page.url()).pathname,'/','Back from the tools list returns Home in one step, with no invisible seating entries');
    await page.goForward();await page.locator('[data-tools-links]').waitFor();
    await page.waitForFunction(count=>document.querySelectorAll('.luach-tool-frame.is-ready').length===count,warmCount);
    for(const frame of page.frames().filter(frame=>frame.parentFrame()))await frame.evaluate(()=>window.preparedDocument=true);
    if(tv){
     tool=await enter('Screen controls');await tool.locator('#admin h1').waitFor();assert.equal(await tool.locator('.admin-header').isVisible(),false);await page.screenshot({path:path.join(out,'connected-screen-controls-phone.png')});await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
     tool=await enter('Shul Screen View');await tool.locator('.tv-stage').waitFor();await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    }
    tool=await enter('Comments & suggestions');await tool.locator('.site-feedback-card').waitFor();assert.equal(await tool.locator('.cal-feedback-dialog > header').isVisible(),false);assert.equal(await tool.locator('.cal-announcement-feed,.cal-day').count(),0,'The inbox shortcut opens directly');assert.equal((await fixture.call('/api/feedback/summary','GET',null,fixture.owner.token)).body.unread,1,'Preparing and opening the inbox does not mark suggestions read');await page.screenshot({path:path.join(out,'connected-suggestions-phone.png')});assert.equal(await tool.locator('[data-feedback-form],[data-feedback-view]').count(),0,'Received suggestions stay separate from the Info writing form');await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-menu]').waitFor({state:'visible'});
    await page.goBack();await page.locator('#main.is-home [data-home-tools]').waitFor({state:'visible'});assert.equal(new URL(page.url()).pathname,'/','A logical Back link must not make the browser reopen the tool just left');
    await page.goForward();await page.locator('[data-tools-links]').waitFor();
    await page.getByRole('link',{name:'Back to Home',exact:true}).click();await page.waitForURL(origin+'/');assert.equal(await page.locator('.luach-tool-frame').count(),0,'Leaving My tools discards all prepared private pages');assert.equal(await page.evaluate(()=>window.homeContinuity),'home-is-still-here');
    await page.locator('.luach-menu a[href="/week/"]').click();await page.locator('.reader-schedule-links').waitFor();assert.equal(await page.evaluate(()=>window.homeContinuity),'home-is-still-here');await page.goBack();await page.locator('#main.is-home [data-home-tools]').waitFor({state:'visible'});
   }else{
    if(session===manager){
     assert.equal((await fixture.call('/api/announcements/status','GET',null,session.token)).body.unread,1,'Hidden preparation preserves the unread message');
     const reading=page.waitForRequest(request=>request.url().includes('/api/announcements/read')&&request.method()==='POST');
     await page.getByRole('link',{name:'Manage messages',exact:true}).click();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();await reading;
     assert(current.calls.some(call=>call.path==='/api/announcements/open'),'Actual activation records the message feed opening');
    }
    if(session===screenReader&&tv){
     await page.getByRole('link',{name:'Shul Screen View',exact:true}).click();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();await page.frameLocator('.luach-tool-frame.is-current').locator('.tv-stage').waitFor();
     for(const method of ['GET','POST']){const response=await tv.dispatchFetch(origin+'/tv/controls/api/admin/'+(method==='GET'?'me':'items'),{method,headers:{Authorization:'Bearer '+session.token,Origin:origin,'X-Display-Request':'1','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});assert.equal(response.status,403,'View-only screen access cannot reach management or write directly');}
     await page.goto(origin+'/tv/controls/');await page.getByText('Ask the shul administrator for permission to manage the shul screen.',{exact:true}).waitFor();assert.equal(await page.locator('[data-new=announcement]').count(),0);
     await page.goto(origin+'/tools/?tool=screen-controls');await page.getByText('This tool is not available to your account.',{exact:true}).waitFor();assert.equal(await page.locator('.luach-tool-frame.is-current').count(),0);assert.equal(await page.locator('[data-tool-id=screen-controls]').count(),0);
     await page.getByRole('link',{name:'Shul Screen View',exact:true}).click();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();await page.reload();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();assert.equal(new URL(page.url()).searchParams.get('tool'),'screen','Refresh restores the selected tool page');
    }
    if(session===organizer){await page.getByRole('link',{name:'Seating',exact:true}).click();await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();}
    await fixture.grant(session,empty);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.waitForFunction(()=>!document.querySelector('.luach-tool-frame'));await page.getByText('No extra tools are assigned to this account.',{exact:true}).waitFor();
    await fixture.grant(session,{seating:true});await page.evaluate(()=>dispatchEvent(new Event('focus')));if(new URL(page.url()).search)await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.locator('[data-tools-links]').waitFor();assert.deepEqual(await page.locator('[data-tools-links] a span:first-of-type').allTextContents(),['Seating']);
    await page.evaluate(key=>{localStorage.removeItem(key);sessionStorage.removeItem(key);dispatchEvent(new Event('focus'));},key);await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();assert.equal(await page.locator('.luach-tool-frame').count(),0);
   }
   await current.context.close();
  }
  for(const session of [null,fixture.viewer,{...fixture.viewer,user:fixture.owner.user},{...fixture.owner,expires:1}]){
   const current=await open(session);const validation=session&&session.expires>1?current.page.waitForResponse(response=>response.url()===fixture.calendarEndpoint+'/api/session'):null;await home(current.page);if(validation)await validation;await current.page.locator('[data-home-tools]').waitFor({state:'hidden'});
   assert.equal(await current.page.locator('[data-home-tools]').isVisible(),false,'Guest, reader, expired and forged cached permissions have no tools');passive(current.calls);await current.context.close();
  }
  for(const name of ['Yoel Mordechai Gottlieb','Rosenberg']){
   const current=await open(null);const {page}=current;await page.goto(origin+'/seats/');await page.locator('#seats-unlock').waitFor();await page.locator('#seats-name').fill(name.toUpperCase());await page.locator('#seats-pin').fill('654321');await page.locator('#seats-unlock [type=submit]').click();await page.locator('.seats-start').waitFor();
   const stored=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),seatKey);assert.equal(stored.name,name);assert.equal((await fixture.seatCall('/api/info','GET',null,stored.token)).body.pinAccess,true);
   await page.reload();await page.locator('.seats-start').waitFor();await page.locator('[data-action=start-saved]').click();await page.locator('#sharing-device-plans[aria-busy=false]').waitFor();assert(!await page.locator('dialog[open]').innerText().then(text=>text.includes('PIN')));await page.getByRole('button',{name:'Close',exact:true}).click();
   await page.locator('[data-action=logout]').click();await page.locator('#seats-unlock').waitFor();assert.equal((await fixture.seatCall('/api/info','GET',null,stored.token)).status,401,'PIN sign-out revokes the server session');await current.context.close();
  }
  const denied=await open(null);await denied.page.goto(origin+'/seats/');await denied.page.locator('#seats-name').fill('Other organizer');await denied.page.locator('#seats-pin').fill('654321');await denied.page.locator('#seats-unlock [type=submit]').click();await denied.page.getByText('Use your shul account, or an organizer name approved for PIN sign-in.',{exact:true}).waitFor();assert.equal(await denied.page.locator('.seats-start').count(),0);await denied.context.close();
  const account=await open(organizer);await account.page.goto(origin+'/seats/');await account.page.locator('.seats-start').waitFor();assert.equal(await account.page.locator('#seats-unlock').count(),0,'Assigned shared account still opens seating without a PIN');await account.context.close();
  const logoutAccount=await fixture.invite('ConnectedLogout',{seating:true}),logout=await open(logoutAccount);await home(logout.page);await logout.page.locator('[data-home-tools]:not([hidden])').click();await logout.page.getByRole('link',{name:'Seating',exact:true}).click();await logout.page.locator('.luach-tool-frame.is-current.is-ready').waitFor();await logout.page.frameLocator('.luach-tool-frame.is-current').locator('[data-action=logout]').click();await logout.page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();assert.equal(await logout.page.locator('.luach-tool-frame').count(),0);assert.equal((await fixture.call('/api/session','GET',null,logoutAccount.token)).status,401,'Signing out inside a tool clears Home and the shared server session');await logout.context.close();
  assert.deepEqual(errors,[]);console.log('PASS full My tools page with URLs, Back and refresh, direct People & access, view-only screen grants with blocked controls and writes, responsive tools, retained drafts, seating save/print, revocation, sign-out and approved PIN seating. '+out);
 }finally{await browser.close();await tv?.dispose();await fixture.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
