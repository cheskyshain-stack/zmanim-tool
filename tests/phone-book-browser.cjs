// Native Info interaction backed by isolated Workerd records, never real contacts.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const {createAccountFixture,empty}=require('./account-permissions-service.cjs');
const key='lakewood-commons-calendar-session-v1';
(async()=>{
 const root=path.resolve(__dirname,'../dist'),output=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','ches-phone-book-ranges/browser');fs.mkdirSync(output,{recursive:true});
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
  const entries=Array.from({length:45},(_,i)=>({lastName:'Example '+String(i).padStart(2,'0'),fatherName:'David',motherName:'Sarah',address:(337-i)+' Sample Street',addressNumber:String(337-i),homePhone:'7325550100',fatherCell:'732-555-0101',fatherText:'yes',motherCell:'732-555-0102',motherText:'no',fatherEmail:'father@example.test',motherEmail:'mother@example.test',phase:'2'}));
  entries.forEach((row,index)=>{row.phase=index<15?'1':index<30?'2':index<43?'6':index===43?'17':'';});
  entries[1].fatherText='';entries[2].motherText='';
  entries[3].motherCell='';entries[4].homePhone=entries[4].fatherCell;
  entries[5].motherCell=entries[5].fatherCell;
  assert.equal((await fixture.call('/api/phone-book','PUT',{rows:entries,revision:0},fixture.owner.token)).status,200);
  const reader=await fixture.invite('DirectoryReader',{phoneBook:true});
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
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
  async function openBook(page){await openInfo(page);await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-row').first().waitFor();}
  function trackPhoneBookReads(page){
   const reads=[];
   page.on('request',request=>{if(/\/api\/phone-book(?:\?|$)/.test(request.url()))reads.push(request.url());});
   return reads;
  }
  async function checkHall(page){
   assert.equal(await page.locator('.luach-info-hall').count(),0,'No standalone hall card in Info');
   const community=page.locator('.luach-info-directory details[data-info-section="Community services"]');
   const hall=community.locator('.luach-info-group').filter({has:page.locator('h4',{hasText:/^Hall Rentals$/})});
   await community.locator('summary').click();
   assert(await hall.isVisible(),'Hall Rentals is a public Community services contact');
   const text=(await hall.innerText()).replace(/\s+/g,' ');
   assert.match(text,/\b44 Coles Way\D*?Up to 150 guests/i);
   assert.match(text,/\b347 Coles Way\D*?Up to 100 guests/i);
   const link=hall.locator('a');
   assert.equal(await link.count(),1,'Only the text link is available for hall rentals');
   assert(await link.isVisible());
   const name=link.locator('.luach-info-person-name'),number=link.locator('.luach-info-number');
   assert.equal(await name.innerText(),'Hauer');
   assert.equal(await number.innerText(),'(732) 674-2425');
   assert.doesNotMatch(await link.innerText(),/\bText\b/i);
   const nameBox=await name.boundingBox(),numberBox=await number.boundingBox();
   assert(nameBox.y+nameBox.height<=numberBox.y,'Hauer appears above the number');
   assert.equal(await number.evaluate(node=>getComputedStyle(node).fontWeight),'400');
   const messageIcon=link.locator('svg'),callIcon=community.locator('a[href^="tel:"] svg').first();
   assert(await messageIcon.isVisible());
   assert.notEqual(await messageIcon.innerHTML(),await callIcon.innerHTML(),'Message icon differs from the phone handset');
   assert.equal(await link.getAttribute('href'),'sms:+17326742425','No prefilled message or extra parameters');
   assert(await hall.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Hall contact fits the Info width');
   return hall;
  }
  for(const width of [320,375,1440]){
   const {context,page}=await setup(width,fixture.owner),reads=trackPhoneBookReads(page);
   await openInfo(page);
   const hall=await checkHall(page);
   assert.deepEqual(reads,[],'Opening Community services does not download private contact data');
   // The full home remains passive even when checking whether to show a directory entry.
   assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),key),null);
   await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-row').first().waitFor();
   assert(!await hall.isVisible(),'Hall stays on the Info menu');
   assert.equal(await page.locator('.phone-book-row').count(),45,'All contacts scroll continuously');
   assert.equal(await page.locator('[data-phone-more]').count(),0);
   assert.equal(await page.locator('.phone-book-details').count(),0,'Full details stay out of the scrolling list');
   const first=page.locator('.phone-book-row').first();
   assert((await first.locator('.phone-book-row-main').innerText()).includes('Example 00'));
   assert.equal(await first.locator('a').getAttribute('href'),'tel:+17325550100');
   assert.equal(await first.locator('[data-phone-text-status]').count(),0,'An unrecorded home status has no icon');
   assert.equal(await page.locator('.phone-book-row').nth(4).locator('[data-phone-text-status="yes"]').count(),1,'A matching home and cell number share their known status');
   assert((await first.boundingBox()).height<=61,'Contact spacing stays compact');
   const before=reads.length;
   {
    const ches=page.locator('[data-phone-ches]'), phaseSearch=page.locator('[data-phone-search]');
    const expectedRanges=[[1,21],[22,43],[46,67],[68,89],[90,148],[149,170],[175,194],[195,204],[215,246],[247,262],[263,278],[279,298],[299,316],[317,346],[348,374],[375,390],[391,412]];
    assert.deepEqual((await ches.locator('option').allTextContents()).map(text=>text.replace(/[\u2066-\u2069]/g,'')),['All ח',...expectedRanges.map(([from,to],index)=>`ח ${index+1} · ${from}–${to}`),'No ח']);
    await ches.selectOption('1');assert.equal(await page.locator('.phone-book-row').count(),15);
    await phaseSearch.fill('Example 08');assert.equal(await page.locator('.phone-book-row').count(),1);
    await page.locator('.phone-book-row button').click();await page.locator('.phone-book-details').waitFor();await page.locator('[data-phone-list-back]').click();
    assert.equal(await ches.inputValue(),'1');assert.equal(await phaseSearch.inputValue(),'Example 08');
    await phaseSearch.fill('');await ches.selectOption('6');assert.equal(await page.locator('.phone-book-row').count(),13);
    await ches.selectOption('17');assert.equal(await page.locator('.phone-book-row').count(),1);await page.locator('.luach-info-dialog').screenshot({path:path.join(output,'ches-17-'+width+'.png')});await page.locator('.phone-book-row button').click();assert((await page.locator('[data-phone-detail]').innerText()).includes('17 · 391–412'),'Details include the last range');assert((await page.locator('.phone-book-details dt').allTextContents()).includes('ח'));assert(!(await page.locator('[data-phone-detail]').innerText()).includes('Phase'));await page.locator('[data-phone-list-back]').click();assert.equal(await ches.inputValue(),'17');
    await ches.selectOption('unassigned');assert.equal(await page.locator('.phone-book-row').count(),1);assert.equal(await page.locator('.phone-book-row-main strong').innerText(),'Example 44');
    await ches.selectOption('');assert.equal(await page.locator('.phone-book-row').count(),45);
    assert.equal(reads.length,before,'Phase filtering and combined search never refetch contacts');
   }

   await page.locator('[data-phone-number="fatherCell"]').click();assert.equal(await first.locator('a').getAttribute('href'),'tel:+17325550101');assert.equal(await first.locator('[data-phone-text-status="yes"]').getAttribute('aria-label'),'Accepts text messages');assert.equal(await page.locator('.phone-book-row').nth(1).locator('[data-phone-text-status]').count(),0,'Unknown texting support stays unmarked');assert.equal(await page.locator('.phone-book-row').nth(5).locator('[data-phone-text-status]').count(),0,'Contradictory records stay unmarked');
   await page.locator('[data-phone-number="motherCell"]').click();assert.equal(await first.locator('a').getAttribute('href'),'tel:+17325550102');assert.equal(await first.locator('[data-phone-text-status="no"]').getAttribute('aria-label'),'Does not accept text messages');assert.equal(await page.locator('.phone-book-row').nth(2).locator('[data-phone-text-status]').count(),0);assert.equal(await page.locator('.phone-book-row').nth(3).locator('.is-missing').innerText(),'Not listed');assert.equal(await page.locator('.phone-book-row').nth(3).locator('a').count(),0,'An absent wife number is never replaced by a home or husband number');
   await page.locator('[data-phone-sort="address"]').click();
   assert.equal(await first.locator('.phone-book-row-main strong').innerText(),'293 Sample Street');
   assert.equal(await first.locator('.phone-book-row-context').innerText(),'Example 44');
   await page.locator('[data-phone-sort="name"]').click();
   assert((await first.locator('.phone-book-row-main').innerText()).includes('Example 00'));
   assert.equal(reads.length,before,'Sorting and phone choices never refetch contacts');
   const content=page.locator('.luach-info-content');await content.evaluate(node=>node.scrollTop=350);
   const savedTop=await content.evaluate(node=>node.scrollTop);
   await page.locator('[data-phone-number="homePhone"]').click();assert.equal(await content.evaluate(node=>node.scrollTop),savedTop,'Changing number keeps scroll');
   const visibleRow=page.locator('.phone-book-row').nth(8);await visibleRow.scrollIntoViewIfNeeded();const beforeDetailTop=await content.evaluate(node=>node.scrollTop);await visibleRow.locator('button').click();
   await page.locator('.phone-book-details').waitFor();
   assert.equal(await page.locator('.phone-book-details a[href^="tel:"]').count(),3,'Details show all three numbers');
   assert.equal(await page.locator('.phone-book-details a[href^="mailto:"]').count(),2);
   assert.equal(await page.locator('.phone-book-details [data-phone-text-status="yes"]').count(),1);assert.equal(await page.locator('.phone-book-details [data-phone-text-status="no"]').count(),1);
   assert(!/\b(?:yes|no)\b/i.test(await page.locator('.phone-book-details').innerText()),'Texting status uses icons instead of Yes/No rows');
   for(const label of ['Husband','Wife','Home phone','Husband cell','Wife cell','ח'])assert((await page.locator('[data-phone-detail]').innerText()).includes(label),label);
   assert(!(await page.locator('[data-phone-detail]').innerText()).includes('Address Number'));
   await page.locator('[data-phone-list-back]').click();assert.equal(await content.evaluate(node=>node.scrollTop),beforeDetailTop,'Returning restores the list scroll position');
   assert(await visibleRow.locator('button').evaluate(node=>node===document.activeElement),'Returning restores the selected row focus');
   await content.evaluate(node=>node.scrollTop=0);
   await page.locator('.luach-info-dialog').screenshot({path:path.join(output,'phone-book-name-'+width+'.png')});
   await page.locator('[data-phone-sort="address"]').click();
   await page.locator('[data-phone-number="fatherCell"]').click();
   await page.locator('.luach-info-dialog').screenshot({path:path.join(output,'phone-book-address-'+width+'.png')});
   const search=page.locator('[data-phone-search]');await search.fill('293');await page.waitForFunction(()=>document.querySelectorAll('.phone-book-row').length===1);
   assert((await page.locator('.phone-book-row').innerText()).includes('293 Sample Street'));
   assert.equal(await page.locator('.phone-book-row a').getAttribute('href'),'tel:+17325550101');
   await page.locator('.phone-book-row a').evaluate(node=>node.addEventListener('click',event=>event.preventDefault()));await page.locator('.phone-book-row a').click();
   assert(!await page.locator('[data-phone-detail]').isVisible(),'Calling does not open full details');
   await page.locator('.phone-book-row button').click();
   await page.locator('.luach-info-dialog').screenshot({path:path.join(output,'phone-book-detail-'+width+'.png')});
   await page.locator('[data-phone-list-back]').click();
   assert.equal(await search.inputValue(),'293');assert.equal(await page.locator('[data-phone-sort="address"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('[data-phone-number="fatherCell"]').getAttribute('aria-pressed'),'true');
   assert.equal(reads.length,before,'Search, details and return use the same private snapshot');
   const overflow=await page.locator('.luach-info-dialog').evaluate(node=>node.scrollWidth>node.clientWidth+1);assert.equal(overflow,false);
   assert.equal(await page.locator('.phone-book-topline').evaluate(node=>node.scrollWidth>node.clientWidth+1),false,'ח dropdown fits on narrow phones');
   const controlsOverflow=await page.locator('.phone-book-controls').evaluate(node=>node.scrollWidth>node.clientWidth+1);assert.equal(controlsOverflow,false,'Both toggle groups fit the phone width');
   await search.fill('Nobody here');await page.getByText('No matches. Try another name or address.').waitFor();assert.equal(await page.locator('.phone-book-row').count(),0);
   await search.fill('Sarah 293');await page.locator('.phone-book-row').waitFor();
   await page.locator('[data-phone-back]').click();assert.equal(await page.locator('#luach-info-title').innerText(),'Info');assert(!(await page.locator('.luach-info-dialog').getAttribute('class')).includes('is-phone-book'));assert(await page.locator('[data-site-phone-book]').isVisible());assert.equal(await page.locator('.phone-book-row').count(),0,'Back clears private DOM');
   await page.keyboard.press('Escape');assert(await page.locator('[data-site-info]').evaluate(node=>node===document.activeElement));await context.close();
  }
  {
   const {context,page}=await setup(375,reader);assert(!await page.locator('[data-home-tools]').isVisible(),'A directory-only account has no extra tools row');
   await openBook(page);assert.equal(await page.locator('[data-phone-admin]').innerText(),'');await page.locator('.phone-book-row button').first().click();await page.locator('.phone-book-details').waitFor();
   await fixture.grant(reader,empty);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText('Your account no longer has access to the phone book.').waitFor();assert.equal(await page.locator('.phone-book-row').count(),0);assert.equal(await page.locator('.phone-book-details').count(),0,'Revocation also removes open full details');
   await page.locator('[data-phone-back]').click();await page.locator('.site-phone-book-entry').waitFor({state:'hidden'});await context.close();
  }
  {
   // A second request can clear A's session before this view's session check settles.
   // Exercise both sign-out and replacement B without relying on storage events or the30s poll.
   await fixture.grant(reader,{phoneBook:true});
   for(const replacement of [null,fixture.owner]){
    const {context,page}=await setup(375,reader);await openBook(page);await page.locator('.phone-book-row button').first().click();await page.locator('.phone-book-details').waitFor();
    let release;const pending=new Promise(resolve=>release=resolve);
    await page.route(fixture.endpoint+'/api/session',async route=>{if(route.request().method()!=='GET')return route.continue();await pending;return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':origin},json:{error:'Synthetic held access failure'}});});
    const checked=page.waitForRequest(request=>request.url()===fixture.endpoint+'/api/session'&&request.method()==='GET');
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await checked;
    await page.evaluate(async replacement=>{const api=await import('/js/calendar/api.js');api.calendarSession(replacement);},replacement);
    release();await page.waitForFunction(()=>!document.querySelector('.phone-book-row,.phone-book-details'),null,{timeout:2000});
    assert.equal(await page.locator('[data-phone-admin]').innerText(),'');assert.equal(await page.locator('[data-phone-search]').isDisabled(),true);
    assert.equal(await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)||'null')?.token||null,key),replacement?.token||null,'Clearing old private DOM never signs out replacement B');
    await context.close();
   }
  }
  {
   const {context,page}=await setup(375,fixture.viewer);await openInfo(page);assert(!await page.locator('[data-site-phone-book]').isVisible());
   await fixture.grant(fixture.viewer,{phoneBook:true});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('[data-site-phone-book]').waitFor({state:'visible'});
   await page.locator('[data-site-phone-book]').click();await page.locator('.phone-book-row').first().waitFor();
   await fixture.call('/api/session','DELETE',null,fixture.viewer.token);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText(/^(Your session has ended\. Sign in again\.|Sign in again to open the phone book\.)$/).waitFor();assert.equal(await page.locator('.phone-book-row').count(),0);assert.equal(await page.locator('.phone-book-details').count(),0);await context.close();
  }
  {
   const {context,page}=await setup(375,fixture.owner);await openBook(page);await page.getByText('Update phone book',{exact:true}).click();
   const header=['Last Name',"Father's Name","Mother's Name",'Phase','Address','Address Number','House Number','Father Cell','Text?','Mother Cell','Text?','Email Address Father','Email Address Mother','Beyond M'];
   const row=['New Family','New Father','New Mother','3','111 New Street','111','7325550103','','','','','','','Do not import'];
   await page.locator('[aria-label="Replacement phone book"]').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(header.join(',')+'\n'+row.join(','))});
   await page.getByText('1 entry ready. Replacing will remove the previous entries.').waitFor();
   assert.equal((await fixture.call('/api/phone-book','GET',null,fixture.owner.token)).body.total,45,'Choosing a file does not save');
   await page.locator('[data-phone-save]').click();await page.getByText('Phone book updated.',{exact:true}).waitFor();
   assert.equal(await page.locator('.phone-book-row').count(),1);assert((await page.locator('.phone-book-row').innerText()).includes('New Family'));assert(!(await page.locator('.phone-book-row').innerText()).includes('Do not import'));
   await context.close();
  }
  {
   const latest=(await fixture.call('/api/phone-book','GET',null,fixture.owner.token)).body.revision;
   const ranked=[{lastName:'Gotlieb',address:'1293 Sample Street'},{lastName:'XGottlieb',address:'2930 Sample Street'},{lastName:'Gottliebson',address:'900 Sample Street'},{lastName:'Gottlieb',address:'293 Sample Street'}];
   assert.equal((await fixture.call('/api/phone-book','PUT',{rows:ranked,revision:latest},fixture.owner.token)).status,200);
   const {context,page}=await setup(375,fixture.owner);await openBook(page);const search=page.locator('[data-phone-search]');
   await search.fill('Gottlieb');
   assert.deepEqual(await page.locator('.phone-book-row-main strong').allTextContents(),['Gottlieb','Gottliebson','XGottlieb','Gotlieb'],'Closest matches appear before partial and spelling matches');
   await search.fill('Gottleib 293');assert.equal(await page.locator('.phone-book-row-main strong').first().innerText(),'Gottlieb');assert(!(await page.locator('.phone-book-results').innerText()).includes('900 Sample Street'),'Every term must match');
   await search.fill('293');assert.equal(await page.locator('.phone-book-row-main strong').first().innerText(),'Gottlieb');
   await context.close();
  }
  {
   const {context,page}=await setup(375,null),reads=trackPhoneBookReads(page);
   await openInfo(page);assert(!await page.locator('[data-site-phone-book]').isVisible());assert(await page.getByRole('heading',{name:'Useful contacts'}).isVisible());
   const hall=await checkHall(page),search=page.locator('[data-info-search]');
   for(const query of ['hall','Hauer','44','347 Coles Way','6742425','']){
    await search.fill('unrelated contact');assert(!await hall.isVisible());
    await search.fill(query);assert(await hall.locator('a').isVisible(),'Hall contact restored for '+(query||'cleared search'));
   }
   assert(!await page.locator('[data-site-phone-book]').isVisible(),'Searching public contacts never exposes the private directory');
   assert.deepEqual(reads,[],'Searching public contacts never downloads private contact data');
   await context.close();
  }
  assert.deepEqual(errors,[]);console.log('PASS Info phone book at 320/375/1440px: passive entry, continuous rows, name/address sort, three number choices, instant local search, full details, all numbers, call/email, return/close, owner replacement preview, grant/revoke, expired session, guest isolation and no directory-only tools.');
 }finally{await browser?.close();await fixture?.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
