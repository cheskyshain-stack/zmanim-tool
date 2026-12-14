import { escAttr, escText } from '../util.js';
import { shulSessionExpiration } from '../session-expiration.js';
import { seatsRedirectProfile } from './access.js';
import { requireAccountAccess, watchAccountAccess } from '../account-access.js';
import { calendarSession, calendarSessionWasCleared, calendarRequest, restoreCalendarSession } from '../calendar/api.js';

export const SEATS_SESSION_KEY = 'lakewood-commons-seats-session-v1';
export const SEATS_UNLOCK_KEY = 'lakewood-commons-seats-unlock';
const seatsSessionKeys = {
  sessionKey: SEATS_SESSION_KEY,
  onlineKey: 'lakewood-commons-seats-online-session',
  unlockKey: SEATS_UNLOCK_KEY,
};
const yahrzeitSessionKeys = {
  sessionKey: 'lakewood-commons-yahrzeits-session-v1',
  onlineKey: 'lakewood-commons-yahrzeits-online-session',
};

export function seatsSessionValid(session, endpoint, now = Date.now()) {
  return Boolean(session?.version === 1 && typeof session.name === 'string' && session.name.trim()
    && session.endpoint === endpoint && Number.isFinite(session.expires) && session.expires > now
    && (!endpoint || /^[a-f0-9]{64}$/.test(session.token || '')));
}

function storedSession(sessionKey) {
  let raw = null;
  try { raw = localStorage.getItem(sessionKey); } catch { /* Try this tab's storage. */ }
  try { if (!raw) raw = sessionStorage.getItem(sessionKey); } catch { /* Use the current session in memory. */ }
  try { return JSON.parse(raw || 'null'); } catch { return null; }
}
function persist(session, { sessionKey, onlineKey, unlockKey }) {
  try { localStorage.setItem(sessionKey, JSON.stringify(session)); } catch { /* This visit still works. */ }
  try {
    if (unlockKey) sessionStorage.setItem(unlockKey, 'open');
    sessionStorage.setItem(sessionKey, JSON.stringify(session));
    if (session.token) sessionStorage.setItem(onlineKey, JSON.stringify(session));
  } catch { /* Keep the current session in memory. */ }
}
function clearSession({ sessionKey, onlineKey, unlockKey }, clearLocal) {
  if (clearLocal) try { localStorage.removeItem(sessionKey); } catch { /* The current view still locks. */ }
  try {
    sessionStorage.removeItem(onlineKey);
    sessionStorage.removeItem(sessionKey);
    if (unlockKey) sessionStorage.removeItem(unlockKey);
  } catch { /* The current view still locks. */ }
}

export async function seatsOpenSession(root, { title = 'Seats', intro = 'Sign in to open charts and name files.', scope = 'seats' } = {}) {
  const requireOnline = scope === 'yahrzeits';
  const keys = requireOnline ? yahrzeitSessionKeys : seatsSessionKeys;
  const { sessionKey, onlineKey } = keys;
  const savedSession = storedSession(sessionKey);
  let endpoint = '', configError = '', accounts = false, pinAccess = false;
  try {
    const response = await fetch('/data/seats-sync.json', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const config = await response.json();
    accounts = config.accounts === true; pinAccess = config.pinAccess === true && !requireOnline;
    if (config.endpoint) {
      const url = new URL(config.endpoint);
      if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error();
      endpoint = url.origin;
    }
  } catch { endpoint = savedSession?.endpoint || ''; configError = 'Could not connect to the website. Check your connection and try again.'; }
  if (accounts || savedSession?.account) {
    const permission = requireOnline ? 'yahrzeits' : 'seating';
    const account = requireOnline || !pinAccess || restoreCalendarSession() ? await requireAccountAccess(root, permission, { quiet: pinAccess }) : null;
    if (!account && !pinAccess) return null;
    if (account) {
      const session = { version: 1, account: true, name: account.user.name, token: account.token, expires: account.expires, endpoint };
      if (!requireOnline && await seatsRedirectProfile(session.name)) return null;
      persist(session, keys); document.body.classList.remove('seats-locked');
      const auth = seatsWatchSession(session, keys);
      const stopAccessWatch = watchAccountAccess(root, permission, account, () => auth.lock());
      const accountChanged = event => { if (calendarSessionWasCleared(event)) auth.lock(); };
      window.addEventListener('storage', accountChanged);
      const check = () => { if (calendarSession()?.token !== account.token) auth.lock(); };
      window.addEventListener('focus', check);
      return { ...auth, signOut: async () => {
        stopAccessWatch();
        try { await calendarRequest('/api/session', { method: 'DELETE' }); } catch { /* Local sign-out still works offline. */ }
        calendarSession(null); auth.lock();
      } };
    }
  }
  if (requireOnline && !endpoint) throw new Error(configError || 'The shared yahrzeit calendar is unavailable. Reload to try again.');
  let session = savedSession?.account ? null : savedSession, profile = session?.name || '';
  try {
    const saved = JSON.parse(localStorage.getItem('lakewood-commons-seats-shared-v1') || 'null');
    if (!requireOnline && !profile && typeof saved?.profile === 'string') profile = saved.profile;
  } catch { /* The entry form works without local storage. */ }
  try {
    if (!session) {
      const previous = JSON.parse(sessionStorage.getItem(onlineKey) || 'null');
      if (previous?.endpoint === endpoint && previous.expires > Date.now()) session = { ...previous, version: 1 };
      // Retain an already unlocked offline visit while migrating to timed sign-in.
      else if (!endpoint && !configError && sessionStorage.getItem(SEATS_UNLOCK_KEY) === 'open') session = { version: 1, name: profile || 'Organizer', endpoint, expires: shulSessionExpiration(Date.now()) };
    }
  } catch { /* A malformed old session returns to the entry form. */ }
  if (pinAccess && session) {
    try {
      const response = await fetch(endpoint + '/api/info', { headers: { Authorization: 'Bearer ' + session.token }, cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || result.pinAccess !== true) session = null;
      else session = { ...session, name: result.name, expires: result.expires };
    } catch { session = null; }
  }
  if (!seatsSessionValid(session, endpoint)) {
    document.body.classList.add('seats-locked');
    root.innerHTML = `<section class="seats-lock no-print"><img class="seats-lock-photo" src="/assets/shul-240.jpg" alt="" width="240" height="141"><h1>${escText(title)}</h1><p>${escText(intro)}</p><form id="seats-unlock"><label for="seats-name">Your name</label><input id="seats-name" name="name" value="${escAttr(profile)}" maxlength="60" autocomplete="name" required><label for="seats-pin">PIN</label><input id="seats-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{${requireOnline ? '6,8' : '4,8'}}" maxlength="8" autocomplete="off" required aria-describedby="pin-message"><button class="primary" type="submit">Open ${escText(title)}</button><p id="pin-message" role="status" aria-live="polite"></p></form>${pinAccess ? '<p class="field-note">PIN sign-in is limited to approved seating organizers.</p><p><a href="/messages/?return=%2Fseats%2F">Sign in with your shul account</a></p>' : ''}</section>`;
    if (configError) root.querySelector('#pin-message').textContent = configError;
    session = await new Promise(resolve => root.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const button = root.querySelector('[type=submit]'), message = root.querySelector('#pin-message');
      button.disabled = true; message.textContent = '';
      try {
        if (configError) { location.reload(); return; }
        const name = root.querySelector('#seats-name').value.trim(), pin = root.querySelector('#seats-pin').value;
        if (!name) throw new Error('Enter your name.');
        let result;
        if (endpoint) {
          const response = await fetch(endpoint + '/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requireOnline ? { name, pin, scope } : { name, pin }), cache: 'no-store' });
          result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Sign-in failed. Try again.');
        } else {
          if (!crypto.subtle) throw new Error('Open this page over HTTPS to check the PIN.');
          const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pin + 'lakewood-commons/seats/v1'));
          const hash = [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
          if (hash !== 'c5eebef6b017a917b05502fb6016a9dadfd75f31b2e48aa445175a5827a6cc55') throw new Error('That PIN did not match. Try again.');
          result = { name, expires: shulSessionExpiration(Date.now()) };
        }
        if (!requireOnline && await seatsRedirectProfile(name)) { resolve(null); return; }
        resolve({ ...result, name: result.name || name, endpoint, version: 1 });
      } catch (error) {
        message.textContent = error instanceof TypeError || error instanceof SyntaxError ? 'Could not connect. Check your connection and try again.' : error.message;
        root.querySelector('#seats-pin').focus({ preventScroll: true });
      } finally { button.disabled = false; }
    }));
  }
  if (!session) return null;
  persist(session, keys); document.body.classList.remove('seats-locked');
  const auth = seatsWatchSession(session, keys);
  if (!pinAccess) return auth;
  return { ...auth, signOut: async () => {
    try { await fetch(endpoint + '/api/session', { method: 'DELETE', headers: { Authorization: 'Bearer ' + session.token }, cache: 'no-store' }); } catch { /* Local sign-out still works offline. */ }
    auth.lock();
  } };
}

function seatsWatchSession(session, keys) {
  let expired = false, timer, onLock = () => location.reload();
  const lock = (clear = true) => {
    if (expired) return;
    expired = true; clearTimeout(timer);
    clearSession(keys, clear);
    onLock();
  };
  const check = () => {
    if (expired) return;
    const remaining = session.expires - Date.now();
    if (remaining <= 0) { lock(); return; }
    clearTimeout(timer); timer = setTimeout(check, remaining);
  };
  window.addEventListener('storage', event => {
    if (event.key !== keys.sessionKey || expired) return;
    let other = null;
    try { other = JSON.parse(event.newValue || 'null'); } catch { /* A malformed replacement requires sign-in. */ }
    if (!other || other.name !== session.name || other.token !== session.token || other.expires !== session.expires || other.endpoint !== session.endpoint) lock(false);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.addEventListener('pageshow', check);
  check();
  return { session, lock, onLock: callback => { onLock = callback; } };
}
