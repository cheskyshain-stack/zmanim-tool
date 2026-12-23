// Native browser caching and media metadata, with isolated catalogs and synthetic audio.
// Do not use Playwright request routing: it disables the HTTP cache under test.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createLectureFixture,ROOT,CHILD,ONE}=require('./lecture-service.cjs');
const root=path.resolve(__dirname,'../dist'),out=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','lecture-artwork'),NEXT='synthetic-next-artwork-recording';
const downloads=new Map(),errors=[];let fixture,browser,service,holdPath,releaseHold;
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const close=server=>new Promise(resolve=>server.close(resolve));
const site=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 res.setHeader('Content-Security-Policy',"connect-src 'self' "+service+"; img-src 'self' "+service+" data: blob:; media-src 'self' "+service+" blob:");
 if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:service}));}
 let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const proxy=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname===holdPath)await new Promise(resolve=>{releaseHold=resolve;});
  const parts=[];for await(const part of req)parts.push(part);
  const response=await fixture.backend.dispatchFetch(fixture.endpoint+req.url,{method:req.method,headers:req.headers,...(parts.length?{body:Buffer.concat(parts)}:{})});
  if(req.method==='GET'&&response.status===200&&pathname.includes('/covers/'))downloads.set(pathname,(downloads.get(pathname)||0)+1);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500).end();errors.push(error.message);}
});
const imageData=(type,name)=>'data:image/'+type+';base64,'+fs.readFileSync(path.resolve(__dirname,'..',name)).toString('base64');
(async()=>{
 fs.mkdirSync(out,{recursive:true});await listen(site);const origin='http://127.0.0.1:'+site.address().port;
 try{
  fixture=await createLectureFixture(origin);await fixture.settled();
  fixture.folders.get(ROOT).entries.push({id:NEXT,title:'2 Next artwork lecture.wav'});
  let data=await fixture.sync(),album=data.albums.find(a=>a.folderId===ROOT),other=data.albums.find(a=>a.folderId===CHILD);
  async function cover(record,coverData){
   const result=await fixture.call('/api/lectures/manage/albums/'+record.id,'PUT',{revision:record.revision,title:record.title,published:true,tracks:record.tracks.map(t=>({id:t.id,title:t.title,published:true})),coverData},fixture.owner.token);
   assert.equal(result.status,200);return result.body.album;
  }
  const png=imageData('png','assets/logo-building-icon.png'),jpg=imageData('jpeg','assets/shul-240.jpg');
  album=await cover(album,png);other=await cover(other,jpg);
  const coverPath=record=>'/api/lectures/covers/'+record.id+'/'+record.coverVersion;
  await listen(proxy);service='http://127.0.0.1:'+proxy.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
  async function open(noSession=false){
   const context=await browser.newContext({viewport:{width:375,height:900},serviceWorkers:'block'});
   await context.addInitScript(noSession=>{if(location.protocol!=='http:')return;localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lecture-flow-speech-cleanup','off');if(noSession)Object.defineProperty(navigator,'mediaSession',{value:undefined});if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});},noSession);
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));return {context,page};
  }
  const {context,page}=await open();
  async function pictures(){await page.waitForFunction(()=>document.querySelectorAll('.album-art img').length>0&&[...document.querySelectorAll('.album-art img')].every(i=>i.complete&&i.naturalWidth>0));}
  async function readyArtwork(target){await target.waitForFunction(()=>navigator.mediaSession?.metadata?.artwork[0]?.src.startsWith('data:image/png;'));return target.evaluate(()=>navigator.mediaSession.metadata.artwork[0].src);}
  await page.goto(origin+'/lectures/?view=albums');await pictures();
  assert.equal(downloads.get(coverPath(album)),1);assert.equal(downloads.get(coverPath(other)),1);
  for(let i=0;i<3;i++){
   await page.locator('.album-card-link[href*="'+album.id+'"]').click();await pictures();
   await page.locator('#browse-albums').click();await pictures();
   await page.locator('#filter').fill('First');await page.locator('#filter').fill('');await pictures();
  }
  assert.equal(downloads.get(coverPath(album)),1,'Reopening albums and filtering reuse the browser cache');
  assert.equal(downloads.get(coverPath(other)),1);
  await page.locator('.album-card-link[href*="'+album.id+'"]').click();await page.locator('.track-button').first().click();
  await page.waitForFunction(()=>{const a=document.querySelector('#audio');return !a.paused&&a.duration===100;});
  await page.waitForFunction(()=>navigator.mediaSession.metadata.artwork[0]?.src.startsWith('data:image/png;')&&navigator.mediaSession.metadata.artwork[0].src.length>5000);
  const first=await readyArtwork(page);
  const artwork=await page.evaluate(async()=>{
   const metadata=navigator.mediaSession.metadata,image=new Image();image.src=metadata.artwork[0].src;await image.decode();
   const canvas=document.createElement('canvas');canvas.width=canvas.height=512;const context=canvas.getContext('2d');context.drawImage(image,0,0);
   return {width:image.naturalWidth,height:image.naturalHeight,pixel:[...context.getImageData(0,0,1,1).data],title:metadata.title,album:metadata.album,artist:metadata.artist,sizes:metadata.artwork[0].sizes,type:metadata.artwork[0].type};
  });
  assert.equal(artwork.width,512);assert.equal(artwork.height,512);assert.equal(artwork.pixel[3],255);assert(artwork.pixel[1]>artwork.pixel[0],'Opaque background uses the website green');
  assert.equal(artwork.artist,'Lakewood Commons');assert.equal(artwork.album,album.title);assert.equal(artwork.sizes,'512x512');assert.equal(artwork.type,'image/png');
  fs.writeFileSync(path.join(out,'now-playing-artwork.png'),Buffer.from(first.split(',')[1],'base64'));
  await page.locator('#browse-albums').click();await page.locator('.album-card-link[href*="'+other.id+'"]').click();
  assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.album),album.title,'Browsing leaves the playing album artwork alone');
  await page.locator('#audio').evaluate(a=>{a.currentTime=99.7;});
  await page.waitForFunction(next=>document.getElementById('audio').src.includes(next)&&!document.getElementById('audio').paused,NEXT);
  assert.equal(await readyArtwork(page),first,'Automatic continuation keeps the album artwork');
  assert.equal(await page.evaluate(()=>navigator.mediaSession.metadata.title),'2 Next artwork lecture');
  await page.locator('.track-button').first().click();await page.waitForFunction(title=>navigator.mediaSession.metadata.album===title,other.title);
  await page.waitForFunction(first=>navigator.mediaSession.metadata.artwork[0]?.src.startsWith('data:image/png;')&&navigator.mediaSession.metadata.artwork[0].src!==first&&navigator.mediaSession.metadata.artwork[0].src.length>20000,first);
  assert.notEqual(await readyArtwork(page),first,'Changing albums updates the native media artwork');
  await page.locator('#player-open').click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(out,'full-player-375.png')});
  const downloaded=[downloads.get(coverPath(album)),downloads.get(coverPath(other))];
  await page.goto('about:blank');await page.goto(origin+'/lectures/?view=albums');await pictures();
  assert.deepEqual([downloads.get(coverPath(album)),downloads.get(coverPath(other))],downloaded,'Full page revisits reuse the same versioned public images');
  const oldPath=coverPath(album);album=await cover(album,jpg);await page.reload();await pictures();
  assert.equal(downloads.get(coverPath(album)),1,'A changed image hash loads the replacement');assert.notEqual(coverPath(album),oldPath);
  assert.equal((await fixture.response(oldPath)).status,404,'The server rejects replaced image versions');
  const unpublish=await fixture.call('/api/lectures/manage/albums/'+other.id+'/unpublish','POST',{revision:other.revision},fixture.owner.token);assert.equal(unpublish.status,200);
  await page.reload();await page.locator('.album-card-link[href*="'+album.id+'"]').waitFor();assert.equal(await page.locator('.album-card-link[href*="'+other.id+'"]').count(),0,'Fresh catalogs omit an unpublished album even when its old image is cached');
  assert.equal((await fixture.response(coverPath(other))).status,404);
  other=(await fixture.call('/api/lectures/manage/albums/'+other.id+'/publish','POST',{revision:unpublish.body.album.revision},fixture.owner.token)).body.album;
  album=await cover(album,null);await page.goto(origin+'/lectures/?album='+album.id);await page.locator('.track-button').first().click();await readyArtwork(page);
  assert.equal(await page.locator('.hero-cover img').count(),0,'Removing a cover preserves the original standard artwork');
  assert((await readyArtwork(page)).startsWith('data:image/png;'),'Albums without a photo have native artwork too');await context.close();

  album=await cover(album,png);holdPath=coverPath(album);
  const slow=await open();await slow.page.goto(origin+'/lectures/?album='+album.id);await slow.page.locator('.track-button').first().click();
  await slow.page.locator('#browse-albums').click();await slow.page.locator('.album-card-link[href*="'+other.id+'"]').click();await slow.page.locator('.track-button').first().click();
  await slow.page.waitForFunction(()=>navigator.mediaSession.metadata.artwork[0]?.src.length>20000);
  const newer=await readyArtwork(slow.page);assert.equal(await slow.page.evaluate(()=>navigator.mediaSession.metadata.album),other.title);
  assert(releaseHold,'The first cover load was held for the race check');holdPath=null;releaseHold();
  await slow.page.waitForFunction(url=>[...document.images].filter(image=>image.src===url).every(image=>image.complete),service+coverPath(album));
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.equal(await readyArtwork(slow.page),newer,'A late previous-album image cannot replace the current media artwork');await slow.context.close();
  const basic=await open(true);await basic.page.goto(origin+'/lectures/?album='+album.id);await basic.page.locator('.track-button').first().click();
  await basic.page.waitForFunction(()=>!document.getElementById('audio').paused);await basic.context.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({artwork,downloads:[...downloads],checks:['same-document cache','full-navigation cache','replacement and unpublication','opaque square artwork','playing album versus browsing','automatic continuation','late image race','Media Session unavailable'],errors},null,2));
  console.log('PASS native image reuse across album visits and page reloads; changed/unpublished covers; opaque 512px Now Playing artwork; album changes, automatic continuation, late-image protection and unsupported-platform playback.');
 }finally{holdPath=null;releaseHold?.();await browser?.close();await close(proxy);await fixture?.dispose();await close(site);}
})().catch(error=>{console.error(error);process.exitCode=1;});
