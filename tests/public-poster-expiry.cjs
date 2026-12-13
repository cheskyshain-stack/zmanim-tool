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
 async function newPage(width,timezone='America/New_York',unlockedAt=null){
  const context=await browser.newContext({viewport:{width,height:width<600?740:950},timezoneId:timezone,serviceWorkers:'block'});
  await context.addInitScript(at=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:at??Date.now()}));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{get:()=>true});},unlockedAt);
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
  // Chanukah stops after its last covered weekday, including future calendar patterns.
  for(const width of [375,1440])for(const [label,boundary,intermediateShabbos]of [
   ['chanukah-final-shabbos','2026-12-12T05:00:00Z',null],
   ['chanukah-future-final-shabbos','2028-01-01T05:00:00Z',null],
   ['chanukah-final-weekday','2028-12-21T05:00:00Z',null],
   ['chanukah-final-sunday','2029-12-10T05:00:00Z','2029-12-08T17:00:00Z'],
  ]){
   const {context,page}=await newPage(width,width===375?'Pacific/Honolulu':'Asia/Jerusalem');
   const end=new Date(boundary),chanukah=page.locator('.luach-sheet').filter({has:page.locator('.luach-sheet-name').filter({hasText:/^חנוכה$/})});
   if(intermediateShabbos){
    await page.clock.setFixedTime(new Date(intermediateShabbos));await page.goto(origin+'/schedules/');await chanukah.waitFor();
    assert.equal(await chanukah.count(),1,'Keep the schedule over an intermediate Shabbos when Sunday still needs it');
   }
   await page.clock.setFixedTime(new Date(end.getTime()-60000));await page.goto(origin+'/schedules/');await chanukah.waitFor();
   const otherNames=(await page.locator('.luach-sheet-name').allTextContents()).filter(name=>name!=='חנוכה');
   if(label==='chanukah-final-shabbos')assert.match(await chanukah.locator('.luach-sheet-when').innerText(),/Friday, December 11, 2026$/,'Advertise the last applicable day');
   if(label==='chanukah-final-shabbos'&&width===375)await page.screenshot({path:path.join(output,'chanukah-friday-visible.png')});
   await page.clock.setFixedTime(end);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.waitForFunction(()=>![...document.querySelectorAll('.luach-sheet-name')].some(el=>el.textContent==='חנוכה'));
   assert.deepEqual(await page.locator('.luach-sheet-name').allTextContents(),otherNames,'Only the regular Chanukah poster expires');
   if(label==='chanukah-final-shabbos'&&width===375)await page.screenshot({path:path.join(output,'chanukah-shabbos-removed.png')});
   await page.reload();await page.locator(otherNames.length?'.luach-sheet':'.luach-menu').first().waitFor();
   assert.equal(await chanukah.count(),0,'A fresh visit cannot show the expired Chanukah schedule');
   checks.push({label,width,chanukahExpiredAfterLastApplicableDay:true,otherPostersRemain:true});await context.close();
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
   const {context,page}=await newPage(375,'America/New_York',Date.parse('2026-12-06T13:00:00Z'));await page.clock.setFixedTime(new Date('2026-12-06T13:00:00Z'));
   await page.goto(origin+'/admin/#posters/talumatar');await page.locator('.is-rain-notice').waitFor();
   await page.locator('#poster-year').selectOption('5787');
   const text=await page.locator('.rain-start, .rain-night, .rain-words').allTextContents();assert.deepEqual(text.map(value=>value.trim()),['Starting','מוצאי שבת','ותן טל ומטר']);
   await page.pdf({path:path.join(output,'admin-notice-still-available.pdf'),preferCSSPageSize:true,printBackground:true});
   checks.push({adminReprintingUnchanged:true});await context.close();
  }
  {
   const {context,page}=await newPage(375,'America/New_York',Date.parse('2026-12-13T13:00:00Z'));await page.clock.setFixedTime(new Date('2026-12-13T13:00:00Z'));
   await page.goto(origin+'/admin/#posters/chanukah');await page.locator('.is-chanukah').first().waitFor();
   await page.locator('#poster-year').selectOption('5787');assert(await page.locator('.is-chanukah').count()>0,'Expired regular Chanukah posters remain available for admin reprinting');
   await page.pdf({path:path.join(output,'admin-chanukah-still-available.pdf'),preferCSSPageSize:true,printBackground:true});
   checks.push({chanukahAdminReprintingAvailable:true});await context.close();
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors,output}));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
