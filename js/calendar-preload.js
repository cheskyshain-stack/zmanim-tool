let scheduled = false;
let rules = null, watching = false;

/** Prepare messages in browser memory. Viewing and read records wait for activation. */
export function preloadCalendar() {
  if (scheduled || location.protocol === 'file:' || navigator.connection?.saveData) return;
  scheduled = true;
  if (!watching) {
    watching = true;
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      scheduled = false; rules?.remove(); rules = null;
      preloadCalendar();
    });
  }
  const warm = () => {
    if (!document.querySelector('[data-community-calendar]')) { scheduled = false; return; }
    if (document.visibilityState === 'hidden') {
      document.addEventListener('visibilitychange', warm, { once: true });
      return;
    }
    if (HTMLScriptElement.supports?.('speculationrules')) {
      rules = document.createElement('script');
      rules.type = 'speculationrules';
      rules.textContent = JSON.stringify({ prerender: [{ source: 'list', urls: ['/messages/'], eagerness: 'immediate' }] });
      document.head.append(rules);
    }
    // Public-file warming also helps browsers that cannot or decline to prerender.
    import('./ui/calendar-view.js').catch(() => {});
    fetch('/messages/', { priority: 'low' }).then(async response => {
      if (!response.ok) return;
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const entry = page.querySelector('script[type="module"][src]')?.getAttribute('src');
      if (entry) {
        const script = new URL(entry, new URL('/messages/', location.origin));
        if (script.origin === location.origin && script.pathname.startsWith('/js/')) {
          const link = document.createElement('link'); link.rel = 'modulepreload'; link.href = script.href;
          document.head.append(link);
        }
      }
      const css = page.querySelector('link[rel="stylesheet"]')?.getAttribute('href');
      if (!css) return;
      const url = new URL(css, new URL('/messages/', location.origin));
      if (url.origin === location.origin && url.pathname.startsWith('/css/')) {
        await fetch(url, { priority: 'low' }).then(result => result.arrayBuffer());
      }
    }).catch(() => { /* A failed warmup must not block the homepage or a later calendar visit. */ });
  };
  if (window.requestIdleCallback) window.requestIdleCallback(warm, { timeout: 500 });
  else setTimeout(warm, 0);
}
