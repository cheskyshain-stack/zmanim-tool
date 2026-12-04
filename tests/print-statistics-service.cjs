// Local Workerd records only. Never post a production print or create live accounts.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const origin='http://127.0.0.1:8797',fixture=await createMessagesFixture(origin),{call,owner,viewer,password,backend}=fixture;
 try{
  await fixture.pause();
  const self=(await call('/api/register','POST',{name:'Synthetic self',email:'chesky.shain+print-test@gmail.com',password})).body;
  assert.equal((await call('/api/info')).body.printStatistics,true);
  assert.equal((await call('/api/print-statistics')).status,401);
  assert.equal((await call('/api/print-statistics','GET',null,viewer.token)).status,403);
  const before=(await call('/api/activity','GET',null,owner.token)).body.counts;
  const request={id:randomUUID(),page:'/chart/'};
  const post=async(body,token,customOrigin=origin)=>{
   const response=await backend.dispatchFetch((await backend.ready).origin+'/api/print-request',{method:'POST',headers:{Origin:customOrigin,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
   assert.equal(response.headers.get('Cache-Control'),'no-store');return response;
  };
  assert.equal((await post(request)).status,204);
  assert.equal((await post(request)).status,204);
  assert.equal((await post({id:randomUUID(),page:'/week/'},viewer.token)).status,204);
  assert.equal((await post({id:randomUUID(),page:'/chart/'},owner.token)).status,204);
  assert.equal((await post({id:randomUUID(),page:'/chart/'},self.token)).status,204);
  for(const body of [{id:randomUUID(),page:'/admin/'},{id:randomUUID(),page:'/week/',text:'Do not store this'},{id:'bad',page:'/chart/'}])assert.equal((await post(body)).status,400);
  assert.equal((await post({id:randomUUID(),page:'/week/'},null,'https://unrelated.example')).status,403);
  const report=(await call('/api/print-statistics?days=7','GET',null,owner.token)).body;
  assert.equal(report.requests,2);assert.equal(report.pages.find(row=>row.page==='/chart/').requests,1);assert.equal(report.pages.find(row=>row.page==='/week/').requests,1);
  const output=JSON.stringify(report);for(const secret of ['owner@example.test','viewer@example.test','chesky.shain','Synthetic self',request.id,owner.token,viewer.token])assert(!output.includes(secret));
  assert.deepEqual((await call('/api/activity','GET',null,owner.token)).body.counts,before,'Printing does not create message operations or sign-ins');
  for(let index=0;index<118;index++)assert.equal((await post({id:randomUUID(),page:'/week/'})).status,204);
  assert.equal((await post({id:randomUUID(),page:'/week/'})).status,429);
  console.log('Print service passed: public counts, owner-only report, exclusions, retries, input and origin validation, rate bounds, existing accounts and message activity unchanged.');
 }finally{await backend.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
