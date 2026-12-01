import test from 'node:test';
import assert from 'node:assert/strict';
import { trafficAudienceSummary } from '../js/ui/traffic-activity.js';

const report = (audience = { startedAt: '2026-11-30T05:00:00.000Z', coverage: 'complete', visitors: 2, opens: 5 }) => ({
  coverage: 'complete', counts: { announcementsPosted: 12, announcementOpens: 52 }, audience,
});

test('main message statistics have three clear metrics, without the old all-account open total', () => {
  const html = trafficAudienceSummary(report());
  assert.equal((html.match(/class="traffic-total-label"/g) || []).length, 3);
  for (const label of ['Message visitors', 'Message opens', 'Messages posted']) assert(html.includes(label));
  assert(html.includes('>2</strong>') && html.includes('>5</strong>') && html.includes('>12</strong>'));
  assert(!html.includes('>52<')); assert(html.includes('Your accounts are excluded'));
});

test('older and unavailable audience information is not presented as zero visits', () => {
  for (const audience of [undefined, { startedAt: '2026-11-30T05:00:00.000Z', coverage: 'not-tracked', visitors: null, opens: null }]) {
    const value = report(); value.audience = audience;
    const html = trafficAudienceSummary(value);
    assert.equal((html.match(/>Not recorded<\/strong>/g) || []).length, 2);
    assert(!html.includes('>0</strong>'));
  }
});

test('partial new tracking states when it started and does not claim a cleaned historical total', () => {
  const html = trafficAudienceSummary(report({ startedAt: '2026-11-30T18:00:00.000Z', coverage: 'partial', visitors: 0, opens: 0 }));
  assert(html.includes('Nov 30, 2026')); assert(html.includes('Earlier opens included your activity and cannot be separated'));
  assert(html.includes('only the recorded part of these dates'));
});

test('inconsistent audience totals are unavailable rather than silently rendered', () => {
  const html = trafficAudienceSummary(report({ startedAt: '2026-11-30T05:00:00.000Z', coverage: 'complete', visitors: 9, opens: 2 }));
  assert(!html.includes('>9</strong>')); assert(html.includes('Not recorded'));
});
