import { calendarRequest, restoreCalendarSession } from '../calendar/api.js';
import { PRINT_STATISTICS_PAGES } from '../print-statistics.js';
import { escText } from '../util.js';
import { keepPosition } from './keep-position.js';

const printReportRevisions = new WeakMap();
let printPagesOpen = false;
const printCount = value => Number.isSafeInteger(value) && value >= 0;
const printNumber = value => printCount(value) ? value.toLocaleString('en-US') : 'Not recorded';
const printStamp = at => new Date(at).toLocaleString('en-US', { timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit' });
export async function renderTrafficPrinting(host, range, snapshot) {
  const revision = (printReportRevisions.get(host) || 0) + 1;
  printReportRevisions.set(host, revision);
  const write = html => {
    if (!host.isConnected || printReportRevisions.get(host) !== revision) return;
    keepPosition(host.closest('.traffic-view') || host, () => {
      host.innerHTML = '<h3>Printing</h3>' + html;
      const details = host.querySelector('[data-print-pages]');
      if (details) {
        details.open = printPagesOpen;
        details.addEventListener('toggle', () => { if (details.isConnected) printPagesOpen = details.open; });
      }
    });
  };
  const signIn = '<p class="traffic-small">Sign in as the messages owner through <a href="#calendar">Admin → Shul Messages</a> to see print requests.</p>';
  if (restoreCalendarSession()?.user?.role !== 'owner') { write(signIn); return; }
  write('<p class="traffic-small">Loading print requests…</p>');
  try {
    const value = await calendarRequest('/api/print-statistics?' + new URLSearchParams({ start:range.start, end:range.end, asOf:snapshot }));
    if (value.schemaVersion !== 1 || value.timezone !== 'America/New_York' || value.range?.start !== range.start || value.range?.end !== range.end || value.snapshotAt !== snapshot
      || !Number.isFinite(Date.parse(value.startedAt)) || !['complete','partial','not-tracked'].includes(value.coverage)
      || (value.coverage === 'not-tracked' ? value.requests !== null : !printCount(value.requests))
      || !Array.isArray(value.pages) || !value.pages.every(row => Object.hasOwn(PRINT_STATISTICS_PAGES,row.page) && (value.coverage === 'not-tracked' ? row.requests === null : printCount(row.requests)))
      || value.coverage !== 'not-tracked' && value.pages.reduce((total,row) => total+row.requests,0) !== value.requests) throw new Error('The print service did not return matching dates and counts.');
    const known = value.coverage !== 'not-tracked';
    const rows = value.pages.filter(row => row.requests > 0);
    const table = rows.length ? `<details class="traffic-message-details" data-print-pages><summary>By page</summary><div class="traffic-table-scroll"><table class="traffic-table"><thead><tr><th>Page</th><th class="traffic-figure">Print requests</th></tr></thead><tbody>${rows.map(row => `<tr><th scope="row">${escText(PRINT_STATISTICS_PAGES[row.page])}</th><td class="traffic-figure">${printNumber(row.requests)}</td></tr>`).join('')}</tbody></table></div></details>` : '';
    const coverage = value.coverage === 'not-tracked' ? ' These dates are before print tracking began.' : value.coverage === 'partial' ? ' Earlier time in these dates was not tracked.' : '';
    write(`<div class="traffic-print-total"><strong data-print-total>${printNumber(value.requests)}</strong><span>Print requests</span></div>
      ${known && value.requests === 0 ? '<p class="traffic-small">No print requests recorded for these dates.</p>' : ''}
      <p class="traffic-small">Counts use of Print or the browser’s print window. Completed printing and PDF saves cannot be confirmed.</p>
      <p class="traffic-small">Your excluded browsers and accounts are not counted. Tracking began ${escText(printStamp(value.startedAt))} New York time.${coverage}</p>${table}`);
  } catch (error) {
    if (error.status === 401 || error.status === 403) { write(signIn); return; }
    write(`<p class="traffic-small" role="status">Print statistics are unavailable. ${escText(error.message)} Use Refresh data to try again.</p>`);
  }
}
