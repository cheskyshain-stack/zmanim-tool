import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { buildHomeOpening, homeOpeningScript } from '../scripts/home-opening.mjs';
import { createHomeCard } from '../js/home-card.js';
import { nextMinyan, todaysCandleLighting, clock, meridiem, howFar, candleCountdown } from '../js/upcoming.js';
import { escAttr, hebrewLang } from '../js/util.js';
import { shulNow } from '../js/zmanim/solar.js';

const json = async name => JSON.parse(await readFile(new URL('../data/' + name + '.json', import.meta.url), 'utf8'));
const [config, parshaChutz, parshaEY, parshaNames, specialDays] = await Promise.all(['published', 'parsha_chutz', 'parsha_ey', 'parsha_names', 'special_days'].map(json));
const tables = { parshaChutz, parshaEY, parshaNames, specialDays };
const render = createHomeCard({ clock, meridiem, howFar, candleCountdown, escAttr, hebrewLang }).nextUpHtml;

function runOpening(script, instant) {
  let html = '';
  const date = { textContent: '' };
  const home = { isConnected: true, querySelector: () => null, querySelectorAll: () => [], insertAdjacentHTML: (_, value) => { html = value; } };
  const main = { dataset: {}, matches: () => true, addEventListener() {}, querySelector: selector => selector === '.luach-home' ? home : selector === '.luach-home-date' ? date : selector === '.luach-header-info' ? { removeAttribute() {} } : null };
  class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } static now() { return new Date(instant).getTime(); } }
  const context = vm.createContext({
    Date: FixedDate, Intl, URLSearchParams,
    location: { search: '', hash: '' },
    document: { getElementById: () => main, addEventListener() {}, fonts: { ready: Promise.resolve() } },
    window: { addEventListener() {} }, setTimeout() {}, clearTimeout() {},
    fetch() { assert.fail('The opening view must not make requests'); },
  });
  vm.runInContext(script, context, { timeout: 1000 });
  return { html, label: date.textContent, ready: main.dataset.homeOpening };
}

test('embedded opening code agrees with the running app across days, holidays and clock changes', async () => {
  const times = [
    '2026-12-02T14:12:00Z', '2026-12-02T23:59:59.987Z', '2026-12-03T04:30:00Z',
    '2026-12-04T17:00:00Z', '2026-12-04T21:15:00Z', '2026-12-04T21:25:30Z',
    '2026-12-05T20:00:00Z', '2026-12-06T17:10:00Z',
    '2027-03-14T06:59:59Z', '2027-03-14T07:00:00Z', '2027-04-21T17:00:00Z',
    '2027-11-07T05:30:00Z', '2027-11-07T06:30:00Z',
  ];
  for (const instant of times) {
    const now = new Date(instant), built = buildHomeOpening(config, tables, now);
    const actual = runOpening(await homeOpeningScript(built.data), instant);
    const expected = render([nextMinyan(now, built.state, built.settings), todaysCandleLighting(now, built.state, built.settings)]);
    assert.equal(actual.html, expected, instant);
    assert.equal(actual.label, built.data.days.find(day => day.serial === shulNow(now, built.settings).serial).label);
    assert.equal(actual.ready, '1');
  }
});

test('an expired embedded schedule shows no old minyan or candle time', async () => {
  const built = buildHomeOpening(config, tables, new Date('2026-12-02T12:00:00Z'));
  const actual = runOpening(await homeOpeningScript(built.data), '2027-12-02T12:00:00Z');
  assert.equal(actual.html, '');
  assert.match(actual.label, /December 2/);
});

test('an embedded build safely handles the last day of its opening window', async () => {
  const built = buildHomeOpening(config, tables, new Date('2026-12-02T12:00:00Z'));
  const now = new Date('2026-12-12T04:59:00Z');
  const actual = runOpening(await homeOpeningScript(built.data), now.toISOString());
  assert.equal(actual.html, render([nextMinyan(now, built.state, built.settings), todaysCandleLighting(now, built.state, built.settings)]));
});
