// Actual navigation/focus, error recovery and Tools notice geometry. No production access.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,firefox}=require('playwright');
const {createSiteUXFixture}=require('./site-ux-fixture.cjs');
(async()=>{
 const site=await createSiteUXFixture();let browser;const errors=[],checks=[];
 const output=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','site-audit-ux',process.env.UX_BROWSER||'chromium');fs.mkdirSync(output,{recursive:true});
 try{
  browser=await(process.env.UX_BROWSER==='firefox'?firefox.launch():chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']}));
  const home=async page=>{await page.locator('#main[data-home-ready="1"]').waitFor();if(await page.locator('.luach-announce[open]').count())await page.locator('.luach-announce-close').click();};
  const focusCalls=page=>page.evaluate(()=>window.uxPageFocus.length);
  const headingFocused=async page=>{try{await page.waitForFunction(()=>document.activeElement?.matches('#main h1')&&document.activeElement.getAttribute('tabindex')==='-1');}catch(error){console.error('Focus diagnostic',await page.evaluate(()=>({url:location.href,active:document.activeElement?.outerHTML.slice(0,250),calls:window.uxPageFocus,heading:document.querySelector('#main h1')?.outerHTML})));throw error;}};
  const openTool=async page=>{await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();return(await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();};
  for(const [width,motion]of[[375,'reduce'],[768,'no-preference'],[1440,'reduce']]){
   const context=await site.context(browser,{width,motion}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(site.origin+'/');await home(page);assert.equal(await focusCalls(page),0,'Initial hydration does not focus a destination');
   const initialLength=await page.evaluate(()=>history.length);
   const week=page.locator('.luach-menu a[href="/week/"]');await week.focus();await page.keyboard.press('Enter');await page.waitForURL(site.origin+'/week/');await headingFocused(page);
   assert.equal(await page.locator('#main h1').innerText(),'Zmanim');assert(await page.evaluate(()=>window.uxPageFocus.at(-1).preventScroll));
   await page.locator('.luach-back').click();await page.waitForURL(site.origin+'/');await home(page);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'main',JSON.stringify(await page.evaluate(()=>({active:document.activeElement.outerHTML.slice(0,300),focus:window.uxPageFocus,headings:[...document.querySelectorAll('#main h1')].map(e=>e.outerHTML),dialogs:document.querySelectorAll('dialog[open]').length}))));assert.equal(await page.locator('#main').getAttribute('aria-label'),'Home');
   await page.locator('.luach-menu a[href="/donate/"]').click();await page.waitForURL(site.origin+'/donate/');await headingFocused(page);
   const beforeHistory=await focusCalls(page);await page.goBack();await home(page);
   assert.equal(await focusCalls(page),beforeHistory,'Ordinary browser Back does not invoke route focus');
   await page.goForward();await page.locator('.luach-give-heading').waitFor();assert.equal(await focusCalls(page),beforeHistory,'Ordinary browser Forward does not invoke route focus');
   await page.locator('.luach-back').click();await home(page);
   await page.locator('[data-site-info]').click();const search=page.locator('[data-info-search]');await search.fill('mikva');const beforePoll=await focusCalls(page);
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   assert(await search.evaluate(el=>el===document.activeElement));assert.equal(await focusCalls(page),beforePoll,'Background revalidation does not move page focus');await page.getByRole('button',{name:'Close Info',exact:true}).click();await page.locator('.luach-info-dialog[open]').waitFor({state:'hidden'});
   await page.locator('[data-home-tools]').click();await page.waitForURL(site.origin+'/tools/');await page.locator('[data-tools-links]').waitFor();await headingFocused(page);
   await page.getByRole('link',{name:'Manage messages',exact:true}).click();let frame=await openTool(page);await headingFocused(page);
   const length=await page.evaluate(()=>history.length),beforeLogicalBack=await focusCalls(page);
   await page.getByRole('link',{name:'Back to My tools',exact:true}).click();await page.waitForURL(site.origin+'/tools/');await page.locator('[data-tools-links]').waitFor();await headingFocused(page);
   assert.equal(await focusCalls(page),beforeLogicalBack+1,'Explicit logical Back focuses once after its approved history transition');assert.equal(await page.evaluate(()=>history.length),length);
   await page.goForward();await page.waitForURL(site.origin+'/tools/?tool=messages');frame=await openTool(page);const ordinaryCount=await focusCalls(page);assert.equal(ordinaryCount,beforeLogicalBack+1);
   const draft=frame.locator('.cal-announcement-compose textarea');await draft.click();await draft.pressSequentially('Keep this exact synthetic draft');
   assert.equal(await draft.inputValue(),'Keep this exact synthetic draft','Keyboard input must create the draft before testing discard');
   await page.locator('.luach-tool-frame.is-current').evaluate(node=>window.uxActiveFrame=node);
   let confirmations=0;const dismiss=dialog=>{confirmations++;void dialog.dismiss();};page.on('dialog',dismiss);
   const beforeCancel=await focusCalls(page);await page.getByRole('link',{name:'Back to My tools',exact:true}).click();
   if(!await page.evaluate(()=>window.uxActiveFrame?.isConnected))console.error('Canceled leave diagnostic',{width,url:page.url(),confirmations,frames:await page.locator('.luach-tool-frame').evaluateAll(nodes=>nodes.map(node=>({id:node.dataset.toolId,current:node.classList.contains('is-current'),ready:node.classList.contains('is-ready')})))});
   assert.equal(new URL(page.url()).searchParams.get('tool'),'messages',JSON.stringify({url:page.url(),confirmations}));assert.equal(await draft.inputValue(),'Keep this exact synthetic draft');assert.equal(await focusCalls(page),beforeCancel);assert.equal(confirmations,1);
   assert(await page.locator('.luach-tool-frame.is-current').evaluate(node=>node===window.uxActiveFrame));assert.equal(await page.evaluate(()=>history.length),length);
   page.off('dialog',dismiss);
   // Canceling Back can start a session check as focus returns from the editor.
   // A second focus event during that check intentionally reuses the in-flight request.
   await page.locator('.luach-tools-page[data-tools-access="verified"]').waitFor();
   let fail=true;await page.route(site.fixture.endpoint+'/api/session',route=>route.request().frame()===page.mainFrame()&&fail?route.fulfill({status:503,contentType:'application/json',headers:{'Access-Control-Allow-Origin':site.origin},body:JSON.stringify({error:'Synthetic retryable outage'})}):route.continue());
   await Promise.all([
    page.waitForResponse(r=>r.url()===site.fixture.endpoint+'/api/session'&&r.request().frame()===page.mainFrame()&&r.status()===503),
    page.evaluate(()=>window.dispatchEvent(new Event('focus')))
   ]);
   await page.locator('[data-tools-connection]:not([hidden])').waitFor();
   for(const height of[900,320]){
    await page.setViewportSize({width,height});const geometry=await page.evaluate(()=>{const bar=document.querySelector('.luach-tools-page-bar').getBoundingClientRect(),notice=document.querySelector('[data-tools-connection]').getBoundingClientRect(),frame=document.querySelector('.luach-tool-frame.is-current').getBoundingClientRect();return{bar:bar.bottom,noticeTop:notice.top,noticeBottom:notice.bottom,frameTop:frame.top,frameBottom:frame.bottom,frameHeight:frame.height,viewport:innerHeight,scroll:document.documentElement.scrollWidth,width:innerWidth,retry:document.querySelector('[data-tools-connection-retry]').getBoundingClientRect().height};});
    assert(geometry.noticeTop>=geometry.bar-1&&geometry.frameTop>=geometry.noticeBottom-1&&geometry.frameBottom<=geometry.viewport+1&&geometry.frameHeight>0,JSON.stringify(geometry));assert(geometry.retry>=44);assert(geometry.scroll<=geometry.width+1);
    if(width===375)await page.screenshot({path:path.join(output,'connection-notice-'+height+'.png')});
   }
   assert.equal(await draft.inputValue(),'Keep this exact synthetic draft');assert(await page.locator('.luach-tool-frame.is-current').evaluate(node=>node===window.uxActiveFrame));
   fail=false;await page.locator('[data-tools-connection-retry]').click();await page.locator('[data-tools-connection]').waitFor({state:'hidden'});assert.equal(await draft.inputValue(),'Keep this exact synthetic draft');
   assert(await page.evaluate(length=>history.length>=length,initialLength));await context.close();checks.push('focus-history-draft-notice-'+width+'-'+motion);
  }
  {
   const context=await site.context(browser,{width:375,session:null}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/data/published.json',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Synthetic filter response</title>'}));
   await page.goto(site.origin+'/');const message=page.getByRole('textbox',{name:'Message to send to your filter company',exact:true});await message.waitFor();
   assert(await message.evaluate(el=>el.readOnly));assert((await message.inputValue()).includes(site.origin+'/data/published.json'));assert(await message.evaluate(el=>el.getBoundingClientRect().height>=el.scrollHeight-1));await context.close();checks.push('labelled-filter-recovery');
  }
  {
   const context=await site.context(browser,{width:768}),page=await context.newPage();await page.goto(site.origin+'/admin/#program');await page.getByRole('heading',{name:'Offline program',exact:true}).waitFor();
   assert(!(await page.locator('#main').innerText()).includes("Publishing to the congregation's page needs the internet"));assert((await page.locator('#main').innerText()).includes('Backup, Export'));await context.close();checks.push('current-offline-help');
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'navigation-checks.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors}));
 }finally{await browser?.close();await site.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
