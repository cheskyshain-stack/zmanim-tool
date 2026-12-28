// Keep each tool's own authentication, editing and print context inside the tools page.
// Prepare permitted tools without treating a hidden document as an opened page.
import { pushPageNavigation, replacePageNavigation } from './page-navigation.js';
const embeddedStyle = `
@media screen {
  html.home-tool-document { background:#faf7f0; }
  .home-tool-document body { margin:0; }
  .home-tool-document .cal-editor-header,
  .home-tool-document .seats-header,
  .home-tool-document .tx-site-header,
  .home-tool-document .admin-header { display:none!important; }
  .home-tool-document .lecture-manage-header { display:none!important; }
  .home-tool-document .cal-editor-body { --cal-site-header-height:0px; }
  .home-tool-document #admin { padding-top:20px; }
  .home-tool-document .tx-page { padding-top:18px; }
  .home-tool-access #calendar-editor { visibility:hidden; }
  .home-tool-access body > .cal-dialog:not(.billing-verification) { position:fixed!important; inset:0!important; width:100%!important; max-width:none!important; height:100%!important; max-height:100%!important; margin:0!important; padding:18px!important; box-sizing:border-box; border:0; border-radius:0; box-shadow:none; }
  .home-tool-access .cal-dialog::backdrop { background:#faf7f0; }
  .home-tool-access :is(.cal-access-dialog,.cal-feedback-dialog) > .cal-dialog-header { display:none; }
}
`;

function changedField(field) {
  if (field.matches('[type=checkbox],[type=radio]')) return field.checked !== field.defaultChecked;
  if (field.matches('select')) return field.value !== ([...field.options].find(option => option.defaultSelected) || field.options[0])?.value;
  return field.value !== field.defaultValue;
}

export function createHomeToolScreen(page, { onBack, onHome, onNavigate, onTool, accessKeys }) {
  const host = page.querySelector('[data-tool-screen]');
  const entries = new Map();
  const priority = ['access','messages','calendar','lectures','seating','scheduleMessages','yahrzeits','tvView','tv','lectureStatistics','feedback'];
  let active = null, permitted = [], scheduled = null, paused = false;
  const current = entry => entries.get(entry.task.id) === entry;
  function remove(entry) {
    entry.observer?.disconnect(); clearTimeout(entry.timer);
    if (entry.used) {
      // Seating flushes its current edit before this browsing context is removed.
      try { entry.frame.contentWindow.dispatchEvent(new Event('home-tool-leave')); } catch { /* Not yet loaded. */ }
    }
    entry.frame.remove(); entry.status.remove(); entries.delete(entry.task.id);
    if (active === entry) active = null;
  }
  function clear() {
    clearTimeout(scheduled); scheduled = null; permitted = [];
    for (const entry of entries.values()) remove(entry);
  }
  function schedule() {
    if (paused || scheduled !== null) return;
    scheduled = setTimeout(() => {
      scheduled = null;
      let loading = [...entries.values()].filter(entry => entry !== active && !entry.ready && !entry.failed).length;
      for (const task of permitted) {
        if (loading >= 2) break;
        if (!entries.has(task.id)) { create(task); loading++; }
      }
    },0);
  }
  function warm(tasks) {
    // Financial data is loaded only after the user opens the tool.
    paused = false; permitted = tasks.filter(task => !['billing','officeDemo'].includes(task.key)).sort((a,b) => priority.indexOf(a.key) - priority.indexOf(b.key));
    for (const entry of entries.values()) if (!tasks.some(task => task.id === entry.task.id)) remove(entry);
    schedule();
  }
  function forgetPrepared() {
    clearTimeout(scheduled); scheduled = null; permitted = [];
    for (const entry of entries.values()) if (entry !== active) remove(entry);
  }
  function pausePreparation() {
    paused = true; forgetPrepared();
    if (active && !active.used) remove(active);
  }
  function suspend() {
    // A used editor is saved/discarded normally, then prepared fresh for the next visit.
    // This also gives Messages a fresh unread boundary on each actual visit.
    if (active) remove(active);
    schedule();
  }
  function canLeave() {
    if (!active?.ready) return true;
    try {
      const win = active.frame.contentWindow, event = new win.Event('beforeunload', { cancelable:true });
      win.dispatchEvent(event);
      const fields = win.document.querySelectorAll('.yr-dialog[open] form input:not([type=file]):not([type=hidden]),.yr-dialog[open] form textarea,.yr-dialog[open] form select,.tx-page textarea,.cal-invite-form input:not([type=checkbox]),[data-feedback-form] textarea,[data-feedback-form] input');
      const dirty = event.defaultPrevented || [...fields].some(changedField);
      return !dirty || confirm('Leave this tool? Your unsaved changes will be lost.');
    } catch { return true; }
  }
  function ready(doc, task) {
    if (doc.querySelector('.account-gate,.cal-login,#seats-unlock,.tv-access')) return true;
    const url = new URL(task.href, location.href);
    if (['billing','officeDemo'].includes(task.key)) return doc.body.hasAttribute('data-billing-ready');
    if (task.key === 'access') return !!doc.querySelector('.cal-access-dialog [data-cal-person-open]') || !!doc.querySelector('.cal-access-dialog .cal-error')?.textContent.trim();
    if (task.key === 'feedback') return !!doc.querySelector('.cal-feedback-dialog .site-feedback-list,.cal-feedback-dialog [data-feedback-inbox-status]');
    if (url.pathname === '/messages/') {
      if (url.searchParams.get('tab') === 'calendar') return !!doc.querySelector('.cal-day');
      const status = doc.querySelector('.cal-announcement-status');
      return !!status && !/loading|opening/i.test(status.textContent);
    }
    if (url.pathname === '/seats/') return !!doc.querySelector('.seats-start,#chart-name,.seats-roster-controls');
    if (url.pathname === '/texts/') return !!doc.querySelector('.tx-page');
    if (url.pathname === '/yahrzeits/') return !!doc.querySelector('.yr-card');
    if (url.pathname === '/lectures/manage/') return !!doc.querySelector('.lecture-manager-ready,[data-lecture-error]');
    if (url.pathname === '/lectures/statistics/') return !!doc.querySelector('[data-lecture-statistics-ready]');
    if (url.pathname === '/tv/controls/') return !!doc.querySelector('#admin h1');
    return !!doc.querySelector('.tv-stage');
  }
  function reveal(entry) {
    if (active !== entry || !entry.ready || !current(entry) || paused && !entry.used) return;
    const next = entry.frame;
    // The preloaded People page can still have an older permission list after a
    // release. Check the shared invite/person switches only before the first edit.
    if (!entry.used && entry.task.key === 'access') {
      const form = next.contentDocument?.querySelector('.cal-access-dialog .cal-invite-form');
      if (form && accessKeys().some(key => !form.querySelector(`[data-account-permission="${key}"]`))) {
        if (entry.refreshed) {
          entry.fail('The list of tools is out of date. Try again to load the latest permissions.');
          return;
        }
        remove(entry);
        open(entry.task, true);
        return;
      }
    }
    entry.status.hidden = true; next.inert = false; next.removeAttribute('aria-hidden');
    if (!entry.used) {
      entry.used = true; next.dataset.toolActive = 'true';
      if (entry.readHistory) {
        const saved = history.state?.homeToolView;
        if (saved?.task === entry.task.id) entry.restoreHistory(saved);
        else replacePageNavigation(location.pathname + location.search, { homeToolView: entry.readHistory() });
      }
      next.contentWindow.dispatchEvent(new next.contentWindow.Event('home-tool-activate'));
    }
  }
  function bindSeatHistory(entry, doc) {
    // Inner seat views must be real parent entries, rather than invisible iframe steps
    // left behind after the iframe is removed. Seats keeps its own restore/save logic.
    const browser = doc.defaultView.history, replace = browser.replaceState.bind(browser);
    entry.readHistory = () => ({ task: entry.task.id, state: browser.state, href: doc.location.href });
    const write = (push, state, unused, url) => {
      replace(state, unused, url);
      if (active === entry && entry.used) {
        const parentURL = location.pathname + location.search, extra = { homeToolView: entry.readHistory() };
        if (push) pushPageNavigation(parentURL, extra);
        else replacePageNavigation(parentURL, extra);
      }
    };
    browser.pushState = (state, unused, url) => write(true, state, unused, url);
    browser.replaceState = (state, unused, url) => write(false, state, unused, url);
    browser.back = () => { if (active === entry && entry.used) history.back(); };
    browser.forward = () => { if (active === entry && entry.used) history.forward(); };
    browser.go = delta => { if (active === entry && entry.used) history.go(delta); };
    entry.restoreHistory = saved => {
      if (JSON.stringify([saved.state, saved.href]) !== JSON.stringify([browser.state, doc.location.href])) {
        replace(saved.state, '', saved.href);
        doc.defaultView.dispatchEvent(new doc.defaultView.PopStateEvent('popstate', { state: saved.state }));
      }
      return true;
    };
  }
  function restoreHistory(state) {
    const saved = state?.homeToolView;
    return !!(active?.ready && saved?.task === active.task.id && active.restoreHistory?.(saved));
  }
  function open(task, refreshed = false) {
    if (paused || active?.task.id === task.id) return;
    if (active) suspend();
    active = entries.get(task.id) || create(task, refreshed);
    active.frame.classList.add('is-current'); active.status.hidden = active.ready;
    reveal(active); schedule();
  }
  function create(task, refreshed = false) {
    const status = document.createElement('div'); status.className = 'luach-tool-opening'; status.setAttribute('role','status');
    status.hidden = true;
    const text = document.createElement('p'); text.textContent = 'Opening ' + task.label + '…'; status.append(text);
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.hidden = true;
    retry.addEventListener('click', () => { if (paused) return; const entry = entries.get(task.id); if (entry) remove(entry); open(task, task.key === 'access'); }); status.append(retry); host.append(status);
    const next = document.createElement('iframe'); next.className = 'luach-tool-frame';
    next.dataset.homeToolKey = task.key; next.dataset.toolId = task.id; next.dataset.toolActive = 'false';
    const entry = {task,frame:next,status,observer:null,timer:null,ready:false,failed:false,used:false,refreshed}; entries.set(task.id,entry);
    entry.fail = message => {
      entry.failed = true; text.textContent = message; retry.hidden = false;
      if (active === entry) status.hidden = false;
      next.classList.remove('is-ready'); schedule();
    };
    next.allow = 'fullscreen; clipboard-write'; next.allowFullscreen = true;
    next.title = task.label; next.inert = true; next.setAttribute('aria-hidden','true'); next.setAttribute('aria-busy','true');
    next.addEventListener('load', () => {
      if (!current(entry)) return;
      entry.observer?.disconnect();
      let doc;
      try { doc = next.contentDocument; if (!doc?.body || doc.URL === 'about:blank') return; } catch { return; }
      doc.documentElement.classList.add('home-tool-document');
      doc.documentElement.classList.toggle('home-tool-access',['access','feedback'].includes(task.key));
      const style = doc.createElement('style'); style.textContent = embeddedStyle; doc.head.append(style);
      if (task.key === 'seating') bindSeatHistory(entry, doc);
      doc.defaultView.addEventListener('site-feedback-changed', () => {
        if (current(entry) && active === entry) window.dispatchEvent(new Event('site-feedback-changed'));
      });
      doc.addEventListener('click', event => {
        if (active !== entry) return;
        if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        const link = event.target.closest('a[href]'); if (!link || link.target || link.hasAttribute('download')) return;
        const url = new URL(link.href, doc.URL); if (url.origin !== location.origin) return;
        // In-tool billing views use fragment links. Keep the navigation inside
        // the frame without adding steps to the parent’s My tools Back link.
        if (['billing','officeDemo'].includes(task.key) && url.pathname === doc.location.pathname && url.hash) {
          event.preventDefault();
          if (url.href !== doc.URL) doc.location.replace(url.href);
          return;
        }
        if (url.pathname === '/') { event.preventDefault(); onHome(); return; }
        if (url.pathname === '/tools/') { event.preventDefault(); onBack(); return; }
        if (onTool(url, true)) { event.preventDefault(); onTool(url); return; }
        if (['/week/','/chart/','/schedules/','/donate/'].includes(url.pathname)) { event.preventDefault(); onNavigate(url); }
      });
      doc.addEventListener('keydown', event => {
        if (active === entry && event.key === 'Escape' && !doc.querySelector('dialog[open]')) { event.preventDefault(); onBack(); }
      });
      const check = () => {
        if (!current(entry)) return;
        if (!entry.ready && ready(doc, task)) {
          entry.ready = true; next.removeAttribute('aria-busy'); next.classList.add('is-ready'); clearTimeout(entry.timer);
          entry.observer?.disconnect(); reveal(entry); schedule();
        }
      };
      entry.observer = new MutationObserver(check); entry.observer.observe(doc.body,['billing','officeDemo'].includes(task.key) ? {childList:true,attributeFilter:['data-billing-ready']} : {childList:true,subtree:true,characterData:true}); check();
      // Closing an owner tool returns to the list, without showing Calendar.
      doc.addEventListener('close', () => {
        if (['access','feedback'].includes(task.key)) queueMicrotask(() => { if (active === entry && entry.ready && !doc.querySelector('dialog[open]')) onBack(); });
      }, true);
    });
    next.src = refreshed ? task.href + '&refresh=' + Date.now() : task.href;
    host.append(next);
    entry.timer = setTimeout(() => { if (current(entry) && !entry.ready) entry.fail('This tool is taking longer to open.'); }, 25000);
    return entry;
  }
  return { open, warm, suspend, clear, forgetPrepared, pausePreparation, canLeave, restoreHistory, current:() => active?.task || null };
}
