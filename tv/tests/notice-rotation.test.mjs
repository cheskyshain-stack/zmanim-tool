import test from 'node:test';
import assert from 'node:assert/strict';
import { DisplayView, cardHTML } from '../public/display-assets/renderer.js';

const dedication = {id:'dedication',kind:'dedication',data:{duration:120}};
const first = {id:'first',kind:'announcement',data:{duration:25}};
const second = {id:'second',kind:'announcement',data:{duration:35}};

test('dedications rotate every 15 seconds while announcements independently use their saved durations', () => {
  const view = {slots:new Map(),choose:DisplayView.prototype.choose};
  const other = {...dedication,id:'other-dedication'};
  for (const [now,sponsor,notice] of [[100000,'dedication','first'],[114999,'dedication','first'],[115000,'other-dedication','first'],[124999,'other-dedication','first'],[125000,'other-dedication','second'],[130000,'dedication','second'],[160000,'other-dedication','first']]) {
    assert.equal(view.choose('dedication',[dedication,other],now).id,sponsor);
    assert.equal(view.choose('announcement',[first,second],now).id,notice);
  }
});

test('poll responses and item edits keep the current card and its elapsed time', () => {
  const view = {slots:new Map(),choose:DisplayView.prototype.choose};
  view.choose('dedication',[dedication],0);
  view.choose('announcement',[first,second],0);
  const latest = () => structuredClone([first,second]);
  assert.equal(view.choose('announcement',latest(),25000).id,'second');
  const state = {...view.slots.get('announcement')};
  const edited = latest();
  edited[1].data.message = 'An updated announcement';
  assert.equal(view.choose('announcement',edited,30000).data.message,'An updated announcement');
  assert.deepEqual(view.slots.get('announcement'),state);
  assert.equal(view.choose('announcement',latest(),60000).id,'first');
  assert.equal(view.slots.get('dedication').id,'dedication');
});

test('every active dedication rotates and an expired card leaves the sequence immediately', () => {
  const view = {slots:new Map(),choose:DisplayView.prototype.choose};
  const other = {...dedication,id:'other-dedication'};
  const cards = [dedication,other];
  assert.equal(view.choose('dedication',cards,0).id,'dedication');
  assert.equal(view.choose('dedication',cards,15000).id,'other-dedication');
  assert.equal(view.choose('dedication',cards,30000).id,'dedication');
  assert.equal(view.choose('dedication',[other],31000).id,'other-dedication');
  assert.equal(view.choose('dedication',[],32000),null);
  assert.equal(view.slots.has('dedication'),false);
});

test('announcement cards preserve complete text, line breaks and contact information', () => {
  const item = {
    id:'complete-announcement',kind:'announcement',title:'Community <update>',
    data:{message:'First line\nשורה שניה\nFinal line',contact:'Community contact',phone:'732-555-0100',priority:'normal'},
  };
  const original = structuredClone(item);
  const html = cardHTML(item);
  assert.match(html,/class="tv-card announcement normal"/);
  assert.ok(html.includes('Community &lt;update&gt;'));
  assert.ok(html.includes(item.data.message));
  assert.ok(html.includes(item.data.contact));
  assert.ok(html.includes(item.data.phone));
  assert.deepEqual(item,original);
});
