import { calendarConfig, calendarSession, rememberedCalendarSession, calendarSessionWasCleared } from './calendar/api.js';
import { hasAccountPermission } from './account-permissions.js';
import { escAttr, escText } from './util.js';

const icons = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18"/>',
  messages: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/>',
  scheduleMessages: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9zM9 11h6m-6 4h6"/>',
  seating: '<path d="M5 12V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5M5 19v3m14-3v3M3 12h3v4h12v-4h3v7H3z"/>',
  yahrzeits: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18m7 5 2 2 4-4"/>',
  tv: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  access: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
};
const tasks = [
  ['calendar', 'Manage calendar', '/messages/?tab=calendar'],
  ['messages', 'Manage messages', '/messages/'],
  ['scheduleMessages', 'Schedule messages', '/texts/'],
  ['seating', 'Seating', '/seats/'],
  ['yahrzeits', 'Yahrzeit Calendar', '/yahrzeits/'],
  ['tv', 'Shul Screen View', '/tv/'],
  ['tv', 'Screen controls', '/tv/controls/'],
];
const icon = key => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key]}</svg>`;

/** Verify the active account without pinning a remembered login or opening private feeds. */
export function installHomeTools(main) {
  let token = '', user = null, pending = null, lastAttempt = 0, dialog = null, disposed = false;
  const currentToken = () => disposed || document.prerendering || new URLSearchParams(location.search).has('website-preview') ? '' : (calendarSession() || rememberedCalendarSession())?.token || '';
  const available = () => !!user && tasks.some(([key]) => hasAccountPermission(user, key));
  function clearDialog() {
    if (!dialog) return;
    const previous = dialog; dialog = null;
    previous.close(); previous.remove();
  }
  function paint() {
    const active = currentToken();
    if (active !== token) { pending?.abort(); pending = null; token = active; user = null; lastAttempt = 0; clearDialog(); }
    const button = main.querySelector('[data-home-tools]');
    if (button) button.hidden = !token || !available();
    if (!button || !available()) clearDialog();
    else if (dialog) drawDialog();
  }
  function row(key, label, href) {
    return `<a class="luach-tool-link" href="${escAttr(href)}">${icon(key)}<span>${escText(label)}</span><span class="luach-tool-arrow" aria-hidden="true">›</span></a>`;
  }
  function drawDialog() {
    if (!dialog || !user) return;
    const signature = JSON.stringify([user.name, user.role, user.permissions]);
    if (dialog.dataset.account === signature) return;
    dialog.dataset.account = signature;
    dialog.querySelector('[data-tools-person]').textContent = 'Signed in as ' + user.name + '.';
    dialog.querySelector('[data-tools-links]').innerHTML = tasks.filter(([key]) => hasAccountPermission(user, key)).map(([key, label, href]) => row(key, label, href)).join('')
      + (user.role === 'owner' ? `<div class="luach-tool-owner">${row('access', 'People & access', '/messages/?tab=calendar&access=1')}</div>` : '');
  }
  async function refresh(force = false) {
    paint();
    if (!token || disposed || document.visibilityState === 'hidden' || !main.querySelector('[data-home-tools]') || pending || !force && Date.now() - lastAttempt < 60000) return;
    const requested = token, abort = new AbortController(); pending = abort; lastAttempt = Date.now();
    const current = () => !disposed && !abort.signal.aborted && currentToken() === requested;
    try {
      const endpoint = await calendarConfig(); if (!endpoint || !current()) return;
      const response = await fetch(endpoint + '/api/session', {
        headers: { Authorization: 'Bearer ' + requested }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) throw new Error('Account unavailable');
      const result = await response.json();
      if (!result.user?.id || typeof result.user.name !== 'string' || !['owner', 'editor', 'viewer'].includes(result.user.role)) throw new Error('Invalid account');
      if (current()) user = result.user;
    } catch { if (current()) user = null; }
    finally { if (pending === abort) pending = null; if (!disposed) paint(); }
  }
  const click = async event => {
    const button = event.target.closest('[data-home-tools]');
    if (!button || !main.contains(button)) return;
    paint();
    if (!available() || dialog) return;
    // Permissions are already warmed on page opening; older snapshots are checked again.
    if (Date.now() - lastAttempt > 10000) await refresh(true);
    if (!available() || !main.contains(button)) return;
    main.querySelectorAll('dialog[open]').forEach(open => open.close());
    const view = document.createElement('dialog');
    view.className = 'luach-tools-dialog no-print'; view.setAttribute('aria-labelledby', 'home-tools-title');
    view.innerHTML = '<header><h2 id="home-tools-title">My tools</h2><button type="button" class="luach-tools-close" aria-label="Close">×</button></header><p data-tools-person></p><nav data-tools-links aria-label="Your tools"></nav>';
    document.body.append(view); dialog = view; drawDialog();
    view.querySelector('button').addEventListener('click', () => view.close());
    view.addEventListener('click', e => { if (e.target === view) { const box = view.getBoundingClientRect(); if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) view.close(); } });
    view.addEventListener('close', () => { if (dialog === view) dialog = null; view.remove(); main.querySelector('[data-home-tools]:not([hidden])')?.focus({ preventScroll: true }); }, { once: true });
    view.showModal(); view.querySelector('button').focus({ preventScroll: true });
  };
  const resume = () => { void refresh(true); };
  const storage = event => { if (calendarSessionWasCleared(event)) calendarSession(null); resume(); };
  main.addEventListener('click', click);
  const observer = new MutationObserver(() => { void refresh(); }); observer.observe(main, { childList: true, subtree: true });
  for (const name of ['focus', 'pageshow']) window.addEventListener(name, resume);
  window.addEventListener('storage', storage);
  for (const name of ['visibilitychange', 'prerenderingchange']) document.addEventListener(name, resume);
  const timer = setInterval(() => { void refresh(); }, 60000); void refresh();
  return () => {
    disposed = true; pending?.abort(); observer.disconnect(); clearInterval(timer); clearDialog(); main.removeEventListener('click', click);
    for (const name of ['focus', 'pageshow']) window.removeEventListener(name, resume);
    window.removeEventListener('storage', storage);
    for (const name of ['visibilitychange', 'prerenderingchange']) document.removeEventListener(name, resume);
    user = null; paint();
  };
}
