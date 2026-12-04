import { PRINT_STATISTICS_PAGES } from '../../js/print-statistics.js';
import { civilDate, midnight, shiftDate } from '../traffic-calendar.js';

export function validPrintRequest(body) {
  return body && Object.keys(body).every(key => ['id', 'page'].includes(key))
    && typeof body.id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.id)
    && typeof body.page === 'string' && Object.hasOwn(PRINT_STATISTICS_PAGES, body.page);
}
export async function recordPrintRequest(storage, body, at = new Date().toISOString()) {
  if (!validPrintRequest(body)) throw new Error('Choose a supported print page and request ID.');
  const receipt = 'print-receipt:' + body.id;
  return storage.transaction(async transaction => {
    if (await transaction.get(receipt)) return false;
    await transaction.put({ [receipt]: at, ['print-order:' + at + ':' + body.id]: { at, page: body.page } });
    return true;
  });
}
export function summarizePrintRequests(records, range, startedAt) {
  if (!Number.isFinite(Date.parse(startedAt))) throw new Error('Print tracking has not been initialized.');
  const coverage = range.until <= startedAt ? 'not-tracked' : range.since < startedAt ? 'partial' : 'complete';
  const pages = Object.fromEntries(Object.keys(PRINT_STATISTICS_PAGES).map(page => [page, 0]));
  const byDay = Object.fromEntries(range.dates.map(date => {
    const end = new Date(Math.min(midnight(shiftDate(date, 1)), Date.parse(range.until))).toISOString();
    return [date, { requests: 0, coverage: end <= startedAt ? 'not-tracked'
      : new Date(midnight(date)).toISOString() < startedAt ? 'partial' : 'complete' }];
  }));
  let total = 0;
  for (const record of records) {
    if (!Number.isFinite(Date.parse(record.at)) || !Object.hasOwn(pages, record.page)) throw new Error('Recorded print activity could not be read.');
    if (record.at < range.since || record.at >= range.until) continue;
    pages[record.page]++; total++; byDay[civilDate(record.at)].requests++;
  }
  return { schemaVersion: 1, timezone: range.timezone, range, snapshotAt: range.snapshotAt, startedAt, coverage,
    requests: coverage === 'not-tracked' ? null : total,
    pages: Object.entries(pages).map(([page, requests]) => ({ page, requests: coverage === 'not-tracked' ? null : requests })),
    byDay: Object.entries(byDay).map(([date, value]) => ({ date, ...value, requests: value.coverage === 'not-tracked' ? null : value.requests })) };
}
export async function printStatisticsReport(storage, range) {
  const records = [];
  if (range.until > range.since) {
    let startAfter;
    do {
      const rows = await storage.list({ end: 'print-order:' + range.until,
        limit: 1000, ...(startAfter ? { startAfter } : { start: 'print-order:' + range.since }) });
      records.push(...rows.values());
      startAfter = rows.size === 1000 ? [...rows.keys()].at(-1) : null;
    } while (startAfter);
  }
  return summarizePrintRequests(records, range, await storage.get('config:print-statistics-start'));
}
