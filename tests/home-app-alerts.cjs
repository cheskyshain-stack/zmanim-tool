// Main-app navigation and opt-in push enrollment use isolated accounts and subscriptions.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {createECDH,randomBytes}=require('node:crypto'),{chromium}=require('playwright');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const root=path.resolve(__dirname,'../dist');let fixture;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
  let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createMessagesFixture(origin);fixture.endpoint=(await fixture.backend.ready).origin;
 const ecdh=createECDH('prime256v1');ecdh.generateKeys();
 const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/synthetic-main-app',keys:{auth:randomBytes(16).toString('base64url'),p256dh:ecdh.getPublicKey().toString('base64url')}};
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}),errors=[];
 try{
  const context=await browser.newContext({viewport:{width:393,height:852},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',serviceWorkers:'allow'});
  await context.addInitScript(({session,subscription})=>{
   localStorage.setItem('zmanim-nocount','1');if(!localStorage.getItem('lakewood-commons-calendar-session-v1'))localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));
   Object.defineProperty(navigator,'standalone',{value:true});Object.defineProperty(navigator.connection,'saveData',{get:()=>true});
   const original=matchMedia;window.matchMedia=query=>{const value=original(query);if(query==='(display-mode: standalone)')Object.defineProperty(value,'matches',{value:true});return value;};
   Object.defineProperty(Notification,'permission',{get:()=> 'granted'});let saved=null;
   PushManager.prototype.getSubscription=async()=>saved;PushManager.prototype.subscribe=async options=>{saved={...subscription,options,toJSON:()=>subscription};return saved;};
  },{session:fixture.viewer,subscription});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));const enrollments=[];page.on('request',request=>{if(request.method()==='PUT'&&request.url()===fixture.endpoint+'/api/phone-reminders')enrollments.push(request);});
  await page.goto(origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();await page.evaluate(()=>document.querySelector('.luach-announce[open]')?.close());
  const manifest=await page.evaluate(async()=>await(await fetch(document.querySelector('link[rel=manifest]').href)).json());assert.equal(manifest.id,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');assert.equal(new URL(manifest.start_url,origin).pathname,'/');
  assert.equal(enrollments.length,0,'Opening the main app never enrolls notifications automatically');
  await page.locator('#main .luach-menu a.luach-home-primary').click();await page.locator('.reader-schedule-links').waitFor();assert.equal(new URL(page.url()).pathname,'/week/','Daily zmanim remain inside the app');
  const printLink=page.locator('.reader-schedule-links a').first();await printLink.evaluate(el=>el.addEventListener('click',event=>event.preventDefault(),{once:true}));await printLink.click();assert.equal(await printLink.getAttribute('target'),'_blank','iPhone print-capable pages open in the browser');assert.equal(await printLink.getAttribute('href'),origin+'/chart/');assert.equal(new URL(page.url()).pathname,'/week/','Opening a printable page keeps the app in place');await page.locator('#main .luach-bar a[href="/"]').click();await page.locator('#main[data-home-ready="1"]').waitFor();
  await page.locator('#main .luach-menu a[href="/donate/"]').click();await page.locator('.luach-give-page').waitFor();assert.equal(new URL(page.url()).pathname,'/donate/');await page.locator('#main .luach-bar a[href="/"]').click();await page.locator('#main[data-home-ready="1"]').waitFor();
  await page.locator('[data-community-calendar]').click();await page.waitForURL('**/messages/');await page.locator('[data-cal-message-alerts]').click();
  await page.locator('dialog[open] .cal-primary:not([disabled])').waitFor();assert.equal(enrollments.length,0);
  await page.getByRole('button',{name:'Turn on message alerts',exact:true}).click();await page.getByRole('button',{name:'Turn off message alerts',exact:true}).waitFor();
  assert.equal(enrollments.length,1);assert.equal(enrollments[0].postDataJSON().mode,'messages');
  const status=await fixture.call('/api/phone-reminders/status','POST',{endpoint:subscription.endpoint},fixture.viewer.token);assert.equal(status.body.messageAlerts,true);
  assert.equal(await page.evaluate(async()=>{const registration=await navigator.serviceWorker.getRegistration('/admin/calendar/');return new URL(registration.scope).pathname;}),'/admin/calendar/','Existing subscriptions retain their worker scope');
  await page.locator('dialog[open] [data-cal-close]').click();await page.locator('.cal-editor-header a[href="/"]').click();await page.locator('#main[data-home-ready="1"]').waitFor();assert.equal(new URL(page.url()).pathname,'/');
  assert.equal((await fixture.call('/api/phone-reminders/status','POST',{endpoint:subscription.endpoint},fixture.viewer.token)).body.messageAlerts,true,'Returning home retains message alerts');
  await context.close();assert.deepEqual(errors,[]);console.log('PASS main app identity/start/scope, iPhone browser printing handoff, shared login from Home to Messages, explicit push enrollment with the original worker and retained alerts on Home. Native iPhone delivery requires a real device.');
 }finally{await browser.close();await fixture.backend.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
