// Canonical-origin browser fixtures, fulfilled entirely from local files and Workerd.
// Every external request is intercepted; production receives no test records.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createMessagesFixture}=require('./shul-messages-service.cjs');
const root=path.resolve(__dirname,'../dist'),site='https://baismedrashoflakewoodcommons.org',api='https://print-fixture.invalid';
const output=process.env.PRINT_STATISTICS_OUTPUT||fs.mkdtempSync('/tmp/print-statistics-');
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const fixture=await createMessagesFixture(site),{backend,call,owner,viewer}=fixture;
 await fixture.pause();
 await call('/api/announcements','POST',{id:'synthetic-print-message',text:'Synthetic print test message.'},owner.token);
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true}),errors=[],payloads=[];
 let expected=0,failPrintReport=false,holdPrint=false,releasePrint;
 const total=async()=> (await call('/api/print-statistics?days=7','GET',null,owner.token)).body.requests;
 const until=async number=>{for(let index=0;index<100;index++){if(await total()===number)return;await new Promise(resolve=>setTimeout(resolve,50));}assert.equal(await total(),number);};
 async function contextFor({session=null,excluded=false,preview=false,origin=site}={}){
  const context=await browser.newContext({viewport:{width:375,height:950},serviceWorkers:'block',ignoreHTTPSErrors:true});
  await context.addInitScript(({session,excluded})=>{
   if(excluded)localStorage.setItem('zmanim-nocount','1');
   if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));
   localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.now()}));
   HTMLScriptElement.supports=()=>false;
   window.fixturePrintCalls=0;
   window.print=()=>{window.fixturePrintCalls++;window.dispatchEvent(new Event('beforeprint'));window.dispatchEvent(new Event('beforeprint'));window.dispatchEvent(new Event('afterprint'));};
  },{session,excluded});
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===api){
    if(url.pathname==='/api/print-request'&&request.method()==='POST'){
     const body=JSON.parse(request.postData());payloads.push(body);
     assert.deepEqual(Object.keys(body).sort(),['id','page']);
     if(holdPrint)await new Promise(resolve=>{releasePrint=resolve;});
    }
    if(failPrintReport&&url.pathname==='/api/print-statistics')return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic print report unavailable'}});
    const headers=new Headers(request.headers());headers.set('Origin',site);
    const response=await backend.dispatchFetch((await backend.ready).origin+url.pathname+url.search,{method:request.method(),headers,...(['GET','HEAD'].includes(request.method())?{}:{body:request.postData()})});
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
   }
   if(url.hostname==='zmanim-traffic.cheskyshain.workers.dev')return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic page views unavailable'}});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/data/calendar.json')return route.fulfill({json:{endpoint:api}});
   let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
   if(file!==root&&!file.startsWith(root+path.sep))return route.fulfill({status:403,body:'Forbidden'});
   if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
   if(!fs.existsSync(file))return route.fulfill({status:404,body:'Not found'});
   return route.fulfill({contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.jpg':'image/jpeg','.png':'image/png'})[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  return {context,page,origin,preview};
 }
 try{
  const reader=await contextFor();
  await reader.page.goto(site+'/chart/');await reader.page.locator('.chart-spread .print-btn').first().waitFor();
  holdPrint=true;
  await reader.page.locator('.chart-spread .print-btn').first().click();
  assert.equal(await reader.page.evaluate(()=>window.fixturePrintCalls),1,'A pending statistics request does not delay printing');
  for(let index=0;index<100&&!releasePrint;index++)await new Promise(resolve=>setTimeout(resolve,20));
  assert(releasePrint);holdPrint=false;releasePrint();await until(++expected);
  assert.equal(payloads.length,1,'The Print button and repeated beforeprint events count once');
  await reader.page.evaluate(()=>{window.dispatchEvent(new Event('beforeprint'));window.dispatchEvent(new Event('beforeprint'));});await until(++expected);
  assert.equal(payloads.length,2,'A browser print opening counts once');
  await reader.page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await reader.page.evaluate(()=>localStorage.setItem('zmanim-nocount','1'));
  await reader.page.pdf({path:path.join(output,'chart-excluded.pdf'),preferCSSPageSize:true,printBackground:true});
  assert.equal(await total(),expected);
  await reader.page.evaluate(()=>localStorage.removeItem('zmanim-nocount'));
  await reader.page.pdf({path:path.join(output,'chart-tracked.pdf'),preferCSSPageSize:true,printBackground:true});await until(++expected);
  await reader.page.goto(site+'/week/');await reader.page.locator('[data-agenda-key]').first().waitFor();
  await reader.page.evaluate(()=>{window.dispatchEvent(new Event('beforeprint'));window.dispatchEvent(new Event('afterprint'));});await until(++expected);
  await reader.page.goto(site+'/schedules/');await reader.page.locator('#sheet-print').waitFor();await reader.page.locator('#sheet-print').click();await until(++expected);
  await reader.context.close();
  for(const options of [{excluded:true},{session:owner},{preview:true},{origin:'http://127.0.0.1:8799'}]){
   const t=await contextFor(options);await t.page.goto(t.origin+'/chart/'+(t.preview?'?website-preview=1':''));
   await t.page.locator('.chart-spread .print-btn').first().waitFor();const before=payloads.length;
   await t.page.locator('.chart-spread .print-btn').first().click();await t.page.waitForTimeout(100);
   assert.equal(payloads.length,before,JSON.stringify(options));assert.equal(await total(),expected);
   await t.context.close();
  }
  const messages=await contextFor({session:viewer});await messages.page.goto(site+'/messages/');
  await messages.page.locator('[data-announcement-id="synthetic-print-message"]').waitFor();
  await messages.page.evaluate(()=>{window.dispatchEvent(new Event('beforeprint'));window.dispatchEvent(new Event('afterprint'));});await until(++expected);await messages.context.close();
  for(const width of [375,1440]){
   const admin=await contextFor({session:owner});await admin.page.setViewportSize({width,height:1000});
   await admin.page.goto(site+'/admin/#traffic');await admin.page.locator('[data-print-total]').waitFor();
   assert.equal(await admin.page.locator('[data-print-total]').innerText(),String(expected));
   assert.match(await admin.page.locator('#traffic-print-statistics').innerText(),/cannot be confirmed/);
   assert.equal(await admin.page.locator('[data-print-pages]').evaluate(element=>element.open),false);
   await admin.page.locator('[data-print-pages] > summary').click();
   const table=await admin.page.locator('#traffic-print-statistics table').innerText();
   for(const name of ['Zmanim chart','Weekly zmanim','Special schedules','Shul Messages'])assert(table.includes(name),table);
   assert.equal(await admin.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await admin.page.screenshot({path:path.join(output,'printing-'+width+'.png'),fullPage:true});
   await admin.page.locator('[data-traffic-preset="yesterday"]').click();await admin.page.locator('[data-print-total]').waitFor();
   assert.equal(await admin.page.locator('[data-print-total]').innerText(),'Not recorded');
   await admin.page.locator('[data-traffic-preset="today"]').click();await admin.page.locator('[data-print-total]').waitFor();
   assert.equal(await admin.page.locator('[data-print-total]').innerText(),String(expected));
   failPrintReport=true;await admin.page.locator('#traffic-refresh').click();await admin.page.getByText(/Print statistics are unavailable/).waitFor();
   assert.equal(await admin.page.locator('[data-print-total]').count(),0,'A report failure is not zero prints');
   failPrintReport=false;await admin.page.locator('#traffic-refresh').click();await admin.page.locator('[data-print-total]').waitFor();
   assert.equal(await admin.page.locator('[data-print-total]').innerText(),String(expected));
   const countBefore=payloads.length;
   await admin.page.evaluate(async()=>{const module=await import('/js/ui/print-page.js');module.printDocument('Synthetic admin print');});
   await admin.page.waitForTimeout(60);assert.equal(payloads.length,countBefore,'Admin printing is excluded');
   await admin.context.close();
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({requests:expected,payloads:payloads.length,duplicatesSuppressed:true,exclusions:true,nativePdf:true,privateReports:true,sourceIndependence:true,screenshots:output}));
 }finally{await browser.close();await backend.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
