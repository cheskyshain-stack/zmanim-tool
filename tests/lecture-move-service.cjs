// Publication changes use synthetic catalogs only. No production or Drive writes.
const assert=require('node:assert/strict');
const {createLectureFixture,ROOT,CHILD,ONE,TWO}=require('./lecture-service.cjs');
const HIDDEN='synthetic-hidden-move-track',MISSING='synthetic-missing-move-track';
(async()=>{
 const f=await createLectureFixture();
 try{
  const manager=await f.invite('MoveManager',{lectures:true});await f.settled();
  f.folders.get(ROOT).entries.push({id:HIDDEN,title:'3 Hidden recording.wav'},{id:MISSING,title:'4 Missing recording.wav'});
  let data=await f.sync(),source=data.albums.find(a=>a.folderId===ROOT),destination=data.albums.find(a=>a.folderId===CHILD);
  source=(await f.call('/api/lectures/manage/albums/'+source.id+'/publish','POST',{revision:source.revision},manager.token)).body.album;
  source=(await f.call('/api/lectures/manage/albums/'+source.id,'PUT',{revision:source.revision,title:source.title,published:true,tracks:source.tracks.map(t=>({id:t.id,title:t.title,published:t.id!==HIDDEN}))},manager.token)).body.album;
  f.folders.get(ROOT).entries=f.folders.get(ROOT).entries.filter(t=>t.id!==MISSING);
  data=await f.sync();source=data.albums.find(a=>a.id===source.id);destination=data.albums.find(a=>a.id===destination.id);
  destination=(await f.call('/api/lectures/manage/albums/'+destination.id+'/publish','POST',{revision:destination.revision},manager.token)).body.album;
  destination=(await f.call('/api/lectures/manage/albums/'+destination.id+'/unpublish','POST',{revision:destination.revision},manager.token)).body.album;
  const existing=structuredClone(destination.tracks),selected=structuredClone(source.tracks),move={from:source.id,to:destination.id,ids:[ONE,HIDDEN,MISSING],fromRevision:source.revision,toRevision:destination.revision};
  assert.equal((await f.call('/api/lectures/manage/move','POST',move,f.viewer.token)).status,403);
  assert.equal((await f.call('/api/lectures/manage/move','POST',{...move,toRevision:move.toRevision-1},manager.token)).status,409);
  assert.equal((await f.call('/api/lectures/manage/move','POST',move,manager.token)).status,200);
  data=(await f.call('/api/lectures/manage','GET',null,manager.token)).body;source=data.albums.find(a=>a.id===source.id);destination=data.albums.find(a=>a.id===destination.id);
  assert.equal(source.tracks.length,0);assert.equal(destination.published,false,'A populated explicitly unpublished destination stays unpublished');
  assert.deepEqual(destination.tracks.filter(t=>existing.some(old=>old.id===t.id)),existing,'Existing destination tracks are untouched');
  assert.deepEqual(destination.tracks.filter(t=>move.ids.includes(t.id)),selected,'Moved IDs, explicit flags and missing status are preserved');
  assert.deepEqual((await f.call('/api/lectures/library')).body.albums,[],'Moving cannot expose unrelated hidden destination recordings');

  const reverse={from:destination.id,to:source.id,ids:[ONE],fromRevision:destination.revision,toRevision:source.revision};
  assert.equal((await f.call('/api/lectures/manage/move','POST',reverse,manager.token)).status,200);
  data=(await f.call('/api/lectures/manage','GET',null,manager.token)).body;source=data.albums.find(a=>a.id===source.id);destination=data.albums.find(a=>a.id===destination.id);
  assert.equal(source.published,true);assert.equal(destination.published,false);
  assert.deepEqual((await f.call('/api/lectures/library')).body.albums.flatMap(a=>a.tracks.map(t=>t.id)),[ONE],'Explicit true flag becomes effectively visible in an already published destination');
  const empty=(await f.call('/api/lectures/manage/albums','POST',{title:'Empty unpublished destination'},manager.token)).body.album;
  assert.equal((await f.call('/api/lectures/manage/move','POST',{from:source.id,to:empty.id,ids:[ONE],fromRevision:source.revision,toRevision:empty.revision},manager.token)).status,200);
  data=(await f.call('/api/lectures/manage','GET',null,manager.token)).body;const movedEmpty=data.albums.find(a=>a.id===empty.id);
  assert.equal(movedEmpty.published,false,'An empty draft album is not implicitly published either');assert.equal(movedEmpty.tracks[0].published,true);

  destination=data.albums.find(a=>a.id===destination.id);
  destination=(await f.call('/api/lectures/manage/albums/'+destination.id,'PUT',{revision:destination.revision,title:destination.title,published:true,tracks:destination.tracks.map(t=>({id:t.id,title:t.title,published:t.published}))},manager.token)).body.album;
  const beforeTracks=structuredClone(destination.tracks);
  assert.equal((await f.call('/api/lectures/manage/move','POST',{from:empty.id,to:destination.id,ids:[ONE],fromRevision:movedEmpty.revision,toRevision:destination.revision},manager.token)).status,200);
  data=await f.sync();destination=data.albums.find(a=>a.id===destination.id);
  assert.equal(destination.published,true);assert.deepEqual(destination.tracks.filter(t=>t.id!==ONE),beforeTracks,'Neither moving nor Drive refresh rewrites unrelated publication flags');
  const visible=(await f.call('/api/lectures/library')).body.albums.flatMap(a=>a.tracks.map(t=>t.id)).sort();assert.deepEqual(visible,[ONE,TWO].sort());
  assert.equal(destination.tracks.find(t=>t.id===HIDDEN).published,false);assert.equal(destination.tracks.find(t=>t.id===MISSING).missing,true);
  assert.equal(data.albums.flatMap(a=>a.tracks).filter(t=>t.id===ONE).length,1,'Drive refresh never duplicates a moved ID');
  await f.call('/api/access/'+manager.user.id+'/permissions','POST',{permissions:f.empty,revision:(await f.call('/api/session','GET',null,manager.token)).body.user.accessRevision},f.owner.token);
  assert.equal((await f.call('/api/lectures/manage/move','POST',move,manager.token)).status,403);
  console.log('PASS populated/empty unpublished destinations stay unpublished, selected and unrelated flags stay intact, reverse/published moves, mixed hidden/missing tracks, revision conflicts, revocation and Drive resync.');
 }finally{await f.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
