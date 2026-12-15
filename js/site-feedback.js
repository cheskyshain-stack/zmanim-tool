import { calendarConfig, calendarRequest, calendarSession, calendarSessionWasCleared, restoreCalendarSession } from './calendar/api.js';
import { escAttr, escText } from './util.js';
import { keepPosition } from './ui/keep-position.js';

const stamp = value => new Date(value).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const ownerSession = () => { const session = restoreCalendarSession(); return session?.user?.role === 'owner' ? session : null; };
const signIn = '<p class="site-feedback-note">Sign in with your owner account in <a href="/messages/">Shul Updates</a> to view the inbox.</p>';
const validEntry = value => value && typeof value.id === 'string' && /^[a-f0-9-]{36}$/.test(value.id)
  && ['message', 'name', 'contact'].every(key => typeof value[key] === 'string') && Number.isFinite(Date.parse(value.createdAt))
  && (value.readAt === null || Number.isFinite(Date.parse(value.readAt)));

/** Forms stay in memory. Neither suggestions nor the private inbox use browser storage. */
export function mountSiteFeedback(host, { inbox = false, onBack } = {}) {
  let disposed = false, revision = 0, view = inbox ? 'inbox' : 'form', attempt = null;
  let requests = new Set(), inboxToken = null, cursor = null, nextCursor = null, previous = [];
  const controller = () => { const value = new AbortController(); requests.add(value); return value; };
  const cancelRequests = () => { revision++; requests.forEach(value => value.abort()); requests.clear(); };
  const current = version => !disposed && host.isConnected && revision === version;
  host.classList.add('site-feedback-view', 'no-print');
  host.innerHTML = `${onBack ? '<button type="button" class="site-feedback-back" data-feedback-back>← Back to Info</button>' : ''}
    <div class="site-feedback-tabs" role="group" aria-label="Comments and suggestions">
      <button type="button" data-feedback-view="form">Send a note</button>
      <button type="button" data-feedback-view="inbox" ${ownerSession() ? '' : 'hidden'}>Inbox</button>
    </div>
    <section data-feedback-form-panel>
      <h3>Comments &amp; suggestions</h3>
      <p class="site-feedback-note">Share a comment or suggestion with the website owner.</p>
      <form data-feedback-form>
        <label>Your message<textarea name="message" required maxlength="3000" rows="5" dir="auto"></textarea></label>
        <label>Name <span>(optional)</span><input name="name" maxlength="80" autocomplete="name" dir="auto"></label>
        <label>Email or phone <span>(optional)</span><input name="contact" maxlength="160" autocomplete="off" dir="auto"></label>
        <p class="site-feedback-note">Your note is private and is not posted on the website.</p>
        <button type="submit" class="site-feedback-primary">Send suggestion</button>
        <p class="site-feedback-status" data-feedback-send-status role="status" aria-live="polite"></p>
      </form>
    </section>
    <section data-feedback-inbox-panel hidden><h3>Inbox</h3><p class="site-feedback-note">Private inbox, visible only to your owner account.</p>
      <div data-feedback-inbox></div>
    </section>`;
  const formPanel = host.querySelector('[data-feedback-form-panel]'), inboxPanel = host.querySelector('[data-feedback-inbox-panel]');
  const form = host.querySelector('form'), sendStatus = host.querySelector('[data-feedback-send-status]'), inboxHost = host.querySelector('[data-feedback-inbox]');
  const clearPrivate = () => {
    if (!inboxToken && !inboxHost.childElementCount) return;
    cancelRequests(); inboxToken = null; cursor = null; nextCursor = null; previous = [];
    inboxHost.innerHTML = signIn;
    host.querySelector('[data-feedback-view="inbox"]').hidden = true;
  };
  const checkSession = () => { if (!host.isConnected) dispose(); else if (inboxToken && ownerSession()?.token !== inboxToken) clearPrivate(); };
  const preserve = draw => {
    const scroll = host.closest('.luach-info-content,.cal-dialog'), top = scroll?.scrollTop;
    keepPosition(host, draw);
    if (scroll) scroll.scrollTop = top;
  };
  const commentHtml = message => `<article class="site-feedback-card" data-id="${escAttr(message.id)}">
    <div class="site-feedback-meta"><strong>${escText(message.name || 'Anonymous')}</strong><span class="site-feedback-badge" data-feedback-badge>${message.readAt ? 'Read' : 'New'}</span></div>
    <time datetime="${escAttr(message.createdAt)}">${escText(stamp(message.createdAt))} NY</time>
    ${message.contact ? `<p class="site-feedback-contact" dir="auto">${escText(message.contact)}</p>` : ''}
    <p class="site-feedback-message" dir="auto">${escText(message.message)}</p>
    <div class="site-feedback-card-actions"><button type="button" data-feedback-read="${escAttr(message.id)}" data-read="${message.readAt ? 'true' : 'false'}">${message.readAt ? 'Mark unread' : 'Mark read'}</button>
      <button type="button" data-feedback-delete="${escAttr(message.id)}">Delete</button></div>
    <p class="site-feedback-status" data-feedback-card-status role="status"></p>
  </article>`;
  const loadInbox = async (target = cursor, direction = '') => {
    const session = ownerSession();
    if (!session) { clearPrivate(); inboxHost.innerHTML = signIn; return; }
    cancelRequests(); inboxToken = session.token;
    const version = revision, abort = controller();
    if (!inboxHost.childElementCount || inboxHost.querySelector('a')) inboxHost.innerHTML = '<p class="site-feedback-status" role="status">Loading suggestions…</p>';
    inboxHost.querySelectorAll('button').forEach(button => { button.disabled = true; });
    try {
      const result = await calendarRequest('/api/feedback' + (target ? '?before=' + encodeURIComponent(target) : ''), { signal: abort.signal });
      if (!current(version)) return;
      if (ownerSession()?.token !== inboxToken) { clearPrivate(); return; }
      if (!Array.isArray(result.messages) || !result.messages.every(validEntry) || result.nextCursor !== null && typeof result.nextCursor !== 'string') throw new Error('The inbox could not be read. Please refresh it.');
      if (direction === 'older') previous.push(cursor);
      if (direction === 'newer') previous.pop();
      cursor = target; nextCursor = result.nextCursor;
      window.dispatchEvent(new Event('site-feedback-changed'));
      preserve(() => {
        inboxHost.innerHTML = `<div class="site-feedback-inbox-actions"><button type="button" data-feedback-refresh>Refresh</button>${previous.length ? '<button type="button" data-feedback-newer>← Newer</button>' : ''}${nextCursor ? '<button type="button" data-feedback-older>Older →</button>' : ''}</div>
          <p class="site-feedback-status" data-feedback-inbox-status role="status"></p>
          <div class="site-feedback-list">${result.messages.length ? result.messages.map(commentHtml).join('') : '<p class="site-feedback-note">No suggestions yet.</p>'}</div>`;
      });
      if (direction) {
        const scroll = host.closest('.luach-info-content,.cal-dialog');
        if (scroll) scroll.scrollTop = 0;
        inboxPanel.querySelector('h3').tabIndex = -1; inboxPanel.querySelector('h3').focus({ preventScroll: true });
      }
    } catch (error) {
      if (!current(version)) return;
      if (error.status === 401 || error.status === 403) { clearPrivate(); inboxHost.innerHTML = signIn; return; }
      preserve(() => {
        let status = inboxHost.querySelector('[data-feedback-inbox-status]');
        if (!status) { inboxHost.innerHTML = '<button type="button" data-feedback-refresh>Try again</button><p class="site-feedback-status" data-feedback-inbox-status role="status"></p>'; status = inboxHost.querySelector('[data-feedback-inbox-status]'); }
        status.textContent = error.message || 'Suggestions could not be loaded. Please try again.';
      });
    } finally {
      requests.delete(abort);
      if (current(version)) inboxHost.querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  };
  const selectView = next => {
    cancelRequests(); view = next;
    formPanel.hidden = view !== 'form'; inboxPanel.hidden = view !== 'inbox';
    host.querySelectorAll('[data-feedback-view]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.feedbackView === view)));
    if (view === 'inbox') void loadInbox();
    else { inboxHost.replaceChildren(); inboxToken = null; }
  };
  const click = async event => {
    if (event.target.closest('[data-feedback-back]')) { onBack?.(); return; }
    const tab = event.target.closest('[data-feedback-view]');
    if (tab) { selectView(tab.dataset.feedbackView); return; }
    if (event.target.closest('[data-feedback-refresh]')) { await loadInbox(); return; }
    if (event.target.closest('[data-feedback-older]') && nextCursor) { await loadInbox(nextCursor, 'older'); return; }
    if (event.target.closest('[data-feedback-newer]') && previous.length) { await loadInbox(previous.at(-1), 'newer'); return; }
    const deleting = event.target.closest('[data-feedback-delete]');
    const button = deleting || event.target.closest('[data-feedback-read]');
    if (!button) return;
    if (!ownerSession() || ownerSession().token !== inboxToken) { clearPrivate(); return; }
    if (deleting && !confirm('Delete this suggestion? This cannot be undone.')) return;
    if (!ownerSession() || ownerSession().token !== inboxToken) { clearPrivate(); return; }
    const version = revision, abort = controller(), card = button.closest('.site-feedback-card'), status = card.querySelector('[data-feedback-card-status]');
    const focused = document.activeElement === button;
    const actions = [...card.querySelectorAll('button')];
    actions.forEach(action => { action.disabled = true; }); status.textContent = '';
    try {
      if (deleting) {
        let result;
        try { result = await calendarRequest('/api/feedback/' + button.dataset.feedbackDelete, { method: 'DELETE', signal: abort.signal }); }
        catch (error) { if (error.status === 404) result = { deleted: true }; else throw error; }
        if (!current(version)) return;
        if (ownerSession()?.token !== inboxToken) { clearPrivate(); return; }
        if (result.deleted !== true) throw new Error('The suggestion could not be deleted. Please try again.');
        window.dispatchEvent(new Event('site-feedback-changed'));
        const next = (card.nextElementSibling || card.previousElementSibling)?.querySelector('[data-feedback-delete]') || inboxHost.querySelector('[data-feedback-refresh]');
        preserve(() => {
          card.remove();
          inboxHost.querySelector('[data-feedback-inbox-status]').textContent = 'Suggestion deleted.';
        });
        next?.focus({ preventScroll: true });
        if (!inboxHost.querySelector('.site-feedback-card')) {
          if (previous.length) await loadInbox(previous.at(-1), 'newer');
          else if (nextCursor) await loadInbox();
          else inboxHost.querySelector('.site-feedback-list').innerHTML = '<p class="site-feedback-note">No suggestions yet.</p>';
        }
        return;
      }
      const result = await calendarRequest('/api/feedback/' + button.dataset.feedbackRead, { method: 'PUT', body: { read: button.dataset.read !== 'true' }, signal: abort.signal });
      if (!current(version)) return;
      if (ownerSession()?.token !== inboxToken) { clearPrivate(); return; }
      if (!validEntry(result.message) || result.message.id !== button.dataset.feedbackRead) throw new Error('The comment could not be updated.');
      window.dispatchEvent(new Event('site-feedback-changed'));
      preserve(() => {
        const read = !!result.message.readAt;
        card.querySelector('[data-feedback-badge]').textContent = read ? 'Read' : 'New';
        button.dataset.read = String(read); button.textContent = read ? 'Mark unread' : 'Mark read';
      });
    } catch (error) {
      if (!current(version)) return;
      if (error.status === 401 || error.status === 403) clearPrivate();
      else status.textContent = error.message || (deleting ? 'This suggestion could not be deleted. Please try again.' : 'This comment could not be updated. Please try again.');
    } finally {
      requests.delete(abort);
      actions.forEach(action => { if (action.isConnected) action.disabled = false; });
      if (button.isConnected) {
        if (current(version) && focused && document.activeElement === document.body) button.focus({ preventScroll: true });
      }
    }
  };
  const submit = async event => {
    event.preventDefault();
    const content = { message: form.elements.message.value.trim(), name: form.elements.name.value.trim(), contact: form.elements.contact.value.trim() };
    if (!content.message) { form.elements.message.setCustomValidity('Please enter your message.'); form.reportValidity(); return; }
    if (!attempt || attempt.content !== JSON.stringify(content)) attempt = { id: crypto.randomUUID(), content: JSON.stringify(content) };
    const button = form.querySelector('[type="submit"]'), abort = controller(), version = revision;
    button.disabled = true; sendStatus.textContent = 'Sending…';
    form.querySelectorAll('input,textarea').forEach(field => { field.readOnly = true; });
    try {
      const endpoint = await calendarConfig();
      if (!endpoint) throw new Error('Suggestions are temporarily unavailable. Please try again later.');
      const response = await fetch(endpoint + '/api/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: attempt.id, ...content }),
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(20000)]) });
      const result = await response.json();
      if (!response.ok || result.received !== true) throw new Error(result.error || 'Your note could not be sent. Please try again.');
      if (!current(version)) return;
      form.reset(); attempt = null;
      sendStatus.textContent = 'Thank you. Your suggestion has been sent.';
      window.dispatchEvent(new Event('site-feedback-changed'));
    } catch (error) {
      if (current(version)) sendStatus.textContent = error.message || 'Your note could not be sent. Please try again.';
    } finally {
      requests.delete(abort);
      if (!disposed) { button.disabled = false; form.querySelectorAll('input,textarea').forEach(field => { field.readOnly = false; }); }
    }
  };
  const storage = event => { if (calendarSessionWasCleared(event)) { calendarSession(null); clearPrivate(); } else checkSession(); };
  const activate = () => { if (view === 'inbox') void loadInbox(); };
  host.addEventListener('click', click); form.addEventListener('submit', submit);
  form.elements.message.addEventListener('input', () => form.elements.message.setCustomValidity(''));
  window.addEventListener('storage', storage); window.addEventListener('focus', checkSession); window.addEventListener('pageshow', checkSession);
  window.addEventListener('home-tool-activate', activate);
  const timer = setInterval(checkSession, 30000);
  selectView(view);
  function dispose() {
    if (disposed) return;
    disposed = true; cancelRequests(); clearInterval(timer);
    window.removeEventListener('storage', storage); window.removeEventListener('focus', checkSession); window.removeEventListener('pageshow', checkSession);
    window.removeEventListener('home-tool-activate', activate);
    host.removeEventListener('click', click); form.removeEventListener('submit', submit); host.replaceChildren();
  }
  return dispose;
}
