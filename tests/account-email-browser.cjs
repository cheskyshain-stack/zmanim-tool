// Actual signup form, isolated accounts and deterministic DNS. Never use production.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const root=path.resolve(__dirname,'../dist');let fixture,browser,recovered=false;
 const errors=[];
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
  let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 try{
  fixture=await createMessagesFixture(origin,{dnsLookup:(name,type)=>{
   if(name==='missing.example.test')return {Status:3};
   if(name==='retry.example.test'&&!recovered)return {Status:2};
   return {Status:0,Answer:type==='MX'?[{type:15,TTL:60,data:'10 mx.synthetic.test.'}]:[]};
  }});fixture.endpoint=(await fixture.backend.ready).origin;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:375,height:800},serviceWorkers:'block'});
  await context.addInitScript(()=>localStorage.setItem('zmanim-nocount','1'));
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith(fixture.endpoint+'/')?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/messages/');await page.locator('[data-cal-switch-login]').click();
  const form=page.locator('.cal-login form');
  await form.locator('[name=name]').fill('Synthetic email member');await form.locator('[name=email]').fill('member@missing.example.test');
  await form.locator('[name=password]').fill(fixture.password);await form.locator('[name=confirmation]').fill(fixture.password);
  const submit=form.getByRole('button',{name:'Create account',exact:true});await submit.click();
  await form.getByRole('status').filter({hasText:'not set up to receive mail'}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Signup error fits the mobile viewport');
  assert.equal(await form.locator('[name=name]').inputValue(),'Synthetic email member');assert.equal(await form.locator('[name=email]').inputValue(),'member@missing.example.test');assert.equal(await form.locator('[name=password]').inputValue(),fixture.password);assert(await submit.isEnabled());
  await form.locator('[name=email]').fill('member@retry.example.test');await submit.click();
  await form.getByRole('status').filter({hasText:'Please try again'}).waitFor();assert(await submit.isEnabled());
  recovered=true;await submit.click();await page.locator('.cal-updates').waitFor();
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('lakewood-commons-calendar-session-v1')));
  assert.equal(saved.user.email,'member@retry.example.test');assert.equal(saved.user.role,'viewer');
  const users=(await fixture.call('/api/access','GET',null,fixture.owner.token)).body.users;assert.equal(users.length,3,'Only one successful new account was created');
  assert.deepEqual(errors,[]);console.log('PASS native mobile signup: invalid domain, retained fields, retry after DNS failure, corrected signup and unchanged viewer access.');
  await context.close();
 }finally{await browser?.close();await fixture?.backend.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
