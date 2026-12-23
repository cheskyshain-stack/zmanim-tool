// Actual editor drafts survive passive overnight refresh; explicit navigation stays guarded.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,firefox}=require('playwright');
const {createSiteUXFixture}=require('./site-ux-fixture.cjs');
const {calendarAdd}=require('./calendar-browser-controls.cjs');
(async()=>{
 const site=await createSiteUXFixture();let browser;const errors=[],checks=[];
 const output=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','site-audit-ux',process.env.UX_BROWSER||'chromium');fs.mkdirSync(output,{recursive:true});
 try{
  browser=await(process.env.UX_BROWSER==='firefox'?firefox.launch():chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']}));
  const home=async page=>{await page.locator('#main[data-home-ready="1"]').waitFor();if(await page.locator('.luach-announce[open]').count())await page.locator('.luach-announce-close').click();};
  const activeFrame=async page=>{await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();return(await page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();};
  for(const width of[375,768,1440])for(const key of['schedule-messages','messages','calendar','yahrzeits']){
   const context=await site.context(browser,{width}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
   await page.clock.install({time:new Date()});
   const dialogs=[];let accept=false;page.on('dialog',dialog=>{dialogs.push(dialog.type());void(accept?dialog.accept():dialog.dismiss());});
   await page.goto(site.origin+'/tools/?tool='+key);const frame=await activeFrame(page);let field;
   if(key==='schedule-messages')field=frame.locator('.tx-page textarea').first();
   else if(key==='messages')field=frame.locator('.cal-announcement-compose textarea');
   else if(key==='calendar'){await calendarAdd(frame);field=frame.locator('.cal-dialog form textarea[name=details]');}
   else{await frame.locator('[data-yr-options]').click();await frame.locator('[data-yr-manage]').click();await frame.locator('[data-yr-add]').click();field=frame.locator('.yr-dialog[open] form input[name=name]');}
   await field.fill('Synthetic unsaved overnight '+key);
   await page.evaluate(()=>{window.uxStaleDocument='same-document';window.uxStaleFrame=document.querySelector('.luach-tool-frame.is-current');});
   await page.clock.setSystemTime(new Date(Date.now()+25*3600000));
   for(const trigger of['focus','visibilitychange','pageshow']){
    await page.evaluate(trigger=>{if(trigger==='visibilitychange')document.dispatchEvent(new Event(trigger));else window.dispatchEvent(trigger==='pageshow'?new PageTransitionEvent(trigger,{persisted:true}):new Event(trigger));},trigger);
    assert.equal(await page.evaluate(()=>window.uxStaleDocument),'same-document');
   }
   await page.clock.fastForward(61000);
   assert.equal(await page.evaluate(()=>window.uxStaleDocument),'same-document','Idle refresh must preserve the Tools document');
   assert(await page.locator('.luach-tool-frame.is-current').evaluate(node=>node===window.uxStaleFrame));
   assert.equal(await field.inputValue(),'Synthetic unsaved overnight '+key);assert.deepEqual(dialogs,[],'Passive refresh never prompts to discard work');
   if(key==='schedule-messages'||key==='messages'){
    const history=await page.evaluate(()=>history.length),focus=await page.evaluate(()=>window.uxPageFocus.length);
    await page.getByRole('link',{name:'Home',exact:true}).click();
    assert.equal(new URL(page.url()).searchParams.get('tool'),key);assert.equal(await field.inputValue(),'Synthetic unsaved overnight '+key);assert.equal(await page.evaluate(()=>history.length),history);assert.equal(await page.evaluate(()=>window.uxPageFocus.length),focus);assert.deepEqual(dialogs,['confirm']);
    accept=true;const navigation=page.waitForURL(site.origin+'/');await page.getByRole('link',{name:'Home',exact:true}).click();await navigation;await home(page);
    assert.deepEqual(dialogs,['confirm','confirm'],'An approved explicit stale navigation must not add another unload prompt');
    assert.equal(await page.evaluate(()=>window.uxStaleDocument||null),null,'Explicit approved navigation refreshes the old app');
   }
   checks.push({width,key,draftPreserved:true,passiveDialogs:0});await context.close();
  }
  {
   const context=await site.context(browser,{width:375}),page=await context.newPage();await page.clock.install({time:new Date()});page.on('pageerror',e=>errors.push(e.message));
   await page.goto(site.origin+'/');await home(page);await page.evaluate(()=>window.uxOrdinaryHome='old');await page.clock.setSystemTime(new Date(Date.now()+25*3600000));
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.evaluate(()=>window.dispatchEvent(new Event('focus')))]);await home(page);
   assert.equal(await page.evaluate(()=>window.uxOrdinaryHome||null),null,'Ordinary Home keeps its passive stale refresh');await context.close();checks.push({homeFreshness:true});
  }
  {
   const context=await site.context(browser,{width:768}),page=await context.newPage();await page.clock.install({time:new Date()});let release;
   const held=new Promise(resolve=>{release=resolve;});
   await page.route(site.fixture.endpoint+'/api/session',async route=>{if(route.request().frame()!==page.mainFrame())return route.continue();await held;await route.continue().catch(()=>{});});
   await page.goto(site.origin+'/tools/?tool=messages');await page.locator('[data-tools-menu]').waitFor();await page.evaluate(()=>window.uxOpeningTool='retained');
   await page.clock.setSystemTime(new Date(Date.now()+25*3600000));await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.clock.fastForward(61000);
   assert.equal(await page.evaluate(()=>window.uxOpeningTool),'retained','Loading/error Tools states also defer passive reload');release();await context.close();checks.push({openingTool:true});
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'stale-draft-checks.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors}));
 }finally{await browser?.close();await site.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
