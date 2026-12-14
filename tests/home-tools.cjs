// Real isolated services and browser storage. Never touches production records.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createAccountFixture,empty}=require('./account-permissions-service.cjs');
const key='lakewood-commons-calendar-session-v1',seatKey='lakewood-commons-seats-session-v1';
(async()=>{
 const root=path.resolve(__dirname,'../dist'),out='/workspace/artifacts/home-tools';fs.mkdirSync(out,{recursive:true});let fixture;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/data/calendar.json'||url.pathname==='/data/seats-sync.json'){
   res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(url.pathname.includes('seats')?{endpoint:fixture.seatsEndpoint,accounts:true,pinAccess:true}:{endpoint:fixture.calendarEndpoint}));
  }
  let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createAccountFixture(origin,{pinNames:['Yoel Mordechai Gottlieb','Rosenberg']});fixture.calendarEndpoint=(await fixture.backend.ready).origin;fixture.seatsEndpoint=(await fixture.seats.ready).origin;
 const manager=await fixture.invite('HomeManager',{calendar:true,messages:true}),organizer=await fixture.invite('HomeSeating',{seating:true});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[];
 const open=async(session,width=375)=>{
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  await context.addInitScript(({session,key})=>{localStorage.setItem('zmanim-nocount','1');if(session)localStorage.setItem(key,JSON.stringify(session));Object.defineProperty(navigator.connection,'saveData',{get:()=>true});},{session,key});
  const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));const calls=[];
  page.on('request',request=>{if(request.url().startsWith(fixture.calendarEndpoint))calls.push({path:new URL(request.url()).pathname,method:request.method()});});
  return {page,context,calls};
 };
 const home=async page=>{await page.goto(origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();await page.evaluate(()=>document.querySelector('.luach-announce[open]')?.close());};
 const passive=calls=>{assert(!calls.some(call=>call.method!=='GET'),'Home and My tools make no activity/read writes');assert(!calls.some(call=>call.path==='/api/announcements'||call.path==='/api/events'),'Home does not open private feeds');};
 try{
  for(const [session,labels]of [[fixture.owner,['Manage calendar','Manage messages','Schedule messages','Seating','Yahrzeit Calendar','Shul Screen View','Screen controls','People & access']],[manager,['Manage calendar','Manage messages']],[organizer,['Seating']]]){
   const current=await open(session);const {page}=current;await home(page);await page.locator('[data-home-tools]:not([hidden])').waitFor();
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),key),null,'Passive home validation does not pin the remembered login');
   await page.locator('[data-home-tools]').click();assert.deepEqual(await page.locator('.luach-tools-dialog a span:first-of-type').allTextContents(),labels);
   assert.equal(await page.locator('.luach-tools-dialog').getAttribute('open'),'');assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
   if(session===fixture.owner){
    await page.screenshot({path:path.join(out,'my-tools-phone.png')});
    await page.keyboard.press('Escape');await page.locator('.luach-tools-dialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>document.activeElement.matches('[data-home-tools]')),true);
    for(const width of [320,375,655,760,1280]){
     await page.setViewportSize({width,height:900});const boxes=await page.evaluate(()=>['[data-home-tools]','.luach-info-button','[data-community-calendar]','.luach-menu'].map(selector=>{const b=document.querySelector(selector)?.getBoundingClientRect();return b?{x:b.x,y:b.y,right:b.right,bottom:b.bottom,height:b.height}:null;}));
     assert(boxes.every(Boolean),JSON.stringify(boxes));assert(boxes[0].y>=boxes[2].bottom+10,`Tools stays below Shul Updates at ${width}`);assert(boxes[0].height>=44&&boxes[0].height<=60);assert(Math.abs(boxes[0].x-boxes[3].x)<1&&Math.abs(boxes[0].right-boxes[3].right)<1);assert(boxes[1].right<=width);assert.equal(await page.locator('.luach-home-bar-inner button').count(),1,'Only Info remains in the header');assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
    }
    await page.setViewportSize({width:375,height:850});await page.screenshot({path:path.join(out,'home-phone.png'),fullPage:true});
    await page.locator('[data-home-tools]').click();await page.mouse.click(2,2);await page.locator('.luach-tools-dialog').waitFor({state:'detached'});
    await page.locator('.luach-info-button').click();await page.locator('dialog[open]').waitFor();await page.keyboard.press('Escape');
    passive(current.calls);await page.locator('[data-home-tools]').click();await page.getByRole('link',{name:'People & access'}).click();await page.locator('[data-cal-users] .cal-person').first().waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tab'),'calendar');assert(!current.calls.some(call=>['/api/announcements/open','/api/announcements/read'].includes(call.path)),'Owner access shortcut does not open/read Messages');
   }else{
    passive(current.calls);await fixture.grant(session,empty);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.locator('[data-home-tools]').waitFor({state:'hidden'});assert.equal(await page.locator('.luach-tools-dialog').count(),0,'Revocation closes an open tool menu');
    await fixture.grant(session,{seating:true});await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.locator('[data-home-tools]:not([hidden])').waitFor();await page.locator('[data-home-tools]').click();assert.deepEqual(await page.locator('.luach-tools-dialog a span:first-of-type').allTextContents(),['Seating']);
    await page.evaluate(key=>{localStorage.removeItem(key);dispatchEvent(new Event('focus'));},key);await page.locator('[data-home-tools]').waitFor({state:'hidden'});assert.equal(await page.locator('.luach-tools-dialog').count(),0,'Sign-out clears tool menu');
   }
   await current.context.close();
  }
  for(const session of [null,fixture.viewer,{...fixture.viewer,user:fixture.owner.user},{...fixture.owner,expires:1}]){
   const current=await open(session);const validation=session&&session.expires>1?current.page.waitForResponse(response=>response.url()===fixture.calendarEndpoint+'/api/session'):null;await home(current.page);if(validation)await validation;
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
  assert.deepEqual(errors,[]);console.log('PASS verified owner/editor/seating tools, basic/forged/expired account hiding, passive session storage, no feed writes, owner access shortcut, live grants/revocation/sign-out, responsive header and restricted remembered PIN seating. '+out);
 }finally{await browser.close();await fixture.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
