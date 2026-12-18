// Use isolated Workerd accounts and records. Never read or write production messages.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createMessagesFixture}=require('./shul-messages-service.cjs');
const root=path.resolve(__dirname,'../dist'),out=process.env.MESSAGES_UNREAD_OUTPUT||fs.mkdtempSync('/tmp/messages-unread-');fs.mkdirSync(out,{recursive:true});
let fixture;
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/data/calendar.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({endpoint:fixture.endpoint}));}
 let file=path.resolve(root,'.'+decodeURIComponent(pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
 if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
const until=async(check,label)=>{for(let i=0;i<100;i++){if(await check())return;await new Promise(r=>setTimeout(r,80));}throw Error(label);};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createMessagesFixture(origin);await fixture.pause();fixture.endpoint=(await fixture.backend.ready).origin;
 const {call,owner,viewer}=fixture;
 const invitation=(await call('/api/access','POST',{name:'Synthetic editor',email:'unread-editor@example.test'},owner.token)).body;
 const editor=(await call('/api/invitations/claim','POST',{token:invitation.token,password:fixture.password})).body;
 const key=i=>'synthetic-unread-'+String(i).padStart(3,'0');
 const text=i=>('Original message '+i+'\nשלום לכולם. Keep this wording.'+([5,35].includes(i)?'\n'+('A longer synthetic update for checking visible read receipts. '.repeat(50)):'')).trim();
 for(let i=0;i<40;i++)assert.equal((await call('/api/announcements','POST',{id:key(i),text:text(i),addedAt:new Date(Date.now()-(50-i)*60000).toISOString()},editor.token)).status,201);
 const allMessages=async token=>{let cursor=null,messages=[];do{const value=(await call('/api/announcements'+(cursor?'?cursor='+encodeURIComponent(cursor):''),'GET',null,token)).body;messages.push(...value.messages);cursor=value.nextCursor;}while(cursor);return messages;};
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium'}),errors=[],checks=[];
 try{
  for(const [width,account,first] of [[375,viewer,5],[1280,owner,35]]){
   const prefix=Array.from({length:first},(_,i)=>key(i));await call('/api/announcements/read','POST',{ids:prefix},account.token);
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   await context.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));},account);
   await context.route('**/*',r=>[origin+'/',fixture.endpoint+'/','data:'].some(p=>r.request().url().startsWith(p))?r.continue():r.abort());
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   const target=()=>page.locator('[data-announcement-id="'+key(first)+'"]'),marker=()=>page.locator('.cal-unread-divider');
   await page.goto(origin+'/messages/');await target().waitFor();await marker().waitFor();
   assert.equal(await marker().count(),1);assert.equal(await marker().innerText(),'Unread');
   assert.equal(await marker().evaluate(n=>n.nextElementSibling.dataset.announcementId),key(first));
   assert(await marker().evaluate(n=>{const r=n.getBoundingClientRect(),f=n.closest('.cal-announcement-feed').getBoundingClientRect();return r.top>=f.top&&r.bottom<=f.bottom;}),'Open at the first unread divider');
   if(first===5)assert.equal(await page.locator('[data-announcement-id="'+key(0)+'"]').count(),1,'Find unread messages beyond the newest page');
   assert.equal(await target().locator(':scope > p').innerText(),text(first),'Original wording is unchanged');
   await new Promise(r=>setTimeout(r,400));assert.equal((await allMessages(account.token)).find(m=>m.id===key(first)).read,false,'A tall message is unread until its end is visible');
   await target().evaluate(n=>{const feed=n.closest('.cal-announcement-feed'),end=n.querySelector('.cal-announcement-end');feed.scrollTop+=end.getBoundingClientRect().bottom-feed.getBoundingClientRect().bottom+10;});
   await until(async()=>(await allMessages(account.token)).find(m=>m.id===key(first)).read,'The visible message receipt was not saved');
   assert(await target().evaluate(n=>n.classList.contains('is-unread')&&!n.querySelector('.cal-announcement-new').hidden),'Saved receipts keep the visit label');
   assert.equal(await target().locator('.cal-announcement-new').innerText(),'Unread');
   assert.equal(await marker().evaluate(n=>n.nextElementSibling.dataset.announcementId),key(first));
   await page.evaluate(()=>dispatchEvent(new Event('focus')));await new Promise(r=>setTimeout(r,150));
   assert.equal(await marker().count(),1,'Status refresh keeps the marker');
   if(account.user.role==='owner'){
    const older=page.locator('[data-cal-older-announcements]');await older.scrollIntoViewIfNeeded();
    const anchor=page.locator('[data-announcement-id]').first(),anchorId=await anchor.getAttribute('data-announcement-id');
    const offset=await anchor.evaluate(n=>n.getBoundingClientRect().top-n.closest('.cal-announcement-feed').getBoundingClientRect().top);
    await older.click();await page.locator('[data-announcement-id="'+key(0)+'"]').waitFor();
    const after=await page.locator('[data-announcement-id="'+anchorId+'"]').evaluate(n=>n.getBoundingClientRect().top-n.closest('.cal-announcement-feed').getBoundingClientRect().top);
    assert(Math.abs(after-offset)<2,'Older pages retain the message scroll anchor');
    await target().evaluate(n=>{const f=n.closest('.cal-announcement-feed');f.scrollTop+=n.getBoundingClientRect().bottom-f.getBoundingClientRect().bottom+10;});
   }
   assert.equal(await page.locator('.cal-announcement-compose').isVisible(),false,'Owners and members share the reading view');
   const newId='synthetic-arrival-'+width;assert.equal((await call('/api/announcements','POST',{id:newId,text:'A synthetic new arrival '+width},editor.token)).status,201);
   const position=await page.locator('.cal-announcement-feed').evaluate(f=>f.scrollTop);
   await page.locator('[data-announcement-id="'+newId+'"]').waitFor({timeout:12000});await page.locator('[data-cal-new-announcements]').waitFor();
   assert.equal((await allMessages(account.token)).find(m=>m.id===newId).read,false,'Automatically loaded posts stay unread while below the reader');
   assert.equal(await page.locator('.cal-announcement-feed').evaluate(f=>f.scrollTop),position,'New arrivals do not pull a reader down');
   await page.locator('[data-cal-new-announcements]').click();await page.locator('[data-announcement-id="'+newId+'"]').waitFor();
   assert.equal(await marker().evaluate(n=>n.nextElementSibling.dataset.announcementId),key(first),'Loading new messages retains the original visit boundary');
   assert.equal(await target().locator('.cal-announcement-new').getAttribute('hidden'),null);
   assert.equal((await call('/api/announcements/'+key(first),'DELETE',null,editor.token)).status,200);
   await page.evaluate(()=>dispatchEvent(new Event('focus')));await target().waitFor({state:'detached'});
   assert.equal(await marker().count(),1);assert.notEqual(await marker().evaluate(n=>n.nextElementSibling.dataset.announcementId),key(first),'Deleting the boundary moves the divider to the next marked message');
   await marker().evaluate(n=>{const f=n.closest('.cal-announcement-feed');f.scrollTop+=n.getBoundingClientRect().top-f.getBoundingClientRect().top-12;});
   await page.screenshot({path:path.join(out,width+'-unread.png')});
   const all=await allMessages(account.token);await call('/api/announcements/read','POST',{ids:all.map(m=>m.id)},account.token);
   await page.evaluate(()=>dispatchEvent(new Event('focus')));await new Promise(r=>setTimeout(r,100));assert.equal(await marker().count(),1,'Read-status changes keep the visit boundary');
   await page.reload();await page.locator('[data-announcement-id="'+newId+'"]').waitFor();
   assert.equal(await marker().count(),0,'Refresh clears labels for messages now read');assert.equal(await page.locator('.is-unread').count(),0);
   assert(await page.locator('.cal-announcement-feed').evaluate(f=>f.scrollHeight-f.clientHeight-f.scrollTop<20),'No unread messages opens at Latest');
   const leaveId='synthetic-return-'+width;await call('/api/announcements','POST',{id:leaveId,text:'Return visit fixture '+width},editor.token);
   await page.locator('[data-announcement-id="'+leaveId+'"]').waitFor({timeout:12000});
   await until(async()=>(await allMessages(account.token)).find(m=>m.id===leaveId).read,'The new arrival is read while following Latest');
   assert.equal(await marker().count(),1);await page.goto(origin+'/');await page.goto(origin+'/messages/');await page.locator('[data-announcement-id="'+leaveId+'"]').waitFor();
   assert.equal(await marker().count(),0,'Leaving and returning starts a new visual visit');
   if(width===375){
    let release,started;const gate=new Promise(resolve=>release=resolve),fetchStarted=new Promise(resolve=>started=resolve);let held=false;
    await context.route(fixture.endpoint+'/api/announcements**',async route=>{const url=new URL(route.request().url());if(!held&&url.pathname==='/api/announcements'&&route.request().method()==='GET'&&!url.searchParams.has('cursor')&&!url.searchParams.has('before')){held=true;started();await gate;}return route.fallback();});
    const slowId='synthetic-slow-arrival';await call('/api/announcements','POST',{id:slowId,text:'Delayed live arrival while the reader scrolls'},editor.token);
    try{
     await Promise.race([fetchStarted,new Promise((_,reject)=>setTimeout(()=>reject(Error('Automatic new-message fetch did not start')),12000))]);
     await page.locator('.cal-announcement-feed').evaluate(feed=>feed.scrollTop=0);const top=await page.locator('.cal-announcement-feed').evaluate(feed=>feed.scrollTop);release();
     await page.locator('[data-announcement-id="'+slowId+'"]').waitFor();assert.equal(await page.locator('.cal-announcement-feed').evaluate(feed=>feed.scrollTop),top,'Scrolling during an in-flight refresh keeps the reader’s new position');assert.equal((await allMessages(account.token)).find(m=>m.id===slowId).read,false);
    }finally{release();}
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   checks.push({width,role:account.user.role,initialFirstUnread:key(first),receiptAndVisitLabels:true,pagination:true,refreshAndReturn:true});await context.close();
  }
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({checks,errors},null,2));console.log('PASS first-unread navigation, older pages, persistent visit markers, real read receipts, live arrivals, deletion, drafts, refresh and return. '+out);
 }finally{await browser.close();await fixture.backend.dispose();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
