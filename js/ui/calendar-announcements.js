import { calendarRequest, calendarSession } from '../calendar/api.js';
import { calendarAnnouncementText, calendarAnnouncementDate, calendarAnnouncementOrder, calendarAnnouncementLocalTime, calendarAnnouncementInstant } from '../calendar/announcement-model.js';
import { calendarMessageHtml } from './calendar-message-wording.js';
import { escText, escAttr } from '../util.js';
import { hasAccountPermission } from '../account-permissions.js';

export function createCalendarAnnouncements({ dialog, timeZone, onSessionExpired, messageAlertsAvailable, openMessageAlerts, isActive = () => true, onUnreadChange, eventLink, openEvent }) {
  let actor = null, timer = null, button = null, active = null;
  let firstPage = null, firstPageRequest = null;
  let refreshing = null, lastPoll = 0;
  let total = 0, readCount = 0, deletedCount = 0, editCount = 0, canPost = false, canDelete = false, canEdit = false, unavailable = false;
  let dateEditing = false, historySince = null, snapshotAt = '';
  const dayFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone });
  const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone });
  const timeFormat = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone });
  const fullFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const unread = () => Math.max(0, total - readCount);
  const matches = value => actor === value;
  const previewing = () => actor?.preview === true;
  const request = (path, options) => calendarRequest(path + (actor?.role === 'viewer' ? (path.includes('?') ? '&' : '?') + 'view=congregation' : ''), options);
  function localDay(date) {
    const parts = Object.fromEntries(dayFormat.formatToParts(date).map(({ type, value }) => [type, value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000;
  }
  function whenDate(value) {
    const date = new Date(value);
    if (actor?.role !== 'viewer') return fullFormat.format(date);
    const age = localDay(new Date()) - localDay(date);
    return age === 0 ? timeFormat.format(date) : age === 1 ? 'Yesterday' : dateFormat.format(date);
  }
  function paint() {
    onUnreadChange?.({ unread: unread(), unavailable });
    if (button?.isConnected) {
      const count = unread(), badge = button.querySelector('[data-cal-announcement-count]');
      badge.textContent = unavailable ? '!' : count;
      badge.hidden = !unavailable && !count;
      const label = button.dataset.calAnnouncementLabel || 'Announcements';
      button.setAttribute('aria-label', unavailable ? `${label}, unread count unavailable` : count ? `${label}, ${count} unread` : label);
    }
    if (active) {
      active.newButton.hidden = (total <= active.latest && !active.newPending) || active.following;
      active.form.hidden = !canPost;
      active.form.querySelectorAll('input,textarea,button').forEach(control => { if (previewing()) control.disabled = true; });
      active.form.querySelector('[data-cal-added-date]').hidden = !dateEditing;
      active.form.elements.addedAt.disabled = !dateEditing || previewing();
      active.expire();
      active.feed.querySelectorAll('[data-cal-delete-announcement]').forEach(control => { control.hidden = !canDelete; if (previewing()) control.disabled = true; });
      active.feed.querySelectorAll('[data-cal-edit-announcement]').forEach(control => { control.hidden = !canEdit; if (previewing()) control.disabled = true; });
      active.feed.querySelectorAll('.cal-announcement-message > header > time').forEach(time => { time.textContent = whenDate(time.dateTime); });
    }
  }
  function status(value) {
    if (value.snapshotAt && value.snapshotAt < snapshotAt) return;
    if (value.snapshotAt) {
      snapshotAt = value.snapshotAt; total = value.total; readCount = value.total - value.unread;
      dateEditing = value.dateEditing === true; historySince = value.historySince || null;
    } else {
      total = Math.max(total, value.total); readCount = Math.max(readCount, value.total - value.unread);
    }
    deletedCount = Math.max(deletedCount, value.deletedCount || 0);
    editCount = Math.max(editCount, value.editCount || 0);
    const editor = hasAccountPermission(actor, 'messages');
    canPost = editor && value.canPost === true; canDelete = editor && value.canDelete === true; canEdit = editor && value.canEdit === true; unavailable = false; paint();
  }
  function failed(error, id) {
    if (matches(id) && error.status === 401) { onSessionExpired(error.message); return true; }
    return false;
  }
  function currentFirstPage() {
    if (!firstPage || (firstPage.deletedCount || 0) < deletedCount || (firstPage.editCount || 0) < editCount || (firstPage.historySince || null) !== historySince) return null;
    if (firstPage.historySince && firstPage.snapshotAt && localDay(new Date(firstPage.snapshotAt)) !== localDay(new Date())) return null;
    return firstPage;
  }
  function fetchFirstPage() {
    if (firstPageRequest) return firstPageRequest;
    const id = actor;
    firstPageRequest = request('/api/announcements').then(value => {
      if (matches(id)) firstPage = value;
      return value;
    }).finally(() => { if (matches(id)) firstPageRequest = null; });
    return firstPageRequest;
  }
  async function preload() {
    const id = actor;
    try {
      const value = await fetchFirstPage();
      if (matches(id)) status(value);
    } catch (error) {
      if (matches(id) && !failed(error, id) && !firstPage && !snapshotAt) { unavailable = true; paint(); }
    }
  }
  function keepFirstPageReady() {
    const cached = currentFirstPage();
    if (!cached || cached.total !== total || cached.unread !== unread()) preload();
  }
  async function applyStatus(value) {
    if (value.snapshotAt && value.snapshotAt < snapshotAt) return;
    // Check the scroll position before the new-message button changes the feed height.
    if (active && value.total > active.latest) active.followNew();
    status(value);
    if (!active) { keepFirstPageReady(); return; }
    await active?.syncDeleted(); await active?.syncEdits();
  }
  async function refresh() {
    if (!actor || document.prerendering || document.visibilityState !== 'visible') return;
    if (calendarSession()?.token !== actor.token) { onSessionExpired('Your session expired. Sign in again.'); return; }
    if (refreshing) return refreshing;
    const id = actor;
    lastPoll = Date.now();
    const pending = (async () => {
      try {
        const value = await request('/api/announcements/status');
        if (!matches(id)) return;
        await applyStatus(value);
      }
      catch (error) { if (matches(id) && !failed(error, id)) { unavailable = true; paint(); } }
    })();
    refreshing = pending;
    try { await pending; } finally { if (refreshing === pending) refreshing = null; }
  }
  function visible() { refresh(); active?.recordOpen(); active?.observe(); }
  function stop() {
    actor = null; clearInterval(timer); timer = null;
    refreshing = null; lastPoll = 0;
    document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', visible);
    active?.cleanup(); active?.view.el.calDispose(); active = null;
    firstPage = firstPageRequest = null;
    total = readCount = deletedCount = editCount = 0; canPost = canDelete = canEdit = unavailable = false;
    dateEditing = false; historySince = null; snapshotAt = '';
  }
  function start(user, { previewRole = '', readOnly = false } = {}) {
    const role = readOnly ? 'viewer' : previewRole || user.role, preview = !!previewRole;
    const token = calendarSession()?.token;
    if (actor?.id === user.id && actor.role === role && actor.preview === preview && actor.token === token) return;
    stop(); actor = { ...user, ...(readOnly || previewRole ? { permissions: undefined } : {}), role, preview, token };
    document.addEventListener('visibilitychange', visible); window.addEventListener('focus', visible);
    timer = setInterval(() => { if (active && isActive() || Date.now()-lastPoll >= 30000) void refresh(); }, 5000); preload();
  }
  function bind(container) {
    button = container.querySelector('[data-cal-announcements]');
    button?.addEventListener('click', open); paint();
  }
  function markup({ label = 'Announcements', icon = false } = {}) {
    return `<button type="button" data-cal-announcements data-cal-announcement-label="${escAttr(label)}">${icon ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>' : ''}<span>${escText(label)}</span><span class="cal-unread-count" data-cal-announcement-count hidden aria-hidden="true"></span></button>`;
  }
  async function open({ host = null, onOptions = null, showOptions = true } = {}) {
    if (!actor || active) return;
    const id = actor, reader = id.role === 'viewer';
    if (!id.token || calendarSession()?.token !== id.token) { onSessionExpired('Your session expired. Sign in again.'); return; }
    const cached = currentFirstPage();
    let posting = false, deleting = false, reading = false, pendingTimer = null, operation = null, nextBefore = null, nextCursor = null, loading = false, syncing = null, knownDeletedCount = 0;
    const pending = new Set(), messages = new Map(), deletedIds = new Set(), visitUnread = new Set();
    let pageLoaded = false, initialPositioned = false;
    let editing = null, syncingEdits = null, knownEditCount = 0;
    let observer;
    const intro = previewing() ? '<p class="cal-announcement-intro">Preview only. Posts and read status stay unchanged. Choose Main admin to make changes.</p>' : '';
    const olderControl = `<button type="button" data-cal-older-announcements hidden>Load older ${reader ? 'messages' : 'announcements'}</button>`;
    const newControl = `<button type="button" data-cal-new-announcements hidden>Show new ${reader ? 'messages' : 'announcements'}</button>`;
    const composer = `<form class="cal-form cal-announcement-compose" hidden>
      <details class="cal-extra" data-cal-added-date hidden><summary>Set date and time</summary><label>Added date and time (optional)<input type="datetime-local" name="addedAt" step="60" disabled></label><p class="cal-form-note">${escText(timeZone.replaceAll('_', ' '))} time. Leave blank to use now.</p></details>
      <div class="cal-announcement-compose-row"><textarea name="message" aria-label="New announcement" dir="auto" maxlength="4000" rows="2" required placeholder="Write a message…"></textarea><button class="cal-primary" type="submit" aria-label="Send announcement">Send</button></div>
    </form>`;
    const content = intro + `<div class="cal-announcement-feed" tabindex="0" aria-label="Shul messages">${olderControl}<div data-cal-message-list><p>Loading messages…</p></div>${host ? '<p class="cal-latest-marker">Latest messages <span aria-hidden="true">↓</span></p>' : ''}</div>${newControl}<p class="cal-announcement-status" role="status" aria-live="polite"></p><button type="button" data-cal-announcement-retry hidden>Try again</button>${composer}`;
    const canLeave = () => !(posting || deleting || editing?.saving || (textarea.value.trim() || form.elements.addedAt.value || editDirty()) && !confirm('Discard your unsaved announcement changes?'));
    const canClose = () => {
        if (!canLeave()) return false;
        cleanup(); active = null; keepFirstPageReady(); return true;
    };
    let view;
    if (host) {
      const el = document.createElement('section');
      el.className = 'cal-messages-page';
      el.innerHTML = content + '<footer class="cal-dialog-header cal-messages-toolbar"><button type="button" data-cal-latest>Latest <span aria-hidden="true">↓</span></button>' + (showOptions ? '<button type="button" data-cal-message-options aria-label="Message options" title="Message options">⋯</button>' : '') + '</footer>';
      host.replaceChildren(el);
      el.calDispose = () => { cleanup(); el.remove(); };
      view = { el, title() {}, close() { if (canClose()) el.calDispose(); } };
      el.querySelector('[data-cal-message-options]')?.addEventListener('click', () => onOptions?.());
    } else view = dialog(content, { onClose: canClose });
    view.title(button?.dataset.calAnnouncementLabel || 'Announcements'); view.el.classList.add('cal-announcements-dialog');
    const controls = view.el.querySelector('.cal-dialog-header');
    if (messageAlertsAvailable()) {
      const close = controls.querySelector('[data-cal-close],[data-cal-message-options]');
      const alertButton = '<button type="button" data-cal-message-alerts>Phone alerts</button>';
      if (close) close.insertAdjacentHTML('beforebegin', alertButton);
      else controls.insertAdjacentHTML('beforeend', alertButton);
      controls.querySelector('[data-cal-message-alerts]').addEventListener('click', openMessageAlerts);
    }
    if (reader && !host) {
      view.el.classList.add('cal-announcement-reader');
      view.el.append(controls);
      controls.querySelector('[data-cal-close]').focus({ preventScroll: true });
    }
    const feed = view.el.querySelector('.cal-announcement-feed'), form = view.el.querySelector('form');
    const list = feed.querySelector('[data-cal-message-list]');
    const unreadDivider = document.createElement('div');
    unreadDivider.className = 'cal-unread-divider';
    unreadDivider.setAttribute('role', 'separator'); unreadDivider.setAttribute('aria-label', 'Unread messages');
    unreadDivider.innerHTML = '<span>Unread</span>';
    const textarea = form.elements.message, dateOptions = form.querySelector('[data-cal-added-date]');
    const send = form.querySelector('button[type=submit]'), messageStatus = view.el.querySelector('[role=status]');
    const older = view.el.querySelector('[data-cal-older-announcements]'), retry = view.el.querySelector('[data-cal-announcement-retry]');
    const newButton = view.el.querySelector('[data-cal-new-announcements]');
    const current = () => matches(id) && active?.view === view && view.el.isConnected;
    const atLatest = () => feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 16;
    const scrollToLatest = (smooth = false) => {
      feed.scrollTo({ top: feed.scrollHeight, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
    };
    const scrollToUnread = () => {
      const first = [...list.querySelectorAll('[data-announcement-id]')].find(node => !messages.get(node.dataset.announcementId)?.read);
      if (!first) { scrollToLatest(); return; }
      const target = first.previousElementSibling === unreadDivider ? unreadDivider : first;
      feed.scrollTop += target.getBoundingClientRect().top - feed.getBoundingClientRect().top - 12;
    };
    function placeUnreadDivider() {
      const first = [...list.querySelectorAll('[data-announcement-id]')].find(node => visitUnread.has(node.dataset.announcementId));
      if (!first) unreadDivider.remove();
      else if (first.previousElementSibling !== unreadDivider) list.insertBefore(unreadDivider, first);
    }
    const updateSend = () => { send.disabled = previewing() || posting || deleting || loading; };
    function rememberFeedPosition(follow = atLatest()) {
      if (follow) return scrollToLatest;
      const top = feed.scrollTop;
      const box = feed.getBoundingClientRect(), visible = [];
      for (const node of list.children) {
        const rect = node.getBoundingClientRect();
        if (rect.top >= box.bottom) break;
        if (rect.bottom > box.top) visible.push({ node, offset: rect.top - box.top });
      }
      return () => {
        const anchor = visible.find(({ node }) => node.isConnected);
        if (!anchor) { feed.scrollTop = top; return; }
        feed.scrollTop += anchor.node.getBoundingClientRect().top - feed.getBoundingClientRect().top - anchor.offset;
      };
    }
    const editDirty = () => editing && (editing.field.value !== editing.original || editing.dateField && editing.dateField.value !== editing.originalDate);
    function unsaved(event) {
      if (textarea.value.trim() || form.elements.addedAt.value || editDirty()) { event.preventDefault(); event.returnValue = ''; }
    }
    if (host) window.addEventListener('beforeunload', unsaved);
    function cleanup() { observer?.disconnect(); clearTimeout(pendingTimer); window.removeEventListener('beforeunload', unsaved); document.removeEventListener('prerenderingchange', activate); }
    function notice(text, error = false, source = '') {
      messageStatus.textContent = text; messageStatus.classList.toggle('cal-error', error); messageStatus.dataset.source = source;
    }
    function card(message) {
      const at = calendarAnnouncementDate(message);
      // A saved receipt changes the account's count, while this visit keeps its landmark.
      if (!message.read) visitUnread.add(message.id);
      const marked = visitUnread.has(message.id);
      return `<article class="cal-announcement-message${marked ? ' is-unread' : ''}" data-announcement-id="${escAttr(message.id)}"><header><strong>Shul</strong><time datetime="${escAttr(at)}">${escText(whenDate(at))}</time><span class="cal-announcement-new" ${marked ? '' : 'hidden'}>Unread</span></header><p dir="auto">${calendarMessageHtml(message.text)}</p>${eventLink?.(message) || ''}<div class="cal-announcement-actions"><button type="button" data-cal-edit-announcement="${escAttr(message.id)}" aria-label="${escAttr('Edit announcement from ' + whenDate(at))}" ${canEdit ? '' : 'hidden'}>Edit</button><button type="button" class="cal-announcement-delete" data-cal-delete-announcement="${escAttr(message.id)}" aria-label="${escAttr('Delete announcement from ' + whenDate(at))}" ${canDelete ? '' : 'hidden'}>Delete</button></div><span class="cal-announcement-end" data-cal-announcement-end="${escAttr(message.id)}" aria-hidden="true"></span></article>`;
    }
    const messageNode = key => [...feed.querySelectorAll('[data-announcement-id]')].find(node => node.dataset.announcementId === key);
    function paintMessage(message) {
      const node = messageNode(message.id); if (!node) return;
      node.querySelector(':scope > p').innerHTML = calendarMessageHtml(message.text);
      const at = calendarAnnouncementDate(message), time = node.querySelector('header time'); time.dateTime = at; time.textContent = whenDate(at);
      node.querySelector('[data-cal-edit-announcement]').setAttribute('aria-label', 'Edit announcement from ' + whenDate(at));
      node.querySelector('[data-cal-delete-announcement]').setAttribute('aria-label', 'Delete announcement from ' + whenDate(at));
    }
    function sortMessages() {
      if (editing) return;
      const focused = document.activeElement; let previous = null;
      for (const message of [...messages.values()].sort((a, b) => calendarAnnouncementOrder(b, a))) {
        const node = messageNode(message.id), before = previous ? previous.nextElementSibling : list.firstElementChild;
        if (node && node !== before) list.insertBefore(node, before);
        previous = node;
      }
      placeUnreadDivider();
      if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    }
    function expire() {
      if (!historySince) return;
      const ids = [...messages.values()].filter(message => calendarAnnouncementDate(message) < historySince).map(message => message.id);
      if (ids.length) removeDeleted(ids, false);
      if (nextCursor && nextCursor < historySince) { nextCursor = nextBefore = null; older.hidden = true; }
    }
    function applyEdits(values) {
      const restorePosition = rememberFeedPosition();
      for (const value of values) {
        const old = messages.get(value.id);
        if (deletedIds.has(value.id) || old && (value.revision || 1) <= (old.revision || 1)) continue;
        if (historySince && calendarAnnouncementDate(value) < historySince) { removeDeleted([value.id], false); continue; }
        const next = { ...old, ...value, read: old?.read ?? value.read ?? false }; messages.set(value.id, next);
        if (!old) { list.querySelector('.cal-empty')?.remove(); list.insertAdjacentHTML('beforeend', card(next)); }
        else if (editing?.id !== value.id) paintMessage(next);
      }
      sortMessages(); restorePosition(); observe();
    }
    async function syncEdits() {
      if (!current() || knownEditCount >= editCount) return;
      if (syncingEdits) return syncingEdits;
      syncingEdits = (async () => {
        try {
          do {
            const value = await request('/api/announcements/updates?after=' + knownEditCount); if (!current()) return;
            removeDeleted(value.hiddenIds || [], false); applyEdits(value.messages); editCount = Math.max(editCount, value.editCount);
            knownEditCount = value.nextAfter ?? value.editCount;
            if (value.nextAfter === null) break;
          } while (current() && knownEditCount < editCount);
          if (messageStatus.dataset.source === 'edits') { notice(''); retry.hidden = true; }
        } catch (error) { if (current() && !failed(error, id)) { notice('Edited announcements could not be loaded. Use Try again to retry.', true, 'edits'); retry.hidden = false; } }
      })();
      try { await syncingEdits; } finally { syncingEdits = null; }
    }
    function closeEditor() {
      if (!editing) return;
      const key = editing.id; messageNode(key)?.querySelector('.cal-announcement-edit-form')?.remove(); editing = null;
      if (messages.has(key)) paintMessage(messages.get(key));
      sortMessages();
      messageNode(key)?.querySelector('[data-cal-edit-announcement]')?.focus({ preventScroll: true });
    }
    function editMessage(key) {
      if (previewing() || !canEdit || posting || deleting || editing?.saving) return;
      if (editing?.id === key) { editing.field.focus(); return; }
      if (editDirty() && !confirm('Discard your unsaved announcement changes?')) return;
      closeEditor(); const message = messages.get(key), node = messageNode(key); if (!message || !node) return;
      const originalAt = calendarAnnouncementDate(message), originalDate = calendarAnnouncementLocalTime(originalAt, timeZone);
      node.insertAdjacentHTML('beforeend', `<form class="cal-form cal-announcement-edit-form"><label>Edit announcement<textarea name="text" rows="4" maxlength="${message.authorId === 'shul-sms-import' ? 16000 : 4000}" required>${escText(message.text)}</textarea></label>${dateEditing ? `<label>Added date and time<input type="datetime-local" name="addedAt" step="60" value="${escAttr(originalDate)}" required></label><p class="cal-form-note">${escText(timeZone.replaceAll('_', ' '))} time. Changing this moves the message in the list.</p>` : ''}<p class="cal-error" role="status"></p><div class="cal-form-actions"><button class="cal-primary" type="submit">Save changes</button><button type="button" data-cal-cancel-edit>Cancel</button></div></form>`);
      const editor = node.querySelector('.cal-announcement-edit-form'), field = editor.elements.text, error = editor.querySelector('[role=status]');
      const dateField = editor.elements.addedAt;
      const state = editing = { id: key, original: message.text, originalDate, dateField, revision: message.revision || 1, field, saving: false, operation: null };
      editor.querySelector('[data-cal-cancel-edit]').addEventListener('click', () => { if (!state.saving) closeEditor(); });
      editor.addEventListener('submit', async event => {
        event.preventDefault(); if (state.saving || !current()) return;
        try {
          const text = calendarAnnouncementText(field.value, message.authorId === 'shul-sms-import' ? 16000 : 4000);
          const addedAt = dateField ? calendarAnnouncementInstant(dateField.value, timeZone, originalAt) : undefined;
          if (!state.operation || state.operation.text !== text || state.operation.addedAt !== addedAt) state.operation = { operationId: crypto.randomUUID(), text, revision: state.revision, ...(addedAt ? { addedAt } : {}) };
          state.saving = true; field.disabled = true; editor.querySelectorAll('input,button').forEach(button => { button.disabled = true; }); error.textContent = 'Saving…';
          const value = await request('/api/announcements/' + encodeURIComponent(key), { method: 'PUT', body: state.operation });
          if (!current()) return;
          state.saving = false; closeEditor(); applyEdits([value.message]); status(value); notice('Announcement updated.'); await syncEdits();
        } catch (issue) { if (current() && !failed(issue, id)) { error.textContent = issue.message + ' Your changes are kept.'; if (issue.status === 409) await refresh(); else await syncEdits(); } }
        finally { state.saving = false; if (editor.isConnected) { field.disabled = false; editor.querySelectorAll('input,button').forEach(button => { button.disabled = false; }); } }
      });
      field.focus(); field.scrollIntoView({ block: 'nearest' });
    }
    function removeDeleted(ids, permanent = true) {
      const restorePosition = rememberFeedPosition();
      for (const key of ids) {
        if (editing?.id === key) closeEditor();
        if (permanent) deletedIds.add(key); pending.delete(key); messages.delete(key); visitUnread.delete(key);
        const node = [...feed.querySelectorAll('[data-announcement-id]')].find(item => item.dataset.announcementId === key);
        if (!node) continue;
        const focused = node.contains(document.activeElement), neighbor = node.nextElementSibling || node.previousElementSibling;
        observer?.unobserve(node.querySelector('[data-cal-announcement-end]')); node.remove();
        if (focused) (neighbor?.querySelector('[data-cal-delete-announcement]') || feed).focus({ preventScroll: true });
      }
      if (!messages.size) list.innerHTML = '<p class="cal-empty">No announcements yet.</p>';
      placeUnreadDivider();
      restorePosition();
    }
    async function syncDeleted() {
      if (!current() || knownDeletedCount >= deletedCount) return;
      if (syncing) return syncing;
      syncing = (async () => {
        try {
          const value = await request('/api/announcements/deleted'); if (!current()) return;
          removeDeleted(value.ids); knownDeletedCount = Math.max(knownDeletedCount, value.deletedCount);
          deletedCount = Math.max(deletedCount, value.deletedCount);
          if (messageStatus.dataset.source === 'deletions') { notice(''); retry.hidden = true; }
        } catch (error) { if (current() && !failed(error, id)) { notice('Announcement updates could not be loaded. Use Try again to retry.', true, 'deletions'); retry.hidden = false; } }
      })();
      try { await syncing; } finally { syncing = null; }
    }
    async function markRead() {
      if (!isActive() || previewing() || !current() || document.prerendering || reading || !pending.size || document.visibilityState !== 'visible') return;
      if (calendarSession()?.token !== id.token) { onSessionExpired('Your session expired. Sign in again.'); return; }
      reading = true; let saved = false;
      const ids = [...pending].slice(0, 100); ids.forEach(value => pending.delete(value));
      try {
        const value = await request('/api/announcements/read', { method: 'POST', body: { ids } });
        if (!matches(id)) return;
        status(value); saved = true;
        const cached = currentFirstPage();
        if (cached) {
          for (const message of cached.messages) if (ids.includes(message.id)) message.read = true;
          if (cached.total === total && value.snapshotAt === snapshotAt) cached.unread = value.unread;
        }
        if (current() && messageStatus.dataset.source === 'read') { notice(''); retry.hidden = true; }
        if (current()) for (const key of ids) {
          if (messages.has(key)) messages.get(key).read = true;
        }
      } catch (error) {
        if (current() && !failed(error, id)) { ids.forEach(value => pending.add(value)); notice('Read status could not be saved. Use Try again to retry.', true, 'read'); retry.hidden = false; }
      } finally { reading = false; if (saved && pending.size && current()) pendingTimer = setTimeout(markRead, 250); }
    }
    function observe() {
      observer?.disconnect();
      if (!isActive() || previewing() || !current() || !initialPositioned || document.prerendering || document.visibilityState !== 'visible') return;
      for (const node of feed.querySelectorAll('[data-cal-announcement-end]')) {
        if (!messages.get(node.dataset.calAnnouncementEnd)?.read) observer.observe(node);
      }
    }
    observer = new IntersectionObserver(entries => {
      if (!isActive() || previewing() || !current() || !initialPositioned || document.prerendering || document.visibilityState !== 'visible') return;
      for (const entry of entries) if (entry.isIntersecting) {
        pending.add(entry.target.dataset.calAnnouncementEnd); observer.unobserve(entry.target);
      }
      clearTimeout(pendingTimer); pendingTimer = setTimeout(markRead, 250);
    }, { threshold: 1 });
    function followNew() {
      if (isActive() && pageLoaded && !editing && !deleting) load(false, atLatest(), null, { background: true });
    }
    active = { view, latest: 0, following: false, newPending: false, form, feed, newButton, expire, observe, cleanup, canLeave, syncDeleted, syncEdits, followNew, recordOpen }; paint();
    async function load(append = false, follow = false, cachedPage = null, { latest = false, background = false } = {}) {
      if (!current() || loading || posting) return;
      if (!append && editing) {
        if (editing.saving || editDirty() && !confirm('Discard your unsaved announcement changes?')) return;
        closeEditor();
      }
      let loaded = false;
      loading = true; active.following = follow; older.disabled = retry.disabled = newButton.disabled = true; updateSend();
      try {
        const value = cachedPage || (append
          ? await request('/api/announcements' + (nextCursor ? '?cursor=' + encodeURIComponent(nextCursor) : '?before=' + nextBefore))
          : await fetchFirstPage());
        if (!current() || !append && editing || background && !isActive() || follow && !background && !atLatest()) return;
        const seekUnread = !initialPositioned && !document.prerendering && !append;
        const pages = [value], found = new Map(value.messages.map(message => [message.id, message]));
        let oldest = value;
        const cursors = new Set();
        // The first unread can be older than the newest 30 messages. Fetch only
        // the pages needed to include it, and never do this during prerendering.
        while ((seekUnread || background) && [...found.values()].filter(message => !message.read).length < oldest.unread) {
          const cursor = oldest.nextCursor ? '?cursor=' + encodeURIComponent(oldest.nextCursor) : oldest.nextBefore ? '?before=' + oldest.nextBefore : '';
          if (!cursor || cursors.has(cursor)) break;
          cursors.add(cursor);
          oldest = await request('/api/announcements' + cursor);
          if (!current()) return;
          pages.push(oldest);
          for (const message of oldest.messages) if (!found.has(message.id)) found.set(message.id, message);
        }
        if (background && !isActive()) return;
        const firstLoad = !pageLoaded;
        pageLoaded = true;
        if (messageStatus.dataset.source === 'load') notice('');
        const previousTop = feed.scrollTop;
        const restorePosition = background ? rememberFeedPosition() : append ? rememberFeedPosition(false) : latest ? () => { feed.scrollTop = previousTop; scrollToLatest(true); } : follow ? scrollToLatest : scrollToUnread;
        if (background && [...found.keys()].some(key => !messages.has(key)) && !atLatest()) active.newPending = true;
        const previous = new Map(messages);
        const oldFirst = [...previous.values()].sort(calendarAnnouncementOrder).at(-1);
        const fetchedFirst = [...found.values()].sort(calendarAnnouncementOrder).at(-1);
        const keepOlderCursor = !append && oldFirst && fetchedFirst && calendarAnnouncementOrder(oldFirst, fetchedFirst) >= 0;
        if (!append) list.innerHTML = '';
        else if (!messages.size) list.innerHTML = '';
        for (const item of pages.flatMap(page => page.messages)) if ((!append || !messages.has(item.id)) && !deletedIds.has(item.id)) {
          const old = previous.get(item.id), chosen = old && (old.revision || 1) > (item.revision || 1) ? old : item;
          const next = { ...chosen, read: !!(old?.read || item.read) };
          messages.set(item.id, next);
          if (append) list.insertAdjacentHTML('beforeend', card(next));
        }
        if (!append) for (const message of messages.values()) list.insertAdjacentHTML('beforeend', card(message));
        if (!messages.size) list.innerHTML = '<p class="cal-empty">No announcements yet.</p>';
        if (!append) {
          active.latest = Math.max(active.latest, value.total);
          knownEditCount = firstLoad ? value.editCount || 0 : Math.min(knownEditCount, value.editCount || 0);
          if (firstLoad) knownDeletedCount = value.deletedCount || 0;
        }
        else knownEditCount = Math.min(knownEditCount, value.editCount || 0);
        if (!keepOlderCursor) { nextBefore = oldest.nextBefore; nextCursor = oldest.nextCursor || null; }
        older.hidden = !nextCursor && !nextBefore; retry.hidden = true; status(oldest); sortMessages();
        if (seekUnread) initialPositioned = true;
        restorePosition();
        await syncDeleted(); await syncEdits(); observe();
        loaded = true;
      } catch (error) {
        if (current() && !failed(error, id)) {
          notice(error.message, true, 'load'); retry.hidden = false;
          if (!messages.size) list.innerHTML = '<p class="cal-empty">Announcements could not be loaded.</p>';
        }
      } finally {
        loading = false;
        if (current()) {
          active.following = false; older.disabled = retry.disabled = newButton.disabled = false; updateSend();
          paint();
          if (loaded && !initialPositioned && !document.prerendering) load(false, false, currentFirstPage());
        }
      }
    }
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (!current() || !canPost || send.disabled || editing?.saving) return;
      let text, addedAt; try { text = calendarAnnouncementText(textarea.value); if (dateEditing && form.elements.addedAt.value) addedAt = calendarAnnouncementInstant(form.elements.addedAt.value, timeZone); } catch (error) { notice(error.message, true, 'post'); return; }
      if (!operation || operation.text !== text || operation.addedAt !== addedAt) operation = { id: crypto.randomUUID(), text, ...(addedAt ? { addedAt } : {}) };
      posting = true; textarea.disabled = true; form.elements.addedAt.disabled = true; updateSend(); notice('Sending…');
      try {
        const value = await request('/api/announcements', { method: 'POST', body: operation });
        if (!current()) return;
        const message = value.message;
        if (message.sequence === active.latest + 1) active.latest = message.sequence;
        textarea.value = ''; form.elements.addedAt.value = ''; dateOptions.open = false; operation = null;
        status(value); notice('Announcement posted.');
        applyEdits([{ ...message, read: true }]);
        if (!addedAt) scrollToLatest();
        await syncDeleted(); await syncEdits();
      } catch (error) { if (current() && !failed(error, id)) notice(error.message + ' Your text is kept; try posting again.', true, 'post'); }
      finally { posting = false; if (current()) { textarea.disabled = false; form.elements.addedAt.disabled = !dateEditing; updateSend(); } }
    });
    feed.addEventListener('click', async event => {
      const calendar = event.target.closest('[data-cal-message-event]');
      if (calendar) { const message = messages.get(calendar.dataset.calMessageEvent); if (message) openEvent?.(message); return; }
      const edit = event.target.closest('[data-cal-edit-announcement]'); if (edit) { editMessage(edit.dataset.calEditAnnouncement); return; }
      const control = event.target.closest('[data-cal-delete-announcement]');
      if (previewing() || !control || !canDelete || posting || deleting || editing?.saving || !current() || !confirm('Delete this announcement for everyone?')) return;
      const messageId = control.dataset.calDeleteAnnouncement;
      deleting = true; control.disabled = true; updateSend(); notice('Deleting…');
      try {
        const value = await request('/api/announcements/' + encodeURIComponent(messageId), { method: 'DELETE' });
        if (!current()) return;
        status(value); removeDeleted([messageId]); notice('Announcement deleted.'); await syncDeleted();
      } catch (error) { if (current() && !failed(error, id)) notice(error.message + ' Try Delete again to retry.', true, 'delete'); }
      finally { deleting = false; if (current()) { control.disabled = false; updateSend(); } }
    });
    older.addEventListener('click', () => load(true));
    const showLatest = () => {
      if (total > active.latest) load(false, false, null, { latest: true }); else { scrollToLatest(true); observe(); }
    };
    newButton.addEventListener('click', () => {
      if (total > active.latest) load(); else { active.newPending = false; paint(); scrollToUnread(); observe(); }
    });
    view.el.querySelector('[data-cal-latest]')?.addEventListener('click', showLatest);
    feed.addEventListener('scroll', () => { if (current() && active.newPending && atLatest()) { active.newPending = false; paint(); } });
    retry.addEventListener('click', () => { markRead(); syncDeleted(); syncEdits(); load(); });
    let openRecorded = false;
    async function recordOpen() {
      if (!isActive() || openRecorded || !current() || previewing() || document.prerendering || document.visibilityState !== 'visible') return;
      if (calendarSession()?.token !== id.token) { onSessionExpired('Your session expired. Sign in again.'); return; }
      openRecorded = true;
      try {
        const value = await request('/api/announcements/open', { method: 'POST', body: { id: crypto.randomUUID(), recordOnly: true } });
        if (matches(id)) await applyStatus(value);
      } catch (error) { failed(error, id); }
    }
    async function activate() {
      if (!current()) return;
      await load(false, false, currentFirstPage());
      await recordOpen();
    }
    if (document.prerendering) document.addEventListener('prerenderingchange', activate, { once: true });
    active.ready = load(false, false, cached);
    active.reveal = async key => {
      await active?.ready;
      for (let page = 0; current() && !messages.has(key) && (nextCursor || nextBefore) && page < 50; page++) await load(true);
      if (!current()) return;
      const node = [...list.querySelectorAll('[data-announcement-id]')].find(node => node.dataset.announcementId === key);
      if (node) { feed.scrollTop += node.getBoundingClientRect().top - feed.getBoundingClientRect().top - 8; observe(); }
      else notice('The original message is no longer in the available message history.');
    };
    await active.ready;
    await recordOpen();
  }
  return { start, stop, bind, markup, open, reveal: key => active?.reveal?.(key), resume: () => { active?.observe(); active?.recordOpen(); refresh(); }, canLeave: () => active?.canLeave() ?? true, dispose: stop };
}
