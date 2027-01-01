import { calendarConfig, calendarSession, rememberedCalendarSession, calendarSessionWasCleared, restoreCalendarSession } from './calendar/api.js';
import { ACCOUNT_PERMISSIONS, hasSessionPermission } from './account-permissions.js';
import { escAttr, escText } from './util.js';
import { createHomeToolScreen } from './home-tool-screen.js';
import { homeToolsLinkHint } from './home-tools-link.js';
import { combineAbortSignals } from './abort-signals.js';

const icons = {
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18"/>',
  messages:'<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/>',
  lectures:'<path d="M4 14V9a8 8 0 0 1 16 0v5M4 12H2v8h5v-8zm16 0h2v8h-5v-8z"/>',
  scheduleMessages:'<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9zM9 11h6m-6 4h6"/>',
  seating:'<path d="M5 12V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5M5 19v3m14-3v3M3 12h3v4h12v-4h3v7H3z"/>',
  yahrzeits:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18m7 5 2 2 4-4"/>',
  tvView:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  officeDemo:'<path d="M9 3h6m-5 0v6l-6 10a1.4 1.4 0 0 0 1 2h14a1.4 1.4 0 0 0 1-2L14 9V3M8 14h8"/><circle cx="12" cy="17" r=".7"/>',
  billing:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h3m4 0h1M8 16h3m4 0h1"/>',
  access:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  messageLinks:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  lectureStatistics:'<path d="M4 3v18h17M8 17v-4m5 4V8m5 9V5"/>',
};
const tasks = [
  ['calendar','Manage calendar','/messages/?tab=calendar','calendar'],
  ['messages','Manage messages','/messages/','messages'],
  ['lectures','Manage lectures','/lectures/manage/','lectures'],
  ['scheduleMessages','Schedule messages','/texts/','schedule-messages'],
  ['seating','Seating','/seats/','seating'],
  ['yahrzeits','Yahrzeit Calendar','/yahrzeits/','yahrzeits'],
  ['tvView','Shul Screen View','/tv/','screen'],
  ['tv','Screen controls','/tv/controls/','screen-controls'],
  ['officeDemo','Shul office demo','/office-demo/','office-demo'],
  ['billing','Billing & balances','/billing/','billing'],
  ['access','People & access','/messages/?tab=calendar&access=1','access'],
  ['messageLinks','Message links','/messages/forwarded/','message-links'],
  ['lectureStatistics','Lecture statistics','/lectures/statistics/','lecture-statistics'],
  ['feedback','Comments & suggestions','/messages/?inbox=1','suggestions'],
].map(([key,label,href,id]) => ({key,label,href,id,url:'/tools/?tool=' + id}));
const icon = key => `<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key === 'tv' ? 'tvView' : key === 'feedback' ? 'messages' : key]}</svg>`;

/** Home checks stay passive. The separate tools page uses the same verified account. */
export function installHomeTools(main) {
  main._stopHomeToolsLink?.();
  let token = '', user = null, checked = false, pending = null, lastAttempt = 0, page = null, screen = null, pageURL = '', drawn = '', disposed = false, stale = false, expiryTimer = null;
  const currentToken = () => disposed || document.prerendering || new URLSearchParams(location.search).has('website-preview') ? '' : (calendarSession() || rememberedCalendarSession())?.token || '';
  const allowedFor = (actor,task) => !!actor && (['access','messageLinks','feedback','lectureStatistics'].includes(task.key) ? actor.role === 'owner' : hasSessionPermission(actor,task.key));
  const allowed = task => allowedFor(user,task);
  const grants = actor => tasks.filter(task => allowedFor(actor,task)).map(task => task.id).join(',');
  const validUser = actor => actor && typeof actor.id === 'string' && !!actor.id.trim() && typeof actor.name === 'string' && !!actor.name.trim() && ['owner','editor','viewer'].includes(actor.role)
    && actor.permissions && !Array.isArray(actor.permissions) && ACCOUNT_PERMISSIONS.every(({key}) => typeof actor.permissions[key] === 'boolean' || ['billing','officeDemo'].includes(key) && actor.permissions[key] === undefined);
  const available = () => tasks.some(allowed);
  const navigate = (url, back = false) => { const link = document.createElement('a'); link.href = url; if (back) link.dataset.toolsReturn = ''; document.body.append(link); link.click(); link.remove(); };
  const isPage = () => page?.isConnected && main.classList.contains('is-tools');
  function leave() { screen?.clear(); screen = null; page = null; drawn = ''; }
  function paint() {
    const active = currentToken();
    if (active !== token) { pending?.abort(); pending = null; token = active; user = null; checked = false; stale = false; lastAttempt = 0; drawn = ''; screen?.clear(); }
    clearTimeout(expiryTimer);
    const session = calendarSession() || rememberedCalendarSession();
    if (token && session?.token === token) expiryTimer = setTimeout(() => { paint(); void refresh(true); },Math.min(2147483647,Math.max(1,session.expires-Date.now())));
    const button = main.querySelector('[data-home-tools]'); if (button) button.hidden = !token || !(available() || !checked && homeToolsLinkHint());
    if (isPage()) draw();
  }
  function row(task) {
    return `<a class="luach-tool-link"${task.key === 'feedback' ? ' data-tools-feedback' : ''} href="${escAttr(task.url)}"${stale ? ' aria-disabled="true"' : ''}>${icon(task.key)}<span>${escText(task.label)}</span><span class="luach-tool-arrow" aria-hidden="true">›</span></a>`;
  }
  function draw() {
    if (!isPage()) return;
    page.dataset.toolsAccess = stale ? 'stale' : pending ? 'checking' : user ? 'verified' : 'blocked';
    // Navigating while a focus check is pending can redraw the page once.
    // Keep the retry control in sync even when the same grants skip a redraw.
    page.querySelector('[data-tools-connection-retry]').disabled = !!pending;
    const signature = JSON.stringify([token,user?.id,user?.name,user?.role,user?.permissions,pageURL,stale,(!user || stale) && !!pending]);
    if (drawn === signature) return;
    drawn = signature;
    const selected = new URLSearchParams(location.search).get('tool'), task = tasks.find(item => item.id === selected);
    const previous = screen?.current();
    const permitted = task && allowed(task) && (!stale || !['billing','officeDemo','messageLinks'].includes(task.key) && previous?.id === task.id), ready = !!token && !!user;
    if (!ready) screen.clear();
    else if (previous && (!permitted || previous.id !== task.id)) screen.suspend();
    const title = permitted ? task.label : 'My tools';
    page.querySelector('h1').textContent = title;
    document.title = title + ' · Lakewood Commons';
    const back = page.querySelector('[data-tools-back]'); back.href = selected ? '/tools/' : '/'; back.textContent = selected ? '‹ My tools' : '‹ Home'; back.setAttribute('aria-label',selected ? 'Back to My tools' : 'Back to Home');
    page.querySelector('[data-tools-home]').hidden = !selected;
    const notice = page.querySelector('[data-tools-connection]'); notice.hidden = !stale || !user;
    notice.querySelector('[role=status]').textContent = stale ? pending ? 'Checking your access again…' : 'Access could not be refreshed.' + (permitted ? ' Your open tool is kept.' : '') + ' Check your connection and try again before opening another tool.' : '';
    const menu = page.querySelector('[data-tools-menu]'), host = page.querySelector('[data-tool-screen]');
    menu.hidden = !!permitted; host.inert = !permitted; host.setAttribute('aria-hidden',String(!permitted)); page.classList.toggle('is-tool-screen',!!permitted);
    if (!ready) {
      menu.innerHTML = pending || token ? '<p role="status">Checking your access…</p>' : '<h2>Sign in</h2><p>Use your shul account to open My tools.</p><a class="luach-tool-link" href="/messages/?return=%2Ftools%2F">Sign in</a>';
      if (token && !pending && lastAttempt) menu.innerHTML = '<h2>Could not check access</h2><p>Try again when your connection is available.</p><button type="button" data-tools-retry>Try again</button>';
      menu.querySelector('[data-tools-retry]')?.addEventListener('click',() => refresh(true)); return;
    }
    if (permitted) { if (!stale) { screen.warm(tasks.filter(allowed)); if (screen.current()?.id !== task.id) screen.open(task); } return; }
    menu.innerHTML = `<p data-tools-person>Signed in as ${escText(user.name)}.</p>`
      + (selected ? `<p role="status">${stale ? 'Check your access again before opening this tool.' : 'This tool is not available to your account.'}</p>` : '')
      + (available() ? `<nav data-tools-links aria-label="Your tools">${tasks.filter(allowed).map(item => item.key === 'access' ? `<div class="luach-tool-owner">${row(item)}</div>` : row(item)).join('')}</nav>` : '<p>No extra tools are assigned to this account.</p>');
    if (!stale) screen.warm(tasks.filter(allowed));
  }
  async function refresh(force = false) {
    paint();
    if (!token || disposed || document.visibilityState === 'hidden' || pending || !main.querySelector('[data-home-tools]') && !isPage() || !force && Date.now() - lastAttempt < 60000) return;
    const requested = token, abort = new AbortController(); pending = abort; lastAttempt = Date.now(); paint();
    const current = () => !disposed && !abort.signal.aborted && currentToken() === requested;
    try {
      const endpoint = await calendarConfig(); if (!endpoint || !current()) return;
      const response = await fetch(endpoint + '/api/session',{headers:{Authorization:'Bearer ' + requested},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:combineAbortSignals([abort.signal,AbortSignal.timeout(10000)])});
      if (!response.ok) throw Object.assign(Error('Account unavailable'),{status:response.status,definitive:response.status===401 || response.status===403});
      // A timed-out or interrupted body is still a transport failure. Only a
      // completed response with invalid JSON/identity definitively fails closed.
      const text = await response.text();
      let result;
      try { result = JSON.parse(text); } catch { throw Object.assign(Error('Invalid account'),{definitive:true}); }
      if (!validUser(result?.user)) throw Object.assign(Error('Invalid account'),{definitive:true});
      if (user && (user.id !== result.user.id || (user.role === 'owner') !== (result.user.role === 'owner'))) throw Object.assign(Error('Account authority changed'),{definitive:true});
      if (current()) {
        if (user && grants(user) !== grants(result.user)) screen?.forgetPrepared();
        user = result.user; stale = false;
      }
    } catch (error) {
      if (current()) {
        if (error.definitive || !user) { if (error.status === 401) calendarSession(null); user = null; stale = false; screen?.clear(); }
        else { stale = true; screen?.pausePreparation(); }
      }
    }
    finally { if (current()) checked = true; if (pending === abort) pending = null; if (!disposed) paint(); }
  }
  function render() {
    const url = location.pathname + location.search;
    if (isPage()) { if (pageURL !== url) { pageURL = url; drawn = ''; paint(); } void refresh(); return; }
    leave(); restoreCalendarSession(); pageURL = url; main.className = 'is-tools';
    page = document.createElement('section'); page.className = 'luach-tools-page';
    page.innerHTML = '<header class="luach-tools-page-bar"><a data-tools-back href="/">‹ Home</a><h1>My tools</h1><a data-tools-home href="/" hidden>Home</a></header><div data-tools-connection hidden><p role="status" aria-live="polite" data-tools-connection-status></p><button type="button" data-tools-connection-retry>Try again</button></div><div data-tools-menu><p role="status">Checking your access…</p></div><section data-tool-screen inert aria-hidden="true" aria-label="Selected tool"></section>';
    main.replaceChildren(page);
    page.querySelector('[data-tools-connection-retry]').addEventListener('click',() => { void refresh(true); });
    page.addEventListener('click',event => {
      const link = event.target.closest('a[href]'); if (!stale || !link || link.target || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const destination = new URL(link.href,location.href);
      if (destination.origin === location.origin && destination.pathname === '/tools/' && destination.searchParams.has('tool') && destination.searchParams.get('tool') !== screen?.current()?.id) { event.preventDefault(); event.stopPropagation(); void refresh(true); }
    },true);
    screen = createHomeToolScreen(page,{
      onBack:() => navigate('/tools/', true), onHome:() => navigate('/', true), onNavigate:url => navigate(url.href),
      onTool:(url,check = false) => { const task = tasks.find(item => { const target = new URL(item.href,location.href); return target.pathname === url.pathname && ['tab','access','inbox'].every(key => target.searchParams.get(key) === url.searchParams.get(key)); }); if (!task) return false; if (stale) { if (!check) void refresh(true); return true; } if (!allowed(task)) return false; if (!check) navigate(task.url); return true; },
    });
    paint(); void refresh(true);
  }
  const resume = () => { void refresh(true); };
  const storage = event => { if (calendarSessionWasCleared(event)) calendarSession(null); resume(); };
  const observer = new MutationObserver(() => { void refresh(); }); observer.observe(main,{childList:true,subtree:true});
  for (const name of ['focus','pageshow']) window.addEventListener(name,resume);
  window.addEventListener('storage',storage);
  for (const name of ['visibilitychange','prerenderingchange']) document.addEventListener(name,resume);
  const timer = setInterval(() => { void refresh(); },60000); void refresh();
  return {render,leave,canLeave:() => screen?.canLeave() !== false,restoreHistory:state => screen?.restoreHistory(state) || false,url:() => pageURL,dispose:() => { disposed = true; pending?.abort(); clearTimeout(expiryTimer); observer.disconnect(); clearInterval(timer); leave(); window.removeEventListener('storage',storage); for (const name of ['focus','pageshow']) window.removeEventListener(name,resume); for (const name of ['visibilitychange','prerenderingchange']) document.removeEventListener(name,resume); }};
}
