import { calendarConfig, calendarSession, rememberedCalendarSession, restoreCalendarSession } from './calendar/api.js';
import { turnOffCalendarPhoneReminders } from './ui/calendar-phone-reminders.js';

/** Use the existing shared sign-out only after an explicit Info action. */
export async function signOutSiteAccount(expectedToken) {
  if ((calendarSession() || rememberedCalendarSession())?.token !== expectedToken) return;
  const session = restoreCalendarSession();
  if (!session || session.token !== expectedToken) return;
  try { await turnOffCalendarPhoneReminders(); } catch { /* Sign-out still ends the session. */ }
  try {
    const endpoint = await calendarConfig();
    if (calendarSession()?.token !== expectedToken) return;
    if (endpoint) await fetch(endpoint + '/api/session', { method: 'DELETE', headers: { Authorization: 'Bearer ' + expectedToken }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
  } catch { /* Remove this tab's local sign-in even while offline. */ }
  if (calendarSession()?.token !== expectedToken) return;
  calendarSession(null);
  // Storage events reach the other tabs automatically. Refresh this page's tools and badges too.
  window.dispatchEvent(new Event('storage'));
}
