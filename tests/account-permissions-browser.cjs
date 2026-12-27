const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{createAccountFixture,empty}=require('./account-permissions-service.cjs');
(async()=>{
 const root=path.resolve(__dirname,'../dist'),out=path.join(process.env.TEST_ARTIFACT_ROOT||'/workspace/artifacts','account-permissions');fs.mkdirSync(out,{recursive:true});let fixture;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/data/calendar.json'||url.pathname==='/data/seats-sync.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(url.pathname.includes('seats')?{endpoint:fixture.seatsEndpoint,accounts:true}:{endpoint:fixture.calendarEndpoint}));}
  let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(file!==root&&!file.startsWith(root+path.sep))return res.writeHead(403).end();
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');if(!fs.existsSync(file))return res.writeHead(404).end();
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png','.jpg':'image/jpeg'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 fixture=await createAccountFixture(origin);fixture.calendarEndpoint=(await fixture.backend.ready).origin;fixture.seatsEndpoint=(await fixture.seats.ready).origin;
 const manager=await fixture.invite('Gleberman',{calendar:true,messages:true,scheduleMessages:true}),organizer=await fixture.invite('Seating',{seating:true});
 for(let i=0;i<10;i++)assert.equal((await fixture.call('/api/access','POST',{name:'Pending '+String(i).padStart(2,'0'),email:'pending'+i+'@example.test',permissions:empty},fixture.owner.token)).status,201);
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium'}),errors=[];
 const open=async(session,width=375)=>{
  const context=await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
  await context.addInitScript(session=>{localStorage.setItem('zmanim-nocount','1');if(session)localStorage.setItem('lakewood-commons-calendar-session-v1',JSON.stringify(session));},session);
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));return {page,context};
 };
 try{
  const owner=await open(fixture.owner);let page=owner.page;
  await page.goto(origin+'/messages/');await page.locator('[data-cal-message-options]').click();assert.equal(await page.locator('dialog[open] a,[data-cal-access],[data-cal-feedback-inbox]').count(),0,'Tools are accessed through My tools');await page.locator('dialog[open] [data-cal-close]').click();await page.goto(origin+'/messages/?tab=calendar&access=1');await page.locator('.luach-tool-frame.is-current.is-ready').waitFor();page=await(await owner.page.locator('.luach-tool-frame.is-current').elementHandle()).contentFrame();await page.locator('[data-cal-person-open]').first().waitFor();
  assert.equal(await page.locator('[data-cal-person-open]').count(),14);assert.equal(await page.locator('[data-account-permission]:visible').count(),0,'The list shows no permission switches');assert.equal(await page.locator('.cal-invite-form').isVisible(),false);
  assert.match(await page.locator('[data-cal-users]').innerText(),/Invitation pending/);await owner.page.screenshot({path:path.join(out,'people-list-phone.png'),fullPage:true});
  const personRow=page.locator('[data-cal-person-open="'+fixture.viewer.user.id+'"]');await personRow.scrollIntoViewIfNeeded();const listTop=await page.locator('.cal-access-dialog').evaluate(el=>el.scrollTop);await personRow.click();
  assert.deepEqual(await page.locator('[data-account-permission]:visible').evaluateAll(inputs => inputs.map(input => input.dataset.accountPermission)),['calendar','messages','lectures','scheduleMessages','seating','yahrzeits','tvView','tv','phoneBook','officeDemo','billing'],'The selected person has every independent access switch, including Phone book and billing');assert.equal(await page.locator('[data-cal-access-list]').isVisible(),false);
  assert(!await page.locator('body').innerText().then(text=>text.includes('successful sign-in times')));
  const seatSwitch=page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=seating]');
  assert.equal(await seatSwitch.isChecked(),false);await seatSwitch.check();await page.getByText('Access updated.',{exact:true}).waitFor();
  assert.equal((await fixture.seatCall('/api/plans','GET',null,fixture.viewer.token)).status,200);
  assert.equal(await page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=calendar]').isChecked(),false,'Seating grant does not enable calendar editing');
  await seatSwitch.uncheck();await page.waitForFunction(id=>document.querySelector('[data-account="'+id+'"][data-account-permission=seating]').closest('fieldset').disabled===false,fixture.viewer.user.id);
  assert.equal((await fixture.seatCall('/api/plans','GET',null,fixture.viewer.token)).status,401);
  const lectureSwitch=page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=lectures]');
  await lectureSwitch.check();await page.waitForFunction(id=>!document.querySelector('[data-account="'+id+'"][data-account-permission=lectures]').closest('fieldset').disabled,fixture.viewer.user.id);
  assert.equal((await fixture.call('/api/tools/lectures','GET',null,fixture.viewer.token)).status,200);
  assert.equal(await page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=messages]').isChecked(),false,'Lecture management does not grant message access');
  await lectureSwitch.uncheck();await page.waitForFunction(id=>!document.querySelector('[data-account="'+id+'"][data-account-permission=lectures]').closest('fieldset').disabled,fixture.viewer.user.id);
  assert.equal((await fixture.call('/api/tools/lectures','GET',null,fixture.viewer.token)).status,403);
  const viewSwitch=page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=tvView]'),manageSwitch=page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=tv]');
  const saved=()=>page.waitForFunction(id=>!document.querySelector('[data-account="'+id+'"][data-account-permission=tvView]').closest('fieldset').disabled,fixture.viewer.user.id);
  const billingSwitch=page.locator('[data-account="'+fixture.viewer.user.id+'"][data-account-permission=billing]');
  // The account fixture has no billing service. Simulate an expired verification
  // and its password answer, then let the real account worker save the retry.
  const viewerPermissions=async()=>(await fixture.call('/api/session','GET',null,fixture.viewer.token)).body.user.permissions;
  const verify=page.locator('dialog.billing-verification[open]');
  await owner.page.route(fixture.calendarEndpoint+'/api/billing/verify',route=>{
   const correct=route.request().postDataJSON().password===fixture.password;
   return route.fulfill({status:correct?200:400,json:correct?{verified:true}:{error:'Incorrect password.'}});
  });
  const challenge=async(path,attempts)=>{
   const url=fixture.calendarEndpoint+path,requests=[];
   const intercept=route=>{
    if(route.request().method()!=='POST')return route.continue();
    requests.push(route.request().postData());
    if(requests.length===1)return route.fulfill({status:428,json:{error:'Confirm your password.'}});
    return route.continue();
   };
   await owner.page.route(url,intercept);
   return async()=>{
    await owner.page.unroute(url,intercept);
    assert.equal(requests.length,attempts);
    if(attempts===2)assert.equal(requests[1],requests[0],'Retry uses the original request and revision');
   };
  };
  const approve=async()=>{
   await verify.locator('[type=password]').fill(fixture.password);
   await verify.locator('[type=submit]').click();await verify.waitFor({state:'hidden'});
  };
  const permissionPath='/api/access/'+fixture.viewer.user.id+'/permissions';
  const cancelled=await challenge(permissionPath,1);
  assert.equal(await billingSwitch.isChecked(),false);await billingSwitch.check();
  await verify.getByRole('button',{name:'Cancel'}).click();await saved();await cancelled();
  assert.equal(await billingSwitch.isChecked(),false);assert.deepEqual(await viewerPermissions(),empty);
  const abandoned=await challenge(permissionPath,1);
  await billingSwitch.check();await verify.waitFor();
  // Model navigation away from the target during a password prompt.
  await page.locator('[data-cal-person-panel] [data-cal-people-back]').evaluate(button=>button.click());
  await approve();await saved();await abandoned();
  assert.deepEqual(await viewerPermissions(),empty,'Verification cannot replay a change on an abandoned person panel');
  await personRow.click();
  const changed=await challenge(permissionPath,2);
  await billingSwitch.check();
  await verify.locator('[type=password]').fill('incorrect test password');await verify.locator('[type=submit]').click();
  await verify.getByText('Incorrect password.').waitFor();
  assert.deepEqual(await viewerPermissions(),empty);
  await approve();await saved();await changed();
  assert.deepEqual(await viewerPermissions(),{...empty,billing:true});
  await owner.page.screenshot({path:path.join(out,'billing-access-phone.png'),fullPage:true});
  await billingSwitch.uncheck();await saved();assert.deepEqual(await viewerPermissions(),empty);
  await viewSwitch.check();await saved();assert.equal((await fixture.call('/api/tools/tvView','GET',null,fixture.viewer.token)).status,200);assert.equal((await fixture.call('/api/tools/tv','GET',null,fixture.viewer.token)).status,403);
  await manageSwitch.check();await saved();assert.equal(await viewSwitch.isChecked(),true);assert.equal((await fixture.call('/api/tools/tv','GET',null,fixture.viewer.token)).status,200);
  await manageSwitch.uncheck();await saved();assert.equal(await viewSwitch.isChecked(),true,'Removing management keeps separate viewing access');assert.equal((await fixture.call('/api/tools/tv','GET',null,fixture.viewer.token)).status,403);
  await viewSwitch.uncheck();await saved();assert.equal((await fixture.call('/api/tools/tvView','GET',null,fixture.viewer.token)).status,403);
  assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
  await owner.page.screenshot({path:path.join(out,'owner-access-phone.png'),fullPage:true});
  await page.locator('[data-cal-person-panel] [data-cal-people-back]').click();assert.equal(await page.locator('.cal-access-dialog').evaluate(el=>el.scrollTop),listTop,'Back restores the list position');assert.equal(await personRow.evaluate(el=>document.activeElement===el),true);assert.equal(await page.locator('[data-account-permission]:visible').count(),0);
  const search=page.locator('[data-cal-people-search]');await search.fill('viewer@example.test');assert.equal(await page.locator('[data-cal-person-open]').count(),1);await personRow.click();await page.locator('[data-cal-person-panel] [data-cal-people-back]').click();assert.equal(await search.inputValue(),'viewer@example.test','Back preserves the search');await search.fill('');
  await page.locator('[data-cal-show-invite]').click();const form=page.locator('.cal-invite-form');await form.locator('[name=name]').fill('New helper');await form.locator('[name=email]').fill('newhelper@example.test');
  const created=await challenge('/api/access',2);
  await form.locator('[data-account-permission=billing]').check();
  await form.locator('[data-account-permission=messages]').check();await form.locator('[data-account-permission=scheduleMessages]').check();await form.locator('[type=submit]').click();
  await approve();
  const invitation=page.locator('[data-cal-invitation] input');await invitation.waitFor();await created();const token=new URL(await invitation.inputValue()).hash.slice('#invite='.length);
  const invited=await fixture.call('/api/invitations/claim','POST',{token,password:fixture.password});assert.equal(invited.status,200);assert.deepEqual(invited.body.user.permissions,{...empty,messages:true,scheduleMessages:true,billing:true});
  await page.locator('[data-cal-invite-panel] [data-cal-people-back]').click();
  await page.locator('[data-cal-person-open="'+invited.body.user.id+'"]').click();
  const resent=await challenge('/api/access/'+invited.body.user.id,2);
  owner.page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-cal-reinvite]').click();await approve();await invitation.waitFor();await resent();
  assert.notEqual(new URL(await invitation.inputValue()).hash,'#invite='+token);
  await owner.context.close();
  for(const [session,canPost,canCalendar,canSchedule,canSeat]of [[manager,true,true,true,false],[organizer,false,false,false,true],[fixture.viewer,false,false,false,false]]){
   const current=await open(session);page=current.page;await page.goto(origin+'/messages/');await page.locator('.cal-messages-page').waitFor();await page.waitForFunction(()=>!document.querySelector('.cal-announcement-status').textContent.includes('Loading'));
   assert.equal(await page.locator('.cal-announcement-compose').isVisible(),false,'The ordinary message page is a reading view for every role');
   await page.locator('[data-cal-message-options]').click();assert.equal(await page.locator('dialog[open] a,[data-cal-access],[data-cal-feedback-inbox]').count(),0);assert(!await page.locator('dialog[open]').innerText().then(text=>text.includes('Your tools')));assert(await page.locator('dialog[open] [data-cal-signout]').isVisible());
   if(!canSchedule&&!canSeat)await page.screenshot({path:path.join(out,'reader-account-phone.png')});if(canSeat)await page.screenshot({path:path.join(out,'seating-tools-phone.png')});await page.locator('dialog[open] [data-cal-close]').click();
   await page.locator('[data-updates-tab=calendar]').click();await page.locator('.shul-calendar .cal-day').first().waitFor();await page.locator('[data-cal-options]').click();assert.equal(await page.locator('dialog[open] [data-cal-add]').count(),0,'Calendar editing is only in My tools');await page.locator('dialog[open] [data-cal-close]').click();
   await page.goto(origin+'/texts/');await page.locator(canSchedule?'.tx-page':'.account-gate').waitFor();if(!canSchedule)assert.match(await page.locator('.account-gate').innerText(),/Access needed/);
   await page.goto(origin+'/seats/');await page.locator(canSeat?'.seats-start':'.account-gate').waitFor();assert.equal(await page.locator('#seats-unlock').count(),0,'Uses the same shul login without a seating PIN');
   if(canSeat){
    await page.locator('[data-action=start-saved]').click();await page.locator('#sharing-device-plans[aria-busy=false]').waitFor();assert(!await page.locator('dialog[open]').innerText().then(text=>text.includes('PIN')));await page.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal((await fixture.grant(organizer,empty)).status,200);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('.account-gate').waitFor();assert.match(await page.locator('.account-gate').innerText(),/Access needed/);
    await page.goto(origin+'/messages/');await page.locator('.cal-messages-page').waitFor();
   }
   await current.context.close();
  }
  const guest=await open(null);page=guest.page;await page.goto(origin+'/texts/');await page.locator('.account-gate a').click();await page.locator('.cal-login input[name=email]').fill('gleberman@example.test');await page.locator('.cal-login input[name=password]').fill(fixture.password);assert(!await page.locator('body').innerText().then(text=>text.includes('successful sign-in times')));await page.locator('.cal-login [type=submit]').click();await page.waitForURL('**/texts/');await page.locator('.tx-page').waitFor();
  assert.equal((await fixture.grant(manager,{calendar:true,messages:true})).status,200);await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.locator('.account-gate').waitFor();assert.match(await page.locator('.account-gate').innerText(),/Access needed/);await guest.context.close();
  const yahrzeit=await fixture.invite('YahrzeitHelper',{yahrzeits:true});const yr=await open(yahrzeit);page=yr.page;await page.goto(origin+'/yahrzeits/');await page.locator('.yr-card').waitFor();assert.equal(await page.locator('#seats-unlock').count(),0,'Yahrzeits uses the same login without a PIN');assert.equal((await fixture.seatCall('/api/plans','GET',null,yahrzeit.token)).status,401);await page.screenshot({path:path.join(out,'yahrzeit-shared-login-phone.png')});await fixture.grant(yahrzeit,empty);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.locator('.account-gate').waitFor();await yr.context.close();
  const logout=await fixture.invite('LogoutHelper',{seating:true,yahrzeits:true});const lo=await open(logout);await lo.page.goto(origin+'/seats/');await lo.page.locator('.seats-start').waitFor();await lo.page.locator('[data-action=logout]').click();await lo.page.locator('.account-gate').waitFor();assert.equal((await fixture.call('/api/session','GET',null,logout.token)).status,401,'Tool logout ends the shared server session before navigating');await lo.context.close();
  assert.deepEqual(errors,[]);console.log('PASS owner switches, verification cancellation, stale target rejection, password retry, invitations and re-invitations, separate manager/seating/yahrzeit/reader tools, TV links, shared-login tool access, blocked direct links, revoked active tools, server sign-out, same-account reading, phone layout and removed sign-in notice. '+out);
 }finally{await browser.close();await fixture.dispose();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
