// Verified account attribution in isolated Workerd records only. No live suggestions.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const f=await createMessagesFixture('https://feedback.example.test');try{
  await f.pause();const {owner,viewer}=f;
  assert.equal((await f.call('/api/info')).body.siteFeedbackAccounts,true);
  const other=(await f.call('/api/register','POST',{name:'Another account',email:'another-feedback@example.test',password:f.password})).body;
  const before=(await f.call('/api/activity','GET',null,owner.token)).body.counts;
  let ip=1;const post=async(body,token)=>{const response=await f.backend.dispatchFetch((await f.backend.ready).origin+'/api/feedback',{method:'POST',headers:{Origin:'https://feedback.example.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.'+ip++,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return{status:response.status,body:await response.json()};};
  const signed={id:randomUUID(),message:'A member suggestion',name:'A typed display name',contact:'Typed contact information'};
  assert.deepEqual(await post(signed,viewer.token),{status:201,body:{received:true}},'The sender gets only an acknowledgment');
  let inbox=(await f.call('/api/feedback','GET',null,owner.token)).body.messages;
  const entry=inbox.find(row=>row.id===signed.id);assert.deepEqual(entry.account,{name:viewer.user.name,email:viewer.user.email});assert.equal(entry.name,signed.name);assert.equal(entry.contact,signed.contact);assert(!JSON.stringify(entry).includes(viewer.token));
  assert.equal((await post(signed,other.token)).status,200);assert.deepEqual((await f.call('/api/feedback','GET',null,owner.token)).body.messages.find(row=>row.id===signed.id).account,entry.account,'Retries cannot replace the original verified account');
  const guest={id:randomUUID(),message:'Guest suggestion'};assert.equal((await post(guest)).status,201);assert.equal((await post(guest,viewer.token)).status,200);
  const invalid={id:randomUUID(),message:'Invalid saved login'};assert.equal((await post(invalid,'0'.repeat(64))).status,201);
  await f.call('/api/session','DELETE',null,other.token);const signedOut={id:randomUUID(),message:'A signed-out visitor'};assert.equal((await post(signedOut,other.token)).status,201);
  inbox=(await f.call('/api/feedback','GET',null,owner.token)).body.messages;for(const body of [guest,invalid,signedOut])assert.equal(inbox.find(row=>row.id===body.id).account,undefined,'Unverified and signed-out senders are not attributed');
  assert.equal((await post({id:randomUUID(),message:'Forged account',account:{name:owner.user.name,email:owner.user.email}})).status,400);
  for(const session of [viewer,other]){assert.equal((await f.call('/api/feedback','GET',null,session.token)).status,session===other?401:403);assert.equal((await f.call('/api/feedback/'+signed.id,'PUT',{read:true},session.token)).status,session===other?401:403);}
  assert.deepEqual((await f.call('/api/feedback/summary','GET',null,owner.token)).body,{total:4,unread:4},'Badge totals expose no account metadata');
  const read=(await f.call('/api/feedback/'+signed.id,'PUT',{read:true},owner.token)).body.message;assert.deepEqual(read.account,entry.account);
  assert.equal((await f.call('/api/feedback/'+signed.id,'DELETE',null,owner.token)).status,200);assert.equal((await post(signed,viewer.token)).status,200);assert(!(await f.call('/api/feedback','GET',null,owner.token)).body.messages.some(row=>row.id===signed.id));
  assert.deepEqual((await f.call('/api/activity','GET',null,owner.token)).body.counts,before,'Attribution does not record another sign-in or message operation');
  console.log('PASS verified account-only suggestion metadata, guest/stale/revoked-session fallback, immutable retries, forged metadata rejection, acknowledgment privacy, owner-only reads, deletion and unchanged activity.');
 }finally{await f.backend.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
