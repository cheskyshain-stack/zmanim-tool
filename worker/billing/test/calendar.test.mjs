import test from 'node:test';
import assert from 'node:assert/strict';
import { isDate, newYorkDay, addDays, daysBetween, occurrence, previewSchedule } from '../calendar.mjs';

const plan = Object.freeze({ start: '2027-01-31', frequency: 'monthly', terms: 30, occurrences: 4 });

test('civil dates require real, padded Gregorian days in the supported years', () => {
    for (const input of ['1900-01-01', '2000-02-29', '2024-02-29', '2999-12-31']) {
        assert.equal(isDate(input), true);
    }
    for (const bad of [null, 123, ['2026-03-01'], '1899-12-31', '3000-01-01', '1900-02-29',
        '2100-02-29', '2026-02-29', '2026-04-31', '2026-02-00', '2026-13-21', '2026-3-1',
        '2026-03-01Z', '2026-03-01T00:00:00Z', '2026-03-01 ', '2026-03-01\n']) {
        assert.equal(isDate(bad), false);
        assert.throws(() => addDays(bad, 0), RangeError);
        assert.throws(() => daysBetween(plan.start, bad), RangeError);
        assert.throws(() => occurrence(bad, 'monthly', 0), RangeError);
    }
});

test('New York midnight controls the issue day through both clock changes', () => {
    for (const [midnight, localDay] of [
        ['2026-03-08T05:00:00Z', '2026-03-08'], ['2026-03-09T04:00:00Z', '2026-03-09'],
        ['2026-11-01T04:00:00Z', '2026-11-01'], ['2026-11-02T05:00:00Z', '2026-11-02'],
    ]) {
        assert.equal(newYorkDay(Date.parse(midnight) - 1), addDays(localDay, -1));
        assert.equal(newYorkDay(new Date(midnight)), localDay);
        assert.equal(newYorkDay(midnight), localDay);
    }
    assert.equal(newYorkDay('2026-03-09T00:00:00-04:00'), '2026-03-09');
    for (const bad of [null, {}, NaN, new Date(NaN), '2026-02-29T00:00:00Z', '2026-06-01', '2026-06-01T01:00']) {
        assert.throws(() => newYorkDay(bad), RangeError);
    }
});

test('civil days and aging are signed and independent of the local clock', () => {
    for (const [from, to, days] of [
        ['2026-03-07', '2026-03-09', 2], ['2026-11-02', '2026-10-31', -2],
        ['2024-02-28', '2024-03-01', 2], ['2027-01-01', '2027-01-01', 0],
        ['2026-12-31', '2027-01-01', 1],
    ]) {
        assert.equal(addDays(from, days), to);
        assert.equal(daysBetween(from, to), days);
    }
    for (const bad of [NaN, '1', true, 0.25, 1e15]) assert.throws(() => addDays(plan.start, bad), RangeError);
    assert.throws(() => addDays('2999-12-31', 1), RangeError);
    assert.throws(() => addDays('1900-01-01', -1), RangeError);
});

test('month-end clamping retains the original billing day and the correct payment terms', () => {
    assert.deepEqual(previewSchedule(plan), [
        { index: 0, date: '2027-01-31', due: '2027-03-02' },
        { index: 1, date: '2027-02-28', due: '2027-03-30' },
        { index: 2, date: '2027-03-31', due: '2027-04-30' },
    ]);
    assert.deepEqual(previewSchedule({ ...plan, nextIndex: 3, terms: 0 }, 600),
        [{ index: 3, date: '2027-04-30', due: '2027-04-30' }]);
    assert.deepEqual(previewSchedule({ ...plan, nextIndex: 4 }), []);
    assert.equal(occurrence('2023-11-30', 'quarterly', 1), '2024-02-29');
    assert.equal(occurrence('2023-11-30', 'quarterly', 2), '2024-05-30');
    assert.equal(occurrence('2024-02-29', 'yearly', 1), '2025-02-28');
    assert.equal(occurrence('2024-02-29', 'yearly', 4), '2028-02-29');
    assert.equal(occurrence('2096-02-29', 'yearly', 4), '2100-02-28');
    assert.equal(occurrence('2028-02-29', 'monthly', 1), '2028-03-29');
    const full = previewSchedule({ ...plan, frequency: 'yearly', occurrences: 600, terms: 365 }, 600);
    assert.equal(full.length, 600);
    assert.deepEqual(full.at(-1), { index: 599, date: '2626-01-31', due: '2627-01-31' });
});

test('invalid schedules fail before any partial preview, including invalid final dates', () => {
    for (const bad of [null, [], undefined, {}, 'x']) assert.throws(() => previewSchedule(bad), RangeError);
    for (const [field, badValues] of Object.entries({
        terms: [undefined, 366, -1, '0', null], nextIndex: [5, -1, 1.5, null],
        occurrences: [-1, 0, 601, 5.5, Infinity], start: ['2999-12-01', '2023-02-29'],
        frequency: ['MONTHLY', 'weekly', '__proto__', ['yearly']],
    })) {
        for (const value of badValues) {
            assert.throws(() => previewSchedule({ ...plan, [field]: value }, 1), RangeError);
        }
    }
    assert.throws(() => previewSchedule({ ...plan, start: '2999-09-30' }, 1), RangeError);
    for (const bad of [0, 601, 1.5, false]) assert.throws(() => previewSchedule(plan, bad), RangeError);
    for (const bad of [-1, 600, null, '2']) assert.throws(() => occurrence(plan.start, 'monthly', bad), RangeError);
});
