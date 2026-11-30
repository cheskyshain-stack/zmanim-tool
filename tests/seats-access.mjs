import test from 'node:test';
import assert from 'node:assert/strict';
import { SEATS_REDIRECT_KEY, seatsProfileHash, seatsRedirectProfile, seatsRedirectRememberedBrowser } from '../js/seats/access.js';

const restricted = 'Synthetic Restricted Organizer';
const store = values => {
  const entries = new Map(Object.entries(values || {}));
  return { entries, getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
};

test('profile matching ignores case and extra spaces, without matching other organizers', async () => {
  const hash = await seatsProfileHash(restricted);
  assert.equal(await seatsProfileHash('  SYNTHETIC\tRestricted  Organizer  '), hash);
  assert.notEqual(await seatsProfileHash('Synthetic Other Organizer'), hash);
  assert.equal(await seatsProfileHash(null), '');
  const saved = store(), redirects = [];
  const options = { stores: [saved], hashes: [hash], replace: () => redirects.push('/') };
  assert.equal(await seatsRedirectProfile('Synthetic Other Organizer', options), false);
  assert.equal(await seatsRedirectProfile(restricted, options), true);
  assert.deepEqual(redirects, ['/']);
  assert.equal(saved.getItem(SEATS_REDIRECT_KEY), hash);
});

test('current, expired and legacy browser profiles redirect without touching stored files', async () => {
  const hash = await seatsProfileHash(restricted);
  for (const [key, value] of [
    ['lakewood-commons-seats-session-v1', { name: restricted, expires: 0 }],
    ['lakewood-commons-seats-online-session', { name: restricted, expires: Date.now() + 60000 }],
    ['lakewood-commons-seats-shared-v1', { profile: restricted, entries: [{ id: 'kept-chart' }] }],
  ]) {
    const files = JSON.stringify({ plans: [{ id: 'kept-chart', name: 'Keep this file' }] });
    const saved = store({ [key]: JSON.stringify(value), 'lakewood-commons-seats-v1': files });
    const redirects = [];
    assert.equal(await seatsRedirectRememberedBrowser({ stores: [saved], hashes: [hash], replace: () => redirects.push('/') }), true);
    assert.deepEqual(redirects, ['/']);
    assert.equal(saved.getItem('lakewood-commons-seats-v1'), files);
    assert.equal(saved.getItem(key), JSON.stringify(value));
    saved.entries.delete(key);
    assert.equal(await seatsRedirectRememberedBrowser({ stores: [saved], hashes: [hash], replace: () => {} }), true, 'Sign-out leaves the browser choice in place');
    assert.equal(await seatsRedirectRememberedBrowser({ stores: [saved], hashes: [], replace: () => assert.fail('Removed policy must not redirect') }), false);
  }
});

test('chart edit history, unrelated identities and malformed data never select a browser', async () => {
  const hash = await seatsProfileHash(restricted), saved = store({
    'lakewood-commons-seats-v1': JSON.stringify({ plans: [{ createdBy: restricted, lastSeatAssignedBy: restricted }] }),
    'lakewood-commons-seats-shared-v1': JSON.stringify({ profile: 'Synthetic Other Organizer', entries: [{ by: restricted }] }),
    'lakewood-commons-seats-session-v1': 'malformed',
    'lakewood-commons-yahrzeits-session-v1': JSON.stringify({ name: restricted }),
  });
  assert.equal(await seatsRedirectRememberedBrowser({ stores: [saved], hashes: [hash], replace: () => assert.fail('Other browser redirected') }), false);
});

test('blocked storage can fall back to the tab and never prevents a matching redirect', async () => {
  const hash = await seatsProfileHash(restricted);
  const blocked = { getItem: () => { throw Error('unavailable'); }, setItem: () => { throw Error('unavailable'); } };
  const tab = store({ 'lakewood-commons-seats-online-session': JSON.stringify({ name: restricted }) });
  let redirected = 0;
  assert.equal(await seatsRedirectRememberedBrowser({ stores: [blocked, tab], hashes: [hash], replace: () => redirected++ }), true);
  assert.equal(redirected, 1);
  assert.equal(await seatsRedirectProfile(restricted, { stores: [blocked], hashes: [hash], replace: () => redirected++ }), true);
  assert.equal(redirected, 2);
});
