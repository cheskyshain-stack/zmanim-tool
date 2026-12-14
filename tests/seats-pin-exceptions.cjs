const assert=require('node:assert/strict');
const {createAccountFixture}=require('./account-permissions-service.cjs');
const names=['Yoel Mordechai Gottlieb','Rosenberg'];
(async()=>{
 const origin='http://127.0.0.1:8996',f=await createAccountFixture(origin,{pinNames:names});
 const pin='654321',login=name=>f.seatCall('/api/session','POST',{name,pin});
 try{
  await f.configureSeats({SEATS_ACCOUNT_ACCESS_ONLY:'false'});
  const oldAllowed=(await login(names[0])).body,oldOther=(await login('Other organizer')).body;
  await f.configureSeats({SEATS_ACCOUNT_ACCESS_ONLY:'true'});
  assert.equal((await f.seatCall('/api/plans','GET',null,oldAllowed.token)).status,200,'Approved existing PIN sessions still work');
  assert.equal((await f.seatCall('/api/plans','GET',null,oldOther.token)).status,401,'Other existing PIN sessions are rejected');
  for(const name of [...names,'  yoel  mordechai gottlieb  ','ROSENBERG']){
   const result=await login(name);assert.equal(result.status,200,'Approved name: '+name);
   const {token}=result.body;const info=await f.seatCall('/api/info','GET',null,token);assert.equal(info.status,200);assert.equal(info.body.pinAccess,true);assert(names.includes(info.body.name));
   assert.equal((await f.seatCall('/api/yahrzeits','GET',null,token)).status,401,'A PIN exception does not unlock Yahrzeits');
   for(const route of ['/api/session','/api/access','/api/announcements'])assert.equal((await f.call(route,'GET',null,token)).status,401,'A seating PIN does not unlock the shul account');
  }
  for(const name of ['Other organizer','Dovid Manies','Yoel Gottlieb','Other Rosenberg','Rosenberg Jr.',''])assert.equal((await login(name)).status,403,'No substring or name-prefix grants');
  assert.equal((await f.seatCall('/api/session','POST',{name:names[0],pin:'1111'})).status,401);
  assert.equal((await f.seatCall('/api/session','POST',{name:names[0],pin,scope:'yahrzeits'})).status,403);
  const session=(await login(names[1])).body;
  const {seatsCreatePlan}=await import('../js/seats/model.js');const plan=seatsCreatePlan('Synthetic PIN chart');
  const saved=await f.seatCall('/api/plans','POST',{id:plan.id,plan},session.token);assert.equal(saved.status,201);assert.equal(saved.body.createdBy,names[1]);
  const response=await f.seats.dispatchFetch((await f.seats.ready).origin+'/api/live',{headers:{Origin:origin,Upgrade:'websocket'}});const socket=response.webSocket;assert(socket);socket.accept();
  const messages=[];socket.addEventListener('message',event=>messages.push(JSON.parse(event.data)));
  socket.send(JSON.stringify({type:'auth',token:session.token,clientId:'synthetic-pin-client'}));
  const until=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Socket result not received');};
  await until(()=>messages.some(item=>item.type==='ready'));socket.send(JSON.stringify({type:'watch',ids:[plan.id]}));await until(()=>messages.some(item=>item.type==='snapshot'&&item.plan.id===plan.id));
  let closed=false;socket.addEventListener('close',()=>closed=true);
  assert.equal((await f.seatCall('/api/session','DELETE',null,session.token)).status,200);await until(()=>closed);
  assert.equal((await f.seatCall('/api/plans','GET',null,session.token)).status,401,'PIN sign-out invalidates its server token');
  await f.configureSeats({SEATS_PIN_NAMES:'[]'});
  assert.equal((await f.seatCall('/api/plans','GET',null,oldAllowed.token)).status,401,'Removing an exception revokes the existing token');
  assert.equal((await f.seatCall('/api/plans','GET',null,f.owner.token)).status,200,'Account-based access stays active');
  console.log('PASS exact PIN exceptions, case/spacing normalization, approved old sessions, denied other names and scopes, canonical audit, socket access, sign-out and exception removal.');
 }finally{await f.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
