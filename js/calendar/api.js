import { awaitWithSignal } from '../abort-signals.js';

const CALENDAR_SESSION_KEY = 'lakewood-commons-calendar-session-v1';
let calendarEndpoint = null;
let calendarConfigPending = null;

export async function calendarConfig() {
  if (calendarEndpoint !== null) return calendarEndpoint;
  if (location.protocol === 'file:') return '';
  if (calendarConfigPending) return calendarConfigPending;
  const timeout = AbortSignal.timeout(10000);
  const pending = (async () => {
    try {
      const response = await awaitWithSignal(fetch('/data/calendar.json', { cache: 'no-cache', signal:timeout }), timeout);
      if (!response.ok) throw new Error('Calendar connection settings could not be loaded. Try again.');
      let value;
      try { value = await awaitWithSignal(response.json(), timeout); }
      catch (error) { if (timeout.aborted) throw error; throw new Error('Calendar connection settings are invalid.'); }
      if (!value || typeof value.endpoint !== 'string') throw new Error('Calendar connection settings are invalid.');
      if (value.endpoint) {
        const url = new URL(value.endpoint);
        if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) throw new Error('The calendar requires a secure connection.');
        if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Calendar connection settings are invalid.');
      }
      calendarEndpoint = value.endpoint.replace(/\/$/, '');
      return calendarEndpoint;
    } catch (error) {
      if (timeout.aborted) throw new Error('Calendar connection settings timed out. Try again.');
      throw error;
    }
  })();
  calendarConfigPending = pending;
  const done = () => { if (calendarConfigPending === pending) calendarConfigPending = null; };
  pending.then(done, done);
  return pending;
}

function storedCalendarSession(storage) {
  try { return JSON.parse(window[storage].getItem(CALENDAR_SESSION_KEY) || 'null'); }
  catch { return null; }
}

function validCalendarSession(session) {
  return session?.expires > Date.now() && /^[a-f0-9]{64}$/.test(session.token || '') ? session : null;
}

export function calendarSession(value) {
  const current = storedCalendarSession('sessionStorage');
  if (value === undefined) return validCalendarSession(current);
  const saved = value ? JSON.stringify(value) : null;
  if (value?.user?.statisticsExcluded || value?.user?.role === 'owner') {
    try { localStorage.setItem('zmanim-nocount', '1'); } catch { /* Account exclusions still apply on the server. */ }
  }
  try { saved ? sessionStorage.setItem(CALENDAR_SESSION_KEY, saved) : sessionStorage.removeItem(CALENDAR_SESSION_KEY); }
  catch { if (saved) throw new Error('Allow session storage to sign in to the calendar.'); }
  try {
    if (saved) localStorage.setItem(CALENDAR_SESSION_KEY, saved);
    else if (current?.token && storedCalendarSession('localStorage')?.token === current.token) localStorage.removeItem(CALENDAR_SESSION_KEY);
  } catch { /* Storage restrictions still allow a session in this tab. */ }
  return value;
}

export function restoreCalendarSession() {
  const current = calendarSession();
  if (current) return current;
  const remembered = validCalendarSession(storedCalendarSession('localStorage'));
  if (!remembered) return null;
  // Pin requests in this tab to this account, even if another tab signs in later.
  try { sessionStorage.setItem(CALENDAR_SESSION_KEY, JSON.stringify(remembered)); }
  catch { return null; }
  return remembered;
}

export function rememberedCalendarSession() {
  return validCalendarSession(storedCalendarSession('localStorage'));
}

export function calendarSessionWasCleared(event) {
  if (event.key !== CALENDAR_SESSION_KEY || event.newValue !== null || !event.oldValue) return false;
  const token = storedCalendarSession('sessionStorage')?.token;
  try { return !!token && event.storageArea === localStorage && JSON.parse(event.oldValue)?.token === token; }
  catch { return false; }
}

export async function calendarRequest(path, { method = 'GET', body, signal } = {}) {
  const token = calendarSession()?.token || '', deadline = signal || AbortSignal.timeout(20000);
  const encoded = body ? JSON.stringify(body) : undefined;
  const sameActor = () => {
    if ((calendarSession()?.token || '') !== token) throw new DOMException('Your sign-in changed. Please try again.', 'AbortError');
  };
  if (deadline.aborted) throw deadline.reason;
  let endpoint;
  try { endpoint = await awaitWithSignal(calendarConfig(), deadline); }
  catch (error) { sameActor(); throw error; }
  sameActor();
  if (!endpoint) throw new Error('Shared calendar accounts have not been connected yet.');
  let response, value;
  try {
    response = await awaitWithSignal(fetch(endpoint + path, { method, signal:deadline,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body:encoded } : {}), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }), deadline);
    sameActor();
    try { value = await awaitWithSignal(response.json(), deadline); }
    catch (error) { if (deadline.aborted) throw error; throw new Error('The calendar service returned an unreadable response. Try again.'); }
    sameActor();
  } catch (error) { sameActor(); throw error; }
  if (!response.ok) {
    if (response.status === 401 && method === 'GET' && token && storedCalendarSession('sessionStorage')?.token === token) calendarSession(null);
    throw Object.assign(new Error(value?.error || 'The calendar request could not be completed.'), { status: response.status });
  }
  return value;
}
