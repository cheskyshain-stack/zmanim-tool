import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { validPrintRequest, recordPrintRequest, summarizePrintRequests, printStatisticsReport } from '../worker/calendar/print-statistics.js';
import { publicPrintPage } from '../js/print-statistics.js';
import { requestedRange } from '../worker/traffic-calendar.js';
const range = (start, end = start, snapshot = '2027-12-31T23:00:00.000Z') => requestedRange(new URLSearchParams({ start, end, asOf: snapshot }), Date.parse(snapshot));
const record = (at, page = '/chart/') => ({ at, page });
function storage(initial = []) {
  const values = new Map(initial);
  const api = { values, get: async key => values.get(key), put: async fields => { for (const [key, value] of Object.entries(fields)) values.set(key, value); },
    list: async options => new Map([...values].sort(([a],[b]) => a.localeCompare(b)).filter(([key]) => (!options.start || key >= options.start) && (!options.startAfter || key > options.startAfter) && (!options.end || key < options.end)).slice(0, options.limit)),
    transaction: async callback => callback(api) };
  return api;
}
test('only fixed public pages and opaque request IDs are recorded', () => {
  assert.equal(publicPrintPage('/week/index.html'), '/week/'); assert.equal(publicPrintPage('/admin/'), null);
  assert(validPrintRequest({ id: randomUUID(), page:'/week/' }));
  for (const value of [{id:'bad',page:'/week/'},{id:randomUUID(),page:'/admin/'},{id:randomUUID(),page:{toString:'bad'}},{id:randomUUID(),page:'/chart/',title:'Private title'}]) assert(!validPrintRequest(value));
});
test('retries store one print and no account or document information', async () => {
  const db = storage(), request = {id:randomUUID(),page:'/chart/'};
  assert.equal(await recordPrintRequest(db, request, '2026-12-04T18:00:00.000Z'), true);
  assert.equal(await recordPrintRequest(db, request, '2026-12-04T18:01:00.000Z'), false);
  assert.equal(db.values.size, 2);
  assert.deepEqual([...db.values.values()].filter(value => typeof value === 'object'), [{at:'2026-12-04T18:00:00.000Z',page:'/chart/'}]);
});
test('New York dates use exact midnight and snapshot boundaries, including DST', () => {
  for (const [day, first, next] of [['2027-03-14','2027-03-14T05:00:00.000Z','2027-03-15T04:00:00.000Z'],['2027-11-07','2027-11-07T04:00:00.000Z','2027-11-08T05:00:00.000Z']]) {
    const result = summarizePrintRequests([record(new Date(Date.parse(first)-1).toISOString()), record(first), record(new Date(Date.parse(next)-1).toISOString()), record(next)], range(day), '2026-12-01T00:00:00.000Z');
    assert.equal(result.requests, 2); assert.equal(result.byDay[0].requests, 2);
  }
  const result = summarizePrintRequests([record('2026-12-04T17:59:59.999Z'),record('2026-12-04T18:00:00.000Z')], range('2026-12-04','2026-12-04','2026-12-04T18:00:00.000Z'), '2026-12-01T00:00:00.000Z');
  assert.equal(result.requests,1);
});
test('older history is not tracked, partial history is stated, and measured zero stays zero', () => {
  const start='2026-12-04T18:00:00.000Z';
  const before=summarizePrintRequests([],range('2026-12-03'),start); assert.equal(before.coverage,'not-tracked');assert.equal(before.requests,null);assert.equal(before.byDay[0].requests,null);
  const earlySnapshot=summarizePrintRequests([],range('2026-12-04','2026-12-04','2026-12-04T17:00:00.000Z'),start);assert.equal(earlySnapshot.byDay[0].requests,null);
  const partial=summarizePrintRequests([record('2026-12-04T18:01:00.000Z')],range('2026-12-03','2026-12-04'),start);assert.equal(partial.coverage,'partial');assert.equal(partial.requests,1);assert.equal(partial.byDay[0].requests,null);
  const zero=summarizePrintRequests([],range('2026-12-05'),start);assert.equal(zero.coverage,'complete');assert.equal(zero.requests,0);
});
test('reports paginate without dropping records or changing their totals', async () => {
  const db=storage([['config:print-statistics-start','2026-12-01T00:00:00.000Z']]);
  for(let index=0;index<1005;index++)await recordPrintRequest(db,{id:randomUUID(),page:index%2?'/week/':'/chart/'},new Date(Date.parse('2026-12-04T18:00:00.000Z')+index).toISOString());
  const report=await printStatisticsReport(db,range('2026-12-04'));assert.equal(report.requests,1005);assert.equal(report.pages.reduce((n,row)=>n+row.requests,0),1005);
});
