import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildAutomaticCharts} from '../js/publish.js';
import {resolveSettings} from '../js/settings.js';
import {excelSerial} from '../js/zmanim/solar.js';
import {minyanimForDay,chartMinyanimForDay} from '../js/upcoming.js';
import {buildRoshHashanaPoster} from '../js/posters/roshhashana.js';
import {buildPesachPoster} from '../js/posters/pesach.js';
import {publicPosterSections,publicOccasionSheet,renderOnePagePoster} from '../js/ui/posters-view.js';
const read=async name=>JSON.parse(await readFile(new URL('../data/'+name,import.meta.url),'utf8'));
const [config,parshaChutz,parshaEY,parshaNames,specialDays]=await Promise.all(['published.json','parsha_chutz.json','parsha_ey.json','parsha_names.json','special_days.json'].map(read));
const settings=resolveSettings(config.settings),tables={parshaChutz,parshaEY,parshaNames,specialDays};
const state=buildAutomaticCharts(config,tables,new Date('2026-11-20T17:00:00Z'));
test('ordinary services retain their default while the TV can select Friday chart columns',()=>{
  const serial=excelSerial(new Date('2026-11-20T12:00:00Z'));
  assert.deepEqual(chartMinyanimForDay(serial,state,settings),minyanimForDay(serial,state,settings));
  const selected=chartMinyanimForDay(serial,state,settings,{onlyColumns:['F','G'],includeFridayMorning:false});
  assert(selected.length);assert(selected.every(event=>/מנחה|מעריב/.test(event.name)));
  assert(chartMinyanimForDay(serial,state,settings).some(event=>event.name==='שחרית'));
});
test('display projections reuse poster sections and exclude calculation internals',()=>{
  const sections=publicPosterSections('rh',buildRoshHashanaPoster(5787,settings));assert(sections.length);
  for(const section of sections)for(const row of section.rows)for(const time of row.times)
    assert(Object.keys(time).every(key=>['text','underlined','mark','name'].includes(key)));
  assert.deepEqual(publicPosterSections('unknown',{}),[]);
  const sheet=publicOccasionSheet(state,settings,5787,'ראש השנה יום כיפור');assert(sheet?.sections.length);
  assert.equal(sheet.year,5787);assert(Number.isFinite(sheet.span.from));
  assert.equal(typeof renderOnePagePoster,'function');
});
test('Pesach blocks carry source dates without altering their minyan records',()=>{
  const poster=buildPesachPoster(5787,settings);
  assert(poster.blocks.length);assert(poster.blocks.every(block=>Number.isFinite(block.serial)));
  assert(poster.minyanim.every(event=>Number.isFinite(event.serial)&&Number.isFinite(event.mins)));
});
