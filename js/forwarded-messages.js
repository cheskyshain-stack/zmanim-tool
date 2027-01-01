import { accountSignInLink } from './account-access.js';
import { calendarRequest, calendarSession, calendarSessionWasCleared, restoreCalendarSession } from './calendar/api.js';
import { copyToClipboard } from './ui/copy.js';
import { escText, escAttr } from './util.js';

const find = selector => document.querySelector(selector);
const opening = find('[data-opening]'), panel = find('[data-private]'), retry = find('[data-retry]');
const form = find('[data-connect-form]'), status = find('[data-status]'), list = find('[data-connections]');
const issued = find('[data-issued]'), textLink = find('[data-text-link]'), jsonLink = find('[data-json-link]');
const share = find('[data-share]'), copyStatus = find('[data-copy-status]'), jsonStatus = find('[data-json-status]');
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' });
const session = restoreCalendarSession();
let connections = [], saving = false, stopped = false;

function hideLink() {
  textLink.value = jsonLink.value = '';
  copyStatus.textContent = jsonStatus.textContent = '';
  issued.hidden = true;
  issued.querySelector('details').open = false;
  delete issued.dataset.id;
  form.hidden = false;
  status.textContent = '';
}

function clearPage() {
  stopped = true;
  hideLink();
  panel.hidden = true;
  opening.hidden = false;
  list.replaceChildren();
  form.reset();
}

function lostSession(error) {
  if (stopped) return true;
  if (session && calendarSession()?.token === session.token && error?.status !== 401) return false;
  clearPage();
  if (window === window.top) location.replace(accountSignInLink('/messages/forwarded/'));
  else {
    opening.querySelector('[role=status]').textContent = 'Your session ended. Return to My tools to sign in again.';
    opening.querySelector('a').hidden = false;
  }
  return true;
}

function showConnections() {
  find('[data-list-title]').textContent = connections.some(item => item.type === 'key') ? 'Active connections' : 'Active links';
  connections.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  list.innerHTML = connections.length ? connections.map(item =>
    `<div class="cal-account"><div><strong dir="auto">${escText(item.name)}</strong>
     <span>${item.type === 'key' ? 'API key · ' : ''}${date.format(new Date(item.createdAt))} ET</span></div>
     <button type="button" data-revoke="${escAttr(item.id)}" aria-label="Revoke ${escAttr(item.name)}">Revoke</button></div>`
  ).join('') : '<p class="feed-note">No active links.</p>';
}

async function change(item) {
  if (saving || lostSession()) return;
  if (item && !confirm('Revoke “' + item.name + '”? This will stop anyone using it from reading the feed.')) return;
  saving = true;
  const controls = panel.querySelectorAll('button, input');
  controls.forEach(el => { el.disabled = true; });
  status.textContent = item ? 'Revoking…' : 'Creating your link…';
  try {
    const result = item
      ? await calendarRequest('/api/message-connections/' + item.id, { method: 'DELETE' })
      : await calendarRequest('/api/message-connections', { method: 'POST', body: { type: 'link', name: form.elements.name.value } });
    if (lostSession()) return;
    if (item) {
      connections = connections.filter(other => other.id !== item.id);
      if (issued.dataset.id === item.id) hideLink();
      status.textContent = item.type === 'key' ? 'Connection revoked.' : 'Link revoked.';
    } else {
      connections.push(result.connection);
      form.reset();
      form.hidden = true;
      textLink.value = result.textUrl;
      jsonLink.value = result.jsonUrl;
      find('[data-link-name]').textContent = result.connection.name;
      issued.dataset.id = result.connection.id;
      issued.hidden = false;
      status.textContent = '';
    }
    showConnections();
  } catch (error) {
    if (!lostSession(error)) status.textContent = error.status ? error.message : 'Could not confirm the change. Reload and check the list before retrying.';
  } finally {
    saving = false;
    controls.forEach(el => { el.disabled = false; });
    if (!item && !issued.hidden) find('[data-copy-link]').focus();
  }
}

async function open() {
  if (lostSession()) return;
  retry.hidden = true;
  const note = opening.querySelector('[role=status]');
  note.textContent = 'Checking your access…';
  try {
    const result = await calendarRequest('/api/message-connections');
    if (lostSession()) return;
    if (result.canCreateLinks === undefined) {
      note.textContent = 'Message links are being set up. Try again shortly.';
      retry.hidden = false;
      return;
    }
    connections = result.connections;
    form.hidden = !result.canCreateLinks;
    if (!result.canCreateLinks) find('[data-description]').textContent = 'Only the shul owner can create message links.';
    showConnections();
    opening.hidden = true;
    panel.hidden = false;
  } catch (error) {
    if (lostSession(error)) return;
    note.textContent = 'Could not load your links. Check your connection and try again.';
    retry.hidden = false;
  }
}

retry.addEventListener('click', open);
form.addEventListener('submit', event => { event.preventDefault(); void change(); });
list.addEventListener('click', event => {
  const button = event.target.closest('[data-revoke]');
  const item = connections.find(c => c.id === button?.dataset.revoke);
  if (item) void change(item);
});
find('[data-hide]').addEventListener('click', () => { hideLink(); form.elements.name.focus(); });
for (const [button, field] of [['[data-copy-link]', textLink], ['[data-copy-json]', jsonLink]]) {
  find(button).addEventListener('click', async () => {
    if (lostSession() || !field.value) return;
    const value = field.value, copied = await copyToClipboard(value);
    if (field.value !== value || lostSession()) return;
    if (!copied) { field.focus(); field.select(); }
    copyStatus.textContent = jsonStatus.textContent = '';
    const notice = field === jsonLink ? jsonStatus : copyStatus;
    notice.textContent = copied ? (field === jsonLink ? 'JSON link copied.' : 'Link copied.') : 'Copy the selected link.';
  });
}
share.hidden = !navigator.share;
share.addEventListener('click', async () => {
  if (lostSession() || !textLink.value) return;
  copyStatus.textContent = '';
  try { await navigator.share({ url: textLink.value }); }
  catch (error) {
    if (error.name !== 'AbortError' && !issued.hidden) copyStatus.textContent = 'Use Copy link and paste it into your message.';
  }
});
window.addEventListener('storage', event => {
  if (calendarSessionWasCleared(event)) { calendarSession(null); lostSession(); }
});
window.addEventListener('pagehide', clearPage);
window.addEventListener('home-tool-leave', clearPage);
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) lostSession(); });
void open();
