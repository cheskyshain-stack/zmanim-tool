const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createLectureFixture,ROOT}=require('./lecture-service.cjs');
(async()=>{
 const root=path.resolve(__dirname,'../dist'),out=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','lecture-library');fs.mkdirSync(out,{recursive:true});let fixture,browser;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
  let file=path.resolve(root,'.'+pathname);if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port,errors=[],checks=[];
 try{
  fixture=await createLectureFixture(origin);const manager=await fixture.invite('LectureManager',{lectures:true});let data=await fixture.settled(),album=data.albums.find(a=>a.folderId===ROOT);
  fixture.folders.get(ROOT).entries.push({id:'synthetic-third-recording',title:'3 Third lecture.wav'});data=await fixture.sync();album=data.albums.find(a=>a.id===album.id);
  assert.equal((await fixture.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision},manager.token)).status,200);
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
  async function open(width,session=null,fallback=false){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   await context.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});},session);
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith(fixture.endpoint+'/')?route.continue():route.abort());
   if(fallback)await context.route('**/assets/lectures/rnnoise-v1.wasm',route=>route.abort());
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));return {context,page};
  }
  const fit=async page=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'No horizontal overflow');
  async function checkPersistentPlayer(page,width,title){
   const site=page.frameLocator('#listening-page'),home=site.locator('#main[data-home-ready="1"]'),campaign=site.locator('.luach-campaign-toggle').first();
   const pathIs=pathname=>page.waitForFunction(pathname=>location.pathname===pathname,pathname);
   const backToLibrary=async()=>{
    await site.locator('[data-lecture-library]').click();await pathIs('/lectures/');await page.locator('.track-button').first().waitFor();
   };
   // Keep a reference in the original document. Restarting at a saved offset would otherwise look like uninterrupted playback.
   await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&!a.seeking&&a.currentTime>47;});
   const playback=await page.evaluateHandle(()=>{
    const audio=document.querySelector('#audio'),events=[];
    for(const name of ['pause','emptied','loadstart','seeking'])audio.addEventListener(name,()=>events.push(name));
    return {audio,src:audio.currentSrc,events,time:audio.currentTime};
   });
   async function playing(){
    await page.waitForFunction(({audio,time})=>!audio.paused&&audio.currentTime>time+.05,playback);
    assert.deepEqual(await playback.evaluate(s=>{
     s.time=s.audio.currentTime;
     return {same:s.audio===document.querySelector('#audio')&&s.src===s.audio.currentSrc,events:s.events};
    }),{same:true,events:[]},'Navigation keeps the same audio playing without a pause, reload or seek');
   }
   await page.locator('.lecture-home').click();await home.waitFor();await pathIs('/');
   await page.locator('#player-dismiss').waitFor();await playing();await fit(page);
   assert.equal(await page.locator('#player-title').textContent(),title);
   await page.waitForFunction(()=>document.querySelector('#listening-page').getBoundingClientRect().bottom<=document.querySelector('#player').getBoundingClientRect().top+1);
   await page.screenshot({path:path.join(out,'listening-home-'+width+'.png')});
   await page.locator('#player-open').click();await page.locator('#lecture-player-dialog[open]').waitFor();await page.locator('#player-close').click();
   await home.waitFor();await playing();
   await site.locator('.luach-item[href="/donate/"]').click();await campaign.waitFor();await pathIs('/donate/');await playing();
   await page.evaluate(()=>history.back());await home.waitFor();await pathIs('/');await playing();
   await backToLibrary();await playing();
   await page.locator('#player-play').click();await page.waitForFunction(()=>document.querySelector('#audio').paused);
   const pausedAt=await playback.evaluate(s=>s.audio.currentTime);
   await page.locator('.header-actions a[href="/donate/"]').click();await campaign.waitFor();await pathIs('/donate/');
   assert(await playback.evaluate(s=>s.audio.paused&&s.audio===document.querySelector('#audio')&&s.src===s.audio.currentSrc));
   assert.equal(await playback.evaluate(s=>s.audio.currentTime),pausedAt,'A paused lecture stays paused in Donate');
   await campaign.click();await page.locator('#player-open').click();await page.locator('#player-forward').click();await page.locator('#player-close').click();
   await page.locator('#player-play').click();
   await page.waitForFunction(({audio,time})=>!audio.paused&&!audio.seeking&&audio.currentTime>=time+15,playback);
   const stoppedAt=await playback.evaluate(s=>s.audio.currentTime);
   await page.locator('#player-dismiss').click();await page.locator('#player').waitFor({state:'hidden'});
   await page.waitForFunction(()=>Math.abs(document.querySelector('#listening-page').getBoundingClientRect().bottom-innerHeight)<=1);
   assert.equal(await campaign.getAttribute('aria-expanded'),'true','Dismissing leaves the current page and open campaign intact');
   assert(await playback.evaluate(s=>s.audio.paused&&!s.audio.src&&!document.querySelector('#lecture-player-dialog').open),'The dock X stops playback and releases the track');
   assert(await page.evaluate(()=>!navigator.mediaSession||(!navigator.mediaSession.metadata&&navigator.mediaSession.playbackState==='none')),'Dismissal clears lock-screen playback information');
   await playback.dispose();
   await site.locator('.luach-back').click();await home.waitFor();await pathIs('/');
   await backToLibrary();await page.getByRole('button',{name:'Continue listening',exact:true}).click();
   await page.waitForFunction(at=>{const a=document.querySelector('#audio');return !a.paused&&Math.abs(a.currentTime-at)<2;},stoppedAt);
   assert.equal(await page.locator('#player-title').textContent(),title,'Dismissal preserves the same lecture and listening position');
   checks.push({width,persistentPlayback:true});
  }
  for(const width of [320,375,1440]){
   const {context,page}=await open(width);await page.goto(origin+'/lectures/');await page.locator('.track-button').first().waitFor();await fit(page);
   assert.equal(await page.locator('.track-button').count(),2);assert.equal(await page.getByRole('link',{name:'Manage',exact:true}).count(),0,'Management is only in My tools');
   await page.screenshot({path:path.join(out,'album-'+width+'.png'),fullPage:true});
   const current=page.locator('.track-button[aria-current="true"]');
   assert.equal(await current.count(),0,'An unplayed album has no highlighted lecture');
   const second=page.locator('.track-button').nth(1), title=await second.locator('.track-title').textContent();
   await second.click();await page.waitForFunction(()=>document.getElementById('audio').duration>99&&!document.getElementById('audio').paused);
   const playingColor=await current.evaluate(row=>getComputedStyle(row).backgroundColor);
   await page.waitForFunction(()=>document.getElementById('cleanup-status').textContent==='Reducing background noise');
   const beforeOpen=await page.locator('#audio').evaluate(a=>a.currentTime);await page.locator('#player-open').click();assert.equal(await page.locator('#audio').evaluate(a=>a.paused),false,'Opening the full player keeps playback running');assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-beforeOpen)<2,'Opening the bar while playing does not seek');await page.locator('#player-close').click();
   await page.locator('#player-play').click();await page.evaluate(()=>{const audio=document.getElementById('audio');audio.currentTime=40;});await page.waitForFunction(()=>Math.abs(document.getElementById('audio').currentTime-40)<.1);
   assert.equal(await page.locator('#player input[type=range]').count(),0,'The compact bar has no seek slider');
   await page.locator('#player-open').click();await page.locator('#lecture-player-dialog[open]').waitFor();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-40)<.1,'Opening the compact bar leaves the listening position unchanged');
   await page.getByRole('button',{name:'Go back 15 seconds',exact:true}).click();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-25)<.1);
   await page.getByRole('button',{name:'Skip ahead 15 seconds',exact:true}).click();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-40)<.1);
   await page.evaluate(()=>{const a=document.getElementById('audio');a.currentTime=2;});await page.getByRole('button',{name:'Go back 15 seconds',exact:true}).click();assert.equal(await page.locator('#audio').evaluate(a=>a.currentTime),0,'Rewind clamps at the beginning');
   await page.evaluate(()=>{document.getElementById('audio').currentTime=99;});await page.getByRole('button',{name:'Skip ahead 15 seconds',exact:true}).click();assert(await page.locator('#audio').evaluate(a=>a.currentTime<=a.duration),'Forward clamps at the end');
   await page.locator('#player-seek').fill('47');await page.locator('#player-seek').dispatchEvent('change');await page.locator('#speed').selectOption('1.5');
   await page.screenshot({path:path.join(out,'full-player-'+width+'.png')});await fit(page);
   await page.getByRole('button',{name:'Close full player',exact:true}).click();assert.equal(await page.locator('#lecture-player-dialog').evaluate(d=>d.open),false);
   await page.locator('#browse-albums').click();await page.locator('.album-card-link').waitFor();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-47)<.1,'Album browsing keeps the same audio element and position');
   await page.locator('.album-card-link').click();await page.locator('.track-button').first().waitFor();await page.reload();
   const resume=page.getByRole('button',{name:'Continue listening',exact:true});await resume.waitFor();
   assert.equal(await current.count(),1,'The resume row is highlighted before playback starts');
   assert.equal(await current.getAttribute('aria-label'),'Play '+title);
   assert.equal(await current.getAttribute('data-playing'),'false');
   assert.equal(await current.evaluate(row=>getComputedStyle(row).backgroundColor),playingColor);
   assert(await page.locator('#audio').evaluate(a=>a.paused&&!a.src),'Opening the album does not load or play audio');
   await page.locator('#filter').fill('First lecture');assert.equal(await current.count(),0);
   await page.locator('#filter').fill('');assert.equal(await current.locator('.track-title').textContent(),title);
   await page.screenshot({path:path.join(out,'continue-'+width+'.png'),fullPage:true});
   await resume.click();await page.waitForFunction(()=>Math.abs(document.getElementById('audio').currentTime-47)<2);assert.equal(await page.locator('#speed').inputValue(),'1.5');
   assert.equal(await current.getAttribute('aria-label'),'Pause '+title);
   if(width!==375)await checkPersistentPlayer(page,width,title);
   await context.close();checks.push({width,player:true,cleanup:true});
  }
  const fallback=await open(375,null,true);await fallback.page.goto(origin+'/lectures/');await fallback.page.locator('.track-button').first().click();await fallback.page.waitForFunction(()=>document.getElementById('audio').duration>99&&!document.getElementById('audio').paused);await fallback.page.waitForFunction(()=>document.getElementById('cleanup-status').textContent.includes('Playing original audio'));await fallback.context.close();
  const retry=await open(375);let unavailable=true;await retry.context.route('**/api/lectures/media/**',route=>unavailable?route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},contentType:'application/json',body:'{"error":"Temporary test failure"}'}):route.continue());await retry.page.goto(origin+'/lectures/');await retry.page.locator('.track-button').first().click();await retry.page.waitForFunction(()=>!!document.getElementById('audio').error);unavailable=false;await retry.page.locator('#player-play').click();await retry.page.waitForFunction(()=>document.getElementById('audio').duration>99&&!document.getElementById('audio').paused);await retry.context.close();
  for(const width of [320,375,1440]){
   const {context,page}=await open(width,manager);await page.goto(origin+'/lectures/manage/');await page.locator('[data-lm-open]').first().waitFor();await fit(page);
   await page.locator('[data-lm-open="'+album.id+'"]').click();await page.locator('[data-lm-album-title]').fill('A website display name '+width);await page.locator('[data-lm-track-title]').first().fill('An edited lecture '+width);await page.locator('[data-lm-save]').click();await page.getByText('Changes saved.',{exact:true}).waitFor();
   if(width===375){const stored=(await fixture.call('/api/lectures/manage','GET',null,manager.token)).body.albums.find(a=>a.id===album.id);assert.equal((await fixture.call('/api/lectures/manage/albums/'+stored.id,'PUT',{revision:stored.revision,title:'A change on another device',published:stored.published,tracks:stored.tracks.map(t=>({id:t.id,title:t.title,published:t.published}))},manager.token)).status,200);await page.locator('[data-lm-album-title]').fill('An unsaved conflicting name');await page.locator('[data-lm-save]').click();await page.getByText('This album changed. Refresh before saving.',{exact:true}).waitFor();assert.equal(await page.locator('[data-lm-album-title]').inputValue(),'An unsaved conflicting name');page.once('dialog',dialog=>dialog.dismiss());await page.locator('[data-lm-refresh-album]').click();assert.equal(await page.locator('[data-lm-album-title]').inputValue(),'An unsaved conflicting name');page.once('dialog',dialog=>dialog.accept());await page.locator('[data-lm-refresh-album]').click();await page.getByText('Album refreshed.',{exact:true}).waitFor();assert.equal(await page.locator('[data-lm-album-title]').inputValue(),'A change on another device');}
   await page.locator('[data-lm-cover-file]').setInputFiles(path.resolve(__dirname,width===320?'../assets/logo-building-icon.png':'../assets/shul-1400.jpg'));await page.getByText('Image ready. Save changes to apply it.',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('[data-lm-cover-preview]').naturalWidth>0);assert.equal(await page.locator('[data-lm-cover-name]').innerText(),await page.locator('[data-lm-album-title]').inputValue());await page.locator('[data-lm-save]').click();await page.getByText('Changes saved.',{exact:true}).waitFor();
   const withCover=(await fixture.call('/api/lectures/manage','GET',null,manager.token)).body.albums.find(a=>a.id===album.id);assert.match(withCover.coverVersion,/^[a-f0-9]{64}$/);if(width!==320)assert.equal(withCover.coverType,'image/webp','Larger photos are resized locally before saving');
   const listener=await context.newPage();listener.on('pageerror',error=>errors.push(error.message));await listener.goto(origin+'/lectures/?album='+album.id);await listener.waitForFunction(()=>document.querySelector('.hero-cover img')?.naturalWidth>0);assert(await listener.locator('.hero-details').evaluate(el=>el.getBoundingClientRect().left>=document.querySelector('.hero-cover').getBoundingClientRect().right),'The cover stays on the left and album information stays on the right');await fit(listener);await listener.screenshot({path:path.join(out,'album-cover-'+width+'.png'),fullPage:true});await listener.locator('#browse-albums').click();await listener.locator('.album-card-cover img').waitFor();assert(await listener.locator('.album-card-title').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.album-card-cover').getBoundingClientRect().bottom),'The library name sits under its cover');await listener.close();
   await page.locator('[data-lm-preview]').first().click();await page.waitForFunction(()=>document.querySelector('.lm-preview')?.duration>99);await fit(page);
   await page.screenshot({path:path.join(out,'manage-'+width+'.png'),fullPage:true});
   await page.locator('[data-lm-track-down]').first().click();await page.locator('[data-lm-save]').click();await page.getByText('Changes saved.',{exact:true}).waitFor();
   await page.locator('[data-lm-unpublish]').click();await page.getByText('Album unpublished.',{exact:true}).waitFor();assert.equal((await fixture.call('/api/lectures/library')).body.albums.length,0);
   await page.locator('[data-lm-publish-all]').click();await page.getByText('Album published.',{exact:true}).waitFor();assert.equal((await fixture.call('/api/lectures/library')).body.albums.length,1);
   if(width===1440){await page.locator('[data-lm-cover-remove]').click();await page.locator('[data-lm-save]').click();await page.getByText('Changes saved.',{exact:true}).waitFor();assert.equal((await fixture.call('/api/lectures/library')).body.albums[0].cover,undefined);}
   await context.close();checks.push({width,management:true});
  }
  const guest=await open(375);await guest.page.goto(origin+'/lectures/manage/');await guest.page.locator('.account-gate').waitFor();assert.equal(await guest.page.locator('[data-lm-open]').count(),0);await guest.context.close();
  const reader=await open(375,fixture.viewer);await reader.page.goto(origin+'/lectures/manage/');await reader.page.getByText('Access needed',{exact:true}).waitFor();assert.equal(await reader.page.locator('[data-lm-open]').count(),0);await reader.context.close();
  const home=await open(375);await home.page.goto(origin+'/');await home.page.locator('#main[data-home-ready="1"]').waitFor();assert.equal(await home.page.locator('#main .luach-menu a.luach-item').count(),4);assert.equal(await home.page.locator('#main [data-lecture-library]').getAttribute('href'),'/lectures/');await home.page.screenshot({path:path.join(out,'home-375.png'),fullPage:true});await home.context.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'browser-checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS native audio, RNNoise and original fallback, compact-bar safety, expanded ±15 controls, seeking, persistent positions/speed, album navigation, publication/editing/preview management and denied access at 320/375/1440px.');
 }finally{await browser?.close();await fixture?.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
