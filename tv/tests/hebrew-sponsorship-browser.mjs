import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {dateInfo} from '../src/schedules.js';
import {localStamp} from '../public/display-assets/time.js';
const {chromium}=createRequire(import.meta.url)('playwright');
const origin=process.env.DISPLAY_TEST_URL||'http://127.0.0.1:8795';
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname),'Development fixtures must stay local.');
const out=process.env.HEBREW_SPONSORSHIP_SCREENSHOTS||'/tmp/tv-hebrew-sponsorship';await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true});
const errors=[],saved=[];
async function api(path,method='GET',body){const r=await fetch(origin+'/api/display/admin/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json','X-Display-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});const value=await r.json();assert(r.ok,JSON.stringify(value));return value;}
const offset=(at,n)=>new Date(Date.parse(at)+n).toISOString();
try{
 for(const width of [393,1440]){
  const page=await browser.newPage({viewport:{width,height:1000}});page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.goto(origin+'/admin/display/');await page.locator('[data-new=dedication]').click();
  await page.locator('#hebrew-heading').filter({hasText:/[א-ת]/}).waitFor();
  assert.equal(await page.locator('#editor textarea').count(),1);
  assert.equal(await page.locator('#editor input[type=text],#editor input[type=date],#editor input[type=datetime-local],#editor select[name=timing]').count(),0);
  assert.equal(await page.locator('#dedication-calendar [aria-pressed=true]').count(),0);
  assert.equal(await page.locator('[name=dedicationText]').inputValue(),'');
  const text='לע״נ\nDEVELOPMENT DEDICATION '+width+' '+Date.now()+'\nלזכות כל לומדי בית המדרש\nSponsored by the community';
  await page.locator('[name=dedicationText]').fill(text);await page.locator('button[type=submit]').click();await page.locator('#error').getByText('Enter a sponsorship date.').waitFor();
  const today=(await api('hebrew-calendar')).today;
  await page.locator('#hebrew-today').click();await page.waitForFunction(date=>document.querySelector('[name=sponsorshipDate]').value===date,today);
  await page.locator('#hebrew-year').fill('5787');await page.locator('#hebrew-year').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#hebrew-month option[value="13"]'));
  assert.equal(await page.locator('#hebrew-month option[value="12"]').count(),0);
  await page.locator('#hebrew-month').selectOption('13');await page.locator('#hebrew-heading').getByText('אדר א׳ תשפ״ז').waitFor();
  const before=await page.locator('#hebrew-next').boundingBox();await page.locator('#hebrew-next').click();await page.locator('#hebrew-heading').getByText('אדר ב׳ תשפ״ז').waitFor();
  const after=await page.locator('#hebrew-next').boundingBox();assert(Math.abs(before.y-after.y)<1);assert.equal(await page.locator('#hebrew-next').evaluate(e=>e===document.activeElement),true);
  await page.locator('#hebrew-next').click();await page.locator('#hebrew-heading').getByText('ניסן תשפ״ז').waitFor();
  const date='2026-11-29',info=dateInfo(date);
  await page.locator('#hebrew-month').selectOption(String(info.hebrew.month));await page.locator('[data-date="'+date+'"]').click();
  await page.waitForFunction(start=>document.querySelector('[name=startLocal]').value===start,localStamp(info.previousSunset));
  assert.equal(await page.locator('[name=endLocal]').inputValue(),localStamp(info.sunset));
  assert((await page.locator('#dedication-selection').innerText()).includes(info.label));
  const measure=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,hebrew:[...document.querySelectorAll('.hebrew-month-grid .calendar-day strong')].every(e=>/[א-ת]/.test(e.textContent)&&!/[0-9]/.test(e.textContent)),sizes:[...document.querySelectorAll('.hebrew-month-grid .calendar-day')].map(e=>e.getBoundingClientRect().height)}));
  assert(!measure.overflow);assert(measure.hebrew);assert(measure.sizes.every(h=>h>=44));
  await page.locator('.dedication-date-picker').screenshot({path:out+'/calendar-'+width+'.png'});
  await page.locator('[name=dedicationText]').locator('..').screenshot({path:out+'/text-'+width+'.png'});
  await page.locator('#preview').click();await page.locator('#preview-host .dedication-text').filter({hasText:'DEVELOPMENT DEDICATION'}).waitFor();
  assert.equal(await page.locator('#preview-host .dedication-text').textContent(),text);
  assert.equal(await page.locator('#at').inputValue(),localStamp(info.previousSunset));
  assert.equal(await page.locator('#preview-host .dedication-type,#preview-host .dedication-name,#preview-host .sponsor').count(),0);
  assert.equal(await page.locator('#preview-host .card-page').textContent(),info.label);
  await page.locator('#back').click();assert.equal(await page.locator('[name=dedicationText]').inputValue(),text);
  await page.locator('#draft').click();await page.locator('[data-new=dedication]').waitFor();
  let row=(await api('items')).find(i=>i.data.dedicationText===text);assert(row);saved.push(row.id);
  assert.equal(row.data.contentMode,'plain');assert.equal(row.data.timing,'evening');assert.equal(row.startsAt,info.previousSunset);assert.equal(row.endsAt,info.sunset);
  async function reopen(phase){if(await page.locator('#saved-items').count())await page.locator('#saved-items').click();await page.locator('[data-filter='+phase+']').click();await page.locator('[data-edit="'+row.id+'"]').click();await page.locator('#hebrew-heading').filter({hasText:/[א-ת]/}).waitFor();}
  await reopen('draft');assert.equal(await page.locator('[name=dedicationText]').inputValue(),text);assert.equal(await page.locator('[data-date="'+date+'"]').getAttribute('aria-pressed'),'true');
  await page.locator('button[type=submit]').click();await page.locator('#confirm #yes').click();await page.locator('[data-new=dedication]').waitFor();
  row=(await api('items')).find(i=>i.id===row.id);assert.equal(row.status,'published');
  for(const [at,count] of [[offset(row.startsAt,-1),0],[row.startsAt,1],[offset(row.endsAt,-1),1],[row.endsAt,0]])assert.equal((await api('preview','POST',{at})).items.filter(i=>i.id===row.id).length,count);
  // Editing an older record consolidates visible fields while keeping an anonymous name private.
  const legacy=await api('items','POST',{kind:'dedication',status:'draft',internalName:'PRIVATE BOOKKEEPING',data:{sponsorshipDate:date,timing:'civil',dedicationType:'לזכות',dedicationName:'הקהילה',dedicationText:'Legacy wording',message:'Thank you',sponsor:'PRIVATE FAMILY',anonymous:true}});
  saved.push(legacy.id);row=legacy;await reopen('draft');
  const combined=await page.locator('[name=dedicationText]').inputValue();assert(combined.includes('לזכות\nהקהילה\nLegacy wording\nThank you\nSponsored anonymously'));assert(!combined.includes('PRIVATE'));
  await page.locator('button[type=submit]').click();await page.locator('#confirm #yes').click();await page.locator('[data-new=dedication]').waitFor();
  row=(await api('items')).find(i=>i.id===row.id);assert.equal(row.startsAt,info.previousSunset);assert.equal(row.data.sponsor,'PRIVATE FAMILY');assert.equal(row.internalName,'PRIVATE BOOKKEEPING');
  const projected=(await api('preview','POST',{at:row.startsAt})).items.find(i=>i.id===row.id);assert(!JSON.stringify(projected).includes('PRIVATE'));assert.equal((projected.data.dedicationText.match(/Sponsored anonymously/g)||[]).length,1);
  for(const id of saved.slice(-2)){const fixture=(await api('items')).find(i=>i.id===id);await api('items/'+id+'/archive','POST',{version:fixture.version});}
  await page.close();
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({widths:[393,1440],errors,screenshots:out,localFixtures:saved.length}));
}finally{for(const id of saved){const row=(await api('items')).find(i=>i.id===id);if(row&&row.status!=='archived')await api('items/'+id+'/archive','POST',{version:row.version});}await browser.close();}
