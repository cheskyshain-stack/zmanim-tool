import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {dateInfo,scheduleSnapshot} from '../src/schedules.js';
import {validate,publicItems} from '../src/model.js';
import {phase} from '../public/display-assets/time.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const dist=path.resolve(fileURLToPath(new URL('../dist/',import.meta.url))),out=process.env.INLINE_ACTION_SCREENSHOTS||'/tmp/tv-inline-announcements';
const at='2026-11-29T12:00:00.000Z',schedule=scheduleSnapshot(at);
const make=(id,group,title)=>({id,version:5,createdAt:at,updatedAt:at,createdBy:'fixture@example.com',updatedBy:'fixture@example.com',...validate({kind:'announcement',status:'published',title,startLocal:'2026-11-28T00:00',data:{displayGroup:group,category:'General reminders',message:'מאת הרב שליט״א, בכל יום ג׳ בערב.\nTuesday night, 11:00 PM, בעזרת נשים.'}})});
const fixtures=[...Array.from({length:4},(_,i)=>make('development-rav-'+i,'rav','שיעור '+(i+1))),make('development-hall','hall','Hall information')];
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost'),name=url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname,file=path.resolve(dist,'.'+name);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true});const errors=[];
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function scenario(width,capabilities=['full']){
 const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await context.addInitScript(at=>{const NativeDate=Date;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[at]));}static now(){return NativeDate.parse(at);}};},at);
 const state={rows:structuredClone(fixtures),mutations:[],conflict:false,hold:null,started:null};
 const permitted=row=>capabilities.includes('full')||capabilities.includes(row.kind==='announcement'?'announcements':'dedications');
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();if(!url.pathname.startsWith('/api/display/admin/'))return route.continue();
  const name=url.pathname.slice('/api/display/admin/'.length),raw=req.postDataJSON();let value,status=200;
  try{
   if(name==='me')value={email:'fixture@example.com',capabilities,local:true};
   else if(name==='date')value=dateInfo(raw.date,raw.hebrew);
   else if(name==='items'&&req.method()==='GET')value=state.rows.filter(permitted).map(i=>({...i,phase:phase(i,at)}));
   else if(name==='preview')value={at,generatedAt:at,schedule,items:publicItems(state.rows,at),appearance:{mode:'dark'},warnings:[],timeline:[],upcoming:[]};
   else if(/^items\/[^/]+\/(hide|archive|duplicate)$/.test(name)){
    const [,id,action]=name.split('/'),item=state.rows.find(i=>i.id===id);assert(item&&permitted(item));assert.deepEqual(raw,{version:item.version});
    state.mutations.push({id,action,raw});state.started?.resolve();
    if(state.hold)await state.hold.promise;
    if(state.conflict){status=409;value={error:'This item changed. Reopen it first.'};}
    else if(action==='duplicate'){
     value={...item,id:'development-copy-'+state.mutations.length,version:1,status:'draft',startsAt:null,endsAt:null,internalName:item.title+' (copy)'};state.rows.push(value);
    }else{item.status=action==='hide'?'hidden':'archived';item.version++;value={ok:true};}
   }else throw Error('Unexpected API '+name);
  }catch(error){errors.push(error.message);status=500;value={error:error.message};}
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(value)});
 });
 await page.goto(origin+'/admin/display/');await page.locator('#screen-editor .preview-host').waitFor();
 return {context,page,state};
}
try{
 await mkdir(out,{recursive:true});
 for(const width of [393,1440]){
  const {page,state,context}=await scenario(width);await page.locator('[data-screen-area=rav]').click();
  const card=id=>page.locator('.screen-area-items>.screen-item[data-id="'+id+'"]');
  const action=(id,which)=>card(id).locator('[data-screen-action='+which+']');
  assert.equal(await page.locator('.screen-area-items .screen-announcement-actions').count(),4);
  const measure=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,sizes:[...document.querySelectorAll('.screen-announcement-actions button')].map(e=>e.getBoundingClientRect().height)}));assert(!measure.overflow);assert(measure.sizes.every(h=>h>=44));
  await card('development-rav-0').screenshot({path:out+'/card-'+width+'.png'});
  // Existing Edit still opens the exact record and returns to the selected group.
  await card('development-rav-0').locator('[data-screen-edit]').click();assert.equal(await page.locator('[name=title]').inputValue(),fixtures[0].title);await page.locator('#cancel').click();await page.locator('[data-screen-area=rav][aria-pressed=true]').waitFor();
  // Hide uses the saved version once, refreshes counts, and stays at this group.
  await action('development-rav-0','hide').scrollIntoViewIfNeeded();const before=await page.locator('.screen-area-detail').boundingBox();await action('development-rav-0','hide').click();await card('development-rav-0').waitFor({state:'detached'});
  const after=await page.locator('.screen-area-detail').boundingBox();assert(Math.abs(before.y-after.y)<3,'inline refresh must keep the group heading in place');
  assert.equal(state.rows.find(i=>i.id==='development-rav-0').status,'hidden');assert.equal(await page.locator('[data-screen-area=rav]').getAttribute('aria-pressed'),'true');assert((await page.locator('[data-screen-area=rav]').innerText()).includes('3 active'));
  // Canceling Archive must not issue a mutation.
  const count=state.mutations.length;await action('development-rav-1','archive').click();await page.locator('#confirm #no').click();assert.equal(state.mutations.length,count);
  await action('development-rav-1','archive').click();await page.locator('#confirm #yes').click();await card('development-rav-1').waitFor({state:'detached'});assert.equal(state.rows.find(i=>i.id==='development-rav-1').status,'archived');assert.equal(await page.locator('[data-screen-area=rav]').getAttribute('aria-pressed'),'true');
  // Conflict stays on the existing card with a local error and no silent overwrite.
  state.conflict=true;await action('development-rav-2','hide').click();await card('development-rav-2').locator('[role=alert]').getByText('This item changed. Reopen it first.').waitFor();assert.equal(state.rows.find(i=>i.id==='development-rav-2').status,'published');assert.equal(await action('development-rav-2','hide').getAttribute('aria-disabled'),null);state.conflict=false;
  // Duplicate creates a draft for editing; the original remains published.
  await action('development-rav-2','duplicate').click();await page.locator('#editor').waitFor();assert.equal(await page.locator('[name=title]').inputValue(),fixtures[2].title);assert.equal(await page.locator('[name=startLocal]').inputValue(),'');assert.equal(await page.locator('[name=displayGroup]').inputValue(),'rav');assert.equal(state.rows.at(-1).status,'draft');assert.equal(state.rows.find(i=>i.id==='development-rav-2').status,'published');
  await page.locator('#cancel').click();await page.locator('[data-screen-area=rav][aria-pressed=true]').waitFor();
  // Manual scrolling while a request is pending must not be undone on completion.
  state.hold=deferred();state.started=deferred();await action('development-rav-2','hide').click();await state.started.promise;await action('development-rav-2','hide').dispatchEvent('click');assert.equal(state.mutations.filter(m=>m.id==='development-rav-2'&&m.action==='hide').length,2,'one earlier conflict plus one in-flight request');
  await page.locator('[data-screen-area=hall]').click();assert.equal(await action('development-hall','hide').getAttribute('aria-disabled'),'true');await action('development-hall','hide').dispatchEvent('click');assert.equal(state.mutations.filter(m=>m.id==='development-hall').length,0);
  await page.evaluate(()=>scrollTo(0,0));state.hold.resolve();await page.waitForFunction(()=>document.querySelector('[data-screen-area=rav] span').textContent==='1 active');assert.equal(await page.evaluate(()=>scrollY),0);assert.equal(await page.locator('[data-screen-area=hall]').getAttribute('aria-pressed'),'true');state.hold=null;
  await page.locator('[data-screen-area=rav]').click();
  // Keyboard activation uses the same controls, and an emptied group remains selected.
  await action('development-rav-3','archive').focus();await page.keyboard.press('Enter');await page.locator('#confirm #yes').click();await card('development-rav-3').waitFor({state:'detached'});assert.equal(await page.locator('[data-screen-area=rav]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('.screen-area-items>.screen-item').count(),0);assert.equal(await page.locator('#screen-add-announcement').evaluate(e=>e===document.activeElement),true);
  await context.close();
 }
 const restricted=await scenario(393,['dedications']);assert.equal(await restricted.page.locator('[data-screen-action]').count(),0);assert.equal(restricted.state.mutations.length,0);await restricted.context.close();
 assert.deepEqual(errors,[]);console.log(JSON.stringify({widths:[393,1440],errors,screenshots:out}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
