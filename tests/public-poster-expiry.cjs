// Only served local files. No production requests or message-account operations.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../dist');
const output=process.env.POSTER_EXPIRY_OUTPUT||fs.mkdtempSync('/tmp/public-poster-expiry-');
fs.mkdirSync(output,{recursive:true});
const server=http.createServer((req,res)=>{
 let file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
 if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
 if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true}),errors=[],checks=[];
 async function newPage(width,timezone='America/New_York'){
  const context=await browser.newContext({viewport:{width,height:width<600?740:950},timezoneId:timezone,serviceWorkers:'block'});
  await context.addInitScript(()=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.now()}));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{get:()=>true});});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));return {context,page};
 }
 try{
  for(const width of [375,1440])for(const timezone of ['Pacific/Honolulu','Asia/Jerusalem']){
   const {context,page}=await newPage(width,timezone);
   await page.clock.setFixedTime(new Date('2026-12-06T04:59:00Z')); // 11:59 PM Motzai Shabbos in New York.
   await page.goto(origin+'/schedules/');await page.locator('.is-rain-notice').waitFor();
   await page.evaluate(()=>document.fonts.ready);
   assert.match(await page.locator('.is-rain-notice').innerText(),/Starting/);
   const sections=await page.locator('.luach-sheet').count();assert(sections>1,'Chanukah and the notice are both visible');
   await page.locator('#sheet-print').focus();
   await page.evaluate(()=>{window.expiryDocument={kept:true};window.scrollTo(0,50);});
   const scroll=await page.evaluate(()=>scrollY);
   if(timezone==='Pacific/Honolulu')await page.screenshot({path:path.join(output,'before-'+width+'.png'),fullPage:true});
   await page.clock.setFixedTime(new Date('2026-12-06T05:00:00Z'));
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>!document.querySelector('.is-rain-notice'));
   assert.equal(await page.locator('.luach-sheet').count(),sections-1,'Only the expired notice comes off');
   assert((await page.locator('.luach-sheet-name').allTextContents()).some(text=>text.includes('חנוכה')));
   assert.equal(new URL(page.url()).pathname,'/schedules/');
   assert.equal(await page.evaluate(()=>window.expiryDocument.kept),true,'No full page reload');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'sheet-print','Print focus is preserved');
   assert(Math.abs(await page.evaluate(()=>scrollY)-scroll)<=1,'The existing scroll position is preserved');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(timezone==='Pacific/Honolulu')await page.screenshot({path:path.join(output,'after-'+width+'.png'),fullPage:true});
   await page.clock.setFixedTime(new Date('2026-12-06T13:00:00Z'));await page.reload();await page.locator('.luach-sheet').first().waitFor();
   assert.equal(await page.locator('.is-rain-notice').count(),0,'A Sunday-morning visit does not show the old notice');
   checks.push({width,timezone,expiredNoticeRemoved:true,otherPostersRemain:true,focusAndScroll:true});await context.close();
  }
  // The minute check updates an unattended page, without a focus or visibility event.
  {
   const {context,page}=await newPage(375);
   await page.clock.install({time:new Date('2026-12-06T04:59:00Z')});
   await page.goto(origin+'/schedules/');await page.locator('.is-rain-notice').waitFor();
   await page.clock.fastForward(61000);await page.waitForFunction(()=>!document.querySelector('.is-rain-notice'));
   assert.equal(new URL(page.url()).pathname,'/schedules/');checks.push({automaticMinuteExpiry:true});await context.close();
  }
  // Keep the document intact while native print preview is open, then expire it.
  {
   const {context,page}=await newPage(1440);
   await page.clock.setFixedTime(new Date('2026-12-06T04:59:00Z'));
   await page.goto(origin+'/schedules/');await page.locator('.is-rain-notice').waitFor();
   await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
   await page.clock.setFixedTime(new Date('2026-12-06T05:01:00Z'));
   await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   assert.equal(await page.locator('.is-rain-notice').count(),1,'An open print document is not removed');
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await page.waitForFunction(()=>!document.querySelector('.is-rain-notice'));
   checks.push({printingDefersExpiry:true});await context.close();
  }
  // A lone notice and the last full-day poster both return to Home after their day.
  for(const [label,before,after,notice]of [
   ['future-weeknight','2027-12-06T04:59:00Z','2027-12-06T05:00:00Z',true],
   ['full-day-fast','2026-12-21T04:59:00Z','2026-12-21T05:00:00Z',false],
  ]){
   const {context,page}=await newPage(375);
   await page.clock.setFixedTime(new Date(before));await page.goto(origin+'/schedules/');await page.locator('.luach-sheet').first().waitFor();
   if(notice)assert.equal(await page.locator('.is-rain-notice').count(),1);
   await page.clock.setFixedTime(new Date(after));await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
   await page.locator('.luach-menu').waitFor();assert.equal(new URL(page.url()).pathname,'/');
   assert.equal(new URL(await page.locator('link[rel=canonical]').getAttribute('href')).pathname,'/');
   assert.equal(await page.evaluate(()=>scrollY),0);
   checks.push({label,emptySchedulesReturnHome:true});await context.close();
  }
  // The expired document remains available to the admin, with unchanged paper wording.
  {
   const {context,page}=await newPage(375);await page.clock.setFixedTime(new Date('2026-12-06T13:00:00Z'));
   await page.goto(origin+'/admin/#posters/talumatar');await page.locator('.is-rain-notice').waitFor();
   await page.locator('#poster-year').selectOption('5787');
   const text=await page.locator('.rain-start, .rain-night, .rain-words').allTextContents();assert.deepEqual(text.map(value=>value.trim()),['Starting','מוצאי שבת','ותן טל ומטר']);
   await page.pdf({path:path.join(output,'admin-notice-still-available.pdf'),preferCSSPageSize:true,printBackground:true});
   checks.push({adminReprintingUnchanged:true});await context.close();
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors,output}));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
