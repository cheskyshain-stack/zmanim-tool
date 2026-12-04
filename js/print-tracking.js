import { calendarConfig, calendarSession, rememberedCalendarSession } from './calendar/api.js';
import { publicPrintPage } from './print-statistics.js';

let printTrackingInstalled = false, activePublicPrint = null;
function printDeviceExcluded() {
  try { if (localStorage.getItem('zmanim-nocount')) return true; }
  catch { return true; }
  return [calendarSession(), rememberedCalendarSession()].some(session => session?.user?.role === 'owner' || session?.user?.statisticsExcluded === true);
}
function trackedPrintPage() {
  if (location.protocol !== 'https:' || location.hostname !== 'baismedrashoflakewoodcommons.org' || document.prerendering || document.visibilityState === 'hidden') return null;
  const original = performance.getEntriesByType('navigation')[0]?.name || location.href;
  for (const address of [location.href, original]) {
    const url = new URL(address);
    if (url.searchParams.has('website-preview')) return null;
    const hash = new URLSearchParams(url.hash.slice(1));
    if (hash.has('setup') || hash.has('invite')) return null;
  }
  const page = publicPrintPage(location.pathname);
  if (page === '/messages/' && !document.querySelector('.cal-announcement-feed')) return null;
  return page;
}
async function sendPrintRequest(record, retry = true) {
  try {
    if (printDeviceExcluded()) return;
    const endpoint = await calendarConfig();
    if (!endpoint || printDeviceExcluded()) return;
    const session = calendarSession() || rememberedCalendarSession();
    const response = await fetch(endpoint + '/api/print-request', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: 'Bearer ' + session.token } : {}) },
      body: JSON.stringify(record), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', keepalive: true,
    });
    if (response.status >= 500 && retry) setTimeout(() => sendPrintRequest(record, false), 2000);
  } catch { if (retry) setTimeout(() => sendPrintRequest(record, false), 2000); }
}
function countPublicPrint() {
  try {
    if (activePublicPrint) return;
    const page = trackedPrintPage();
    if (!page || printDeviceExcluded()) return;
    activePublicPrint = { id: crypto.randomUUID(), page };
    // Never wait for statistics before opening the native print window.
    void sendPrintRequest(activePublicPrint);
  } catch { /* Statistics must never prevent printing. */ }
}
export function installPublicPrintTracking() {
  if (printTrackingInstalled) return;
  printTrackingInstalled = true;
  window.addEventListener('beforeprint', countPublicPrint);
  window.addEventListener('afterprint', () => { activePublicPrint = null; });
}
export function beginPublicPrintRequest() {
  installPublicPrintTracking();
  activePublicPrint = null;
  countPublicPrint();
}
