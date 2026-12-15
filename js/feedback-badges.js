import { calendarConfig, calendarSession, calendarSessionWasCleared, rememberedCalendarSession } from './calendar/api.js';

const targets = '[data-site-info], [data-site-feedback], [data-feedback-view="inbox"], [data-home-tools], [data-tools-feedback]';
const interval = 60000;

/** Only verified aggregate counts live in memory. The form itself stays lazy-loaded. */
export function installFeedbackBadges(main) {
  let token = null, unread = null, pending = null, lastAttempt = 0, navigationTarget = null, disposed = false;
  const labels = new WeakMap();
  const ownerToken = () => {
    if (disposed || document.prerendering) return null;
    // A passive badge must not pin a remembered account into this tab.
    const session = calendarSession() || rememberedCalendarSession();
    return session?.user?.role === 'owner' ? session.token : null;
  };
  const checkAccount = () => {
    const current = ownerToken();
    if (current === token) return;
    pending?.abort(); pending = null;
    token = current; unread = null; lastAttempt = 0; navigationTarget = null;
  };
  const render = () => {
    checkAccount();
    main.querySelectorAll(targets).forEach(button => {
      let badge = button.querySelector('.site-feedback-count');
      if (!(unread > 0) || !token) {
        badge?.remove();
        if (labels.has(button)) {
          const original = labels.get(button);
          original === null ? button.removeAttribute('aria-label') : button.setAttribute('aria-label', original);
          labels.delete(button);
        }
        return;
      }
      if (!labels.has(button)) labels.set(button, button.getAttribute('aria-label'));
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'site-feedback-count'; badge.setAttribute('aria-hidden', 'true');
        button.insertBefore(badge, button.matches('[data-site-feedback],[data-home-tools],[data-tools-feedback]') ? button.lastElementChild : null);
      }
      const text = unread > 99 ? '99+' : String(unread);
      if (badge.textContent !== text) badge.textContent = text;
      const name = button.matches('[data-site-info]') ? 'Info' : button.matches('[data-home-tools]') ? 'My tools' : button.matches('[data-site-feedback],[data-tools-feedback]') ? 'Comments and suggestions' : 'Inbox';
      const label = `${name}, ${unread} unread suggestion${unread === 1 ? '' : 's'}`;
      if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
    });
  };
  const refresh = async (force = false) => {
    if (disposed) return;
    render();
    const nextTarget = main.querySelector('[data-home-tools],[data-tools-feedback]');
    if (navigationTarget !== nextTarget) {
      navigationTarget = nextTarget;
      if (nextTarget) { pending?.abort(); pending = null; lastAttempt = 0; }
    }
    if (!token || document.prerendering || document.visibilityState === 'hidden' || !main.querySelector(targets)) return;
    if (pending || (!force && Date.now() - lastAttempt < interval)) return;
    const requestedToken = token, abort = new AbortController();
    pending = abort; lastAttempt = Date.now();
    const current = () => !disposed && !abort.signal.aborted && ownerToken() === requestedToken;
    try {
      const endpoint = await calendarConfig();
      if (!current() || !endpoint) return;
      // Capture this account explicitly so a delayed settings request cannot switch users.
      const response = await fetch(endpoint + '/api/feedback/summary', {
        headers: { Authorization: 'Bearer ' + requestedToken }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok) throw Object.assign(new Error('Summary unavailable'), { status: response.status });
      const result = await response.json();
      if (!Number.isSafeInteger(result.total) || !Number.isSafeInteger(result.unread) || result.unread < 0 || result.unread > result.total) throw new Error('Invalid summary');
      if (current()) unread = result.unread;
    } catch (error) {
      if (current()) {
        unread = null;
        if (error.status === 401 && calendarSession()?.token === requestedToken) calendarSession(null);
      }
    } finally {
      if (pending === abort) pending = null;
      if (!disposed) render();
    }
  };
  const changed = () => { pending?.abort(); pending = null; lastAttempt = 0; void refresh(true); };
  const resume = () => { void refresh(true); };
  const storage = event => {
    if (calendarSessionWasCleared(event)) calendarSession(null);
    resume();
  };
  const observer = new MutationObserver(() => { void refresh(); });
  observer.observe(main, { childList: true, subtree: true });
  window.addEventListener('site-feedback-changed', changed);
  window.addEventListener('storage', storage);
  window.addEventListener('focus', resume);
  window.addEventListener('pageshow', resume);
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('prerenderingchange', resume);
  const timer = setInterval(() => { void refresh(); }, 30000);
  void refresh();
  return () => {
    disposed = true; pending?.abort(); observer.disconnect(); clearInterval(timer);
    window.removeEventListener('site-feedback-changed', changed);
    window.removeEventListener('storage', storage);
    window.removeEventListener('focus', resume);
    window.removeEventListener('pageshow', resume);
    document.removeEventListener('visibilitychange', resume);
    document.removeEventListener('prerenderingchange', resume);
    token = null; unread = null; render();
  };
}
