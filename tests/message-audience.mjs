import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { statisticsEmail, statisticsAccountExcluded, audienceActor, messageAudience } from '../worker/calendar/audience.js';
const digest = value => createHash('sha256').update(value).digest('hex');

test('exclude the owner and configured self accounts without matching unrelated surnames', async () => {
  const extra = [digest('syntheticself@gmail.com')];
  assert.equal(await statisticsAccountExcluded({ role: 'owner', email: 'owner@example.test' }), true);
  for (const email of ['syntheticself@gmail.com', ' Synthetic.Self+phone@Googlemail.com ']) {
    assert.equal(statisticsEmail(email), 'syntheticself@gmail.com');
    assert.equal(await statisticsAccountExcluded({ role: 'viewer', email }, extra), true);
  }
  assert.equal(await statisticsAccountExcluded({ role: 'viewer', email: 'another-shain@example.test' }, extra), false);
  const policy = JSON.parse(await readFile(new URL('../data/statistics-excluded-accounts.json', import.meta.url)));
  assert.equal(policy.length, 3); assert.equal(new Set(policy).size, 3);
  assert(policy.every(value => /^[a-f0-9]{64}$/.test(value)));
});

test('one signed-in account has one audience key across phones and sessions', async () => {
  const account = { id: 'synthetic-reader', role: 'viewer', email: 'reader@example.test' };
  const phone = await audienceActor(account), desktop = await audienceActor({ ...account });
  assert.deepEqual(phone, desktop); assert.equal(phone.excluded, false);
  assert.notEqual(phone.key, account.id); assert.match(phone.key, /^[a-f0-9]{64}$/);
});

test('visitors, repeat opens, self activity and unknown historical opens stay distinct', () => {
  const record = (id, excluded = false) => ({ types: ['announcementOpens'], audience: { key: digest(id), excluded } });
  const range = { since: '2026-12-01T05:00:00.000Z', until: '2026-12-02T05:00:00.000Z' };
  const records = [record('reader-a'), record('reader-a'), record('reader-b'), record('self', true),
    { types: ['announcementsPosted'] }, { types: ['announcementOpens'] }];
  const report = messageAudience(records, range, range.since);
  assert.deepEqual(report, { startedAt: range.since, coverage: 'partial', visitors: 2, opens: 3, excludedOpens: 1, unattributedOpens: 1 });
  assert.equal(records.length, 6, 'Historical operations are not rewritten');
  assert(!JSON.stringify(report).includes(digest('reader-a')), 'Reports never expose account keys');
  assert.equal(messageAudience(records.slice(0, 5), range, range.since).coverage, 'complete');
});

test('dates before audience tracking are unavailable, and partial ranges name their start', () => {
  const start = '2026-12-01T05:00:00.000Z';
  const earlier = messageAudience([{ types: ['announcementOpens'] }], {
    since: '2026-11-24T05:00:00.000Z', until: start,
  }, start);
  assert.equal(earlier.coverage, 'not-tracked'); assert.equal(earlier.visitors, null); assert.equal(earlier.opens, null);
  const partial = messageAudience([], { since: '2026-11-24T05:00:00.000Z', until: '2026-12-02T05:00:00.000Z' }, start);
  assert.equal(partial.coverage, 'partial'); assert.equal(partial.startedAt, start); assert.equal(partial.opens, 0);
});
