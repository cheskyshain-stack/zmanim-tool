import test from 'node:test';
import assert from 'node:assert/strict';
import {lecturePlaybackWindow,validatedLectureTrim,parseLectureTrimTime,formatLectureTrimTime} from '../js/lecture-trim.js';
import {createLectureListening} from '../js/lecture-listening.js';
test('trim time entry handles seconds, minutes, hours and fractional seconds',()=>{
 for(const [text,seconds] of [['15',15],['1:25',85],['1:02:03.5',3723.5],['0:00',0]])assert.equal(parseLectureTrimTime(text),seconds);
 for(const text of ['-1','1:60','1:2:60','bad','1:2:3:4',''])assert(Number.isNaN(parseLectureTrimTime(text)));
 assert.equal(formatLectureTrimTime(85.3),'1:25.3');assert.equal(formatLectureTrimTime(3723.5),'1:02:03.5');
 assert.equal(formatLectureTrimTime(100.06),'1:40','A point at the source end never rounds beyond the recording');
});
test('validated cuts stay within the source and reset preserves the full recording',()=>{
 assert.deepEqual(validatedLectureTrim({revision:0,start:10,end:90,duration:100}),{start:10,end:90,sourceDuration:100});
 assert.equal(validatedLectureTrim({revision:1,start:0,end:null,duration:100}),null);
 for(const change of [{start:-1},{start:90,end:20},{end:101},{start:99.9,end:100},{duration:Infinity},{revision:-1},{other:true}])assert.throws(()=>validatedLectureTrim({revision:0,start:10,end:90,duration:100,...change}));
 assert.deepEqual(lecturePlaybackWindow({start:10,end:90},100),{start:10,end:90,duration:80,valid:true});assert.equal(lecturePlaybackWindow({start:10,end:null},100).duration,90);assert.equal(lecturePlaybackWindow({start:10,end:90},80).duration,70);assert.equal(lecturePlaybackWindow({start:100,end:null},90).valid,false);
});
test('authoring previews cannot create listening activity and normal playback resumes with a fresh play',()=>{
 const audio=Object.assign(new EventTarget(),{currentTime:0,duration:20,paused:false,ended:false,seeking:false,muted:false,volume:1,playbackRate:1});let now=0;const packets=[];
 const meter=createLectureListening(audio,p=>packets.push(p),{now:()=>now});const selected={id:'synthetic-recording',albumId:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'};
 meter.setEnabled(false);meter.select(selected);audio.dispatchEvent(new Event('playing'));now=10000;audio.currentTime=10;audio.dispatchEvent(new Event('timeupdate'));meter.flush();assert.equal(packets.length,0);
 meter.setEnabled(true);audio.currentTime=0;meter.select(selected);audio.dispatchEvent(new Event('playing'));now=20000;audio.currentTime=10;meter.flush();assert.equal(packets.length,1);assert.equal(packets[0].duration,20);assert.deepEqual(packets[0].ranges,[[0,10]]);
});
