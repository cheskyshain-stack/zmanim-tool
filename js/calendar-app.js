import './account-presence.js';
import { resolveSettings } from './settings.js';
import { renderCalendar } from './ui/calendar-view.js';
import { refreshCalendarPhoneReminderWorker } from './ui/calendar-phone-reminders.js';
import { wireSecretDoor } from './ui/nav-helpers.js';
import { installPublicPrintTracking } from './print-tracking.js';

installPublicPrintTracking();

const calendarHost = document.getElementById('calendar-editor');
const calendarLink = new URLSearchParams(location.hash.slice(1));
const calendarSetupToken = calendarLink.get('setup') || '', calendarInviteToken = calendarLink.get('invite') || '';
const calendarQuery = new URLSearchParams(location.search);
const calendarCongregationPreview = calendarQuery.get('preview') === 'congregation';
// Management belongs to the verified My tools page, never the ordinary reading tabs.
const toolKey = window.frameElement?.dataset.homeToolKey || '';
const management = ['calendar','messages','access','feedback'].includes(toolKey) ? toolKey : '';
const ownerTool = !management && !calendarSetupToken && !calendarInviteToken
  ? calendarQuery.get('access') === '1' ? 'access' : calendarQuery.get('inbox') === '1' ? 'suggestions' : '' : '';
if (ownerTool) location.replace('/tools/?tool=' + ownerTool);
let disposeCalendar = null, reopening = false;
if (document.prerendering) document.addEventListener('prerenderingchange', event => {
  // A registration/reset link must use its own token, never the prepared signed-in feed.
  if (!location.hash) return;
  reopening = true; disposeCalendar?.();
  calendarHost.textContent = 'Opening Shul Updates…';
  event.stopImmediatePropagation(); location.reload();
}, { once: true });
// A one-time account token belongs only in the registration request body.
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
wireSecretDoor(document.querySelector('.cal-editor-header'), '/admin/');
const refreshReminders = () => refreshCalendarPhoneReminderWorker().catch(() => { /* The calendar can open while a reminder worker update is unavailable. */ });
if (document.prerendering) document.addEventListener('prerenderingchange', refreshReminders, { once: true });
else refreshReminders();
(async () => {
  if (ownerTool) return;
  try {
    const response = await fetch('/data/published.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error('Message settings could not be loaded. Reload to try again.');
    const config = await response.json();
    if (reopening) return;
    disposeCalendar = renderCalendar(calendarHost, resolveSettings(config.settings), null, { standalone: true, management, setupToken: calendarSetupToken, inviteToken: calendarInviteToken, googleReturnState: calendarLink.get('google-calendar') || '', congregationPreview: calendarCongregationPreview,
      onPageTitle: title => { document.querySelector('.cal-site-title').textContent = title; document.title = title + ' · Lakewood Commons'; },
      reminderDate: calendarQuery.get('simcha') || '', reminderEventId: calendarQuery.get('event') || '', reminderPost: calendarQuery.get('post') === '1',
      openMessages: calendarQuery.get('messages') === '1', updates: true, initialTab: calendarQuery.get('tab') === 'calendar' ? 'calendar' : 'messages' });
  } catch (error) { calendarHost.textContent = error.message || 'Shul Updates could not be loaded. Reload to try again.'; }
})();
