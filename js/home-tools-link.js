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
  return user.role === 'owner' || (user.permissions ? Object.values(user.permissions).some(value => value === true) : user.role === 'editor');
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
