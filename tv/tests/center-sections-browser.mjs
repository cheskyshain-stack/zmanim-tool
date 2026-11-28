import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {scheduleSnapshot} from '../src/schedules.js';
import {localToISO} from '../public/display-assets/time.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const dist=path.resolve(fileURLToPath(new URL('../dist/',import.meta.url)));
const out=process.env.CENTER_SCREENSHOTS||'/tmp/tv-center-sections';
const notices=JSON.parse(await readFile(new URL('./fixtures/current-public-announcements.json',import.meta.url),'utf8')).map(i=>({...i,status:'published',startsAt:'2020-01-01T00:00:00.000Z'}));
const dedication={id:'development-dedication',kind:'dedication',status:'published',startsAt:'2020-01-01T00:00:00.000Z',endsAt:null,title:'פרנס היום',data:{dedicationType:'לזכות',dedicationName:'כל לומדי בית המדרש',dedicationText:'להצלחת כל הקהילה\nולברכה בכל מעשי ידיהם',sponsor:'Development fixture only',hebrewLabel:'כ״ד כסלו תשפ״ז'}};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  if(pathname==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/display-assets/display.css"><link rel="stylesheet" href="/display-assets/admin.css"><div id="screen" style="position:relative;width:100vw;height:100vh"></div>');}
  const file=path.resolve(dist,'.'+pathname);if(!file.startsWith(dist+path.sep))return res.writeHead(403).end();
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'})[path.extname(file)]||'application/octet-stream');res.end(await readFile(file));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true});
const errors=[],checks=[];
try{
 await mkdir(out,{recursive:true});
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const cases=[['weekday','2026-11-29T06:45'],['friday','2026-11-27T15:38'],['rosh-hashana','2026-09-11T12:00'],['yom-kippur','2026-09-20T12:00'],['long-prayer','2026-11-27T12:00',{name:'מנחה ערב שבת',place:'עזרת נשים'}],['long-yom-tov','2027-04-21T12:00',{name:'מנחה ערב יום טוב',place:'אולם שמחות'}]];
 for(const viewport of [{width:1920,height:1080},{width:3840,height:2160},{width:655,height:1280}]){
  await page.setViewportSize(viewport);await page.goto(origin);
  await page.evaluate(async()=>{const {DisplayView}=await import('/display-assets/renderer.js');window.view=new DisplayView(document.querySelector('#screen'));});
  for(const theme of ['dark','light'])for(const [label,local,next] of cases){
   const at=localToISO(local),schedule=scheduleSnapshot(at),snapshot={at,schedule,appearance:{mode:theme},items:[dedication,...notices],warnings:[]};
   if(next)schedule.next={...schedule.next,...next};
   const result=await page.evaluate(async({snapshot,theme})=>{
    const v=window.view;v.slots.clear();v.update(snapshot,{preview:true,theme,now:100000});await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const box=e=>e.getBoundingClientRect().toJSON();
    const panels=[v.next,v.dedication,v.announcements],rows=panels.map(box),outside=[];if(!v.candles.hidden)panels.push(v.candles);
    for(const panel of panels){const p=box(panel);for(const node of panel.querySelectorAll('h2,p,.next-service,.next-place,.next-time,.availability-rates')){const c=box(node);if(c.left<p.left-1||c.right>p.right+1||c.top<p.top-1||c.bottom>p.bottom+1)outside.push(node.className||node.tagName);}}
    const main=v.next.querySelector('.next-main'),room=box(main.querySelector('.next-place')||main.querySelector('.next-location')),time=box(main.querySelector('.next-time')),prayer=box(main.querySelector('.next-service strong')),countdown=box(v.next.querySelector('.next-countdown'));
    const header=box(v.stage.querySelector('.quarter-brandbar'));
    return {rows,header,outside,candle:v.candles.hidden?null:box(v.candles),fonts:{time:getComputedStyle(main.querySelector('.next-time')).fontSize,prayer:getComputedStyle(main.querySelector('.next-service strong')).fontSize,room:getComputedStyle(main.querySelector('.next-place')).fontSize},ordered:room.right<=time.left+1&&time.right<=prayer.left+1,countdownBelow:countdown.top>=time.bottom-1,dedication:v.dedication.textContent,announcement:v.announcements.textContent,warning:v.warning};
   },{snapshot,theme});
   assert(result.rows[0].height<277*viewport.width/1920,label);assert.deepEqual(result.fonts,{time:'96px',prayer:'61px',room:'37px'});if(result.candle){assert(result.candle.top>result.rows[0].bottom);assert(Math.abs(result.candle.width-result.rows[0].width)<1);assert(result.candle.bottom<result.rows[1].top);}
   assert(result.header.bottom<result.rows[0].top);assert(result.rows[0].bottom<result.rows[1].top);assert(result.rows[1].bottom<result.rows[2].top);
   assert(result.ordered,label);assert(result.countdownBelow,label);assert.deepEqual(result.outside,[],label);assert.deepEqual(result.warning,[],label);
   assert(result.dedication.includes(dedication.data.dedicationName));assert(result.announcement.includes(notices[0].title));
   checks.push({label,theme,width:viewport.width,height:result.rows[0].height});
   if(viewport.width===1920&&theme==='dark')await page.screenshot({path:out+'/'+label+'.png'});
  }
  // Fit every current notice, complete and unmodified, in the independent bottom third.
  const at=localToISO('2026-11-29T06:45'),schedule=scheduleSnapshot(at);
  for(const item of notices){
   const result=await page.evaluate(({at,schedule,item})=>{
    const v=window.view;v.update({at,schedule,items:[item],appearance:{mode:'dark'}},{preview:true,now:200000});
    return {text:v.announcements.textContent,overflow:v.announcements.scrollHeight>v.announcements.clientHeight+1,available:v.dedication.querySelectorAll('.dedication-available').length};
   },{at,schedule,item});
   assert(result.text.includes(item.data.message),item.id);assert(!result.overflow,item.id);assert.equal(result.available,1);
  }
 }
 // Announcement and dedication timers remain independent across polls, edits and expiration.
 const at=localToISO('2026-11-29T06:45'),snapshot={at,schedule:scheduleSnapshot(at),appearance:{mode:'dark'},items:[dedication,{...dedication,id:'second-dedication'},notices[0],notices[1]]};
 const rotation=await page.evaluate(snapshot=>{
  const v=window.view;v.slots.clear();const results=[];
  for(const now of [100000,114999,115000,124999,125000,130000]){
   v.update(structuredClone(snapshot),{preview:true,now});results.push({now,dedication:v.slots.get('dedication').id,announcement:v.slots.get('announcement').id});
  }
  const pollState=JSON.stringify([...v.slots]);v.update(structuredClone(snapshot),{preview:true,now:130001,theme:'light'});
  const stable=JSON.stringify([...v.slots])===pollState;
  const occupiedHeight=v.dedication.clientHeight;
  v.update({...snapshot,items:[]},{preview:true,now:131000});
  const freedSpace=v.dedication.clientHeight>occupiedHeight;
  v.update({...snapshot,items:[{...snapshot.items[2],startsAt:'2099-01-01T00:00:00.000Z'}]},{preview:true,now:131001});
  return {results,stable,freedSpace,empty:!v.slots.has('announcement')&&v.announcements.hidden&&v.announcements.innerHTML==='',available:!!v.dedication.querySelector('.dedication-available')};
 },snapshot);
 assert.equal(rotation.results[2].dedication,'second-dedication');assert.equal(rotation.results[2].announcement,notices[0].id);
 assert.equal(rotation.results[4].announcement,notices[1].id);assert.equal(rotation.results[4].dedication,'second-dedication');assert(rotation.stable&&rotation.empty&&rotation.available&&rotation.freedSpace);
 // Recurring items have no fixed start timestamp and must still render when supplied as active.
 const recurring=await page.evaluate(snapshot=>{window.view.update({...snapshot,items:[{...snapshot.items[2],startsAt:null,endsAt:null,data:{...snapshot.items[2].data,recurrence:{type:'before-yom-tov',holidays:['pesach']}}}]},{preview:true,now:140000});return window.view.announcements.textContent;},snapshot);
 assert(recurring.includes(notices[0].data.message));
 // Both visible cards remain editable with a mouse or keyboard in the admin overlay.
 await page.goto(origin);await page.setViewportSize({width:1440,height:1000});
 await page.evaluate(async({snapshot,records})=>{
  document.querySelector('#screen').removeAttribute('style');
  const {mountScreenEditor}=await import('/display-assets/admin.screen.js');window.edits=[];
  window.editor=mountScreenEditor(document.querySelector('#screen'),{snapshot,items:records,can:()=>true,onEdit:item=>window.edits.push(item.id),onAdd:()=>{},onSelect:()=>{}});
 },{snapshot,records:snapshot.items});
 await page.locator('.board-dedication').click();await page.locator('.board-announcements').focus();await page.keyboard.press('Enter');
 assert.deepEqual(await page.evaluate(()=>window.edits),[dedication.id,notices[0].id]);
 assert.deepEqual(errors,[]);await writeFile(out+'/checks.json',JSON.stringify({checks,rotation,errors},null,2));console.log(JSON.stringify({cases:checks.length,notices:notices.length,errors,screenshots:out}));
}finally{await browser.close();await new Promise(r=>server.close(r));}
