// Real isolated services. No production accounts, messages or seating files.
const path=require('node:path'),assert=require('node:assert/strict');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
const runtime=path.resolve(__dirname,'../worker/calendar');
const {build}=require(require.resolve('esbuild',{paths:[runtime]}));
const {Miniflare,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[runtime]}));
const empty={calendar:false,messages:false,scheduleMessages:false,lectures:false,seating:false,yahrzeits:false,tvView:false,tv:false,phoneBook:false,officeDemo:false,billing:false};
async function createAccountFixture(origin,options={}){
 const calendar=await createMessagesFixture(origin);await calendar.configure({CALENDAR_MESSAGE_IMPORT_ENABLED:'false',CALENDAR_REMINDERS_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false'});
 const bundle=await build({entryPoints:[path.resolve(__dirname,'../worker/seats/worker.js')],bundle:true,format:'esm',platform:'browser',write:false});
 const seatsOptions={name:'account-seats-test',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-10-01',bindings:{ALLOWED_ORIGIN:origin,SEATS_ACCOUNT_ACCESS_ONLY:'true',SEATS_PIN_NAMES:JSON.stringify(options.pinNames||[]),SEATS_PRIVATE_PIN:options.pinNames?.length?'654321':''},serviceBindings:{SHUL_ACCOUNTS:request=>calendar.backend.dispatchFetch(request)},durableObjects:{SEATS_WORKSPACE:{className:'SeatsWorkspace',useSQLite:true}}};
 const seats=new Miniflare(convertV4MiniflareOptions(seatsOptions));await seats.ready;
 const seatCall=async(route,method='GET',body,token)=>{
  const response=await seats.dispatchFetch((await seats.ready).origin+route,{method,headers:{Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
 };
 const invite=async(name,permissions)=>{
  const invitation=await calendar.call('/api/access','POST',{name,email:name.toLowerCase()+'@example.test',permissions:{...empty,...permissions}},calendar.owner.token);assert.equal(invitation.status,201);
  const account=await calendar.call('/api/invitations/claim','POST',{token:invitation.body.token,password:calendar.password});assert.equal(account.status,200);return account.body;
 };
 const grant=async(account,permissions,revision)=>calendar.call('/api/access/'+account.user.id+'/permissions','POST',{permissions:{...empty,...permissions},revision:revision??(await calendar.call('/api/session','GET',null,account.token)).body.user.accessRevision},calendar.owner.token);
 return {...calendar,seats,seatCall,invite,grant,async configureSeats(bindings){Object.assign(seatsOptions.bindings,bindings);await seats.setOptions(convertV4MiniflareOptions(seatsOptions));await seats.ready;},async dispose(){await seats.dispose();await calendar.backend.dispose();}};
}
module.exports={createAccountFixture,empty};
async function verify(){
 const f=await createAccountFixture('http://127.0.0.1:8997');const {call,owner,viewer,seatCall}=f;
 try{
  const calendar=await f.invite('Calendar',{calendar:true}),messages=await f.invite('Messages',{messages:true}),seating=await f.invite('Seating',{seating:true}),scheduled=await f.invite('Scheduled',{scheduleMessages:true});
  const bookkeeper=await f.invite('Bookkeeper',{billing:true});
  const sessionFor=async account=>(await call('/api/session','GET',null,account.token)).body.user;
  assert.equal((await sessionFor(owner)).permissions.billing,true);
  for(const other of [viewer,calendar,messages,seating,scheduled])assert.equal((await sessionFor(other)).permissions.billing,false,'Existing tools do not imply billing');
  assert.deepEqual((await sessionFor(bookkeeper)).permissions,{...empty,billing:true});
  const olderClient={...empty,phoneBook:true};delete olderClient.billing;
  const updateBookkeeper=(permissions,token=owner.token)=>call('/api/access/'+bookkeeper.user.id+'/permissions','POST',{permissions,revision:0},token);
  assert.equal((await updateBookkeeper({...empty,billing:'true'})).status,400,'Billing must be a boolean');
  assert.equal((await updateBookkeeper({...empty,billing:true},messages.token)).status,403,'Only the owner can grant billing');
  assert.equal((await updateBookkeeper(olderClient)).status,200);
  assert.deepEqual((await sessionFor(bookkeeper)).permissions,{...empty,phoneBook:true,billing:true},'Older clients preserve a billing grant');
  assert.equal((await f.grant(bookkeeper,{phoneBook:true})).status,200);
  assert.deepEqual((await sessionFor(bookkeeper)).permissions,{...empty,phoneBook:true},'Revocation takes effect on the same session');
  assert.equal((await call('/api/billing/office','GET',null,bookkeeper.token)).status,403,'Revoked staff cannot access the office');
  assert.equal((await f.grant(bookkeeper,{billing:true})).status,200);
  for(const role of ['editor','viewer']){
   const update=await call('/api/access/'+bookkeeper.user.id+'/role','POST',{role},owner.token);
   assert.equal(update.status,200);
   assert.equal(update.body.user.permissions.billing,true,'A legacy role-only edit preserves billing');
  }
  const yahrzeit=await f.invite('Yahrzeit',{yahrzeits:true});
  assert.equal((await seatCall('/api/yahrzeits','GET',null,yahrzeit.token)).status,200);
  assert.equal((await seatCall('/api/plans','GET',null,yahrzeit.token)).status,401,'Yahrzeit access does not grant seating');
  assert.equal((await seatCall('/api/yahrzeits','GET',null,seating.token)).status,401,'Seating does not grant Yahrzeit access');
  assert.equal((await seatCall('/api/yahrzeits','GET',null,owner.token)).status,200,'Owner has every tool');
  assert.equal((await seatCall('/api/session','POST',{name:'No bypass',pin:'1111',scope:'yahrzeits'})).status,403);
  assert.equal((await call('/api/tools/tv','GET',null,owner.token)).body.tool,'tv');
  const screenReader=await f.invite('ScreenReader',{tvView:true});
  assert.equal((await call('/api/tools/tvView','GET',null,screenReader.token)).status,200,'A screen viewer can open the shared screen');
  assert.equal((await call('/api/tools/tv','GET',null,screenReader.token)).status,403,'Viewing the screen does not grant management');
  assert.equal((await call('/api/tools/tvView','GET',null,owner.token)).status,200);
  const legacySwitches={...empty};delete legacySwitches.tvView;
  const legacyBody={...legacySwitches};
  const revision=(await call('/api/session','GET',null,screenReader.token)).body.user.accessRevision;
  assert.equal((await call('/api/access/'+screenReader.user.id+'/permissions','POST',{permissions:legacyBody,revision},owner.token)).status,200);
  assert.equal((await call('/api/tools/tvView','GET',null,screenReader.token)).status,200,'An older six-switch client preserves an existing viewing grant');
  assert.equal((await f.grant(screenReader,empty)).status,200);
  assert.equal((await call('/api/tools/tvView','GET',null,screenReader.token)).status,403,'Viewing access can be revoked independently');
  const oldManager=await f.invite('OldTvManager',{tv:true});
  assert.equal((await call('/api/tools/tvView','GET',null,oldManager.token)).status,200,'Existing managers retain screen viewing');
  assert.equal((await call('/api/access/'+oldManager.user.id+'/permissions','POST',{permissions:legacyBody,revision:0},owner.token)).status,200);
  assert.equal((await call('/api/tools/tvView','GET',null,oldManager.token)).status,403,'An older combined TV switch still revokes both kinds of access');
  assert.equal((await call('/api/tools/tv','GET',null,yahrzeit.token)).status,403);
  assert.equal((await f.grant(yahrzeit,{tv:true})).status,200);
  assert.equal((await call('/api/tools/tv','GET',null,yahrzeit.token)).status,200);
  assert.equal((await seatCall('/api/yahrzeits','GET',null,yahrzeit.token)).status,401,'Revoking yahrzeits preserves the same account for its other tools');
  const legacyInvite=(await call('/api/access','POST',{name:'Legacy editor',email:'legacy@example.test'},owner.token)).body;
  const legacy=(await call('/api/invitations/claim','POST',{token:legacyInvite.token,password:f.password})).body;
  assert.deepEqual(legacy.user.permissions,{...empty,calendar:true,messages:true,scheduleMessages:true},'Existing editor tools remain available without granting seating');
  const message={id:'permission-test-message',text:'Original shul message'};
  assert.equal((await call('/api/announcements','POST',message,owner.token)).status,201);
  const event={id:'permission-test-event',title:'Private calendar item',type:'kiddush',date:'2026-12-19',endDate:'2026-12-19',description:'Public information',adminDetails:'Private information',visibility:'admins',revision:0};
  for(const [account,mayCalendar,mayPost,maySeat]of [[owner,true,true,true],[viewer,false,false,false],[calendar,true,false,false],[messages,false,true,false],[seating,false,false,true],[scheduled,false,false,false]]){
   const status=(await call('/api/announcements/status','GET',null,account.token)).body;assert.equal(status.canPost,mayPost);
   assert.equal((await call('/api/announcements','GET',null,account.token)).status,200,'All accounts can read messages');
   assert.equal((await call('/api/events?from=2026-12-01&to=2026-12-31','GET',null,account.token)).status,200,'All accounts can view the calendar');
   assert.equal((await call('/api/events/'+event.id+'-'+account.user.id,'PUT',event,account.token)).status,mayCalendar?201:403);
   assert.equal((await call('/api/announcements','POST',{...message,id:message.id+'-'+account.user.id},account.token)).status,mayPost?201:403);
   assert.equal((await seatCall('/api/plans','GET',null,account.token)).status,maySeat?200:401);
   for(const [route,method,body]of [['/api/access','GET'],['/api/access/'+viewer.user.id+'/permissions','POST',{permissions:{...empty,seating:true},revision:0}],['/api/feedback','GET']]) if(account!==owner)assert.equal((await call(route,method,body,account.token)).status,403,'Delegation cannot manage accounts or owner inbox');
  }
  assert.equal((await call('/api/announcements/'+message.id,'PUT',{text:'Unauthorized edit',revision:1},calendar.token)).status,403);
  assert.equal((await call('/api/announcements/'+message.id,'DELETE',{},seating.token)).status,403);
  const privateEvents=(await call('/api/events?from=2026-12-01&to=2026-12-31','GET',null,messages.token)).body.events;assert.deepEqual(privateEvents,[],'Message managers cannot read private calendar events');
  assert.equal((await seatCall('/api/session','POST',{pin:'1111',name:'Bypass'})).status,403,'PIN cannot bypass assigned seating permissions');
  assert.equal((await seatCall('/api/plans','GET',null,'0'.repeat(64))).status,401);
  for(const [route,method,body]of [['/api/plans','POST',{id:'blocked-plan'}],['/api/name-lists','POST',{id:'blocked-names'}],['/api/trash','GET'],['/api/info','GET']])assert.equal((await seatCall(route,method,body,viewer.token)).status,401,'A direct seating URL cannot bypass access');
  assert.equal((await call('/api/access/'+owner.user.id+'/permissions','POST',{permissions:empty,revision:0},owner.token)).status,400,'Owner retains control');
  assert.equal((await call('/api/access/'+viewer.user.id+'/permissions','POST',{permissions:{...empty,unknown:true},revision:0},owner.token)).status,400);
  const pending=await call('/api/access','POST',{name:'Pending',email:'pending@example.test',permissions:empty},owner.token);assert.equal(pending.status,201);
  assert.equal((await call('/api/access/'+pending.body.user.id+'/permissions','POST',{permissions:{...empty,seating:true},revision:0},owner.token)).status,200,'Pending invitations can receive tools');
  const claimed=(await call('/api/invitations/claim','POST',{token:pending.body.token,password:f.password})).body;assert.equal((await seatCall('/api/plans','GET',null,claimed.token)).status,200);
  const socketResponse=await f.seats.dispatchFetch((await f.seats.ready).origin+'/api/live',{headers:{Origin:'http://127.0.0.1:8997',Upgrade:'websocket'}});assert.equal(socketResponse.status,101);const socket=socketResponse.webSocket;socket.accept();
  const received=[];socket.addEventListener('message',event=>received.push(JSON.parse(event.data)));socket.send(JSON.stringify({type:'auth',token:seating.token,clientId:'synthetic-account-client'}));
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Socket not authenticated')),5000);const poll=setInterval(()=>{if(received.some(item=>item.type==='ready')){clearTimeout(timer);clearInterval(poll);resolve();}},20);});
  const revoked=await f.grant(seating,empty);assert.equal(revoked.status,200);assert.equal((await call('/api/session','GET',null,seating.token)).status,200,'Access changes retain the shared login');
  assert.equal((await seatCall('/api/plans','GET',null,seating.token)).status,401,'Existing token loses seating immediately');
  const closed=new Promise((resolve,reject)=>{socket.addEventListener('close',resolve,{once:true});setTimeout(()=>reject(Error('Revoked socket stayed open')),5000);});socket.send(JSON.stringify({type:'watch',ids:[]}));await closed;
  assert.equal((await f.grant(seating,{messages:true},0)).status,409,'A stale owner screen cannot overwrite newer switches');
  assert.equal((await f.grant(messages,empty)).status,200);assert.equal((await call('/api/announcements','POST',{id:'revoked-write-message',text:'Must not post'},messages.token)).status,403);
  assert.equal((await f.grant(calendar,empty)).status,200);assert.equal((await call('/api/events/revoked-calendar-item','PUT',event,calendar.token)).status,403);
  assert.equal((await f.grant(viewer,{seating:true})).status,200);assert.equal((await seatCall('/api/plans','GET',null,viewer.token)).status,200,'Existing viewer gains seating with the same login');
  console.log('PASS independent account permissions including billing and legacy edits, invitations, pending grants, owner-only controls, private calendar fields, same-token grants/revocations, blocked PIN bypass and WebSocket revocation.');
 }finally{await f.dispose();}
}
if(require.main===module)verify().catch(error=>{console.error(error);process.exitCode=1;});
