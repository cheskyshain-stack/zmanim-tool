// Only the clock uses a time zone. Invoice and due dates are civil days, so
// work with UTC midnights for arithmetic even on a 23- or 25-hour local day.
const DAY = 86_400_000;
const MONTHS = new Map([['monthly', 1], ['quarterly', 3], ['yearly', 12]]);
const localDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function isDate(value) {
    if (typeof value !== 'string' || !/^(19\d{2}|2\d{3})-\d\d-\d\d$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function checkedDate(value) {
    if (!isDate(value)) throw new RangeError('Expected a valid YYYY-MM-DD date from 1900 through 2999.');
    return value;
}

function integer(value, min, max, name) {
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new RangeError(`${name} must be an integer from ${min} through ${max}.`);
    }
}

export function newYorkDay(instant = new Date()) {
    // Never interpret an unzoned string as the server's local time.
    if (typeof instant === 'string' && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(instant)) {
        checkedDate(instant.slice(0, 10));
        instant = Date.parse(instant);
    }
    const time = instant instanceof Date ? instant.getTime() : instant;
    if (!Number.isFinite(time) || time < Date.UTC(1900, 0, 1) || time > Date.UTC(3000, 0, 2)) {
        throw new RangeError('Expected a valid instant with a time zone.');
    }
    const parts = Object.fromEntries(localDate.formatToParts(time).map(p => [p.type, p.value]));
    return checkedDate(`${parts.year}-${parts.month}-${parts.day}`);
}

export function addDays(date, n) {
    if (!Number.isSafeInteger(n)) throw new RangeError('Days must be an integer.');
    const next = new Date(Date.parse(checkedDate(date)) + n * DAY);
    return checkedDate(next.toISOString().slice(0, 10));
}

export function daysBetween(from, to) {
    return (Date.parse(checkedDate(to)) - Date.parse(checkedDate(from))) / DAY;
}

export function occurrence(start, frequency, index) {
    const stride = MONTHS.get(frequency);
    if (!stride) throw new RangeError('Choose monthly, quarterly or yearly billing.');
    integer(index, 0, 599, 'Occurrence index');
    const [year, month, day] = checkedDate(start).split('-').map(Number);
    // Anchor every calculation to the original day so Jan 31 → Feb 28 → Mar 31.
    const target = month - 1 + index * stride;
    const last = new Date(Date.UTC(year, target + 1, 0)).getUTCDate();
    const date = new Date(Date.UTC(year, target, Math.min(day, last)));
    return checkedDate(date.toISOString().slice(0, 10));
}

export function previewSchedule(schedule, limit = 3) {
    if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) {
        throw new RangeError('Expected a billing schedule.');
    }
    const { start, frequency, terms, occurrences, nextIndex = 0 } = schedule;
    integer(terms, 0, 365, 'Payment terms in days');
    integer(occurrences, 1, 600, 'Number of invoices');
    integer(nextIndex, 0, occurrences, 'Next invoice index');
    integer(limit, 1, 600, 'Preview length');

    // Reject an impossible final due date before the first bill can be issued.
    addDays(occurrence(start, frequency, occurrences - 1), terms);
    const rows = [];
    for (let index = nextIndex; index < Math.min(occurrences, nextIndex + limit); index++) {
        const date = occurrence(start, frequency, index);
        rows.push({ index, date, due: addDays(date, terms) });
    }
    return rows;
}
