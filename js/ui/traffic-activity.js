import { calendarRequest, restoreCalendarSession } from '../calendar/api.js';
import { escText } from '../util.js';
import { keepPosition } from './keep-position.js';

const messageActivityLabels = { signIns: 'Successful sign-ins', registrations: 'Viewing accounts created', announcementsPosted: 'Messages posted', announcementsEdited: 'Messages edited', announcementsDeleted: 'Messages deleted', announcementOpens: 'Message feed opens' };
const calendarActivityLabels = { eventsCreated: 'Calendar events added', eventsEdited: 'Calendar events edited', eventsDeleted: 'Calendar events deleted' };
let calendarHistoryOpen = false;

export async function renderTrafficActivity(host, range, snapshot) {
  const write = html => { if (host.isConnected) keepPosition(host.closest('.traffic-view') || host, () => {
    host.innerHTML = html;
    const history = host.querySelector('.traffic-calendar-history');
    if (history) {
      history.open = calendarHistoryOpen;
      history.addEventListener('toggle', () => { if (history.isConnected) calendarHistoryOpen = history.open; });
    }
  }); };
  const heading = '<h3>Shul Messages activity</h3>';
  const signIn = heading + '<p class="traffic-small">Sign in as the messages owner through <a href="#calendar">Admin → Shul Messages</a>, then return here to see private activity totals. Individual names and sign-in history remain under Message access.</p>';
  if (restoreCalendarSession()?.user?.role !== 'owner') { write(signIn); return; }
  write(heading + '<p class="traffic-small">Loading recorded activity…</p>');
  try {
    const params = new URLSearchParams({ start: range.start, end: range.end, asOf: snapshot });
    const value = await calendarRequest('/api/activity?' + params);
    if (value.schemaVersion !== 1 || value.timezone !== 'America/New_York' || value.range?.start !== range.start || value.range?.end !== range.end || value.snapshotAt !== snapshot) throw new Error('The activity service did not return the selected dates and snapshot.');
    if (!['complete', 'partial', 'not-tracked'].includes(value.coverage) || !Number.isFinite(Date.parse(value.startedAt))
      || ![...Object.keys(messageActivityLabels), ...Object.keys(calendarActivityLabels)].every(key => Number.isSafeInteger(value.counts?.[key]) && value.counts[key] >= 0)) throw new Error('Recorded activity counts are unavailable.');
    const started = new Date(value.startedAt).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });
    const known = value.coverage !== 'not-tracked';
    const counts = labels => `<dl class="traffic-activity-grid">${Object.entries(labels).map(([key, label]) => `<div><dt>${escText(label)}</dt><dd>${known ? Number(value.counts[key]).toLocaleString('en-US') : 'Not tracked'}</dd></div>`).join('')}</dl>`;
    write(`${heading}<p class="traffic-small">Owner-only activity for the selected New York dates and snapshot. Tracking began ${escText(started)}. Earlier activity is not included in these totals.${value.coverage === 'partial' ? ' These totals cover only the recorded part of this range.' : ''}</p>${counts(messageActivityLabels)}<details class="traffic-calendar-history"><summary>Earlier calendar activity</summary><p class="traffic-small">The calendar is paused. Recorded event totals remain available for the selected dates.</p>${counts(calendarActivityLabels)}</details><p class="traffic-small">Successful sign-ins include account creation and accepted invitations. Activity counts successful operations, including those from browsers excluded from page-view tracking. Reopening the message feed counts again; retries do not. Individual sign-in history is retained under Message access.</p>`);
  } catch (error) {
    if (error.status === 401 || error.status === 403) { write(signIn); return; }
    write(`${heading}<p class="traffic-small">Activity totals are unavailable. ${escText(error.message)} Use Refresh data to try again.</p>`);
  }
}
