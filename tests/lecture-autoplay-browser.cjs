// Native audio and isolated synthetic catalogs only. Never contact the live site.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createLectureFixture, ROOT, CHILD, ONE} = require('./lecture-service.cjs');
const origin = 'https://baismedrashoflakewoodcommons.org', service = 'https://autoplay-service.example.test';
const root = path.resolve(__dirname, '../dist'), out = path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','lecture-autoplay');
const NEXT = 'synthetic-next-recording', HIDDEN = 'synthetic-hidden-recording', LAST = 'synthetic-last-recording';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  fs.mkdirSync(out, {recursive:true});
  const f = await createLectureFixture(origin); let browser;
  try {
    await f.settled();
    f.folders.get(ROOT).entries.push({id:NEXT,title:'2 Next lecture.wav'}, {id:HIDDEN,title:'3 Hidden lecture.wav'}, {id:LAST,title:'4 Last lecture.wav'});
    let data = await f.sync(), album = data.albums.find(a => a.folderId === ROOT), other = data.albums.find(a => a.folderId === CHILD);
    album = (await f.call('/api/lectures/manage/albums/'+album.id+'/publish', 'POST', {revision:album.revision}, f.owner.token)).body.album;
    await f.call('/api/lectures/manage/albums/'+other.id+'/publish', 'POST', {revision:other.revision}, f.owner.token);
    album = (await f.call('/api/lectures/manage/albums/'+album.id, 'PUT', {
      revision:album.revision,title:album.title,published:true,
      tracks:album.tracks.map(track => ({id:track.id,title:track.title,published:track.id !== HIDDEN})),
    }, f.owner.token)).body.album;
    for (const [id,start,end] of [[NEXT,10,20],[LAST,3,8]]) {
      const response = await f.call('/api/lectures/manage/albums/'+album.id+'/tracks/'+id+'/trim','PUT',{revision:0,start,end,duration:100},f.owner.token);
      assert.equal(response.status,200);
    }
    const manager = await f.invite('AlbumPreviewManager',{lectures:true}), packets = [], errors = [];
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
    async function open(session = null, blockNext = false) {
      const context = await browser.newContext({viewport:{width:375,height:900},serviceWorkers:'block'});
      await context.addInitScript(({session,blockNext,NEXT}) => {
        if (session) localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));
        localStorage.setItem('lecture-flow-position-'+NEXT,'17');
        localStorage.setItem('lecture-flow-speech-cleanup','off');
        if (navigator.connection) Object.defineProperty(navigator.connection,'saveData',{value:true});
        if (blockNext) {
          const nativePlay = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function() {
            if (this.src.includes(NEXT) && !window.blockedAutoplay) {window.blockedAutoplay=true;return Promise.reject(new DOMException('Synthetic autoplay restriction','NotAllowedError'));}
            return nativePlay.call(this);
          };
        }
      }, {session,blockNext,NEXT});
      await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin === service) {
          if (url.pathname === '/api/lectures/listening') packets.push(req.postDataJSON());
          const response = await f.backend.dispatchFetch(f.endpoint+url.pathname+url.search,{method:req.method(),headers:await req.allHeaders(),...(req.postDataBuffer()?{body:req.postDataBuffer()}:{})});
          return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
        }
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/data/calendar.json') return route.fulfill({json:{endpoint:service}});
        let file = path.resolve(root,'.'+url.pathname);
        if (!file.startsWith(root+path.sep)) return route.abort();
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file=path.join(file,'index.html');
        if (!fs.existsSync(file)) return route.fulfill({status:404,body:'Not found'});
        return route.fulfill({contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'})[path.extname(file)] || 'application/octet-stream',body:fs.readFileSync(file)});
      });
      const page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror',error => errors.push(error.message));
      await page.goto(origin+'/lectures/?album='+album.id);
      await page.locator('.track-button').first().waitFor();
      await page.evaluate(() => window.originalAudio=document.getElementById('audio'));
      return {context,page};
    }
    const playing = (page,id,start=0) => page.waitForFunction(({id,start}) => {
      const a=document.getElementById('audio'); return a.src.includes('/'+id) && !a.paused && a.currentTime>start+.2 && a.currentTime<start+3;
    }, {id,start});
    const seek = async (page,position) => {
      await page.locator('#player-seek').fill(String(position)); await page.locator('#player-seek').dispatchEvent('change');
      await page.waitForFunction(() => !document.getElementById('audio').seeking);
    };
    const {context,page} = await open();
    await page.locator('#filter').fill('First');
    await page.locator('.track-button').first().click(); await playing(page,ONE);
    await page.locator('#player-play').click(); await page.locator('#player-open').click();
    await seek(page,100); await sleep(250);
    assert(await page.locator('#audio').evaluate(a => a.paused && a.src.includes('synthetic-recording-one')), 'Paused seeking to the end never starts another lecture');
    await seek(page,98.8); await page.locator('#player-close').click();
    await page.locator('.header-actions a[href="/donate/"]').click();
    await page.frameLocator('#listening-page').locator('.luach-give-page').waitFor();
    await page.locator('#player-play').click(); await playing(page,NEXT,10);
    assert.equal(new URL(page.url()).pathname,'/donate/','Automatic advance leaves the active page in place');
    await page.locator('#player-open').click();
    assert.equal(await page.locator('#full-player-title').textContent(),'2 Next lecture');
    assert.equal(await page.locator('#duration').textContent(),'0:10');
    assert.equal(await page.evaluate(id => localStorage.getItem('lecture-flow-position-'+id),ONE),'0');
    await page.locator('#full-player-play').click(); await sleep(200);
    assert(packets.some(packet => packet.track === ONE) && packets.some(packet => packet.track === NEXT),'Each actually played lecture reports its own listening activity');
    const first = packets.find(packet => packet.track === ONE), second = packets.find(packet => packet.track === NEXT);
    assert.notEqual(first.id,second.id); assert.equal(second.duration,10); assert(second.ranges[0][0]<1,'Automatic playback starts at the saved trim, rather than the old bookmark');
    await page.locator('#player-close').click(); await page.evaluate(() => history.back());
    await page.locator('#browse-albums').click();
    await page.evaluate(({id,tracks}) => {
      localStorage.setItem('lecture-flow-last-album-track-'+id,tracks[0].id);
      localStorage.setItem('lecture-flow-position-'+tracks[0].id,'25');
    },other);
    await page.locator('.album-card-link[href*="'+other.id+'"]').click();
    const bookmarked = page.locator('.track-button[aria-current="true"]');
    assert.equal(await bookmarked.count(),1,'The album shows its own saved lecture while another album is paused');
    await page.locator('#player-open').click(); await seek(page,9.4); await page.locator('#full-player-play').click(); await playing(page,LAST,3);
    assert.equal(await bookmarked.getAttribute('data-playing'),'false','A saved row keeps its play icon while another album plays');
    assert.equal(await page.locator('#full-player-title').textContent(),'4 Last lecture','Continuation uses the playing album, skips unpublished recordings and ignores the visible album/search');
    await page.locator('#full-player-play').click(); await seek(page,4.7); await page.locator('#full-player-play').click();
    await page.waitForFunction(() => {const a=document.getElementById('audio');return a.paused && a.currentTime>=7.95;}); await sleep(300);
    assert(await page.locator('#audio').evaluate(a => a.src.includes('synthetic-last-recording') && a===window.originalAudio),'The final lecture stops without wrapping or crossing into the other album');
    await page.locator('#audio').dispatchEvent('ended'); await sleep(100);
    assert.equal(await page.locator('#full-player-title').textContent(),'4 Last lecture');
    await page.screenshot({path:path.join(out,'album-finished-375.png')}); await context.close();

    const preview = await open(manager), before=packets.length;
    await preview.page.locator('.track-trim').first().click();
    await preview.page.waitForFunction(() => !document.querySelector('[name=start]').disabled && document.getElementById('audio').duration>99);
    await preview.page.locator('[name=start]').fill('0:05'); await preview.page.locator('[name=end]').fill('0:06');
    await preview.page.getByRole('button',{name:'Play from start',exact:true}).click();
    await preview.page.waitForFunction(() => {const a=document.getElementById('audio');return a.paused && a.currentTime>=5.95;});
    assert(await preview.page.locator('#audio').evaluate(a => a.src.includes('synthetic-recording-one')));
    await seek(preview.page,99.6); await preview.page.locator('#full-player-play').click();
    await preview.page.waitForFunction(() => document.getElementById('audio').ended);
    assert.equal(await preview.page.locator('#lecture-trim-editor').isVisible(),true); assert.equal(packets.length,before,'Neither draft previews nor the raw source ending advance or count as listening');
    await preview.context.close();

    const blocked = await open(null,true);
    await blocked.page.locator('.track-button').first().click(); await playing(blocked.page,ONE); await blocked.page.locator('#player-play').click();
    await blocked.page.locator('#player-open').click(); await seek(blocked.page,99.4); await blocked.page.locator('#full-player-play').click();
    await blocked.page.getByText('Tap Play in the player to continue.',{exact:true}).waitFor({state:'attached'});
    assert(await blocked.page.locator('#audio').evaluate(a => a.paused && a.src.includes('synthetic-next-recording')),'An autoplay restriction holds the next lecture for an explicit retry');
    await blocked.page.locator('#full-player-play').click(); await playing(blocked.page,NEXT,10); await blocked.context.close();
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(out,'browser-checks.json'),JSON.stringify({errors,packets,checks:['natural ending','trim ending','same album order','unpublished skip','full-player and compact player sync','paused seek','bookmarks and trim start','separate listening plays','last lecture stops','manager previews','autoplay restriction retry']},null,2));
    console.log('PASS automatic continuation at natural and trimmed ends, same-album boundaries, bookmarks, distinct listening activity, paused seeking, trim previews and playback retry.');
  } finally {await browser?.close(); await f.dispose();}
})().catch(error => {console.error(error);process.exitCode=1;});
