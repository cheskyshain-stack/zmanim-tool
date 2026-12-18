// Synthetic catalogs and audio only. Never edit production trims or Google Drive.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {createLectureFixture,ROOT,ONE}=require('./lecture-service.cjs');
(async()=>{
 const f=await createLectureFixture();try{
  const manager=await f.invite('TrimManager',{lectures:true});let data=await f.settled(),album=data.albums.find(a=>a.folderId===ROOT);
  const route='/api/lectures/manage/albums/'+album.id+'/tracks/'+ONE+'/trim';
  assert.equal((await f.call('/api/info')).body.lectureTrimming,true);assert.equal((await f.call(route)).status,401);assert.equal((await f.call(route,'GET',null,f.viewer.token)).status,403);
  assert.deepEqual((await f.call(route,'GET',null,manager.token)).body,{trim:null,revision:0});
  const body={revision:0,start:10,end:30,duration:100};let result=await f.call(route,'PUT',body,manager.token);assert.equal(result.status,200);assert.deepEqual(result.body,{trim:{start:10,end:30,sourceDuration:100},revision:1});
  assert.equal((await f.call(route,'PUT',body,manager.token)).status,409);
  for(const change of [{revision:1,end:101},{revision:1,start:35},{revision:1,duration:NaN},{revision:1,extra:'bad'}])assert.equal((await f.call(route,'PUT',{...body,...change},manager.token)).status,400);
  data=await f.sync();album=data.albums.find(a=>a.id===album.id);assert.equal(album.tracks.find(t=>t.id===ONE).trim.start,10,'Drive sync preserves website trims');
  album=(await f.call('/api/lectures/manage/albums/'+album.id,'PUT',{revision:album.revision,title:album.title,published:true,tracks:album.tracks.map(t=>({id:t.id,title:t.title,published:true}))},manager.token)).body.album;
  const published=(await f.call('/api/lectures/library')).body.albums.find(a=>a.id===album.id).tracks.find(t=>t.id===ONE);assert.deepEqual(published.trim,{start:10,end:30});assert.equal(published.trimRevision,1,'Older name/publication editors preserve trims');
  const media=await f.response(published.media,'GET',null,null,{Range:'bytes=0-99'});assert.equal(media.status,206);assert.deepEqual(Buffer.from(await media.arrayBuffer()),f.audio.subarray(0,100),'Streaming source bytes are unchanged');
  const post=async(duration,ranges)=>{const res=await f.response('/api/lectures/listening','POST',{id:randomUUID(),seq:1,album:album.id,track:ONE,duration,ranges});assert.equal(res.status,204);};
  await post(100,[[0,50]]);await post(20,[[0,10]]);const report=(await f.call('/api/lectures/statistics?days=7','GET',null,f.owner.token)).body;assert.equal(report.totals.plays,2);assert.equal(report.totals.averagePercent,50,'Original and shortened play durations remain independent');
  result=await f.call(route,'PUT',{revision:1,start:0,end:null,duration:100},manager.token);assert.equal(result.status,200);assert.deepEqual(result.body,{trim:null,revision:2});
  const access=(await f.call('/api/session','GET',null,manager.token)).body.user.accessRevision;await f.call('/api/access/'+manager.user.id+'/permissions','POST',{permissions:f.empty,revision:access},f.owner.token);
  assert.equal((await f.call(route,'PUT',{...body,revision:2},manager.token)).status,403);assert.equal((await f.call(route,'GET',null,manager.token)).status,403);
assert(f.requests.every(row=>/^https:\/\/(drive\.google\.com|drive\.usercontent\.google\.com)\//.test(row.url)));
  console.log('PASS trim permissions, conflicts, bounds, reset, Drive sync and old-editor preservation, unchanged source bytes and independent playback percentages.');
 }finally{await f.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
