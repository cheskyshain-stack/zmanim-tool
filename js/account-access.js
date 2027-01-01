import { calendarRequest, calendarSession, restoreCalendarSession } from './calendar/api.js';
import { hasSessionPermission } from './account-permissions.js';
import { escText, escAttr } from './util.js';

export const accountSignInLink = path => '/messages/?return=' + encodeURIComponent(path);
export const accountReturnPath = value => ['/', '/donate/', '/tools/', '/messages/forwarded/', '/billing/', '/office-demo/', '/seats/', '/texts/', '/yahrzeits/', '/tv/', '/tv/controls/', '/lectures/manage/', '/lectures/statistics/'].includes(value) ? value : '';
const toolAccess = (user,permission) => permission === 'owner' ? user?.role === 'owner' : hasSessionPermission(user,permission);

/** Discard the old private view before checking a changed account. A valid new
 * account needs an explicit reload, rather than inheriting the old tool state. */
export function resetAccountAccess(root, permission) {
  root.innerHTML = `<section class="account-gate"><h2>Reopen this tool</h2><p>Your access changed. Reload this page to continue with your current account.</p><a href="${escAttr(location.pathname + (location.search || ''))}" target="_self">Reload this page</a></section>`;
  void requireAccountAccess(root, permission);
}

/** Validate the shared account before opening a delegated tool. Never trust stored switches. */
export async function requireAccountAccess(root, permission, { quiet = false } = {}) {
  const path = location.pathname;
  const show = (title, message, action = 'Open Shul Updates', href = '/messages/') => {
    if (quiet) return;
    root.innerHTML = `<section class="account-gate"><h2>${escText(title)}</h2><p>${escText(message)}</p><a href="${href}">${escText(action)}</a></section>`;
  };
  const session = restoreCalendarSession();
  if (!session) { show('Sign in', 'Use your shul account to open this tool.', 'Sign in', accountSignInLink(path)); return null; }
  try {
    const info = await calendarRequest('/api/session');
    if (calendarSession()?.token !== session.token) return null;
    const current = { ...session, ...info };
    calendarSession(current);
    if (!toolAccess(info.user, permission)) { show('Access needed', permission === 'owner' ? 'Only the shul administrator can open this page.' : 'Please ask the shul administrator to give your account access to this tool.'); return null; }
    return current;
  } catch (error) {
    if (error.status === 401) show('Sign in', 'Your session has ended.', 'Sign in', accountSignInLink(path));
    else {
      show('Could not check access', 'Check your connection and try again.', 'Try again', path);
    }
    return null;
  }
}

/** Recheck delegated tools on return and while open. A revoked tool keeps no active view. */
export function watchAccountAccess(root, permission, account, onLost) {
  let stopped = false, checking = false;
  const stop = () => { stopped = true; clearInterval(timer); window.removeEventListener('focus', check); window.removeEventListener('storage', check); document.removeEventListener('visibilitychange', check); };
  const lost = () => { stop(); if (onLost) onLost(); else resetAccountAccess(root, permission); };
  const check = async () => {
    if (stopped || checking || document.hidden) return;
    if (calendarSession()?.token !== account.token) { lost(); return; }
    checking = true;
    try {
      const info = await calendarRequest('/api/session');
      if (!stopped && (calendarSession()?.token !== account.token || !toolAccess(info.user, permission))) lost();
    } catch (error) { if (!stopped && (calendarSession()?.token !== account.token || [401,403].includes(error.status))) lost(); }
    finally { checking = false; }
  };
  const timer = setInterval(check, 30000);
  window.addEventListener('focus', check); window.addEventListener('storage', check); document.addEventListener('visibilitychange', check);
  return stop;
}
