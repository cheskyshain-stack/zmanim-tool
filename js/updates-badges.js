import { combineAbortSignals } from './abort-signals.js';
import { calendarConfig, calendarSession, rememberedCalendarSession, calendarSessionWasCleared } from './calendar/api.js';

/** A passive, private count never opens the feed or marks messages read. */
export function installUpdatesBadges(main) {
  let token = '', unread = null, pending = null, lastAttempt = 0, disposed = false;
  const labels = new WeakMap();
  const currentToken = () => disposed || document.prerendering || new URLSearchParams(location.search).has('website-preview') ? '' : (calendarSession() || rememberedCalendarSession())?.token || '';
  function paint() {
    const next = currentToken();
    if (next !== token) { pending?.abort(); pending = null; token = next; unread = null; lastAttempt = 0; }
    for (const card of main.querySelectorAll('[data-community-calendar]')) {
      let badge = card.querySelector('[data-updates-home-unread]');
      if (!token || !(unread > 0)) {
        badge?.remove();
        if (labels.has(card)) { const label = labels.get(card); label == null ? card.removeAttribute('aria-label') : card.setAttribute('aria-label', label); labels.delete(card); }
        continue;
      }
      if (!labels.has(card)) labels.set(card, card.getAttribute('aria-label'));
      if (!badge) { badge = document.createElement('span'); badge.className = 'luach-updates-unread'; badge.dataset.updatesHomeUnread = ''; badge.setAttribute('aria-hidden', 'true'); card.insertBefore(badge, card.lastElementChild); }
      const value = unread > 99 ? '99+' : String(unread);
      if (badge.textContent !== value) badge.textContent = value;
      const label = `Shul Updates, ${unread} unread message${unread === 1 ? '' : 's'}`;
      if (card.getAttribute('aria-label') !== label) card.setAttribute('aria-label', label);
    }
  }
  async function refresh(force = false) {
    paint();
    if (!token || disposed || document.visibilityState !== 'visible' || !main.querySelector('[data-community-calendar]') || pending || !force && Date.now() - lastAttempt < 30000) return;
    const requested = token, controller = new AbortController(); pending = controller; lastAttempt = Date.now();
    const current = () => !disposed && !controller.signal.aborted && currentToken() === requested;
    try {
      const endpoint = await calendarConfig(); if (!endpoint || !current()) return;
      const response = await fetch(endpoint + '/api/announcements/status', { headers: { Authorization: 'Bearer ' + requested }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: combineAbortSignals([controller.signal, AbortSignal.timeout(10000)]) });
      if (!response.ok) throw new Error('Count unavailable');
      const value = await response.json();
      if (!Number.isSafeInteger(value.unread) || !Number.isSafeInteger(value.total) || value.unread < 0 || value.unread > value.total) throw new Error('Invalid count');
      if (current()) unread = value.unread;
    } catch { if (current()) unread = null; }
    finally { if (pending === controller) pending = null; if (!disposed) paint(); }
  }
  const resume = () => { void refresh(true); };
  const storage = event => { if (calendarSessionWasCleared(event)) calendarSession(null); resume(); };
  const observer = new MutationObserver(() => { void refresh(); }); observer.observe(main, { childList: true, subtree: true });
  for (const name of ['focus', 'pageshow']) window.addEventListener(name, resume);
  window.addEventListener('storage', storage);
  for (const name of ['visibilitychange', 'prerenderingchange']) document.addEventListener(name, resume);
  const timer = setInterval(() => { void refresh(); }, 30000); void refresh();
  return () => { disposed = true; pending?.abort(); observer.disconnect(); clearInterval(timer); for (const name of ['focus', 'pageshow']) window.removeEventListener(name, resume); window.removeEventListener('storage', storage); for (const name of ['visibilitychange', 'prerenderingchange']) document.removeEventListener(name, resume); unread = null; paint(); };
}
