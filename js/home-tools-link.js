// A saved sign-in is only a hint for this public link. The tools still verify access.
export function homeToolsLinkHint() {
  if (document.prerendering || location.protocol === 'file:' || new URLSearchParams(location.search).has('website-preview')) return false;
  const read = storage => {
    try {
      const saved = JSON.parse(window[storage].getItem('lakewood-commons-calendar-session-v1') || 'null');
      return saved?.expires > Date.now() && /^[a-f0-9]{64}$/.test(saved.token || '') ? saved : null;
    } catch { return null; }
  };
  const user = (read('sessionStorage') || read('localStorage'))?.user;
  if (!user || !['owner','editor','viewer'].includes(user.role)) return false;
  return user.role === 'owner' || (user.permissions ? Object.entries(user.permissions).some(([key,value]) => key !== 'phoneBook' && value === true) : user.role === 'editor');
}

// Embedded separately from the public clock, before the full application modules run.
export function startHomeToolsLink() {
  if (location.pathname !== '/') return;
  const main = document.getElementById('main');
  if (!main?.matches('.is-home')) return;
  const paint = () => {
    const link = main.querySelector('[data-home-tools]');
    if (link) link.hidden = !homeToolsLinkHint();
  };
  const earlyNavigate = event => {
    const link = event.target.closest?.('a[data-home-tools]');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || link.target || link.hasAttribute('download')) return;
    try {
      const url = location.pathname + location.search;
      let before = history.state?.luachNavigation;
      if (!before || before.url !== url) {
        before = { id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), url, depth: 0, back: [] };
        history.replaceState({ ...history.state, luachNavigation: before }, '', location.href);
      }
      sessionStorage.setItem('luachNavigationTransfer', JSON.stringify({ to: '/tools/', before, expires: Date.now() + 60000 }));
    } catch { /* The ordinary link remains available when storage is blocked. */ }
  };
  main.addEventListener('click', earlyNavigate);
  window.addEventListener('luach-navigation-ready', () => main.removeEventListener('click', earlyNavigate), { once: true });
  const events = ['pageshow','focus','storage'];
  for (const name of events) window.addEventListener(name,paint);
  document.addEventListener('visibilitychange',paint);
  main._stopHomeToolsLink = () => {
    for (const name of events) window.removeEventListener(name,paint);
    document.removeEventListener('visibilitychange',paint);
    main._stopHomeToolsLink = null;
  };
  paint();
}
