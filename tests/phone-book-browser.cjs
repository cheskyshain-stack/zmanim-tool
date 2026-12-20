// Native Info interaction backed by isolated Workerd records, never real contacts.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const {createAccountFixture,empty}=require('./account-permissions-service.cjs');
const key='lakewood-commons-calendar-session-v1';
(async()=>{
 const root=path.resolve(__dirname,'../dist'),output='/workspace/artifacts/private-phone-book/browser';fs.mkdirSync(output,{recursive:true});
 let fixture,browser;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
  let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port,errors=[];
 try{
  fixture=await createAccountFixture(origin);fixture.endpoint=(await fixture.backend.ready).origin;
  const entries=Array.from({length:45},(_,i)=>({lastName:'Example '+String(i).padStart(2,'0'),fatherName:'David',motherName:'Sarah',address:(293+i)+' Sample Street',addressNumber:String(293+i),homePhone:'7325550100',fatherCell:'732-555-0101',fatherText:'yes',motherCell:'732-555-0102',motherText:'no',fatherEmail:'father@example.test',motherEmail:'mother@example.test',phase:'2'}));
  assert.equal((await fixture.call('/api/phone-book','PUT',{rows:entries,revision:0},fixture.owner.token)).status,200);
  const reader=await fixture.invite('DirectoryReader',{phoneBook:true});
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  async function setup(width,session){
   const context=await browser.newContext({viewport:{width,height:800},serviceWorkers:'block'});
   await context.addInitScript(({key,session})=>{localStorage.setItem('zmanim-nocount','1');if(session)localStorage.setItem(key,JSON.stringify(session));if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true});},{key,session});
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||route.request().url().startsWith(fixture.endpoint+'/')?route.continue():route.abort());
   const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/');await page.locator('#main[data-home-ready="1"]').waitFor();
   if(await page.locator('.luach-announce[open]').count())await page.locator('.luach-announce-close').click();
   return {context,page};
  }
  async function openInfo(page){await page.locator('[data-site-info]').click();}
  async function openBook(page){await openInfo(page);await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-card').first().waitFor();}
  for(const width of [320,375,1440]){
   const {context,page}=await setup(width,fixture.owner),reads=[];
   page.on('request',request=>{if(/\/api\/phone-book(?:\?|$)/.test(request.url()))reads.push(request.url());});
   await openInfo(page);assert.deepEqual(reads,[],'Info does not download private contact data');
   // The full home remains passive even when checking whether to show a directory entry.
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),key),null);
   await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-card').first().waitFor();
   assert.equal(await page.locator('.phone-book-card').count(),40);
   await page.locator('[data-phone-more]').click();await page.waitForFunction(()=>document.querySelectorAll('.phone-book-card').length===45);
   const search=page.locator('[data-phone-search]');await search.fill('293');await page.waitForFunction(()=>document.querySelectorAll('.phone-book-card').length===1);
   assert((await page.locator('.phone-book-card').innerText()).includes('293 Sample Street'));
   assert.equal(await page.locator('.phone-book-card a[href="tel:+17325550100"]').count(),1);
   assert.equal(await page.locator('.phone-book-card a[href^="mailto:"]').count(),2);
   for(const label of ['Phase','Address Number','House Number','Father Cell','Father cell accepts texts','Mother Cell','Mother cell accepts texts','Email Address Father','Email Address Mother'])assert((await page.locator('.phone-book-card').innerText()).includes(label),label);
   const overflow=await page.locator('.luach-info-dialog').evaluate(node=>node.scrollWidth>node.clientWidth+1);assert.equal(overflow,false);
   await page.locator('.luach-info-dialog').screenshot({path:path.join(output,'phone-book-'+width+'.png')});
   await search.fill('Nobody here');await page.getByText('No matches. Try another name or address.').waitFor();assert.equal(await page.locator('.phone-book-card').count(),0);
   await search.fill('Sarah 293');await page.locator('.phone-book-card').waitFor();
   await page.locator('[data-phone-back]').click();assert(await page.locator('[data-site-phone-book]').isVisible());assert.equal(await page.locator('.phone-book-card').count(),0,'Back clears private DOM');
   await page.keyboard.press('Escape');assert(await page.locator('[data-site-info]').evaluate(node=>node===document.activeElement));await context.close();
  }
  {
   const {context,page}=await setup(375,reader);assert(!await page.locator('[data-home-tools]').isVisible(),'A directory-only account has no extra tools row');
   await openBook(page);assert.equal(await page.locator('[data-phone-admin]').innerText(),'');
   await fixture.grant(reader,empty);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText('Your account no longer has access to the phone book.').waitFor();assert.equal(await page.locator('.phone-book-card').count(),0);
   await page.locator('[data-phone-back]').click();await page.locator('.site-phone-book-entry').waitFor({state:'hidden'});await context.close();
  }
  {
   const {context,page}=await setup(375,fixture.viewer);await openInfo(page);assert(!await page.locator('[data-site-phone-book]').isVisible());
   await fixture.grant(fixture.viewer,{phoneBook:true});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('[data-site-phone-book]').waitFor({state:'visible'});
   await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-card').first().waitFor();
   await fixture.call('/api/session','DELETE',null,fixture.viewer.token);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText('Your session has ended. Sign in again.').waitFor();assert.equal(await page.locator('.phone-book-card').count(),0);await context.close();
  }
  {
   const {context,page}=await setup(375,fixture.owner);await openBook(page);await page.getByText('Update phone book',{exact:true}).click();
   const header=['Last Name',"Father's Name","Mother's Name",'Phase','Address','Address Number','House Number','Father Cell','Text?','Mother Cell','Text?','Email Address Father','Email Address Mother','Beyond M'];
   const row=['New Family','New Father','New Mother','3','111 New Street','111','7325550103','','','','','','','Do not import'];
   await page.locator('[aria-label="Replacement phone book"]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(header.join(',')+'\n'+row.join(','))});
   await page.getByText('1 entry ready. Replacing will remove the previous entries.').waitFor();
   assert.equal((await fixture.call('/api/phone-book','GET',null,fixture.owner.token)).body.total,45,'Choosing a file does not save');
   await page.locator('[data-phone-save]').click();await page.getByText('Phone book updated.',{exact:true}).waitFor();
   assert.equal(await page.locator('.phone-book-card').count(),1);assert((await page.locator('.phone-book-card').innerText()).includes('New Family'));assert(!(await page.locator('.phone-book-card').innerText()).includes('Do not import'));
   await context.close();
  }
  {
   const {context,page}=await setup(375,null);await openInfo(page);assert(!await page.locator('[data-site-phone-book]').isVisible());assert(await page.getByRole('heading',{name:'Useful contacts'}).isVisible());await context.close();
  }
  assert.deepEqual(errors,[]);console.log('PASS Info phone book at 320/375/1440px: passive entry, search 293, all A:M fields, call/email, paging, return/close, owner replacement preview, grant/revoke, expired session, guest isolation and no directory-only tools.');
 }finally{await browser?.close();await fixture?.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
