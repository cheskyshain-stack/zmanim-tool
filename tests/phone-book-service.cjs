// Synthetic directory and isolated account service only. No real contacts or sessions.
const assert=require('node:assert/strict');
const {createAccountFixture,empty}=require('./account-permissions-service.cjs');
async function verify(){
 const f=await createAccountFixture('http://127.0.0.1:8996');
 const {call,owner,viewer}=f;
 const rows=Array.from({length:85},(_,i)=>({lastName:'Family '+String(i).padStart(3,'0'),fatherName:'David',motherName:'Sarah',address:(293+i)+' Example Street',addressNumber:String(293+i),homePhone:'7325550100',fatherCell:'732-555-0101',fatherText:'yes',motherCell:'732-555-0102',motherText:'no',fatherEmail:'father@example.test',motherEmail:'mother@example.test',phase:'1'}));
 try{
  const info=(await call('/api/info')).body;assert.equal(info.phoneBook,true);
  const recipient=(await call('/api/phone-book/recipient')).body;assert.deepEqual(Object.keys(recipient),['algorithm','publicKey']);
  assert.equal((await call('/api/phone-book')).status,401);
  assert.equal((await call('/api/phone-book','GET',null,viewer.token)).status,403);
  assert.equal((await call('/api/phone-book','PUT',{rows,revision:0},viewer.token)).status,403);
  assert.equal((await call('/api/phone-book','GET',null,'a'.repeat(64))).status,401);
  const imported=await call('/api/phone-book','PUT',{rows,revision:0},owner.token);assert.equal(imported.status,200);assert.equal(imported.body.total,85);
  const reader=await f.invite('PhoneReader',{phoneBook:true}), manager=await f.invite('CalendarManager',{calendar:true});
  assert.equal((await call('/api/phone-book?limit=2000','GET',null,reader.token)).body.rows.length,85,'The continuous list loads its authorized snapshot in one request');
  for(const limit of ['0','-1','2001','1.5','1e3'])assert.equal((await call('/api/phone-book?limit='+limit,'GET',null,reader.token)).status,400,'Invalid page limit');
  assert.equal((await call('/api/phone-book?limit=2000','GET',null,viewer.token)).status,403,'A full snapshot still requires a directory grant');
  assert.equal((await call('/api/phone-book','GET',null,manager.token)).status,403,'Calendar management does not include directory');
  assert.equal((await call('/api/access','GET',null,reader.token)).status,403,'Directory does not include account management');
  assert.equal((await call('/api/announcements','POST',{id:'blocked-directory-test',text:'No posting'},reader.token)).status,403);
  for(const account of [owner,reader]){
   const first=await call('/api/phone-book','GET',null,account.token);assert.equal(first.status,200);assert.equal(first.body.rows.length,40);assert.equal(first.body.matches,85);assert.equal(first.body.next,40);
   const second=(await call('/api/phone-book?offset=40&revision=1','GET',null,account.token)).body;assert.equal(second.rows.length,40);assert.notEqual(second.rows[0].lastName,first.body.rows[0].lastName);
   const last=(await call('/api/phone-book?offset=80&revision=1','GET',null,account.token)).body;assert.equal(last.rows.length,5);assert.equal(last.next,null);
   for(const q of ['293','293 david','example 293','Family 000','5550101']) assert((await call('/api/phone-book?q='+encodeURIComponent(q),'GET',null,account.token)).body.matches>0,q);
   assert.equal((await call('/api/phone-book?q=nothing-matches','GET',null,account.token)).body.matches,0);
  }
  assert.equal((await call('/api/phone-book','PUT',{rows,revision:1},reader.token)).status,403,'Readers cannot replace data');
  assert.equal((await call('/api/phone-book?offset=-1','GET',null,owner.token)).status,400);
  assert.equal((await call('/api/phone-book','PUT',{rows:[{...rows[0],beyondM:'Never save'}],revision:1},owner.token)).status,400);
  assert.equal((await call('/api/phone-book','PUT',{rows,revision:0},owner.token)).status,409);
  assert.equal((await call('/api/phone-book','PUT',{rows:[rows[0]],revision:1},owner.token)).status,200);
  assert.equal((await call('/api/phone-book?offset=40&revision=1','GET',null,owner.token)).status,409,'Paging never combines two directory revisions');
  assert.equal((await call('/api/phone-book','GET',null,owner.token)).body.total,1);
  const oldClient={...empty};delete oldClient.phoneBook;
  assert.equal((await call('/api/access/'+reader.user.id+'/permissions','POST',{permissions:oldClient,revision:0},owner.token)).status,200);
  assert.equal((await call('/api/phone-book','GET',null,reader.token)).status,200,'An older client preserves the directory grant');
  await f.grant(reader,empty);assert.equal((await call('/api/phone-book','GET',null,reader.token)).status,403,'Revocation applies to an existing session immediately');
  const raw=await f.backend.dispatchFetch((await f.backend.ready).origin+'/api/phone-book',{headers:{Origin:'http://127.0.0.1:8996',Authorization:'Bearer '+owner.token}});assert.equal(raw.headers.get('Cache-Control'),'no-store');
  const beforeMigration=[{...rows[0],lastName:'Coles21',address:'21 Coles Way',phase:'old'},{...rows[0],lastName:'Coles22',address:'22 Coles Way',phase:'old',addressNumber:'999'},{...rows[0],lastName:'Gap',address:'44 Coles Way',phase:'keep gap'},{...rows[0],lastName:'Other',address:'22 Other Street',phase:'keep other'}];
  assert.equal((await call('/api/phone-book','PUT',{rows:beforeMigration,revision:2},owner.token)).status,200);
  await f.configure({CALENDAR_MESSAGE_IMPORT_ENABLED:'false',CALENDAR_REMINDERS_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false',PHONE_BOOK_PHASE_TEST:'first'});
  assert.equal((await call('/api/info')).body.phoneBookPhaseVersion,1,'The deployed service confirms completion without exposing contacts');
  const assigned=(await call('/api/phone-book?limit=2000','GET',null,owner.token)).body;
  assert.equal(assigned.total,4,'No addresses are created');assert.equal(assigned.revision,4);
  for(const before of beforeMigration){const actual=assigned.rows.find(row=>row.lastName===before.lastName);assert.deepEqual(actual,{...before,phase:before.lastName==='Coles21'?'1':before.lastName==='Coles22'?'2':before.phase},'Only phase values for eligible existing Coles Way addresses change');}
  assert.equal((await call('/api/phone-book','GET',null,reader.token)).status,403,'Migration does not grant access');
  assert.equal((await call('/api/session','GET',null,owner.token)).status,200,'Migration preserves the current login');
  assert.equal((await call('/api/phone-book','PUT',{rows:[{...beforeMigration[0],phase:'manual later edit'}],revision:4},owner.token)).status,200);
  await f.configure({CALENDAR_MESSAGE_IMPORT_ENABLED:'false',CALENDAR_REMINDERS_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false',PHONE_BOOK_PHASE_TEST:'second'});
  assert.equal((await call('/api/phone-book','GET',null,owner.token)).body.rows[0].phase,'manual later edit','Restart never reapplies the assignment');
  await call('/api/session','DELETE',null,owner.token);assert.equal((await call('/api/phone-book','GET',null,owner.token)).status,401);
  console.log('PASS private phone book: owner import, columns A:M, independent grant, name/address fragments, paging, conflicts, no-store, same-session revocation and sign-out.');
 }finally{await f.dispose();}
}
if(require.main===module)verify().catch(error=>{console.error(error);process.exitCode=1;});
