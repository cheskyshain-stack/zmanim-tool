const {accountEmailDnsResponse}=require('./account-email-dns-fixture.cjs');
// Isolated catalogs, synthetic accounts and audio only. No production requests or writes.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{randomBytes,createHash}=require('node:crypto');
const runtime=path.resolve(__dirname,'../worker/calendar');
const {build}=require(require.resolve('esbuild',{paths:[runtime]}));
const {Miniflare,Response:WorkerResponse,convertV4MiniflareOptions}=require(require.resolve('miniflare',{paths:[runtime]}));
const ROOT='synthetic-root-folder',CHILD='synthetic-child-folder',ONE='synthetic-recording-one',TWO='synthetic-recording-two';
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
function folderHTML(title,entries){return '<!doctype html><html><head><title>'+esc(title)+'</title></head><body>'+entries.map(e=>'<div class="flip-entry" id="entry-'+e.id+'"><div class="flip-entry-info"><a href="https://drive.google.com/'+(e.folder?'drive/folders/':'file/d/')+e.id+(e.folder?'':'/view')+'"><div class="flip-entry-title">'+esc(e.title)+'</div></a></div></div>').join('')+'</body></html>';}
function audioFile(){const rate=8000,length=rate*100,buffer=Buffer.alloc(44+length*2);buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*2,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(length*2,40);for(let i=0;i<length;i++)buffer.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*220/rate)*900),44+i*2);return buffer;}
async function createLectureFixture(origin='https://lectures.example.test',options={}){
 const setupToken=randomBytes(32).toString('hex'),password='Synthetic lecture password 2026';
 const folders=new Map([[ROOT,{title:'Root recordings',entries:[{id:ONE,title:'1 First lecture.wav'},{id:CHILD,title:'A second album',folder:true}]}],[CHILD,{title:'A second album',entries:[{id:TWO,title:'2 Second lecture.wav'}]}]]),audio=audioFile(),requests=[];
 const bundle=await build({entryPoints:[path.join(runtime,'worker.js')],bundle:true,format:'esm',platform:'browser',write:false,external:['cloudflare:workers']});
 const backend=new Miniflare(convertV4MiniflareOptions({name:'lecture-service-test',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-10-01',bindings:{ALLOWED_ORIGIN:origin,BOOTSTRAP_SHA256:createHash('sha256').update(setupToken).digest('hex'),CALENDAR_REMINDERS_ENABLED:'false',CALENDAR_MESSAGE_IMPORT_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false',LECTURE_DRIVE_ROOT:'https://drive.google.com/drive/folders/'+ROOT},durableObjects:{CALENDAR:{className:'CommunityCalendar',useSQLite:true},LECTURES:{className:'LectureLibrary',useSQLite:true}},outboundService:async request=>{
  const dns=accountEmailDnsResponse(request);if(dns)return dns;
  const url=new URL(request.url);requests.push({url:request.url,range:request.headers.get('Range')});
  if(url.hostname==='drive.google.com'&&url.pathname==='/embeddedfolderview'){
   const folder=folders.get(url.searchParams.get('id'));return new WorkerResponse(folder?folderHTML(folder.title,folder.entries):'Not found',{status:folder?200:404,headers:{'Content-Type':'text/html'}});
  }
  assert.equal(url.hostname,'drive.usercontent.google.com');assert.equal(url.pathname,'/download');
  if(options.audioProvider)return options.audioProvider(request);
  const range=request.headers.get('Range'),headers={'Content-Type':'audio/wav','Accept-Ranges':'bytes'};
  if(!range)return new WorkerResponse(audio,{headers:{...headers,'Content-Length':String(audio.length)}});
  const match=/^bytes=(\d*)-(\d*)$/.exec(range);if(!match)return new WorkerResponse(null,{status:416,headers:{'Content-Range':'bytes */'+audio.length}});
  const start=match[1]?Number(match[1]):Math.max(0,audio.length-Number(match[2])),end=match[1]&&match[2]?Math.min(Number(match[2]),audio.length-1):audio.length-1;
  if(start>=audio.length||end<start)return new WorkerResponse(null,{status:416,headers:{'Content-Range':'bytes */'+audio.length}});
  return new WorkerResponse(audio.subarray(start,end+1),{status:206,headers:{...headers,'Content-Range':`bytes ${start}-${end}/${audio.length}`,'Content-Length':String(end-start+1)}});
 }}));await backend.ready;
 const endpoint=(await backend.ready).origin;
 const response=async(route,method='GET',body,token,extra={})=>backend.dispatchFetch(endpoint+route,{method,headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})});
 const call=async(...args)=>{const res=await response(...args);return {status:res.status,body:await res.json()};};
 const owner=(await call('/api/setup','POST',{setupToken,name:'Lecture owner',email:'owner@example.test',password})).body;
 const viewer=(await call('/api/register','POST',{name:'Lecture listener',email:'viewer@example.test',password})).body;
 const empty={calendar:false,messages:false,scheduleMessages:false,seating:false,yahrzeits:false,tvView:false,tv:false,lectures:false};
 const invite=async(name,permissions)=>{const invited=await call('/api/access','POST',{name,email:name.toLowerCase()+'@example.test',permissions:{...empty,...permissions}},owner.token);assert.equal(invited.status,201);const claimed=await call('/api/invitations/claim','POST',{token:invited.body.token,password});assert.equal(claimed.status,200);return claimed.body;};
 async function settled(){for(let i=0;i<100;i++){const current=await call('/api/lectures/manage','GET',null,owner.token);assert.equal(current.status,200);if(!current.body.config.scanning){assert.equal(current.body.config.error,'');return current.body;}await new Promise(resolve=>setTimeout(resolve,100));}throw Error('Drive scan did not finish');}
 async function sync(){const start=await call('/api/lectures/manage/scan','POST',{},owner.token);assert.equal(start.status,200,JSON.stringify(start.body));return settled();}
 return {backend,call,response,owner,viewer,invite,empty,folders,audio,requests,endpoint,settled,sync,dispose:()=>backend.dispose()};
}
module.exports={createLectureFixture,ROOT,CHILD,ONE,TWO};
async function verify(){
 const f=await createLectureFixture();try{
  const manager=await f.invite('Lecturer',{lectures:true}),other=await f.invite('CalendarOnly',{calendar:true});
  let data=await f.settled();assert.equal(data.albums.length,2);assert.deepEqual((await f.call('/api/lectures/library')).body,{lectures:[],albums:[]},'Initial Drive import is entirely private');
  assert.equal((await f.call('/api/lectures/manage')).status,401);assert.equal((await f.call('/api/lectures/manage','GET',null,f.viewer.token)).status,403);assert.equal((await f.call('/api/lectures/manage','GET',null,other.token)).status,403);
  assert.equal((await f.call('/api/lectures/manage','GET',null,manager.token)).status,200);assert.equal((await f.call('/api/tools/lectures','GET',null,manager.token)).status,200);
  assert.equal((await f.call('/api/announcements','POST',{id:'synthetic-lecture-denied',text:'Must be denied'},manager.token)).status,403);
  assert.equal((await f.call('/api/access','GET',null,manager.token)).status,403);
  let album=data.albums.find(a=>a.folderId===ROOT),child=data.albums.find(a=>a.folderId===CHILD);
  assert.equal((await f.response('/api/lectures/media/'+album.id+'/'+ONE)).status,404);
  const ticket=(await f.call('/api/lectures/preview-ticket','POST',{album:album.id,track:ONE},manager.token)).body;
  let response=await f.response(ticket.path,'GET',null,null,{Range:'bytes=10-29'});assert.equal(response.status,206);assert.equal(response.headers.get('Content-Range'),`bytes 10-29/${f.audio.length}`);assert.equal((await response.arrayBuffer()).byteLength,20);
  assert.equal((await f.call('/api/lectures/preview-ticket','POST',{album:album.id,track:ONE},f.viewer.token)).status,403);
  response=await f.response(ticket.path.replace(ONE,TWO));assert.equal(response.status,401);
  const coverBytes=fs.readFileSync(path.resolve(__dirname,'../assets/logo-building-icon.png'));
  const save=await f.call('/api/lectures/manage/albums/'+album.id,'PUT',{title:'Edited website name',published:false,revision:album.revision,coverData:'data:image/png;base64,'+coverBytes.toString('base64'),tracks:album.tracks.map(t=>({id:t.id,title:'Edited recording name',published:false}))},manager.token);assert.equal(save.status,200);album=save.body.album;
  const coverPath='/api/lectures/covers/'+album.id+'/'+album.coverVersion;
  assert.match(album.coverVersion,/^[a-f0-9]{64}$/);assert.equal((await f.response(coverPath)).status,404,'Unpublished covers stay private');
  assert.equal((await f.response('/api/lectures/manage/albums/'+album.id+'/cover')).status,401);
  assert.equal((await f.response('/api/lectures/manage/albums/'+album.id+'/cover','GET',null,f.viewer.token)).status,403);
  response=await f.response('/api/lectures/manage/albums/'+album.id+'/cover','GET',null,manager.token);assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.deepEqual(Buffer.from(await response.arrayBuffer()),coverBytes);
  const stale=await f.call('/api/lectures/manage/albums/'+album.id,'POST',{revision:0},manager.token);assert.equal(stale.status,404);
  let published=await f.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision},manager.token);assert.equal(published.status,200);album=published.body.album;
  assert.equal((await f.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:album.revision-1},manager.token)).status,409);
  let library=(await f.call('/api/lectures/library')).body;assert.equal(library.albums.length,1);assert.equal(library.albums[0].title,'Edited website name');assert.equal(library.albums[0].tracks[0].title,'Edited recording name');assert(!JSON.stringify(library).includes('sourceTitle'));assert(!JSON.stringify(library).includes(child.title));
  assert.equal(library.albums[0].cover,coverPath);response=await f.response(coverPath);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');assert.equal(response.headers.get('Cache-Control'),'private, max-age=604800, immutable');assert.deepEqual(Buffer.from(await response.arrayBuffer()),coverBytes);
  response=await f.response(coverPath,'HEAD');assert.equal(response.status,200);assert.equal(Number(response.headers.get('Content-Length')),coverBytes.length);
  const unpublished=await f.call('/api/lectures/manage/albums/'+album.id+'/unpublish','POST',{revision:album.revision},manager.token);assert.equal(unpublished.status,200);assert.equal((await f.response(coverPath)).status,404,'Unpublishing immediately denies new image requests');album=(await f.call('/api/lectures/manage/albums/'+album.id+'/publish','POST',{revision:unpublished.body.album.revision},manager.token)).body.album;
  response=await f.response(library.albums[0].tracks[0].media,'GET',null,null,{Range:'bytes=0-15'});assert.equal(response.status,206);assert.equal(response.headers.get('Access-Control-Allow-Origin'),'https://lectures.example.test');assert.match(response.headers.get('Access-Control-Expose-Headers'),/Content-Range/);assert.equal((await response.arrayBuffer()).byteLength,16);
  response=await f.response(library.albums[0].tracks[0].media,'HEAD');assert.equal(response.status,200);assert.equal(Number(response.headers.get('Content-Length')),f.audio.length);
  response=await f.response(library.albums[0].tracks[0].media,'GET',null,null,{Range:'bytes=999999999-'});assert.equal(response.status,416);
  const THREE='synthetic-recording-three',FOUR='synthetic-recording-four';
  f.folders.get(ROOT).entries.push({id:THREE,title:'3 New recording.wav'});f.folders.get(CHILD).entries.push({id:FOUR,title:'4 New private recording.wav'});
  data=await f.sync();album=data.albums.find(a=>a.id===album.id);assert.equal(album.coverVersion,save.body.album.coverVersion,'Drive refresh preserves the chosen cover');assert.equal(album.title,'Edited website name');assert.equal(album.tracks.find(t=>t.id===ONE).title,'Edited recording name');assert.equal(album.tracks.find(t=>t.id===THREE).published,true,'New tracks in published folders automatically publish');assert.equal(data.albums.find(a=>a.id===child.id).tracks.find(t=>t.id===FOUR).published,false,'New tracks in unpublished folders remain drafts');
  const body={revision:album.revision,title:album.title,published:true,tracks:album.tracks.map(t=>({id:t.id,title:t.title,published:t.id!==ONE}))};album=(await f.call('/api/lectures/manage/albums/'+album.id,'PUT',body,manager.token)).body.album;
  await f.sync();data=(await f.call('/api/lectures/manage','GET',null,manager.token)).body;album=data.albums.find(a=>a.id===album.id);assert.equal(album.tracks.find(t=>t.id===ONE).published,false,'An individually unpublished recording stays unpublished after sync');
  const order=data.albums.map(a=>a.id).reverse();assert.equal((await f.call('/api/lectures/manage/order','PUT',{order,revision:data.config.revision},manager.token)).status,200);assert.deepEqual((await f.call('/api/lectures/manage','GET',null,manager.token)).body.config.order,order);
  const created=await f.call('/api/lectures/manage/albums','POST',{title:'A new organized album'},manager.token);assert.equal(created.status,201);
  let moved=await f.call('/api/lectures/manage/move','POST',{from:album.id,to:created.body.album.id,ids:[THREE],fromRevision:album.revision,toRevision:1},manager.token);assert.equal(moved.status,200);
  await f.sync();data=(await f.call('/api/lectures/manage','GET',null,manager.token)).body;assert(!data.albums.find(a=>a.id===album.id).tracks.some(t=>t.id===THREE),'Drive sync does not duplicate moved recordings');assert(data.albums.find(a=>a.id===created.body.album.id).tracks.some(t=>t.id===THREE&&t.published));assert.equal(data.albums.find(a=>a.id===created.body.album.id).published,false,'Moving does not publish a new destination album');assert(!(await f.call('/api/lectures/library')).body.albums.some(a=>a.id===created.body.album.id));
  const rev=(await f.call('/api/session','GET',null,manager.token)).body.user.accessRevision;
  album=data.albums.find(a=>a.id===album.id);
  const oldClient={revision:album.revision,title:album.title,published:album.published,tracks:album.tracks.map(t=>({id:t.id,title:t.title,published:t.published}))};
  const badCover=await f.call('/api/lectures/manage/albums/'+album.id,'PUT',{...oldClient,title:'Must not overwrite',coverData:'data:image/svg+xml;base64,PHN2Zy8+'},manager.token);assert.equal(badCover.status,400);assert.equal((await f.call('/api/lectures/manage','GET',null,manager.token)).body.albums.find(a=>a.id===album.id).title,album.title);
  const removal=await f.call('/api/lectures/manage/albums/'+album.id,'PUT',{...oldClient,coverData:null},manager.token);assert.equal(removal.status,200);assert.equal(removal.body.album.coverVersion,undefined);assert.equal((await f.response('/api/lectures/manage/albums/'+album.id+'/cover','GET',null,manager.token)).status,404);
  assert.equal((await f.call('/api/access/'+manager.user.id+'/permissions','POST',{permissions:f.empty,revision:rev},f.owner.token)).status,200);
  assert.equal((await f.call('/api/lectures/manage','GET',null,manager.token)).status,403,'Revocation applies immediately with the same token');assert.equal((await f.response(ticket.path)).status,403,'Draft preview tickets recheck current grants');
  assert(f.requests.every(r=>/^https:\/\/(drive\.google\.com|drive\.usercontent\.google\.com)\//.test(r.url)));
  console.log('PASS lecture import, private drafts, delegated grants and revocation, scoped previews, range/HEAD/416, published-only catalog, edits and order, automatic new-track publication, individual unpublishing, moved tracks and resync preservation.');
 }finally{await f.dispose();}
}
if(require.main===module)verify().catch(error=>{console.error(error);process.exitCode=1;});
