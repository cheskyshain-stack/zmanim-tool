import { calendarRequest, restoreCalendarSession } from '../calendar/api.js';
import { escText } from '../util.js';
import { keepPosition } from './keep-position.js';

const messageOperationLabels = { signIns: 'Account sign-ins', registrations: 'Accounts created', announcementsEdited: 'Messages edited', announcementsDeleted: 'Messages deleted' };
const calendarActivityLabels = { eventsCreated: 'Calendar events added', eventsEdited: 'Calendar events edited', eventsDeleted: 'Calendar events deleted' };
const trafficActivityRequests = new WeakMap();
const trafficActivityPanels = new Map();
const audienceCount = value => Number.isSafeInteger(value) && value >= 0;
const audienceNumber = value => audienceCount(value) ? value.toLocaleString('en-US') : 'Not recorded';
const audienceStamp = value => new Date(value).toLocaleString('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

export function trafficAudienceSummary(value) {
  const audience = value.audience;
  const valid = audience && Number.isFinite(Date.parse(audience.startedAt))
    && ['complete', 'partial', 'not-tracked'].includes(audience.coverage)
    && (audience.coverage === 'not-tracked' ? audience.visitors === null && audience.opens === null
      : audienceCount(audience.visitors) && audienceCount(audience.opens) && audience.visitors <= audience.opens);
  const known = valid && audience.coverage !== 'not-tracked';
  const card = (label, number, detail, primary = false) => `<section class="traffic-total${primary ? ' traffic-total-primary' : ''}">
    <span class="traffic-total-label">${label}</span><strong class="traffic-total-n">${audienceNumber(number)}</strong><p>${detail}</p></section>`;
  const note = !valid ? 'Separate visitor counts are not available yet. Use Refresh data to check again.'
    : audience.coverage === 'complete' ? ''
    : `Visitor tracking started ${audienceStamp(audience.startedAt)} New York time. Earlier opens included your activity and cannot be separated.${known ? ' Visitor totals cover only the recorded part of these dates.' : ''}`;
  return `<h3>Shul Messages</h3><p class="traffic-small">Your accounts are excluded from visitor and open counts.</p>
    <div class="traffic-totals traffic-audience-grid">
      ${card('Message visitors', known ? audience.visitors : null, 'Each signed-in account counts once, across devices.', true)}
      ${card('Message opens', known ? audience.opens : null, 'Includes repeat opens by those visitors.')}
      ${card('Messages posted', value.coverage === 'not-tracked' ? null : value.counts.announcementsPosted, 'Messages added during the selected dates.')}
    </div>${note ? `<p class="traffic-small traffic-audience-note">${escText(note)}</p>` : ''}`;
}

export async function renderTrafficActivity(host, range, snapshot) {
  const revision = (trafficActivityRequests.get(host) || 0) + 1;
  trafficActivityRequests.set(host, revision);
  const write = html => {
    if (!host.isConnected || trafficActivityRequests.get(host) !== revision) return;
    keepPosition(host.closest('.traffic-view') || host, () => {
      host.innerHTML = html;
      host.querySelectorAll('[data-message-statistics-panel]').forEach(panel => {
        panel.open = trafficActivityPanels.get(panel.dataset.messageStatisticsPanel) || false;
        panel.addEventListener('toggle', () => {
          if (panel.isConnected) trafficActivityPanels.set(panel.dataset.messageStatisticsPanel, panel.open);
        });
      });
    });
  };
  const heading = '<h3>Shul Messages</h3>';
  const signIn = heading + '<p class="traffic-small">Sign in as the messages owner through <a href="#calendar">Admin → Shul Messages</a> to see message visitors. Your saved account works here too.</p>';
  if (restoreCalendarSession()?.user?.role !== 'owner') { write(signIn); return; }
  write(heading + '<p class="traffic-small">Loading message visitors…</p>');
  try {
    const params = new URLSearchParams({ start: range.start, end: range.end, asOf: snapshot });
    const value = await calendarRequest('/api/activity?' + params);
    if (value.schemaVersion !== 1 || value.timezone !== 'America/New_York' || value.range?.start !== range.start || value.range?.end !== range.end || value.snapshotAt !== snapshot) throw new Error('The activity service did not return the selected dates and snapshot.');
    if (!['complete', 'partial', 'not-tracked'].includes(value.coverage) || !Number.isFinite(Date.parse(value.startedAt))
      || ![...Object.keys(messageOperationLabels), ...Object.keys(calendarActivityLabels), 'announcementsPosted', 'announcementOpens'].every(key => audienceCount(value.counts?.[key]))) throw new Error('Recorded activity counts are unavailable.');
    const counts = labels => `<dl class="traffic-activity-grid">${Object.entries(labels).map(([key, label]) => `<div><dt>${label}</dt><dd>${audienceNumber(value.coverage === 'not-tracked' ? null : value.counts[key])}</dd></div>`).join('')}</dl>`;
    const legacy = audienceCount(value.audience?.unattributedOpens) && value.audience.unattributedOpens > 0
      ? `<p class="traffic-small">Earlier feed opens: <strong>${audienceNumber(value.audience.unattributedOpens)}</strong>. These include your activity and cannot be assigned to individual accounts.</p>` : '';
    write(`${trafficAudienceSummary(value)}<details class="traffic-message-details" data-message-statistics-panel="operations"><summary>More message statistics</summary>
      <p class="traffic-small">Account operations below include your own accounts. Sign-in history is under Message access.</p>
      ${counts(messageOperationLabels)}${legacy}
      <p class="traffic-small">Operation tracking began ${escText(audienceStamp(value.startedAt))} New York time.${value.coverage === 'partial' ? ' These dates include time before operation tracking began.' : ''}</p>
      <details class="traffic-calendar-history" data-message-statistics-panel="calendar"><summary>Earlier calendar activity</summary>${counts(calendarActivityLabels)}</details>
    </details>`);
  } catch (error) {
    if (error.status === 401 || error.status === 403) { write(signIn); return; }
    write(`${heading}<p class="traffic-small">Message visitor totals are unavailable. ${escText(error.message)} Use Refresh data to try again.</p>`);
  }
}
