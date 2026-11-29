import test from 'node:test';
import assert from 'node:assert/strict';
import {hebrewDateExtended,dateFromHebrew} from '../../js/hebrew-calendar.js';
import {excelSerial} from '../../js/zmanim/solar.js';
import {hebrewPreviewMonth,dateInfo} from '../src/schedules.js';
import {validate,publicItems} from '../src/model.js';
import {cardHTML} from '../public/display-assets/renderer.js';
import {dedicationEditorText} from '../public/display-assets/dedication-content.js';
import {createOfflineSeed} from '../src/offline-seed.js';
import {offlineSnapshot} from '../public/display-assets/offline-engine.js';
const offset=(at,n)=>new Date(Date.parse(at)+n).toISOString();
const raw=(data={})=>({kind:'dedication',status:'published',data:{contentMode:'plain',sponsorshipDate:'2026-11-29',dedicationText:'לע״נ\nDEVELOPMENT SAMPLE\nSponsored by the community',...data}});

test('51 Hebrew years have complete contiguous Hebrew months, including both Adars and variable month lengths',()=>{
 for(let year=5787;year<=5837;year++){
  const first=hebrewPreviewMonth({year,month:7}),leap=hebrewDateExtended(dateFromHebrew(1,7,year)).leap;
  assert.equal(first.months.length,leap?13:12);
  assert.equal(first.months.some(m=>m.month===12),!leap);assert.equal(first.months.some(m=>m.month===13),leap);assert.equal(first.months.some(m=>m.month===14),leap);
  let previousSerial;
  for(const [index,month] of first.months.entries()){
   const value=hebrewPreviewMonth({year,month:month.month});assert([29,30].includes(value.days.length));
   assert.equal(new Date(value.days[0].date+'T12:00Z').getUTCDay(),value.offset);
   for(const day of value.days){const serial=excelSerial(new Date(day.date+'T12:00Z')),h=hebrewDateExtended(serial);assert.equal(h.year,year);assert.equal(h.month,month.month);assert.equal(h.dayOfMonth,day.day);if(previousSerial)assert.equal(serial,previousSerial+1);previousSerial=serial;assert(!/\d/.test(day.dayLabel));}
   assert.deepEqual(value.previous,index?{year,month:first.months[index-1].month}:{year:year-1,month:6});
   assert.deepEqual(value.next,index<first.months.length-1?{year,month:first.months[index+1].month}:{year:year+1,month:7});
  }
  assert.equal(previousSerial+1,dateFromHebrew(1,7,year+1));
 }
});

test('Today follows the Hebrew date at shkia, including the year boundary; invalid months are rejected',()=>{
 const end=dateInfo('2026-09-11').sunset;
 const before=hebrewPreviewMonth({},offset(end,-1)),after=hebrewPreviewMonth({},end);
 assert.equal(before.today,'2026-09-11');assert.equal(before.year,5786);assert.equal(before.month,6);
 assert.equal(after.today,'2026-09-12');assert.equal(after.year,5787);assert.equal(after.month,7);
 assert.throws(()=>hebrewPreviewMonth({year:5787,month:12}),/valid Hebrew month/);
 assert.throws(()=>hebrewPreviewMonth({year:5788,month:13}),/valid Hebrew month/);
 for(const year of [0,5699,5901,'invalid'])assert.throws(()=>hebrewPreviewMonth({year,month:7}),/Hebrew year/);
 assert(hebrewPreviewMonth({year:5787,month:7}).days[0].holidays.includes('ראש השנה'));
});

test('plain sponsorships derive both boundaries from source shkia and ignore stale manual times or timing modes',()=>{
 for(const date of ['2026-11-29','2026-11-01','2027-03-14']){
  const input={...raw({sponsorshipDate:date,timing:'custom'}),startLocal:'invalid old time',endLocal:'invalid old time'},original=structuredClone(input),item=validate(input),info=dateInfo(date);
  assert.equal(item.startsAt,info.previousSunset);assert.equal(item.endsAt,info.sunset);assert.equal(item.data.timing,'evening');assert.equal(item.data.hebrewLabel,info.label);assert.deepEqual(input,original);
 }
 assert.throws(()=>validate(raw({sponsorshipDate:''})),/sponsorship date/);
 assert.throws(()=>validate(raw({dedicationText:' \n '})),/dedication text/);
 assert.doesNotThrow(()=>validate({...raw({sponsorshipDate:'',dedicationText:''}),status:'draft'}));
 assert.throws(()=>validate(raw({dedicationText:'x'.repeat(2001)})),/2000/);
});

test('one text box preserves visible legacy wording and anonymity while empty drafts stay empty',()=>{
 assert.equal(dedicationEditorText({}),'');
 const legacy={dedicationType:'לזכות',dedicationName:'הקהילה',dedicationText:'First\nSecond',message:'Thank you',sponsor:'PRIVATE FAMILY',anonymous:true};
 const combined=dedicationEditorText(legacy);assert.equal(combined,'לזכות\nהקהילה\nFirst\nSecond\nThank you\nSponsored anonymously');assert(!combined.includes('PRIVATE'));
 assert.equal(dedicationEditorText({contentMode:'plain',dedicationText:combined,sponsor:'PRIVATE',anonymous:true}),combined);
 const item=validate(raw({dedicationText:combined,sponsor:'PRIVATE FAMILY',anonymous:true}));
 assert.equal(item.data.sponsor,'PRIVATE FAMILY');
 const publicRow=publicItems([{...item,internalName:'PRIVATE'}],item.startsAt)[0];
 assert(!JSON.stringify(publicRow).includes('PRIVATE'));assert.equal(publicRow.data.anonymous,undefined);
 const html=cardHTML(publicRow);assert(html.includes(combined));assert.equal((html.match(/Sponsored anonymously/g)||[]).length,1);
 assert.equal((html.match(/class="dedication-text"/g)||[]).length,1);assert(!html.includes('class="sponsor"'));
 const escaped=cardHTML(validate(raw({dedicationText:'<img src=x>\nשלום & hello'})));assert(escaped.includes('&lt;img src=x&gt;'));assert(!escaped.includes('<img'));
});

test('plain dedication text and exact shkia windows survive offline; existing civil-day records keep their schedule',()=>{
 const item={id:'development-hebrew-sponsorship',...validate(raw({sponsor:'PRIVATE FAMILY',anonymous:true}))};
 const seed=createOfflineSeed([item],{mode:'dark',darkStart:'19:00',lightStart:'07:00'},offset(item.startsAt,-86400000));
 assert.equal(seed.items[0].data.contentMode,'plain');assert(!JSON.stringify(seed).includes('PRIVATE'));
 for(const [at,count] of [[offset(item.startsAt,-1),0],[item.startsAt,1],[offset(item.endsAt,-1),1],[item.endsAt,0]])assert.equal(offlineSnapshot(seed,Date.parse(at)).items.length,count);
 const old=validate({kind:'dedication',status:'published',data:{sponsorshipDate:'2026-11-29',timing:'civil',dedicationName:'Existing legacy record'}});
 assert.equal(old.startsAt,dateInfo('2026-11-29').civilStart);assert.equal(old.endsAt,dateInfo('2026-11-29').civilEnd);
});
