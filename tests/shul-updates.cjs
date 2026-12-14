// Exercise the deployed pages with isolated accounts, messages and events only.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const root=path.resolve(__dirname,'../dist'),out=process.env.SHUL_UPDATES_SCREENSHOTS||'/tmp/shul-updates-screens';fs.mkdirSync(out,{recursive:true});
 let fixture;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
  let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createMessagesFixture(origin);await fixture.configure({CALENDAR_EVENTS_ENABLED:'true',CALENDAR_MESSAGE_IMPORT_ENABLED:'false',CALENDAR_REMINDERS_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false'});fixture.endpoint=(await fixture.backend.ready).origin;
 const {call,owner,password}=fixture;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const day=new Date(today+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+(6-day.getUTCDay()+7)%7);const shabbos=day.toISOString().slice(0,10);
 for(let i=0;i<12;i++)assert.equal((await call('/api/announcements','POST',{id:'updates-message-'+String(i).padStart(3,'0'),text:'Synthetic message '+i+'\nOriginal WORDING stays. שלום לכולם'},owner.token)).status,201);
 assert.equal((await call('/api/announcements','POST',{id:'updates-linked-message',text:'Mazel tov to the Example family on their son’s bar mitzvah this Shabbos. A kiddush will follow davening.'},owner.token)).status,201);
 const privateEvent={id:'updates-private-event',title:'Private meeting',type:'custom',customCategory:'Private',date:today,endDate:today,description:'Secret admin-only information',visibility:'admins',revision:0};
 assert.equal((await call('/api/events/'+privateEvent.id,'PUT',privateEvent,owner.token)).status,201);
 assert.equal((await call('/api/events/manual-public-event','PUT',{...privateEvent,id:'manual-public-event',type:'kiddush',title:'Manual kiddush',date:shabbos,endDate:shabbos,description:'Manually entered calendar information',visibility:'everyone'},owner.token)).status,201);
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[];
 const touchSwipe=async(page,x,y,dx,dy)=>{
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let step=1;step<=8;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*step/8,y:y+dy*step/8}]});await page.waitForTimeout(20);}
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await cdp.detach();
 };
 try{
  for(const width of [320,375,655,1280]){
   const session=(await call('/api/register','POST',{name:'Viewer '+width,email:'viewer'+width+'@example.test',password})).body;
   const context=await browser.newContext({viewport:{width,height:width===375?800:950},hasTouch:width===375,isMobile:width===375,serviceWorkers:'block'});
   await context.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));},session);
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
   const reads=[],opens=[],sessions=[],eventRequests=[];
   page.on('request',request=>{const url=new URL(request.url());if(url.pathname==='/api/announcements/read')reads.push(request);if(url.pathname==='/api/announcements/open')opens.push(request);if(url.pathname==='/api/session')sessions.push(request);if(url.pathname==='/api/events')eventRequests.push(request);});
   await page.goto(origin+'/messages/?tab=calendar');await page.locator('.shul-calendar .cal-day').first().waitFor({timeout:10000}).catch(async error=>{console.log(await page.locator('body').innerText(),errors);console.log(await page.evaluate(()=>({html:document.querySelector('main').innerHTML.slice(-5000),classes:document.body.className,main:document.querySelector('main').getBoundingClientRect().toJSON(),calendar:document.querySelector('.shul-calendar')?.getBoundingClientRect().toJSON()})));await page.screenshot({path:path.join(out,'failure.png'),fullPage:true});throw error;});
   await page.waitForTimeout(350);assert.equal(reads.length,0);assert.equal(opens.length,0,'Calendar alone does not open or read messages');
   assert.equal(await page.locator('.cal-updates-title').innerText(),'Shul Updates');
   assert.equal(await page.locator('.cal-site-title').innerText(),'Calendar');assert.equal(await page.title(),'Calendar · Lakewood Commons');
   const top=await page.evaluate(()=>({cap:document.querySelector('.cal-editor-header').getBoundingClientRect().bottom,tabs:document.querySelector('.cal-updates-tabs').getBoundingClientRect().top}));
   assert(top.tabs-top.cap<=14,'Tabs sit directly below the site header');
   assert.equal(await page.locator('[data-cal-refresh]').count(),1,'One shared refresh button');
   assert.equal(await page.locator('.cal-updates-tabs [role=tab]').count(),2);
   assert.equal(await page.getByRole('button',{name:'Account options',exact:true}).count(),1,'Both tabs have one shared account menu');
   const accountButton=await page.locator('.cal-updates-bar [data-cal-options]').elementHandle();
   assert.equal(await page.locator('[data-updates-unread]').innerText(),'13');
   assert(!await page.locator('body').innerText().then(text=>text.includes(privateEvent.description)),'Viewer cannot see private information');
   await page.locator('[data-cal-options]').click();assert.equal(await page.locator('[data-cal-add]').count(),0);assert.equal(await page.locator('[data-cal-google]').count(),0);await page.locator('dialog[open] [data-cal-close]').click();
   await page.locator('[data-updates-tab=messages]').click();await page.locator('[data-announcement-id="updates-linked-message"]').waitFor();
   assert.equal(await page.locator('.cal-site-title').innerText(),'Messages');assert.equal(await page.title(),'Messages · Lakewood Commons');
   const feed=page.locator('.cal-announcement-feed');const original=await feed.elementHandle();
   const divider=page.locator('.cal-unread-divider');await divider.waitFor();
   const position=await feed.evaluate(el=>el.scrollTop);
   assert.equal(await page.locator('.cal-announcement-compose').isVisible(),false);
   if(width<=375)await page.screenshot({path:path.join(out,'messages-'+width+'.png')});
   await page.locator('[data-updates-tab=calendar]').click();await page.locator('.shul-calendar .cal-day').first().waitFor();
   assert(await accountButton.evaluate(el=>el===document.querySelector('.cal-updates-bar [data-cal-options]')),'The account button survives tab switches and calendar redraws');await page.locator('[data-cal-options]').click();assert(await page.locator('dialog[open] [data-cal-signout]').isVisible());assert.equal(await page.locator('dialog[open] a,[data-cal-access],[data-cal-feedback-inbox]').count(),0);await page.locator('dialog[open] [data-cal-close]').click();
   if(width<=375)await page.screenshot({path:path.join(out,'calendar-'+width+'.png')});
   await page.locator('[data-updates-tab=messages]').click();assert(await original.evaluate(node=>node===document.querySelector('.cal-announcement-feed')),'Tab retains the same feed');
   assert.equal(await divider.count(),1,'Unread divider survives switching tabs');
   assert(Math.abs(await feed.evaluate(el=>el.scrollTop)-position)<3,'Feed scroll position retained');
   if(width===375){
    await feed.evaluate(el=>{el.scrollTop=0;window.latestScrollPositions=[];el.addEventListener('scroll',()=>window.latestScrollPositions.push(el.scrollTop));});
    await page.locator('[data-cal-latest]').click();
    await page.waitForFunction(()=>{const f=document.querySelector('.cal-announcement-feed');return f.scrollHeight-f.clientHeight-f.scrollTop<2;});
    const scroll=await feed.evaluate(el=>({positions:window.latestScrollPositions,end:el.scrollHeight-el.clientHeight}));
    assert(scroll.positions.filter(y=>y>5&&y<scroll.end-5).length>=3,'Latest visibly scrolls through intermediate positions');
    assert.equal(await divider.count(),1,'Latest preserves the visit unread marker');
   }
   assert.equal(await page.locator('[data-cal-message-event]').count(),0,'Messages do not propose calendar events');
   await page.locator('[data-updates-tab=calendar]').click();await page.locator('[data-cal-day="'+shabbos+'"]').click();await page.locator('dialog[open] .cal-event-card').first().waitFor();
   assert.match(await page.locator('dialog[open]').innerText(),/Manually entered calendar information/);
   assert.equal(await page.locator('[data-cal-read-message]').count(),0,'Manual calendar does not link messages');
   await page.locator('dialog[open] [data-cal-close]').click();await page.locator('[data-updates-tab=messages]').click();
   assert.equal(sessions.length,1,'Both tabs share one validated sign-in');
   assert(eventRequests.every(req=>req.headers().authorization==='Bearer '+session.token),'Calendar uses the same account token');
   const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,bar:document.querySelector('.cal-messages-toolbar').getBoundingClientRect().bottom,height:innerHeight,feed:document.querySelector('.cal-announcement-feed').getBoundingClientRect().height}));
   assert(!geometry.overflow,JSON.stringify(geometry));assert(geometry.bar<=geometry.height+1&&geometry.feed>200,JSON.stringify(geometry));
   await page.setViewportSize({width,height:460});await page.waitForTimeout(100);assert(await page.locator('.cal-messages-toolbar').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
   await page.setViewportSize({width,height:950});
   if(width===375){
    assert.equal((await call('/api/announcements/updates-message-000','PUT',{text:'Fresh message content after refresh',revision:1,operationId:'refresh-message-operation'},owner.token)).status,200);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.locator('[data-cal-refresh]').click()]);
    await page.getByText('Fresh message content after refresh',{exact:true}).waitFor();assert.equal(await page.locator('[data-updates-tab=messages]').getAttribute('aria-selected'),'true');
    await page.locator('[data-updates-tab=calendar]').click();await page.locator('[data-cal-day="'+shabbos+'"]').click();await page.locator('dialog[open] [data-cal-close]').click();
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.locator('[data-cal-refresh]').click()]);
    await page.locator('[data-cal-day="'+shabbos+'"]').waitFor();assert.equal(await page.locator('[data-updates-tab=calendar]').getAttribute('aria-selected'),'true');assert.equal(await page.locator('[data-cal-day="'+shabbos+'"]').getAttribute('aria-pressed'),'true','Calendar selection survives refresh');
    const before=await page.locator('.cal-month-title').innerText();let box=await page.locator('.cal-grid-wrap').boundingBox();
    await touchSwipe(page,box.x+box.width*.78,box.y+box.height*.45,-box.width*.55,0);
    await page.waitForFunction(previous=>document.querySelector('.cal-month-title').textContent!==previous,before);
    const month=await page.locator('.cal-month-title').innerText();box=await page.locator('.cal-grid-wrap').boundingBox();
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),touchSwipe(page,box.x+box.width*.5,box.y+20,0,110)]);
    await page.locator('.cal-month-title').waitFor();assert.equal(await page.locator('.cal-month-title').innerText(),month,'Calendar pull refresh retains month');
    assert.equal(await page.locator('dialog[open]').count(),0,'Pull does not click a calendar day');
    await page.locator('[data-updates-tab=messages]').click();await page.locator('[data-announcement-id="updates-linked-message"]').waitFor();
    await feed.evaluate(el=>el.scrollTop=0);box=await feed.boundingBox();
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),touchSwipe(page,box.x+box.width*.5,box.y+15,0,110)]);
    await page.locator('.cal-messages-page').waitFor();assert.equal(await page.locator('[data-updates-tab=messages]').getAttribute('aria-selected'),'true');
    await feed.evaluate(el=>el.scrollTop=300);const navigations=sessions.length;box=await feed.boundingBox();
    await touchSwipe(page,box.x+box.width*.5,box.y+30,0,90);await page.waitForTimeout(100);assert.equal(sessions.length,navigations,'Scrolling older messages does not refresh');
   }
   if(width===375)await page.locator('[data-updates-tab=calendar]').click();await page.locator('[data-cal-message-options]').click();await page.locator('[data-cal-signout]').click();await page.locator('.cal-login').waitFor();
   assert.equal(await page.locator('.cal-updates-tabs,.cal-event-card,.cal-announcement-message').count(),0,'Sign-out clears both private panels');
   assert.match(await page.locator('.cal-login').innerText(),/Shul Updates sign in/);
   if(width===375){
    await page.locator('input[name=email]').fill('viewer375@example.test');await page.locator('input[name=password]').fill(password);await page.locator('.cal-login button[type=submit]').click();
    await page.locator('[data-updates-tab=calendar]').waitFor();await page.locator('[data-updates-tab=calendar]').click();await page.locator('.shul-calendar .cal-day').first().waitFor();
    const active=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('lakewood-commons-calendar-session-v1')));
    assert.equal((await call('/api/session','DELETE',null,active.token)).status,200);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('.cal-login').waitFor();assert.equal(await page.locator('.cal-updates-tabs,.cal-event-card,.cal-announcement-message').count(),0,'Expired account clears both panels');
   }
   await context.close();
  }
  // Account controls remain usable while Calendar is loading or cannot load.
  const delayed=await browser.newContext({viewport:{width:375,height:800},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await delayed.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));Object.defineProperty(navigator.connection,'saveData',{get:()=>true});},fixture.viewer);
  const delayedPage=await delayed.newPage();delayedPage.on('pageerror',error=>errors.push(error.message));let releaseEvents;
  await delayedPage.route(fixture.endpoint+'/api/events?*',route=>new Promise(resolve=>{releaseEvents=async()=>{await route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic calendar outage'}});resolve();};}));
  await delayedPage.goto(origin+'/messages/');await delayedPage.locator('.cal-announcement-feed').waitFor();
  const persistentMenu=await delayedPage.getByRole('button',{name:'Account options',exact:true}).elementHandle(),menuBox=await persistentMenu.boundingBox();
  const loadingEvents=delayedPage.waitForRequest(request=>request.url().startsWith(fixture.endpoint+'/api/events?'));
  await delayedPage.locator('[data-updates-tab=calendar]').tap();await loadingEvents;
  await delayedPage.getByRole('button',{name:'Account options',exact:true}).tap();assert(await delayedPage.locator('dialog[open] [data-cal-signout]').isVisible(),'Account opens during Calendar loading');
  assert.deepEqual(await persistentMenu.boundingBox(),menuBox,'Account stays in the same location on both tabs');
  await releaseEvents();await delayedPage.locator('.cal-reader-status').filter({hasText:'Synthetic calendar outage'}).waitFor();
  assert(await persistentMenu.evaluate(el=>el.isConnected),'Calendar failure does not replace the account button');
  await delayedPage.locator('dialog[open] [data-cal-close]').tap();await delayedPage.getByRole('button',{name:'Account options',exact:true}).tap();await delayedPage.locator('dialog[open] [data-cal-signout]').tap();await delayedPage.locator('.cal-login').waitFor();assert.equal(await delayedPage.locator('.cal-updates-shell').count(),0);await delayed.close();
  const context=await browser.newContext({viewport:{width:375,height:850},serviceWorkers:'block'});
  await context.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.now()}));},owner);
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.goto(origin+'/messages/');
  await page.locator('.cal-announcement-feed').waitFor();assert.equal(await page.locator('.cal-announcement-compose').isVisible(),false,'Owners use the same reading view as members');
  await page.goto(origin+'/admin/#calendar');
  const textarea=page.locator('textarea[name=message]');await textarea.waitFor();await textarea.fill('Unsent message draft');
  await page.locator('[data-updates-tab=calendar]').click();await page.locator('.shul-calendar .cal-day').first().waitFor();await page.locator('[data-updates-tab=messages]').click();assert.equal(await textarea.inputValue(),'Unsent message draft');
  let prompts=0;const cancel=async dialog=>{prompts++;await dialog.dismiss();};page.once('dialog',cancel);
  await page.locator('[data-cal-refresh]').click();assert.equal(await textarea.inputValue(),'Unsent message draft');assert.equal(prompts,1,'Refresh asks before discarding a draft');
  page.on('dialog',async dialog=>{prompts++;await dialog.accept();});
  await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.locator('[data-cal-refresh]').click()]);await textarea.waitFor();assert.equal(await textarea.inputValue(),'');assert.equal(prompts,2,'Only one confirmation for the accepted refresh');
  await page.locator('[data-updates-tab=calendar]').click();await page.locator('[data-cal-options]').click();assert(await page.locator('dialog[open] [data-cal-add]').isVisible());await page.locator('dialog[open] [data-cal-close]').click();
  await page.goto(origin+'/admin/#calendar');await page.locator('[data-updates-tab=calendar]').waitFor();assert.match(await page.locator('main').innerText(),/Shul Updates/);
  await page.goto(origin+'/');await page.locator('[data-community-calendar]').waitFor();assert.match(await page.locator('[data-community-calendar]').innerText(),/Shul Updates/);assert.equal(await page.locator('[data-community-calendar]').getAttribute('href'),'/messages/');
  await context.close();
  const homeSession=(await call('/api/register','POST',{name:'Homepage viewer',email:'homepage@example.test',password})).body;
  const homeContext=await browser.newContext({viewport:{width:375,height:850},serviceWorkers:'block'});
  await homeContext.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));},homeSession);
  const homePage=await homeContext.newPage();homePage.on('pageerror',error=>errors.push(error.message));await homePage.goto(origin+'/');
  await homePage.locator('[data-updates-home-unread]').waitFor();assert.equal(await homePage.locator('[data-updates-home-unread]').innerText(),'13');
  assert.equal((await call('/api/announcements/status','GET',null,homeSession.token)).body.unread,13,'Homepage badge does not mark messages read');
  assert.equal(await homePage.evaluate(()=>sessionStorage.getItem('lakewood-commons-calendar-session-v1')),null,'Passive badge does not pin the remembered account');
  if(await homePage.locator('.luach-announce[open]').count())await homePage.locator('.luach-announce-close').click();
  await homePage.screenshot({path:path.join(out,'home-375.png'),fullPage:true});
  await homePage.evaluate(()=>{const key='lakewood-commons-calendar-session-v1',oldValue=localStorage.getItem(key);sessionStorage.setItem(key,oldValue);localStorage.removeItem(key);window.dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue:null,storageArea:localStorage}));});
  await homePage.locator('[data-updates-home-unread]').waitFor({state:'detached'});
  assert.equal(await homePage.evaluate(()=>sessionStorage.getItem('lakewood-commons-calendar-session-v1')),null,'Sign-out in another tab clears the passive badge account');
  await homeContext.close();
  assert.deepEqual(errors,[]);console.log('Shul Updates passed: real authenticated service, shared refresh and touch pulls, preserved tab/month/date, guarded drafts, horizontal month swipes and feed scrolling, one login, no calendar-only reads, unread/scroll retention, manual event separation, private fields, roles, logout cleanup, 320/375/655/1280 widths, short viewports and homepage. Screenshots: '+out);
 }finally{await browser.close();await fixture.backend.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
