import test from 'node:test';
import assert from 'node:assert/strict';
import { removeMessageEvents } from '../worker/calendar/remove-message-events.js';

test('paged removal archives automatic originals, preserves manual entries and is idempotent', async () => {
  const rows = new Map(), originals = new Map();
  for (let i = 0; i < 75; i++) {
    const id = 'event-' + String(i).padStart(3, '0');
    const event = { id, createdBy: i % 3 ? 'simcha-message-import' : 'owner', updatedBy: i % 2 ? 'owner' : 'simcha-message-import', revision: i + 1, title: 'Stored event ' + i };
    rows.set('event:' + id, structuredClone(event)); originals.set(id, event);
  }
  const storage = {
    async get(key) { return rows.get(key); },
    async list({ prefix, startAfter = '', limit }) { return new Map([...rows].filter(([key]) => key.startsWith(prefix) && key > startAfter).sort(([a], [b]) => a.localeCompare(b)).slice(0, limit)); },
    async put(key, value) { if (typeof key === 'string') rows.set(key, structuredClone(value)); else { assert(Object.keys(key).length <= 128); for (const [k, v] of Object.entries(key)) rows.set(k, structuredClone(v)); } },
    async delete(keys) { for (const key of keys) rows.delete(key); },
    async transaction(run) { await run(storage); },
  };
  const result = await removeMessageEvents(storage, '2026-12-14T06:00:00.000Z');
  assert.equal(result.removed, 50); assert.equal(result.complete, true);
  for (const [id, event] of originals) {
    if (event.createdBy === 'simcha-message-import') {
      assert.equal(rows.has('event:' + id), false);
      assert.deepEqual(rows.get('removed-message-event:' + id).event, event);
      assert.equal(rows.get('deleted-event:' + id).revision, event.revision + 1);
    } else assert.deepEqual(rows.get('event:' + id), event);
  }
  const before = structuredClone([...rows]);
  assert.deepEqual(await removeMessageEvents(storage), result);
  assert.deepEqual([...rows], before);
});
