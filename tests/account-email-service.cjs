// All accounts and DNS results are synthetic. No deployed account is created.
const assert=require('node:assert/strict');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const lookups=[];let recovering=false;
 const f=await createMessagesFixture('http://127.0.0.1:8993',{dnsLookup:(name,type,request)=>{
  lookups.push({name,type,url:request.url});
  if(name==='missing.example.test')return {Status:3};
  if(name==='null.example.test')return {Status:0,Answer:[{type:15,TTL:60,data:'0 .'}]};
  if(name==='nomail.example.test')return {Status:0,Answer:[]};
  if(name==='retry.example.test'&&!recovering)return {Status:2};
  if(name==='fallback.example.test')return {Status:0,Answer:type==='A'?[{type:1,TTL:60,data:'192.0.2.10'}]:[]};
  return {Status:0,Answer:type==='MX'?[{type:15,TTL:60,data:'10 mx.synthetic.test.'}]:[]};
 }});
 try{
  const before=(await f.call('/api/access','GET',null,f.owner.token)).body.users.length;
  const register=(email,name='New account')=>f.call('/api/register','POST',{name,email,password:f.password});
  for(const [email,status] of [['bad..name@example.test',400],['fake@missing.example.test',400],['fake@null.example.test',400],['fake@nomail.example.test',400],['new@retry.example.test',503]]){
   const result=await register(email);assert.equal(result.status,status,email);assert(!result.body.token);
  }
  assert.equal((await f.call('/api/access','GET',null,f.owner.token)).body.users.length,before,'Invalid and temporarily uncheckable addresses create no account');
  const typoInvite=await f.call('/api/access','POST',{name:'Invalid invite',email:'invite@missing.example.test'},f.owner.token);assert.equal(typoInvite.status,400);assert(!typoInvite.body.token);
  recovering=true;const created=await register('new@retry.example.test');assert.equal(created.status,201);assert.equal(created.body.user.email,'new@retry.example.test');
  const fallback=await register('member@fallback.example.test');assert.equal(fallback.status,201);
  const good=await f.call('/api/access','POST',{name:'Valid invite',email:'invite@valid.example.test'},f.owner.token);assert.equal(good.status,201);
  assert.equal((await f.call('/api/invitations/claim','POST',{token:good.body.token,password:f.password})).status,200);
  // Reload the isolated worker to clear its DNS cache, then simulate an outage.
  recovering=false;await f.pause(false);const currentLookups=lookups.length;
  assert.equal((await f.call('/api/session','POST',{email:'new@retry.example.test',password:f.password})).status,200);assert.equal(lookups.length,currentLookups,'Existing sign-ins do not query DNS during an outage');
  assert.equal((await register('another@retry.example.test')).status,503,'An uncached signup still checks the unavailable domain');
  assert.equal((await f.call('/api/session','GET',null,f.owner.token)).status,200,'Existing owner session is retained');
  assert.equal((await f.call('/api/info')).body.accountEmailChecks,1);
  assert(lookups.every(row=>!row.url.includes('@')&&!row.url.includes('password')));
  console.log('PASS free account email checks: invalid syntax, nonexistent/null-MX/no-mail domains, no account on failure, retry, address fallback, owner invitations and unchanged existing logins.');
 }finally{await f.backend.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
