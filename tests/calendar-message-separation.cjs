const assert=require('node:assert/strict');
const {createMessagesFixture}=require('./shul-messages-service.cjs');
(async()=>{
 const fixture=await createMessagesFixture('https://manual-calendar.example.test');
 const {call,owner,viewer}=fixture;
 try {
  const manual={id:'simcha-manual-preserve',title:'Manually entered event',type:'custom',customCategory:'Community',date:'2026-12-19',endDate:'2026-12-19',description:'Owner-entered information',revision:0};
  assert.equal((await call('/api/events/'+manual.id,'PUT',manual,owner.token)).status,201);
  for(const [id,date] of [['automatic-message-one','2026-12-19'],['automatic-message-two','2026-12-26']])assert.equal((await call('/api/announcements','POST',{id,text:'Kiddush for Example on '+date+' at 10am'},owner.token)).status,201);
  const range='/api/events?from=2026-12-01&to=2026-12-31';
  const original=(await call(range,'GET',null,owner.token)).body.events;
  assert.equal(original.length,3);const savedManual=original.find(event=>event.id===manual.id);
  const automatic=original.find(event=>event.createdBy==='simcha-message-import');
  assert.equal((await call('/api/events/'+automatic.id,'PUT',{...automatic,title:'Edited automatic entry'},owner.token)).status,200);
  await call('/api/announcements/read','POST',{ids:['automatic-message-one']},viewer.token);
  const before=(await call('/api/announcements','GET',null,viewer.token)).body;
  await fixture.configure({CALENDAR_EVENTS_ENABLED:'true',CALENDAR_MESSAGE_IMPORT_ENABLED:'false',CALENDAR_REMINDERS_ENABLED:'false',GOOGLE_CALENDAR_ENABLED:'false'});
  const info=(await call('/api/info')).body;
  assert.equal(info.calendarEnabled,true);assert.equal(info.simchaImport,false);assert.equal(info.messageEventCleanupComplete,true);
  assert.deepEqual((await call(range,'GET',null,owner.token)).body.events,[savedManual]);
  assert.deepEqual((await call('/api/announcements','GET',null,viewer.token)).body.messages,before.messages,'Messages, edits and read markers survive');
  assert.equal((await call('/api/session','GET',null,viewer.token)).body.user.id,viewer.user.id);
  assert.equal((await call('/api/session','GET',null,owner.token)).body.simchaImport,false);
  assert.equal((await call('/api/simcha-import/scan','POST',{},owner.token)).status,503);
  assert.equal((await call('/api/announcements','POST',{id:'automatic-message-three',text:'Kiddush for Different on 2026-12-20 at 10am'},owner.token)).status,201);
  assert.equal((await call('/api/announcements/automatic-message-one','PUT',{text:'Kiddush for Changed on 2026-12-21 at 10am',revision:1,operationId:'manual-only-edit-operation'},owner.token)).status,200);
  assert.deepEqual((await call(range,'GET',null,owner.token)).body.events,[savedManual],'Posts and edits never create or change calendar entries');
  console.log('PASS manual calendar: automatic entries removed, manual originals preserved, account sessions and message read state intact, future message imports disabled.');
 } finally {await fixture.backend.dispose();}
})().catch(error=>{console.error(error);process.exitCode=1;});
