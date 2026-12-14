// Keep each tool's own authentication, editing and print context inside the tools page.
// Only the selected tool is loaded. No private feeds are prepared in the background.
const embeddedStyle = `
@media screen {
  html.home-tool-document { background:#faf7f0; }
  .home-tool-document body { margin:0; }
  .home-tool-document .cal-editor-header,
  .home-tool-document .seats-header,
  .home-tool-document .tx-site-header,
  .home-tool-document .admin-header { display:none!important; }
  .home-tool-document .cal-editor-body { --cal-site-header-height:0px; }
  .home-tool-document #admin { padding-top:20px; }
  .home-tool-document .tx-page { padding-top:18px; }
  .home-tool-access #calendar-editor { visibility:hidden; }
  .home-tool-access body > .cal-dialog { position:fixed!important; inset:0!important; width:100%!important; max-width:none!important; height:100%!important; max-height:100%!important; margin:0!important; padding:18px!important; box-sizing:border-box; border:0; border-radius:0; box-shadow:none; }
  .home-tool-access .cal-dialog::backdrop { background:#faf7f0; }
  .home-tool-access .cal-access-dialog > .cal-dialog-header { display:none; }
}
`;

function changedField(field) {
  if (field.matches('[type=checkbox],[type=radio]')) return field.checked !== field.defaultChecked;
  if (field.matches('select')) return field.value !== ([...field.options].find(option => option.defaultSelected) || field.options[0])?.value;
  return field.value !== field.defaultValue;
}

export function createHomeToolScreen(page, { onBack, onHome, onNavigate, onTool }) {
  const host = page.querySelector('[data-tool-screen]');
  let frame = null, observer = null, timer = null, active = null, loaded = false;
  function clear() {
    observer?.disconnect(); observer = null; clearTimeout(timer);
    if (frame) {
      // Seating flushes its current edit before this browsing context is removed.
      try { frame.contentWindow.dispatchEvent(new Event('home-tool-leave')); } catch { /* Not yet loaded. */ }
      frame.remove(); frame = null;
    }
    active = null; loaded = false; host.replaceChildren();
  }
  function canLeave() {
    if (!frame || !loaded) return true;
    try {
      const win = frame.contentWindow, event = new win.Event('beforeunload', { cancelable:true });
      win.dispatchEvent(event);
      const fields = win.document.querySelectorAll('.yr-dialog[open] form input:not([type=file]):not([type=hidden]),.yr-dialog[open] form textarea,.yr-dialog[open] form select,.tx-page textarea,.cal-invite-form input:not([type=checkbox])');
      const dirty = event.defaultPrevented || [...fields].some(changedField);
      return !dirty || confirm('Leave this tool? Your unsaved changes will be lost.');
    } catch { return true; }
  }
  function ready(doc, task) {
    if (doc.querySelector('.account-gate,.cal-login,#seats-unlock,.tv-access')) return true;
    const url = new URL(task.href, location.href);
    if (task.key === 'access') return !!doc.querySelector('.cal-access-dialog [data-cal-person-open]') || !!doc.querySelector('.cal-access-dialog .cal-error')?.textContent.trim();
    if (url.pathname === '/messages/') {
      if (url.searchParams.get('tab') === 'calendar') return !!doc.querySelector('.cal-day');
      const status = doc.querySelector('.cal-announcement-status');
      return !!status && !/loading|opening/i.test(status.textContent);
    }
    if (url.pathname === '/seats/') return !!doc.querySelector('.seats-start');
    if (url.pathname === '/texts/') return !!doc.querySelector('.tx-page');
    if (url.pathname === '/yahrzeits/') return !!doc.querySelector('.yr-card');
    if (url.pathname === '/tv/controls/') return !!doc.querySelector('#admin h1');
    return !!doc.querySelector('.tv-stage');
  }
  function open(task) {
    clear(); active = task;
    const status = document.createElement('div'); status.className = 'luach-tool-opening'; status.setAttribute('role','status');
    const text = document.createElement('p'); text.textContent = 'Opening ' + task.label + '…'; status.append(text);
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.hidden = true;
    retry.addEventListener('click', () => open(task)); status.append(retry); host.append(status);
    const next = document.createElement('iframe'); frame = next; next.className = 'luach-tool-frame';
    next.dataset.homeToolKey = task.key;
    next.allow = 'fullscreen; clipboard-write'; next.allowFullscreen = true;
    next.title = task.label; next.inert = true; next.setAttribute('aria-hidden','true'); next.setAttribute('aria-busy','true');
    next.addEventListener('load', () => {
      if (frame !== next) return;
      observer?.disconnect();
      let doc;
      try { doc = next.contentDocument; if (!doc?.body || doc.URL === 'about:blank') return; } catch { return; }
      doc.documentElement.classList.add('home-tool-document');
      doc.documentElement.classList.toggle('home-tool-access',task.key === 'access');
      const style = doc.createElement('style'); style.textContent = embeddedStyle; doc.head.append(style);
      doc.addEventListener('click', event => {
        if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const link = event.target.closest('a[href]'); if (!link || link.target || link.hasAttribute('download')) return;
        const url = new URL(link.href, doc.URL); if (url.origin !== location.origin) return;
        if (url.pathname === '/') { event.preventDefault(); onHome(); return; }
        if (url.pathname === '/tools/') { event.preventDefault(); onBack(); return; }
        if (onTool(url, true)) { event.preventDefault(); onTool(url); return; }
        if (['/week/','/chart/','/schedules/','/donate/'].includes(url.pathname)) { event.preventDefault(); onNavigate(url); }
      });
      doc.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !doc.querySelector('dialog[open]')) { event.preventDefault(); onBack(); }
      });
      const reveal = () => {
        if (frame !== next) return;
        if (!loaded && ready(doc, task)) {
          loaded = true; status.hidden = true; next.inert = false; next.removeAttribute('aria-hidden'); next.removeAttribute('aria-busy'); next.classList.add('is-ready'); clearTimeout(timer);
        }
      };
      observer = new MutationObserver(reveal); observer.observe(doc.body,{childList:true,subtree:true,characterData:true}); reveal();
      // A close inside People & access returns to the tool list, without showing Calendar.
      doc.addEventListener('close', () => {
        if (task.key === 'access') queueMicrotask(() => { if (frame === next && loaded && !doc.querySelector('dialog[open]')) onBack(); });
      }, true);
    });
    next.src = task.href; host.append(next);
    timer = setTimeout(() => { if (frame === next && !loaded) { text.textContent = 'This tool is taking longer to open.'; retry.hidden = false; } }, 25000);
  }
  return { open, clear, canLeave, current:() => active };
}
