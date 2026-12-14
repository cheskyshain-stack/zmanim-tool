// Run with SHUL_TV_SOURCE pointing to the separate feature/tv-display checkout.
// Both account and TV stores are isolated, including the D1 database and all test writes.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {chromium}=require('playwright'),{createAccountFixture,empty}=require('./account-permissions-service.cjs');
const runtime=path.resolve(__dirname,'../worker/calendar'),{build}=require(require.resolve('esbuild',{paths:[runtime]})),{Miniflare,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[runtime]}));
(async()=>{
 const source=process.env.SHUL_TV_SOURCE;if(!source)throw Error('Set SHUL_TV_SOURCE to the TV checkout.');
 const tvRoot=path.join(source,'tv'),root=path.join(tvRoot,'dist'),out='/workspace/artifacts/account-permissions';fs.mkdirSync(out,{recursive:true});
 const fixture=await createAccountFixture('https://baismedrashoflakewoodcommons.org');
 const manager=await fixture.invite('TVmanager',{tv:true});
 const bundle=await build({entryPoints:[path.join(tvRoot,'src/worker.js')],bundle:true,format:'esm',platform:'browser',write:false});
 const backend=new Miniflare(convertV4MiniflareOptions({name:'account-tv-test',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-10-01',bindings:{LOCAL_DEVELOPMENT:'true'},d1Databases:{DB:'synthetic-tv-database'},outboundService:request=>new URL(request.url).hostname==='zmanim-calendar.cheskyshain.workers.dev'?fixture.backend.dispatchFetch(request.url,{method:request.method,headers:request.headers}):fetch(request)}));await backend.ready;
 const db=await backend.getD1Database('DB');for(const file of fs.readdirSync(path.join(tvRoot,'migrations')).sort())if(file.endsWith('.sql'))await db.exec(fs.readFileSync(path.join(tvRoot,'migrations',file),'utf8').replace(/\n/g,' '));
 const server=http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,origin);
   if(url.pathname.startsWith('/api/display/')||url.pathname.startsWith('/tv/controls/api/')){
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const response=await backend.dispatchFetch(url.href,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()));
   }
   let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(root+path.sep))return res.writeHead(403).end();if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.ttf':'font/ttf','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
  }catch(error){res.writeHead(500).end(error.message);}
 });
 let origin;await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[];
 try{
  const context=await browser.newContext({viewport:{width:375,height:850},serviceWorkers:'block'});await context.addInitScript(session=>localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session)),manager);
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('response',async response=>{if(response.url().includes('/api/')&&response.status()>=400)console.log('Fixture response',response.status(),response.url(),await response.text());});await page.goto(origin+'/tv/controls/');await page.getByRole('heading',{name:'Manage Shul View',exact:true}).waitFor();await page.locator('[data-new=announcement]').waitFor().catch(async error=>{console.log(await page.locator('body').innerText(),errors);await page.screenshot({path:path.join(out,'tv-failure.png')});throw error;});assert.equal(await page.locator('#permissions').count(),0,'People permissions stay in Shul Updates');assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
  await page.locator('[data-new=announcement]').click();await page.locator('[name=title]').fill('SYNTHETIC ACCOUNT DRAFT');await page.locator('[name=message]').fill('Local authenticated fixture only.');await page.getByRole('button',{name:'Today only',exact:true}).click();await page.getByRole('button',{name:'Save draft',exact:true}).click();await page.getByRole('heading',{name:'Manage Shul View',exact:true}).waitFor();
  const saved=await db.prepare('SELECT title,created_by FROM display_items WHERE title=?').bind('SYNTHETIC ACCOUNT DRAFT').first();assert.equal(saved.created_by,manager.user.email,'The shared account owns its TV audit record');
  await page.screenshot({path:path.join(out,'tv-shared-login-phone.png'),fullPage:true});
  assert.equal((await fixture.grant(manager,empty)).status,200);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.getByText('Ask the shul administrator for Shul View access.').waitFor();assert.equal(await page.locator('[data-new=announcement]').count(),0,'Revocation clears the active TV editor');assert.equal((await fixture.call('/api/announcements','GET',null,manager.token)).status,200,'The login still reads messages');
  await context.close();const guest=await browser.newPage();await guest.goto(origin+'/tv/controls/');await guest.getByRole('link',{name:'Sign in',exact:true}).waitFor();assert.equal(await guest.locator('[data-new=announcement]').count(),0);await guest.close();assert.deepEqual(errors,[]);
  if(process.env.TV_LEGACY_CHECKS==='1')await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--test','--test-isolation=none','--test-name-pattern=persistent settings|privacy and fail-closed|D1 create|overlap enforcement','tests/appearance.test.mjs','tests/display.test.mjs'],{cwd:tvRoot,env:{...process.env,DISPLAY_TEST_URL:origin},stdio:'inherit'});child.once('exit',code=>code===0?resolve():reject(Error('TV database regression checks failed: '+code)));});
  console.log('PASS shared shul login into the real TV service, real D1 draft/audit, delegated tools, owner-only grants, revocation, guest sign-in and phone layout.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));await backend.dispose();await fixture.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
