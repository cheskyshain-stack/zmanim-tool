import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTalUmatarPoster } from '../js/posters/tal-umatar.js';
import { dateFromSerial } from '../js/zmanim/solar.js';
import { dateFromHebrew, excelWeekday } from '../js/hebrew-calendar.js';

const iso = serial => dateFromSerial(serial).toISOString().slice(0, 10);

test('last year retains the reference wording and Thursday-night date', () => {
  const notice = buildTalUmatarPoster(5786);
  assert.equal(iso(notice.evening), '2025-12-04');
  assert.equal(notice.nightLabel, 'Thursday night');
  assert.equal(notice.nightLanguage, 'en');
  assert.equal(notice.hebrewNight, "(אור ליום ו')");
  assert.equal(notice.title, 'ותן טל ומטר');
});

test('a Friday-night start waits for Motzai Shabbos without an אור ליום line', () => {
  for (const [year, date] of [[5787, '2026-12-05'], [5792, '2031-12-06']]) {
    const notice = buildTalUmatarPoster(year);
    assert.equal(iso(notice.evening), date);
    assert.equal(notice.nightLabel, 'מוצאי שבת');
    assert.equal(notice.nightLanguage, 'he');
    assert.equal(notice.hebrewNight, '');
    assert.equal(excelWeekday(notice.day), 1);
  }
});

test('future years follow leap-year and century rules rather than a fixed date', () => {
  for (const [year, date, night] of [
    [5788, '2027-12-05', 'Sunday night'],
    [5789, '2028-12-04', 'Monday night'],
    [5864, '2103-12-06', 'Thursday night'],
  ]) {
    const notice = buildTalUmatarPoster(year);
    assert.equal(iso(notice.evening), date);
    assert.equal(notice.nightLabel, night);
    assert.equal(notice.nightLanguage, 'en');
    assert.equal(notice.day, notice.evening + 1);
  }
});

test('Israel keeps its Hebrew-calendar starting date', () => {
  for (const year of [5786, 5787, 5788]) {
    const notice = buildTalUmatarPoster(year, { inIsrael: true });
    assert.equal(notice.day, dateFromHebrew(7, 8, year));
    assert.notEqual(excelWeekday(notice.day), 7);
  }
});

test('the display range ends with the advertised evening, before the following daytime', () => {
  for (const year of [5786, 5787, 5788, 5789, 5792, 5864]) {
    const notice = buildTalUmatarPoster(year);
    assert.deepEqual(notice.span, { from: notice.evening, to: notice.evening });
    assert.equal(notice.day, notice.evening + 1, 'The first recitation date itself is unchanged');
  }
});
