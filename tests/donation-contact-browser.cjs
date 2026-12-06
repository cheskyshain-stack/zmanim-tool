// Synthetic lookup fixtures. Optional live smoke uses only the shul's public street address.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'../dist'),output=process.env.DONATION_CONTACT_OUTPUT||'/workspace/artifacts/donation-contact';fs.mkdirSync(output,{recursive:true});
 const server=http.createServer((req,res)=>{
  let file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),errors=[],checks=[];
 let page,stage='setup',releaseOld;
 const properties=(street,number='',country='US')=>({type:number?'house':'street',name:street,street,housenumber:number,countrycode:country,city:country==='CA'?'Toronto':'Lakewood Township',state:country==='CA'?'Ontario':'New Jersey',postcode:country==='CA'?'M5V 2T6':'08701'});
 const setup=async(width,live=false)=>{
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===375,isMobile:width===375,serviceWorkers:'block',reducedMotion:'reduce'});
  await context.addInitScript(()=>{localStorage.setItem('zmanim-admin-unlock',JSON.stringify({at:Date.now()}));localStorage.setItem('zmanim-nocount','1');});
  await context.route('**/*',route=>{const url=route.request().url();return url.startsWith(origin+'/')||url.startsWith('https://photon.komoot.io/api/')?route.continue():route.abort();});
  page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  const lookups=[];
  if(!live)await page.route('https://photon.komoot.io/api/**',async route=>{
   const request=route.request(),url=new URL(request.url()),query=url.searchParams.get('q'),country=url.searchParams.get('countrycode');
   lookups.push({query,country,at:Date.now(),headers:request.headers(),method:request.method()});
   const fulfill=features=>route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify({features:features.map(properties=>({properties}))})}).catch(()=>{});
   if(query==='no match')return fulfill([]);
   if(query==='service down')return route.fulfill({status:503,headers:{'Access-Control-Allow-Origin':'*'},body:'Unavailable'});
   if(query==='12 Old Road'){await new Promise(resolve=>releaseOld=resolve);return fulfill([properties('Old Road','12')]);}
   if(query==='18 New Road')return fulfill([properties('New Road','18')]);
   if(country==='CA')return fulfill([properties('Queen Street','123','CA')]);
   if(query.startsWith('1600'))return fulfill([properties('Pennsylvania Avenue Northwest','1600')]);
   return fulfill([properties('Coles Way'),properties('Coles Way'),properties('Wrong country','44','CA')]);
  });
  await page.goto(origin+'/admin/#donations');await page.locator('[data-donation-preview]').waitFor();await page.evaluate(()=>document.fonts.ready);
  return{context,lookups};
 };
 const options=()=>page.locator('[data-dp-address-option]');
 const visible=()=>page.locator('[data-dp-address-popup]:not([hidden])');
 const overflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow');
 try{
  for(const width of [375,1440]){
   stage='entry-'+width;const {context,lookups}=await setup(width),phone=page.locator('#dp-phone'),street=page.locator('#dp-street');
   for(const value of ['7325550100','732-555-0100','(732)5550100','1 (732) 555-0100','+1 732 5550100']){await phone.fill(value);assert.equal(await phone.inputValue(),'(732) 555-0100');}
   await phone.fill('');await phone.pressSequentially('7325550100');assert.equal(await phone.inputValue(),'(732) 555-0100');
   await phone.evaluate(input=>input.setSelectionRange(1,4));await phone.pressSequentially('908');assert.equal(await phone.inputValue(),'(908) 555-0100','Editing a selected area code retains the caret');
   await phone.fill('7325550100');await phone.evaluate(input=>input.setSelectionRange(6,6));await phone.press('Backspace');
   assert.equal((await phone.inputValue()).replace(/\D/g,''),'735550100','Backspace removes a digit across formatting punctuation');
   assert(await phone.evaluate(input=>input.selectionStart<input.value.length),'Middle editing does not jump to the end');
   await phone.press('ControlOrMeta+A');await phone.press('Backspace');assert.equal(await phone.inputValue(),'');
   await page.locator('#dp-country').selectOption('IL');await phone.fill('0501234567');assert.equal(await phone.inputValue(),'050-123-4567');
   await phone.fill('+442079460018');assert.equal(await phone.inputValue(),'+44 20 7946 0018');
   await page.locator('[data-dp-sample]').click();assert.equal(lookups.length,0,'Phone formatting and sample details make no lookup');
   await page.locator('#dp-street2').fill('Suite 2');
   const before=lookups.length;await street.fill('');await street.pressSequentially('44 Coles',{delay:15});
   await visible().waitFor();assert.equal(lookups.length,before+1,'Typing is debounced into one request');assert.equal(await options().count(),1,'Duplicate and foreign-country results are filtered');
   assert((await visible().innerText()).includes('Street match'));
   const box=await street.boundingBox();await overflow();await page.screenshot({path:path.join(output,'suggestions-'+width+'.png')});
   if(width===375)await options().first().tap();else{await street.press('ArrowDown');await street.press('Enter');}
   assert.equal(await street.inputValue(),'44 Coles Way');assert.equal(await page.locator('#dp-city').inputValue(),'Lakewood Township');assert.equal(await page.locator('#dp-region').inputValue(),'NJ');assert.equal(await page.locator('#dp-postal').inputValue(),'08701');
   assert.equal(await page.locator('#dp-street2').inputValue(),'Suite 2');assert.equal(await phone.inputValue(),'(732) 555-0100');
   const after=await street.boundingBox();assert(Math.abs(box.y-after.y)<2,'Selecting an address retains the field position');
   await street.fill('1600 Penn');await visible().waitFor();await street.press('ArrowUp');await street.press('Enter');assert.equal(await street.inputValue(),'1600 Pennsylvania Avenue Northwest');
   const oldRequest=page.waitForRequest(request=>request.url().startsWith('https://photon.komoot.io/api/')&&new URL(request.url()).searchParams.get('q')==='12 Old Road');
   await street.fill('12 Old Road');await oldRequest;
   await street.fill('18 New Road');await visible().waitFor();assert((await visible().innerText()).includes('18 New Road'));releaseOld();releaseOld=null;await page.waitForTimeout(100);
   assert(!(await visible().innerText()).includes('Old Road'),'A delayed result cannot replace the latest query');
   await street.press('Escape');assert.equal(await visible().count(),0);assert.equal(await page.locator('[data-donation-preview]').count(),1);
   await page.locator('#dp-country').selectOption('CA');await street.fill('123 Queen');await visible().waitFor();
   if(width===375)await options().first().tap();else await options().first().click();
   assert.equal(await page.locator('#dp-region').inputValue(),'ON');assert.equal(await page.locator('#dp-postal').inputValue(),'M5V 2T6');
   await street.fill('no match');await page.getByText('No matches found. You can enter the address yourself.',{exact:true}).waitFor();
   assert.equal(await visible().count(),0);
   await street.fill('service down');await page.getByText('Address suggestions are unavailable. You can enter the address yourself.',{exact:true}).waitFor();
   await street.fill('12 Manual Road');await page.locator('#dp-city').fill('Manual City');await page.getByRole('button',{name:'Review donation',exact:true}).click();
   await page.locator('[data-dp-review]:not([hidden])').waitFor();assert((await page.locator('[data-dp-review]').innerText()).includes('12 Manual Road'));
   await page.locator('[data-dp-edit-details]').click();assert.equal(await phone.inputValue(),'(732) 555-0100');
   const count=lookups.length;await street.fill('cancel before send');await page.locator('[data-dp-reset]').click();await page.waitForTimeout(600);assert.equal(lookups.length,count,'Reset cancels scheduled requests');
   assert.equal(await street.inputValue(),'');
   for(const row of lookups){assert.equal(row.method,'GET');assert(!row.headers.referer);for(const secret of ['donor@','555-0100','Sample','Suite'])assert(!row.query.includes(secret));}
   for(let i=1;i<lookups.length;i++)assert(lookups[i].at-lookups[i-1].at>=1100,'Search calls are spaced, including after aborted requests');
   await overflow();checks.push({width,phone:'typing-paste-edit-delete',address:'mouse-touch-keyboard',lookups:lookups.length});await context.close();
  }
  if(process.env.DONATION_ADDRESS_LIVE==='1'){
   stage='live-public-address';const {context}=await setup(375,true);
   await page.locator('#dp-street').fill('44 Coles Way Lakewood');await visible().waitFor({timeout:12000});
   const result=options().filter({hasText:'Coles Way'}).first();await result.waitFor();
   await page.screenshot({path:path.join(output,'live-public-address.png')});await result.tap();
   assert.equal(await page.locator('#dp-street').inputValue(),'44 Coles Way');assert.equal(await page.locator('#dp-postal').inputValue(),'08701');
   checks.push({livePublicAddress:true,provider:'Photon/OpenStreetMap'});await context.close();
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors,output}));
 }catch(error){console.error('Contact entry stage:',stage);if(page&&!page.isClosed()){await page.screenshot({path:path.join(output,'failure.png')});console.error((await page.locator('body').innerText()).slice(-2200));}throw error;}
 finally{releaseOld?.();await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
