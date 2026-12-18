// Isolated synthetic records only. No production listening or accounts.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createLectureFixture,ROOT,ONE}=require('./lecture-service.cjs');
(async()=>{
 const f=await createLectureFixture();try{
  const manager=await f.invite('LectureStatsManager',{lectures:true});
  const self=(await f.call('/api/register','POST',{name:'Synthetic excluded self',email:'chesky.shain+lecture-test@gmail.com',password:'Synthetic lecture password 2026'})).body;
  const viewerOtherDevice=(await f.call('/api/session','POST',{email:f.viewer.user.email,password:'Synthetic lecture password 2026'})).body;
  const listed=(await f.call('/api/access','GET',null,f.owner.token)).body.users;
  let data=await f.settled(),album=data.albums.find(a=>a.folderId===ROOT);
  assert.equal((await f.call('/api/info')).body.lectureStatistics,true);
  assert.equal((await f.call('/api/info')).body.lectureListeners,true);
  assert.equal((await f.call('/api/lectures/statistics')).status,401);
  for(const session of [f.viewer,manager,self])assert.equal((await f.call('/api/lectures/statistics','GET',null,session.token)).status,403);
  const before=(await f.call('/api/activity','GET',null,f.owner.token)).body.counts;
  const post=(body,token)=>f.response('/api/lectures/listening','POST',body,token);
  const browser=randomUUID();
  const packet=(ranges=[[0,50]])=>({id:randomUUID(),seq:1,album:album.id,track:ONE,duration:100,ranges,browser});
  assert.equal((await post(packet())).status,404,'Draft playback cannot enter the report');
  album=(await f.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision},manager.token)).body.album;
  const one=packet();assert.equal((await f.response('/api/lectures/listening','POST',one,null,{'X-Lecture-Listener':'account:'+'f'.repeat(64)})).status,204);assert.equal((await post(one)).status,204);
  assert.equal((await post({...one,seq:3,ranges:[[0,50],[75,100]]})).status,204);
  assert.equal((await post({...one,seq:2,ranges:[[0,20]]})).status,204,'An older retry cannot overwrite progress');
  assert.equal((await post(packet([[25,50]]),f.viewer.token)).status,204);
  assert.equal((await post({...packet(),browser:randomUUID()},viewerOtherDevice.token)).status,204,'The same signed-in account counts once across sessions and browsers');
  assert.equal((await post(packet())).status,204,'Repeat guest plays reuse the browser identity');
  assert.equal((await post(packet(),f.owner.token)).status,204,'Owner plays are excluded by the server');
  assert.equal((await post(packet(),self.token)).status,204,'Normalized self-account aliases are excluded by the server');
  for(const invalid of [{...packet(),title:'Do not store this'},packet([[0,101]]),{...packet(),duration:0},{...packet(),browser:'bad'},{...packet(),listener:f.viewer.user.id}])assert.equal((await post(invalid)).status,400);
  const hostile=await f.backend.dispatchFetch(f.endpoint+'/api/lectures/listening',{method:'POST',headers:{Origin:'https://unrelated.example','Content-Type':'application/json'},body:JSON.stringify(packet())});assert.equal(hostile.status,403);
  const report=(await f.call('/api/lectures/statistics?days=7','GET',null,f.owner.token)).body;assert.equal(report.totals.plays,4);assert.equal(report.totals.averagePercent,50);assert.equal(report.lectures[0].mostPercent,75);assert.equal(report.lectures[0].halfway,3);assert.equal(report.listeners.total,2);assert.equal(report.listeners.accounts,1);assert.equal(report.listeners.guestBrowsers,1);assert.equal(report.lectures[0].listeners.total,2);
  const details=(await f.call('/api/lectures/statistics?days=7&track='+ONE,'GET',null,f.owner.token)).body;assert.deepEqual(details.plays.map(p=>p.percent).sort((a,b)=>a-b),[25,50,50,75]);
  const output=JSON.stringify({...report,details});for(const secret of [f.owner.token,f.viewer.token,f.viewer.user.id,'owner@example.test','viewer@example.test',one.id,browser,'account:','browser:'])assert(!output.includes(secret));
  const legacy=packet();delete legacy.browser;assert.equal((await post(legacy)).status,204,'Older players remain compatible');const partial=(await f.call('/api/lectures/statistics?days=7','GET',null,f.owner.token)).body;assert.equal(partial.totals.plays,5);assert.equal(partial.listeners.total,2);assert.equal(partial.listeners.unidentifiedPlays,1);assert.equal(partial.listeners.coverage,'partial');
  const spoof=await f.response('/api/lectures/statistics','GET',null,f.viewer.token,{'X-Lecture-Owner':'1'});assert.equal(spoof.status,403,'Forged internal headers do not grant owner access');
  assert.equal((await f.call('/api/lectures/statistics?start=bad&end=bad','GET',null,f.owner.token)).status,400);
  assert.deepEqual((await f.call('/api/activity','GET',null,f.owner.token)).body.counts,before,'Listening does not affect messages or sign-in history');
  assert.deepEqual((await f.call('/api/access','GET',null,f.owner.token)).body.users,listed);
  console.log('PASS private lecture reports, public listening, draft rejection, owner exclusion, origin and input validation, cumulative/reordered retries, anonymous per-play percentages and unchanged account/message records.');
 }finally{await f.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
