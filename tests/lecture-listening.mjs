import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createLectureListening, mergeListeningRanges } from '../js/lecture-listening.js';
import { initializeLectureStatistics, listeningSubmission, recordLectureListening, lectureStatisticsReport } from '../worker/calendar/lecture-statistics.js';
import { requestedRange } from '../worker/traffic-calendar.js';

const album = { id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',title:'Synthetic album',published:true,tracks:[{id:'synthetic-recording',title:'Synthetic lecture',published:true}] };
const packet = (ranges = [[0,50]],seq = 1) => ({id:crypto.randomUUID(),seq,album:album.id,track:album.tracks[0].id,duration:100,ranges});
function player() {
  const audio = Object.assign(new EventTarget(),{currentTime:0,duration:100,playbackRate:1,paused:true,ended:false,seeking:false,muted:false,volume:1}), packets = [];
  let clock = 0;
  const meter = createLectureListening(audio,p => packets.push(structuredClone(p)),{now:()=>clock});
  const emit = name => audio.dispatchEvent(new Event(name));
  const advance = (seconds,wall = seconds/audio.playbackRate) => { clock += wall*1000; audio.currentTime += seconds; emit('timeupdate'); };
  const start = () => { audio.paused = false; emit('playing'); };
  const pause = () => { audio.paused = true; emit('pause'); };
  const seek = to => { meter.beforeSeek(); audio.seeking = true; audio.currentTime = to; emit('seeking'); audio.seeking = false; emit('seeked'); };
  meter.select({id:album.tracks[0].id,albumId:album.id});
  return {audio,meter,packets,emit,advance,start,pause,seek};
}
test('no click, metadata load, failed play or silent seek creates a play',() => {
  const p = player(); p.emit('loadedmetadata'); p.emit('error'); p.seek(50); p.meter.flush(); assert.equal(p.packets.length,0);
});
test('pause and resume retain one play; cumulative intervals exclude skipped and repeated sections',() => {
  const p = player(); p.start(); p.advance(10); p.pause(); const id = p.packets.at(-1).id;
  p.start(); p.advance(10); p.seek(70); p.advance(10); p.seek(5); p.advance(10); p.pause();
  assert.deepEqual(p.packets.at(-1).ranges,[[0,20],[70,80]]); assert(p.packets.every(row=>row.id===id)); assert.equal(p.packets.at(-1).seq,p.packets.length);
});
test('playback speed measures recording percentage, buffering and mute do not add listening',() => {
  const p = player(); p.audio.playbackRate = 2; p.start(); p.advance(50,25); p.emit('waiting'); p.advance(0,60);
  p.audio.muted = true; p.emit('volumechange'); p.advance(20,10); p.audio.muted = false; p.emit('volumechange'); p.emit('playing'); p.advance(10,5); p.pause();
  assert.deepEqual(p.packets.at(-1).ranges,[[0,50],[70,80]]);
});
test('unexpected position jumps are discarded and new selections create new plays',() => {
  const p = player(); p.start(); p.advance(3); p.advance(70,0.01); p.pause(); assert.deepEqual(p.packets.at(-1).ranges,[[0,3]]);
  const id = p.packets.at(-1).id; p.meter.select({id:'synthetic-other-recording',albumId:album.id}); p.start(); p.advance(2); p.pause(); assert.notEqual(p.packets.at(-1).id,id);
});
test('overlapping intervals merge without counting gaps and invalid telemetry is rejected',() => {
  assert.deepEqual(mergeListeningRanges([[40,50],[0,20],[10,30],[50,60]]),[[0,30],[40,60]]);
  assert.deepEqual(listeningSubmission(packet()).ranges,[[0,50]]);
  for (const body of [{...packet(),duration:Infinity},{...packet(),name:'Never store this'},packet([[0,101]]),packet([[50,20]]),packet([],0),{...packet(),id:'bad'}]) assert.throws(()=>listeningSubmission(body));
});

function storage() {
  const db = new DatabaseSync(':memory:'), values = new Map();
  return {sql:{exec:(query,...args)=>{const stmt = db.prepare(query);return stmt.columns().length ? stmt.all(...args) : (stmt.run(...args),[]);}},get:async key=>values.get(key),put:async(key,value)=>values.set(key,value),transactionSync(fn){db.exec('BEGIN');try{const out = fn();db.exec('COMMIT');return out;}catch(error){db.exec('ROLLBACK');throw error;}},close:()=>db.close()};
}
test('stored reports hold exact snapshots, deduplicate retries, preserve history, and show percentage per play',async () => {
  const s = storage(); try {
    await initializeLectureStatistics(s,'2026-12-17T15:00:00.000Z');
    const first = packet(); recordLectureListening(s,first,album,'2026-12-18T15:00:00.000Z'); recordLectureListening(s,first,album,'2026-12-18T15:01:00.000Z');
    recordLectureListening(s,{...first,seq:2,ranges:[[0,100]]},album,'2026-12-18T16:00:00.000Z');
    const second = packet([[20,45]]); recordLectureListening(s,second,album,'2026-12-18T15:02:00.000Z');
    const params = new URLSearchParams({start:'2026-12-18',end:'2026-12-18',asOf:'2026-12-18T15:30:00.000Z'}), range = requestedRange(params,Date.parse('2026-12-18T17:00:00Z'));
    const report = await lectureStatisticsReport(s,range,[{...album,title:'Renamed album',tracks:album.tracks.map(t=>({...t,title:'Renamed lecture'}))}],params);
    assert.equal(report.totals.plays,2); assert.equal(report.totals.lectures,1); assert.equal(report.totals.averagePercent,37.5); assert.equal(report.totals.halfway,1); assert.equal(report.totals.almostAll,0); assert.equal(report.lectures[0].title,'Renamed lecture');
    params.set('track',first.track); const detail = await lectureStatisticsReport(s,range,[],params); assert.deepEqual(detail.plays.map(p=>p.percent),[25,50]);
    params.delete('track'); params.set('asOf','2026-12-18T17:00:00.000Z'); const later = await lectureStatisticsReport(s,requestedRange(params,Date.parse('2026-12-18T18:00:00Z')),[],params); assert.equal(later.totals.averagePercent,62.5); assert.equal(later.totals.almostAll,1);
    const prior = new URLSearchParams({start:'2026-12-16',end:'2026-12-16',asOf:'2026-12-18T17:00:00.000Z'}); const old = await lectureStatisticsReport(s,requestedRange(prior,Date.parse('2026-12-18T18:00:00Z')),[],prior); assert.equal(old.coverage,'not-tracked'); assert.equal(old.totals,null);
    assert.throws(()=>recordLectureListening(s,{...first,seq:3,track:'different-recording'},album),/another recording/);
    assert.equal([...s.sql.exec('SELECT COUNT(*) AS count FROM lecture_samples')][0].count,3);
  } finally {s.close();}
});
test('plays belong to their New York starting date, with progress capped at its end across DST',async () => {
  const s = storage();try {
    await initializeLectureStatistics(s,'2026-01-01T00:00:00.000Z'); const first = packet();
    recordLectureListening(s,first,album,'2026-11-02T04:58:00.000Z');recordLectureListening(s,{...first,seq:2,ranges:[[0,100]]},album,'2026-11-02T05:02:00.000Z');
    const params = new URLSearchParams({start:'2026-11-01',end:'2026-11-01',asOf:'2026-11-03T12:00:00Z'}), range = requestedRange(params,Date.parse('2026-11-04T12:00:00Z')); assert.equal(Date.parse(range.until)-Date.parse(range.since),25*3600000);
    const report = await lectureStatisticsReport(s,range,[album],params); assert.equal(report.totals.plays,1);assert.equal(report.totals.averagePercent,50);
    params.set('start','2026-11-02');params.set('end','2026-11-02');assert.equal((await lectureStatisticsReport(s,requestedRange(params,Date.parse('2026-11-04T12:00:00Z')),[album],params)).totals.plays,0);
  }finally{s.close();}
});
test('individual play pagination does not skip tied timestamps',async()=>{
  const s=storage();try{
    await initializeLectureStatistics(s,'2026-12-17T15:00:00.000Z');for(let i=0;i<30;i++)recordLectureListening(s,packet([[0,i+1]]),album,'2026-12-18T15:00:00.000Z');
    const params=new URLSearchParams({days:'7',asOf:'2026-12-18T16:00:00Z',track:album.tracks[0].id}),range=requestedRange(params,Date.parse('2026-12-18T17:00:00Z'));
    const first=await lectureStatisticsReport(s,range,[],params);assert.equal(first.plays.length,25);assert(first.next);params.set('before',first.next);const second=await lectureStatisticsReport(s,range,[],params);assert.equal(second.plays.length,5);assert.equal(second.next,null);assert.equal(new Set([...first.plays,...second.plays].map(p=>p.percent)).size,30);
  }finally{s.close();}
});
