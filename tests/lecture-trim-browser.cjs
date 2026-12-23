// Native playback with synthetic Drive data and isolated accounts. No production writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createLectureFixture,ROOT,ONE}=require('./lecture-service.cjs');
const origin='https://baismedrashoflakewoodcommons.org',service='https://trim-service.example.test',root=path.resolve(__dirname,'../dist'),out=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','lecture-trim');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 fs.mkdirSync(out,{recursive:true});const f=await createLectureFixture(origin);let browser;
 try{
  const manager=await f.invite('InlineTrimManager',{lectures:true});let data=await f.settled(),album=data.albums.find(a=>a.folderId===ROOT);
  album=(await f.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision},f.owner.token)).body.album;
  const route='/api/lectures/manage/albums/'+album.id+'/tracks/'+ONE+'/trim',errors=[],packets=[];
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
  async function open(width,session){
   const context=await browser.newContext({viewport:{width,height:950},serviceWorkers:'block'});
   await context.addInitScript(session=>{if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});},session);
   await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===service){if(url.pathname==='/api/lectures/listening')packets.push(req.postDataJSON());const response=await f.backend.dispatchFetch(f.endpoint+url.pathname+url.search,{method:req.method(),headers:await req.allHeaders(),...(req.postDataBuffer()?{body:req.postDataBuffer()}:{})});return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});}
    if(url.origin!==origin)return route.abort();if(url.pathname==='/data/calendar.json')return route.fulfill({json:{endpoint:service}});
    let file=path.resolve(root,'.'+url.pathname);if(!file.startsWith(root+path.sep)&&file!==root)return route.abort();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return route.fulfill({status:404,body:'Not found'});
    return route.fulfill({contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
   });const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));return{context,page};
  }
  const fit=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('dialog[open],.lecture-trim-editor')].every(el=>el.hidden||el.scrollWidth<=el.clientWidth+1)),'Player and trim fields fit the viewport');
  const seek=async(page,value)=>{await page.locator('#player-seek').fill(String(value));await page.locator('#player-seek').dispatchEvent('change');await page.waitForFunction(()=>!document.getElementById('audio').seeking);};
  for(const width of [320,375,1440]){
   let saved=(await f.call(route,'GET',null,manager.token)).body;if(saved.trim)await f.call(route,'PUT',{revision:saved.revision,start:0,end:null,duration:100},manager.token);
   const {context,page}=await open(width,manager);await page.goto(origin+'/lectures/');await page.locator('.track-trim').first().waitFor();const address=page.url(),before=packets.length;
   await page.evaluate(()=>window.originalLectureAudio=document.getElementById('audio'));
   await page.locator('.track-trim').first().click();await page.locator('#lecture-player-dialog.is-trimming').waitFor();await page.waitForFunction(()=>document.getElementById('audio').duration>99&&!document.querySelector('[name=start]').disabled);
   assert.equal(page.url(),address,'Editing stays on the listening page');assert(await page.locator('#audio').evaluate(a=>a.paused),'Opening trim does not autoplay');
   await seek(page,10);await page.getByRole('button',{name:'Set start here',exact:true}).click();assert.equal(await page.locator('[name=start]').inputValue(),'0:10');
   await seek(page,30);await page.getByRole('button',{name:'Set end here',exact:true}).click();assert.equal(await page.locator('[name=end]').inputValue(),'0:30');
   await page.getByRole('button',{name:'Play from start',exact:true}).click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return !a.paused&&a.currentTime>=10.3&&a.currentTime<14;});await page.locator('#full-player-play').click();
   await page.getByRole('button',{name:'Play last 10 seconds',exact:true}).click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return !a.paused&&a.currentTime>=20.3&&a.currentTime<24;});await page.locator('#full-player-play').click();await sleep(150);assert.equal(packets.length,before,'Manager previews do not enter public listening statistics');
   await fit(page);await page.screenshot({path:path.join(out,'inline-trim-'+width+'.png'),fullPage:true});
   if(width===320){let failed=false;await context.route(service+route,route=>{if(route.request().method()==='PUT'&&!failed){failed=true;return route.fulfill({status:503,json:{error:'Synthetic save failure'}});}return route.fallback();});await page.getByRole('button',{name:'Save trim',exact:true}).click();await page.getByText('Synthetic save failure',{exact:true}).waitFor();assert.equal(await page.locator('[name=start]').inputValue(),'0:10');}
   await page.getByRole('button',{name:'Save trim',exact:true}).click();await page.getByText('Trim saved.',{exact:true}).waitFor();saved=(await f.call(route,'GET',null,manager.token)).body;assert.equal(saved.trim.start,10);assert.equal(saved.trim.end,30);
   await page.getByRole('button',{name:'Done trimming',exact:true}).click();await page.waitForFunction(()=>document.getElementById('audio').readyState>0&&!document.getElementById('audio').seeking);assert.equal(await page.locator('#lecture-trim-editor').isVisible(),false);
   assert(await page.locator('#audio').evaluate(a=>a===window.originalLectureAudio),'Trimming keeps the same audio element');assert.equal(await page.locator('#duration').textContent(),'0:20');
   await page.locator('#full-player-play').click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return !a.paused&&a.currentTime>=11&&a.currentTime<15;});await page.locator('#full-player-play').click();await sleep(250);assert(packets.length>before);assert.equal(packets.at(-1).duration,20,'Public percentages use the saved shortened duration');assert(packets.at(-1).ranges[0][0]<1,'Public listening positions start at the trimmed beginning');
   await seek(page,5);assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-15)<0.2,'Timeline seek uses the trimmed origin');
   await page.getByRole('button',{name:'Go back 15 seconds',exact:true}).click();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-10)<0.2);await page.getByRole('button',{name:'Skip ahead 15 seconds',exact:true}).click();assert(Math.abs(await page.locator('#audio').evaluate(a=>a.currentTime)-25)<0.2);
   await seek(page,19.7);await page.locator('#full-player-play').click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return a.paused&&a.currentTime>=29.9&&a.currentTime<=30.2;});assert.equal(await page.locator('#duration').textContent(),'0:20');
   await page.locator('#full-player-play').click();await page.waitForFunction(()=>{const a=document.getElementById('audio');return !a.paused&&a.currentTime>=10.2&&a.currentTime<13;});await page.locator('#full-player-play').click();
   await page.locator('#lecture-trim-toggle').click();await page.waitForFunction(()=>!document.querySelector('[name=start]').disabled&&document.getElementById('audio').duration>99);await page.getByRole('button',{name:'Reset to full recording',exact:true}).click();await page.getByRole('button',{name:'Save trim',exact:true}).click();await page.getByText('Trim saved.',{exact:true}).waitFor();assert.equal((await f.call(route,'GET',null,manager.token)).body.trim,null);
   if(width===375){
    await page.locator('[name=start]').fill('0:05');await page.locator('[name=end]').fill('0:40');const current=(await f.call(route,'GET',null,manager.token)).body;await f.call(route,'PUT',{revision:current.revision,start:8,end:50,duration:100},f.owner.token);await page.getByRole('button',{name:'Save trim',exact:true}).click();await page.getByRole('button',{name:'Reload saved trim',exact:true}).waitFor();assert.equal(await page.locator('[name=start]').inputValue(),'0:05');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Reload saved trim',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[name=start]').value==='0:08');
   }
   await page.getByRole('button',{name:'Done trimming',exact:true}).click();await page.locator('#player-close').click();await page.locator('.track-trim').first().waitFor();await context.close();
  }
  for(const session of [null,f.viewer,{...f.viewer,user:{...f.viewer.user,role:'owner'}}]){
   const {context,page}=await open(375,session);await page.goto(origin+'/lectures/');await page.locator('.track-button').first().waitFor();await sleep(350);assert.equal(await page.locator('.track-trim').count(),0,'A public reader or forged cached role cannot gain trim controls');await context.close();
  }
  const temporary=await f.invite('TemporaryTrimmer',{lectures:true});const {context,page}=await open(375,temporary);await page.goto(origin+'/lectures/');await page.locator('.track-trim').first().click();await page.waitForFunction(()=>!document.querySelector('[name=start]').disabled&&document.getElementById('audio').duration>99);await page.locator('[name=start]').fill('0:03');const grant=(await f.call('/api/session','GET',null,temporary.token)).body.user.accessRevision;await f.call('/api/access/'+temporary.user.id+'/permissions','POST',{permissions:f.empty,revision:grant},f.owner.token);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.waitForFunction(()=>document.getElementById('lecture-trim-editor').hidden);assert.equal(await page.locator('.track-trim').count(),0);assert(await page.locator('#audio').evaluate(a=>a.paused));await context.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'trim-browser-checks.json'),JSON.stringify({widths:[320,375,1440],errors,checks:['inline set points','start/end previews','preview exclusions','save failure and retry','clipped playback and timer','seek and skips','clip ending and replay','reset','revision conflict and reload','same audio and route','delegated access and revocation']},null,2));console.log('PASS inline native trim editing, preview, save/reset/conflict handling, clipped timelines, listening percentages, original audio element, permission checks and responsive layout.');
 }finally{await browser?.close();await f.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
