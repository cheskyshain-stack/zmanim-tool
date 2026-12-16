const PAGE_NAVIGATION_KEY = 'luachNavigation';
const pageNavigationURL = () => location.pathname + location.search;
const pageNavigationId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

/** Keep logical Back links in the same browser history used by Back and Forward. */
export function pageNavigationSnapshot() {
  const url = pageNavigationURL(), old = history.state?.[PAGE_NAVIGATION_KEY];
  if (!old || old.url !== url || !Number.isSafeInteger(old.depth) || !Array.isArray(old.back)) {
    let transfer;
    try {
      transfer = JSON.parse(sessionStorage.getItem('luachNavigationTransfer') || 'null');
      sessionStorage.removeItem('luachNavigationTransfer');
    } catch { /* Direct links still have a logical Back destination without storage. */ }
    const before = transfer?.to === url && transfer.expires > Date.now() && Number.isSafeInteger(transfer.before?.depth) && Array.isArray(transfer.before.back) ? transfer.before : null;
    const back = before ? [...before.back, { id: before.id, url: before.url, depth: before.depth }].slice(-64) : [];
    history.replaceState({ ...history.state, [PAGE_NAVIGATION_KEY]: { id: pageNavigationId(), url, depth: before ? before.depth + 1 : 0, back } }, '', location.href);
  }
  return { url, state: history.state };
}

export function pushPageNavigation(url, extra = {}) {
  const before = pageNavigationSnapshot().state[PAGE_NAVIGATION_KEY];
  const back = [...before.back, { id: before.id, url: before.url, depth: before.depth }].slice(-64);
  history.pushState({ ...extra, [PAGE_NAVIGATION_KEY]: { id: pageNavigationId(), url, depth: before.depth + 1, back } }, '', url);
  window.dispatchEvent(new Event('luach-navigation-change'));
}

export function replacePageNavigation(url, extra = {}) {
  const before = pageNavigationSnapshot().state[PAGE_NAVIGATION_KEY];
  history.replaceState({ ...history.state, ...extra, [PAGE_NAVIGATION_KEY]: { ...before, url } }, '', url);
  window.dispatchEvent(new Event('luach-navigation-change'));
}

export function backToPageNavigation(url) {
  const current = pageNavigationSnapshot().state[PAGE_NAVIGATION_KEY];
  const destination = new URL(url, location.href);
  const target = current.back.findLast(entry => {
    const candidate = new URL(entry.url, location.href);
    return candidate.pathname === destination.pathname && candidate.searchParams.get('website-preview') === destination.searchParams.get('website-preview')
      && (destination.pathname !== '/tools/' || candidate.searchParams.get('tool') === destination.searchParams.get('tool'));
  });
  if (target) { history.go(target.depth - current.depth); return target.id; }
  replacePageNavigation(url, { homeToolView: null });
  return null;
}

export function restorePageNavigation(snapshot) {
  const current = history.state?.[PAGE_NAVIGATION_KEY], previous = snapshot.state?.[PAGE_NAVIGATION_KEY];
  if (current && previous && current.id !== previous.id && current.depth !== previous.depth) {
    history.go(previous.depth - current.depth); return previous.id;
  }
  history.replaceState(snapshot.state, '', snapshot.url);
  window.dispatchEvent(new Event('luach-navigation-change'));
  return null;
}

export const pageNavigationEntryId = state => state?.[PAGE_NAVIGATION_KEY]?.id;
