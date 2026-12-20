// Synthetic private screen data only. No production accounts, settings or writes.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import published from '../../data/published.json' with {type:'json'};
import {createOfflineSeed} from '../src/offline-seed.js';
import {offlineSnapshot} from '../public/display-assets/offline-engine.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=path.resolve(fileURLToPath(new URL('../dist/',import.meta.url))),out=process.env.TV_SYNC_ARTIFACTS||fileURLToPath(new URL('../test-results/schedule-revision/',import.meta.url));
const at='2026-12-20T18:38:00.000Z',expires=Date.parse(at)+86400000;
const seed={...createOfflineSeed([],{mode:'light',darkStart:'19:00',lightStart:'07:00'},at,published),sessionExpires:expires};
const projection={...offlineSnapshot(seed,Date.parse(at)),sessionExpires:expires};
let serverReads=0,forceServer=false;
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname.startsWith('/tv/api/')){
      assert.equal(req.headers.authorization,'Bearer '+'a'.repeat(64));
      res.setHeader('Content-Type','application/json');
      if(url.pathname==='/tv/api/public'){serverReads++;res.end(JSON.stringify(projection));return;}
      if(url.pathname==='/tv/api/offline'){res.end(JSON.stringify(forceServer?{...seed,engine:'newer-than-this-open-screen'}:seed));return;}
      res.writeHead(404).end();return;
    }
    const name=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname,file=path.resolve(root,'.'+name);
    if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.json':'application/json','.png':'image/png'})[path.extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch(error){if(error.code!=='ENOENT')console.error(error);res.writeHead(404).end();}
});
await mkdir(out,{recursive:true});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const errors=[];
try{
  const context=await browser.newContext({viewport:{width:1920,height:1080},serviceWorkers:'block'});
  await context.addInitScript(({expires})=>localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify({token:'a'.repeat(64),expires,user:{role:'viewer'}})),{expires});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date(at));
  await page.goto(origin+'/tv/');
  await page.locator('.quarter-prayers .quarter-time-value.is-downstairs').filter({hasText:/^10:30$/}).waitFor();
  assert.equal(serverReads,0,'The updated local calculation is used when its revision matches');
  await page.screenshot({path:path.join(out,'current-engine-1920.png')});
  forceServer=true;await page.evaluate(()=>dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>document.querySelector('.quarter-prayers .quarter-time-value.is-downstairs')!==null);
  for(let attempt=0;attempt<50&&!serverReads;attempt++)await new Promise(resolve=>setTimeout(resolve,100));
  assert(serverReads>0,'An already-open screen rejects a mismatched engine and requests current server data');
  await page.locator('.quarter-prayers .quarter-time-value.is-downstairs').filter({hasText:/^10:30$/}).waitFor();
  await page.screenshot({path:path.join(out,'server-fallback-1920.png')});
  await page.evaluate(()=>{sessionStorage.removeItem('lakewood-commons-calendar-session-v1');localStorage.removeItem('lakewood-commons-calendar-session-v1');dispatchEvent(new Event('storage'));});
  await page.getByText('Sign in with an account that has Shul Screen View access.',{exact:true}).waitFor();
  assert.equal(await page.locator('.quarter-prayers').count(),0,'Sign-out still clears private screen content');
  assert.deepEqual(errors,[]);await context.close();
  console.log('PASS current canonical schedule, downstairs 10:30 underline, same-tab revision fallback and private sign-out clearing.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
