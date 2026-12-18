import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { saveFeedback, deleteFeedback, markFeedback, feedbackSummary } from '../worker/calendar/site-feedback.js';

test('deletion removes all note content and retains only an opaque retry marker', async () => {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => { if (typeof key === 'string') values.set(key, value); else Object.entries(key).forEach(([key, value]) => values.set(key, value)); },
    delete: async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) values.delete(key); },
    transaction: async run => run(storage),
  };
  const body = { id: randomUUID(), message: 'Private note content', name: 'Private sender name', contact: 'private@example.test' };
  const second = { id: randomUUID(), message: 'Unrelated note' };
  const account={name:'Verified member',email:'verified-member@example.test'};
  assert(await saveFeedback(storage, body, '2026-12-06T14:00:00.000Z',account));
  assert(await saveFeedback(storage, second, '2026-12-06T15:00:00.000Z'));
  const unrelated = [...values].filter(([key]) => key.includes(second.id));
  assert.deepEqual(await deleteFeedback(storage, body.id), { deleted: true });
  const deleted = [...values].filter(([key]) => key.includes(body.id));
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0][0], 'feedback-deleted:' + body.id);
  assert(Number.isFinite(Date.parse(deleted[0][1])));
  for (const content of [body.message, body.name, body.contact,account.name,account.email]) assert(!JSON.stringify([...values]).includes(content));
  assert.deepEqual([...values].filter(([key]) => key.includes(second.id)), unrelated);
  assert.equal(await saveFeedback(storage, body), false, 'A sender retry cannot resurrect deleted content');
  assert.deepEqual(await deleteFeedback(storage, body.id), { deleted: true }, 'Delete retries remain safe');
  await assert.rejects(markFeedback(storage, body.id, { read: true }), error => error.status === 404);
  await assert.rejects(deleteFeedback(storage, randomUUID()), error => error.status === 404);
  await assert.rejects(deleteFeedback(storage, 'invalid'), error => error.status === 400);
});

test('summary counts every inbox page without including deleted receipts or exposing notes', async () => {
  const values = new Map(Array.from({length:1005},(_,i)=>['feedback:'+String(i).padStart(5,'0'),{message:'Private text',contact:'private@example.test',readAt:i%2?'2026-12-07T00:00:00.000Z':null}]));
  values.set('feedback-deleted:old-id','2026-12-07T00:00:00.000Z');
  let pages = 0;
  const storage = { list:async({prefix,startAfter,limit}) => {pages++;return new Map([...values].filter(([key])=>key.startsWith(prefix)&&(!startAfter||key>startAfter)).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit));} };
  assert.deepEqual(await feedbackSummary(storage),{total:1005,unread:503});
  assert.equal(pages,2);
  assert.deepEqual(await feedbackSummary({list:async()=>new Map()}),{total:0,unread:0});
});
