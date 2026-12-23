import { combineAbortSignals } from './abort-signals.js';
import { calendarConfig, calendarSession, rememberedCalendarSession } from './calendar/api.js';

/** A visible signed-in page reports only its account's latest visit, never a page history. */
export function installAccountPresence() {
  if (typeof window === 'undefined' || location.protocol === 'file:' || window.top !== window) return () => {};
  let stopped = false, timer = null, pending = null, token = '', lastSent = 0;
  const session = () => calendarSession() || rememberedCalendarSession();
  const visible = () => !stopped && !document.prerendering && document.visibilityState === 'visible'
    && !new URLSearchParams(location.search).has('website-preview')
    && !['setup', 'invite'].some(key => new URLSearchParams(location.hash.slice(1)).has(key));
  const schedule = () => { clearTimeout(timer); if (visible() && session()) timer = setTimeout(check, Math.max(1000, 60000 - (Date.now() - lastSent))); };
  async function check() {
    clearTimeout(timer);
    const current = session()?.token || '';
    if (current !== token) { pending?.abort(); pending = null; token = current; lastSent = 0; }
    if (!token || !visible()) { pending?.abort(); pending = null; return; }
    if (pending) return;
    if (Date.now() - lastSent < 60000) { schedule(); return; }
    const requested = token, abort = new AbortController(); pending = abort; lastSent = Date.now();
    const active = () => visible() && !abort.signal.aborted && session()?.token === requested;
    try {
      const endpoint = await calendarConfig();
      if (!endpoint || !active()) return;
      await fetch(endpoint + '/api/presence', { method: 'POST', headers: { Authorization: 'Bearer ' + requested, 'Content-Type': 'application/json' }, body: '{}', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: combineAbortSignals([abort.signal, AbortSignal.timeout(10000)]) });
    } catch { /* Activity recording must never prevent opening or using the website. */ }
    finally { if (pending === abort) pending = null; schedule(); }
  }
  for (const name of ['focus', 'pageshow', 'storage', 'popstate']) window.addEventListener(name, check);
  for (const name of ['visibilitychange', 'prerenderingchange']) document.addEventListener(name, check);
  const stop = () => {
    stopped = true; clearTimeout(timer); pending?.abort();
    for (const name of ['focus', 'pageshow', 'storage', 'popstate']) window.removeEventListener(name, check);
    for (const name of ['visibilitychange', 'prerenderingchange']) document.removeEventListener(name, check);
    window.removeEventListener('pagehide', hide);
  };
  const hide = event => { if (event.persisted) { clearTimeout(timer); pending?.abort(); pending = null; } else stop(); };
  window.addEventListener('pagehide', hide);
  void check(); return stop;
}

installAccountPresence();
