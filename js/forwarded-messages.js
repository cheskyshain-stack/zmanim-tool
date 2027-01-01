import { accountSignInLink } from './account-access.js';
import { calendarRequest, calendarSession, calendarSessionWasCleared, restoreCalendarSession } from './calendar/api.js';
import { copyToClipboard, wireCopyButton } from './ui/copy.js';
import { escText, escAttr } from './util.js';

const find = selector => document.querySelector(selector);
const setupPath = '/messages/forwarded/';
const opening = find('[data-opening]'), panel = find('[data-private]');
const form = find('[data-connect-form]'), status = find('[data-status]'), list = find('[data-connections]');
const issued = find('[data-issued]'), key = find('[data-issued-key]'), url = find('[data-feed-url]');
const messages = find('[data-forwarded-list]'), check = find('[data-check]'), refresh = find('[data-refresh]');
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/New_York' });
const time = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'America/New_York' });
const session = restoreCalendarSession();
let connections = [], saving = false, timer, stopped = false;
const signedIn = () => session && calendarSession()?.token === session.token;

function hideKey() {
  key.value = '';
  issued.hidden = true;
  form.hidden = false;
}

function clearPage() {
  stopped = true;
  clearTimeout(timer);
  hideKey();
  panel.hidden = true;
  opening.hidden = false;
  list.replaceChildren();
  messages.replaceChildren();
  find('[data-account]').textContent = '';
  form.reset();
}

function signIn() {
  clearPage();
  location.replace(accountSignInLink(setupPath));
}

function lostSession(error) {
  if (stopped) return true;
  if (signedIn() && error?.status !== 401) return false;
  signIn();
  return true;
}

function showConnections() {
  list.innerHTML = connections.length ? connections.map(item =>
    `<div class="cal-account"><div><strong dir="auto">${escText(item.name)}</strong><span>Added ${date.format(new Date(item.createdAt))}</span></div>
     <button type="button" data-revoke="${escAttr(item.id)}" aria-label="Disconnect ${escAttr(item.name)}">Disconnect</button></div>`
  ).join('') : '<p class="feed-note">No systems connected.</p>';
}

async function change(item) {
  if (saving || lostSession()) return;
  if (item && !confirm('Disconnect ' + item.name + '? This stops future checks.')) return;
  saving = true;
  const controls = panel.querySelectorAll('[data-revoke], [data-connect-form] button, [data-connect-form] input');
  controls.forEach(el => { el.disabled = true; });
  status.textContent = item ? 'Disconnecting…' : 'Creating a read-only key…';
  try {
    const result = item
      ? await calendarRequest('/api/message-connections/' + item.id, { method: 'DELETE' })
      : await calendarRequest('/api/message-connections', { method: 'POST', body: { name: form.elements.name.value } });
    if (lostSession()) return;
    if (item) {
      connections = connections.filter(other => other.id !== item.id);
      if (issued.dataset.id === item.id) hideKey();
      status.textContent = 'System disconnected.';
    } else {
      connections.push(result.connection);
      form.reset();
      form.hidden = true;
      key.value = result.key;
      issued.dataset.id = result.connection.id;
      issued.hidden = false;
      status.textContent = 'Key created for ' + result.connection.name + '.';
      find('[data-copy-key]').focus();
    }
    showConnections();
  } catch (error) {
    if (!lostSession(error)) status.textContent = error.status ? error.message : 'Could not confirm the change. Reload and check the list before retrying.';
  } finally {
    saving = false;
    controls.forEach(el => { el.disabled = false; });
  }
}

async function updateMessages() {
  if (refresh.disabled || lostSession()) return;
  clearTimeout(timer);
  refresh.disabled = true;
  try {
    const result = await calendarRequest('/api/forwarded-messages');
    if (lostSession()) return;
    messages.innerHTML = result.messages.length ? result.messages.reverse().map(item => {
      const posted = new Date(item.postedAt);
      return `<article class="cal-announcement-message"><time datetime="${posted.toISOString()}">${date.format(posted)} · ${time.format(posted)}</time><p dir="auto">${escText(item.text)}</p></article>`;
    }).join('') : '<p class="feed-note">No forwarded messages in the last 10 days.</p>';
    check.textContent = 'Checked at ' + time.format(new Date(result.generatedAt)) + ' New York time';
  } catch (error) {
    if (!lostSession(error)) check.textContent = 'Could not refresh. Messages may be out of date.';
  } finally {
    refresh.disabled = false;
    if (!stopped && !document.hidden) timer = setTimeout(updateMessages, 60000);
  }
}

async function open() {
  if (lostSession()) return;
  try {
    const result = await calendarRequest('/api/message-connections');
    if (lostSession()) return;
    connections = result.connections;
    find('[data-account]').textContent = result.email;
    url.value = result.endpoint;
    showConnections();
    opening.hidden = true;
    panel.hidden = false;
    check.textContent = 'Checking messages…';
    void updateMessages();
  } catch (error) {
    if (lostSession(error)) return;
    opening.querySelector('[role=status]').textContent = error.status === 404
      ? 'Message connections are not available yet.' : 'Could not load your connections. Check your connection and try again.';
    opening.querySelector('a').hidden = false;
  }
}

form.addEventListener('submit', event => { event.preventDefault(); void change(); });
list.addEventListener('click', event => {
  const button = event.target.closest('[data-revoke]');
  const item = connections.find(c => c.id === button?.dataset.revoke);
  if (item) void change(item);
});
find('[data-hide]').addEventListener('click', () => { hideKey(); status.textContent = ''; form.elements.name.focus(); });
wireCopyButton(find('[data-copy-setup]'), () => location.origin + setupPath);
wireCopyButton(find('[data-copy-url]'), () => url.value);
find('[data-copy-key]').addEventListener('click', async () => {
  if (lostSession()) return;
  const copied = await copyToClipboard(key.value);
  if (issued.hidden || lostSession()) return;
  if (!copied) { key.focus(); key.select(); }
  status.textContent = copied ? 'Key copied.' : 'Copy the selected key.';
});
refresh.addEventListener('click', updateMessages);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(timer);
  else if (!panel.hidden) void updateMessages();
});
window.addEventListener('storage', event => {
  if (calendarSessionWasCleared(event)) { calendarSession(null); signIn(); }
});
window.addEventListener('pagehide', clearPage);
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
void open();
