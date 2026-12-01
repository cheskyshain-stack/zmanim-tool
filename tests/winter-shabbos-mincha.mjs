import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveSettings } from '../js/settings.js';
import { computeSeasonWeeks } from '../js/sheets/weeks.js';
import { shabbosMinchaParts, DRASHA_NAMES } from '../js/sheets/common.js';
import { sunset, dstLocal } from '../js/zmanim/zmanim.js';
import { buildAutomaticCharts } from '../js/publish.js';
import { minyanimForDay, nextMinyan } from '../js/upcoming.js';
import { readerWeekIndex, weeklyReaderData } from '../js/ui/weekly-reader.js';
import { weeklyAgenda } from '../js/ui/weekly-agenda.js';
import { rowFor } from '../js/sheets/rows.js';
import { buildScheduleFeed } from '../scripts/schedule-feed.mjs';

const readJSON = async name => JSON.parse(await readFile(new URL('../data/' + name, import.meta.url), 'utf8'));
const [config, parshaChutz, parshaEY, parshaNames, specialDays] = await Promise.all([
  'published.json', 'parsha_chutz.json', 'parsha_ey.json', 'parsha_names.json', 'special_days.json',
].map(readJSON));
const settings = resolveSettings(config.settings), tables = { parshaChutz, parshaEY, parshaNames, specialDays };
const minutes = time => Math.round(time.value * 1440);
const extraTimes = parts => parts.times.filter(time => time.flags.underlined &&
  time.steps.some(step => step.kind === 'condition' && step.held) &&
  time.steps.some(step => step.kind === 'offset' && step.minutes === -60));

test('starts at the actual Vayigash reading each winter, with archival and DST boundaries', () => {
  let active = 0, archived = 0, beforeStart = 0, daylight = 0;
  for (const english of [false, true]) for (const inIsrael of [false, true]) {
    const local = { ...settings, english, inIsrael };
    for (let year = 5784; year <= 5837; year++) {
      const weeks = computeSeasonWeeks('choref', year, local, tables).weeks;
      const start = weeks.find(week => /^(ויגש|Vayigash)$/.test(week.parsha));
      assert(start, 'Find Vayigash independently in the source parsha tables');
      for (const week of weeks) {
        const parts = shabbosMinchaParts(week.date, local, week.specialParsha);
        const expected = year >= 5787 && week.serial >= start.serial && !dstLocal(week.date, local)
          && !DRASHA_NAMES.includes(week.specialParsha);
        const extras = extraTimes(parts);
        assert.equal(extras.length, expected ? 1 : 0, `${year} ${week.parsha} ${week.date.toISOString()}`);
        if (!expected) {
          if (year < 5787) archived++;
          else if (week.serial < start.serial) beforeStart++;
          else if (dstLocal(week.date, local)) daylight++;
          continue;
        }
        active++;
        const rawMinutes = sunset(week.date, local) * 1440;
        const clocks = parts.times.map(minutes);
        assert.equal(minutes(extras[0]), Math.ceil(rawMinutes - 60 - 1e-7));
        assert.equal(extras[0].flags.underlined, true);
        assert(clocks.includes(800), 'Retain the 1:20 opening');
        assert(clocks.includes(Math.ceil(rawMinutes - 45 - 1e-7)), 'Retain the 45-minute Mincha');
        assert(clocks.includes(Math.ceil(rawMinutes - 30 - 1e-7)), 'Retain the 30-minute Mincha');
        assert(Math.abs((extras[0].value * 1440) - (rawMinutes - 60)) < 1 + 1e-7,
          'Round to a whole minute rather than five minutes');
        assert(parts.text.includes(extras[0].text()), 'Printed cell includes its downstairs mark');
      }
    }
  }
  assert(active > 1000 && archived > 0 && beforeStart > 0 && daylight > 0);
});

test('5787 first and last standard-time Shabbosos have the requested four Minchas', () => {
  const examples = [
    ['2026-12-12', ['1:20', '3:47', '4:02']],
    ['2026-12-19', ['1:20', '3:34', '3:49', '4:04']],
    ['2027-03-13', ['1:20', '5:02', '5:17', '5:32']],
    ['2027-03-20', ['1:40', '5:30', '6:00', '6:24', '6:39']],
    ['2028-01-08', ['1:20', '3:49', '4:04', '4:19']],
  ];
  for (const [iso, expected] of examples) {
    const parts = shabbosMinchaParts(new Date(iso + 'T00:00:00Z'), settings);
    assert.deepEqual(parts.times.map(time => time.plain()), expected, iso);
    if (expected.length === 4) {
      assert.deepEqual(parts.times.map(time => !!time.flags.underlined), [false, true, false, true]);
      assert.equal(parts.text.split('\n').length, 2, 'Keep the compact chart cell');
    }
  }
});

test('chart, daily schedule, next minyan, weekly reader and API agree about the extra Mincha', () => {
  const now = new Date('2026-12-13T15:00:00Z');
  const state = buildAutomaticCharts(config, tables, now), index = readerWeekIndex(state);
  const [serial, entry] = [...index].find(([, entry]) => entry.week.date.toISOString().startsWith('2026-12-19'));
  const row = rowFor(entry.week, entry.sheet, state, settings).row;
  assert.equal(extraTimes({ times: row.traces.C })[0].plain(), '3:34');
  const minchas = minyanimForDay(serial, state, settings).filter(event => event.name === 'מנחה');
  assert.deepEqual(minchas.map(event => [event.mins, event.place || '']), [
    [800, ''], [934, 'למטה'], [949, ''], [964, 'למטה'],
  ]);
  const next = nextMinyan(new Date('2026-12-19T20:33:00Z'), state, settings);
  assert.equal(next.name, 'מנחה'); assert.equal(next.mins, 934); assert.equal(next.place, 'למטה');
  const data = weeklyReaderData(serial, index, state, settings);
  assert(data.shabbos.some(row => row.key === 'C' && row.value.includes('3:34')));
  const agenda = weeklyAgenda(data, serial, state, settings, now);
  const extra = agenda.sections.flatMap(section => section.events).filter(event =>
    event.serial === serial && event.name === 'מנחה' && event.mins === 934 && !event.auxiliary);
  assert.equal(extra.length, 1); assert.equal(extra[0].place, 'למטה');
  const feed = buildScheduleFeed(config, tables, now);
  const shabbos = feed.days.find(day => day.date === '2026-12-19');
  assert.deepEqual(shabbos.events.filter(event => event.category === 'mincha').map(event => event.time),
    ['13:20', '15:34', '15:49', '16:04']);
  assert(!JSON.stringify(shabbos).includes('למטה'), 'The shared API retains its roomless contract');
});
