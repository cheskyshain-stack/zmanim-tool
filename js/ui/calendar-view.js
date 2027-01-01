import { openCalendarGoogle } from './calendar-google.js';
import { simchaMessagePreview, simchaEventPresentation, simchaFromMessage, simchaRelation } from '../calendar/simcha-message.js';
import { calendarEventHtml } from './calendar-message-wording.js';
import { openCalendarSimchaImport } from './calendar-simcha-import.js';
import { CALENDAR_TYPES, CALENDAR_LEGACY_TYPES, CALENDAR_EVENT_DETAILS_MAX, calendarEventCategory, calendarEventDetails, calendarCongregationDetails, calendarAdminDetails, calendarDetailsFields, calendarEventTime, calendarMonth, calendarDateInMonth, calendarEvent, calendarEventsOn, calendarSerial, calendarISO, calendarStepMonth, calendarReaderMonths } from '../calendar/model.js';
import { calendarCompactDayFacts, fitCalendarDayFacts } from './calendar-day-facts.js';
import { calendarReadPreview, calendarWritePreview, CALENDAR_STORAGE_KEY } from '../calendar/storage.js';
import { calendarConfig, calendarRequest, calendarSession, calendarSessionWasCleared, restoreCalendarSession, rememberedCalendarSession } from '../calendar/api.js';
import { calendarReminderSlot, calendarSupportsReminderSchedule } from '../calendar/reminder-date.js';
import { shulNow } from '../zmanim/solar.js';
import { jewishDateString } from '../hebrew-calendar.js';
import { escText, escAttr } from '../util.js';
import { keepPosition } from './keep-position.js';
import { wirePullRefresh } from './pull-refresh.js';
import { ACCOUNT_PERMISSIONS, accountPermissions, hasAccountPermission, updatedAccountPermissions } from '../account-permissions.js';
import { accountReturnPath } from '../account-access.js';
import { confirmBillingIdentity } from '../billing-verification.js';
import { toolPageIsActive } from '../tool-activity.js';
import { loadTables } from '../data-loader.js';
import { wireCopyButton } from './copy.js';
import { createCalendarAnnouncements } from './calendar-announcements.js';
import { openCalendarActivity } from './calendar-activity.js';
import { openCalendarEmailImport } from './calendar-email-import.js';
import { openCalendarSmsImport } from './calendar-sms-import.js';
import { openCalendarMessageFeeds } from './calendar-message-feeds.js';
import { openCalendarPhoneReminders, turnOffCalendarPhoneReminders } from './calendar-phone-reminders.js';

let calendarAnalyticsOpened = false;
let calendarDialogCount = 0;

const calEscape = value => escText(String(value ?? ''));
const calFullDate = iso => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));

// The same view is used by the main admin and the restricted calendar account page.
// With no service configured, only the main admin gets a clearly labelled device preview.
export function renderCalendar(host, settings, tables, { standalone = false, management = '', setupToken = '', inviteToken = '', congregationPreview = false, reminderDate = '', reminderEventId = '', reminderPost = false, openMessages = false, googleReturnState = '', messagesOnly = true, updates = false, initialTab = 'messages', onPageTitle = null } = {}) {
  let container = host, updatesShell = null, stopUpdatesPull = null, unreadStatus = { unread: 0, unavailable: false };
  let tablesRequest = null;
  const calendarTables = () => tables ? Promise.resolve(tables) : tablesRequest || (tablesRequest = loadTables().then(value => tables = value).finally(() => { tablesRequest = null; }));
  const focused = standalone && ['calendar','messages'].includes(management);
  if (focused) { messagesOnly = management === 'messages'; openMessages = false; }
  else if (updates) messagesOnly = openMessages || !(initialTab === 'calendar' || reminderDate || googleReturnState);
  // The public tabs are the real reading experience for everyone, including owners.
  // My tools chooses the management context; stored server grants still authorize it.
  const congregation = standalone && (congregationPreview || !management);
  const areaName = updates ? 'Shul Updates' : 'Shul Messages';
  let messageEvents = [], simchaReview = [], messageEventError = '';
  const eventMessages = new Map();
  let googleAvailable = true, automaticCalendar = false;
  const googleButton = () => endpoint && user && googleAvailable && allowed('calendar') && !previewing() ? '<button type="button" data-cal-google>Google Calendar</button>' : '';
  async function loadMessageEvents(number) {
    if(!endpoint || !user || !automaticCalendar) return;
    const messages = [], seen = new Set(); let cursor = null;
    try {
      for(let page=0;page<50;page++){
        const value = await calendarRequest('/api/announcements?view=congregation'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
        if(disposed || number !== requestNumber) return;
        for(const message of value.messages || []) if(!seen.has(message.id)){seen.add(message.id);messages.push(message);}
        if(!value.nextCursor) break;
        if(value.nextCursor===cursor) throw Error('The message list changed. Refresh the calendar.');
        cursor=value.nextCursor;
        if(page===49) throw Error('There are too many messages to load at once.');
      }
      const result=simchaMessagePreview(messages,events);
      messageEvents=result.events;simchaReview=result.review;messageEventError='';
      eventMessages.clear();
      for (const message of messages) {
        const proposal = simchaFromMessage(message)?.event;
        if (!proposal) continue;
        const event = [...events, ...messageEvents].find(event => simchaRelation(event, proposal) === 'same');
        if (event) eventMessages.set(event.id, message.id);
      }
    }catch(error){if(disposed||number!==requestNumber)return;messageEvents=[];simchaReview=[];if(error.status===401)throw error;messageEventError=error.message;}
  }
  let today = calendarISO(shulNow(new Date(), settings).serial);
  let preferredDay = Number(today.slice(8));
  let month = today.slice(0, 7), selected = today, events = [], endpoint = '', user = null, previewRole = congregationPreview ? 'viewer' : 'owner';
  let reminderPublicKey = '', reminderSchedules = false, eventAudienceDetails = false, messageAlerts = false;
  let disposed = false, requestNumber = 0, busy = false, examples = false, storageError = '', loadError = '', note = '', registering = false;
  let sessionToken = '', forwardedMessages = false;
  const preparedRememberedToken = document.prerendering ? rememberedCalendarSession()?.token : '';
  const readerCache = new Map(), readerPending = new Map();
  let cacheEpoch = 0, swipe = null, swipeFrame = 0, suppressClickUntil = 0;
  const wheel = { last: 0, distance: 0, moved: false };
  const dialogs = new Set();
  const announcements = createCalendarAnnouncements({ dialog, timeZone: settings.timezone.id,
    isActive: () => toolPageIsActive() && (!updates || messagesOnly),
    onUnreadChange: value => { unreadStatus = value; paintUpdatesUnread(); },
    eventLink: updates ? message => {
      const event = automaticCalendar ? simchaFromMessage(message)?.event : null;
      if (!event || !dateAllowed(event.date)) return '';
      const label = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(event.date + 'T12:00:00Z'));
      return `<button type="button" class="cal-message-event" data-cal-message-event="${escAttr(message.id)}"><span aria-hidden="true">▦</span>${calEscape(label)} <span aria-hidden="true">↗</span></button>`;
    } : null,
    openEvent: async message => {
      const event = automaticCalendar ? simchaFromMessage(message)?.event : null;
      if (!event || !dateAllowed(event.date)) return;
      selected = event.date; month = selected.slice(0, 7); preferredDay = Number(selected.slice(8));
      await switchUpdatesTab('calendar');
      if (!disposed && user && !messagesOnly && selected === event.date) openDay(event.date);
    },
    messageAlertsAvailable: () => phoneRemindersAvailable() && messageAlerts && !previewing(),
    openMessageAlerts: () => openCalendarPhoneReminders(dialog, reminderPublicKey, false, 'messages'),
    onSessionExpired: message => {
      calendarSession(null); user = null; events = []; messageEvents=[]; simchaReview=[]; signIn(message);
    },
  });

  function paintUpdatesUnread() {
    const badge = updatesShell?.querySelector('[data-updates-unread]');
    if (!badge) return;
    badge.textContent = unreadStatus.unavailable ? '!' : unreadStatus.unread;
    badge.hidden = !unreadStatus.unavailable && !unreadStatus.unread;
    updatesShell.querySelector('[data-updates-tab="messages"]').setAttribute('aria-label', unreadStatus.unavailable ? 'Messages, unread count unavailable' : unreadStatus.unread ? `Messages, ${unreadStatus.unread} unread` : 'Messages');
  }
  function ensureUpdatesShell() {
    if (!updates || !user) return;
    onPageTitle?.(focused ? 'Manage ' + management : messagesOnly ? 'Messages' : 'Calendar');
    if (!updatesShell?.isConnected) {
      stopUpdatesPull?.();
      host.classList.add('cal-updates');
      host.innerHTML = `<section class="cal-updates-shell"><h2 class="cal-updates-title">Shul Updates</h2>
        <div class="cal-updates-bar"><button type="button" class="cal-updates-refresh" data-cal-refresh aria-label="Refresh Shul Updates" title="Refresh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3a7 7 0 0 0 11.6-1"/></svg></button><div class="cal-updates-tabs" role="tablist" aria-label="Shul Updates">
          <button type="button" role="tab" id="updates-messages-tab" aria-controls="updates-messages-panel" data-updates-tab="messages"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/></svg><span>Messages</span><span class="cal-unread-count" data-updates-unread hidden aria-hidden="true"></span></button>
          <button type="button" role="tab" id="updates-calendar-tab" aria-controls="updates-calendar-panel" data-updates-tab="calendar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18"/></svg><span>Calendar</span></button>
        </div><button type="button" class="cal-updates-account" data-cal-options data-cal-message-options aria-label="Account options" title="Account">⋯</button></div><div id="updates-messages-panel" class="cal-updates-panel" role="tabpanel" aria-labelledby="updates-messages-tab"></div><div id="updates-calendar-panel" class="cal-updates-panel" role="tabpanel" aria-labelledby="updates-calendar-tab" hidden></div></section>`;
      updatesShell = host.querySelector('.cal-updates-shell');
      if (focused) {
        updatesShell.querySelector('.cal-updates-tabs').remove();
        updatesShell.querySelector(`#updates-${messagesOnly ? 'calendar' : 'messages'}-panel`).remove();
        const panel = updatesShell.querySelector('.cal-updates-panel');
        panel.hidden = false; panel.setAttribute('role','region'); panel.removeAttribute('aria-labelledby');
        panel.setAttribute('aria-label','Manage ' + management);
        updatesShell.querySelector('h2').textContent = 'Manage ' + management;
        updatesShell.querySelector('.cal-updates-bar').classList.add('cal-tool-bar');
        updatesShell.querySelector('[data-cal-refresh]').setAttribute('aria-label','Refresh ' + management);
      }
      updatesShell.querySelector('[data-cal-refresh]').addEventListener('click', refreshCalendar);
      updatesShell.querySelector('[data-cal-options]').addEventListener('click', calendarOptions);
      stopUpdatesPull = wirePullRefresh(updatesShell, { canPull: () => {
        if (!user || document.prerendering || dialogs.size || window.scrollY > 0 || document.activeElement?.matches('input,textarea,select,[contenteditable]')) return false;
        const feed = updatesShell.querySelector('.cal-announcement-feed');
        return !messagesOnly || !!feed && feed.scrollTop <= 0;
      }, refresh: refreshCalendar });
      updatesShell.querySelectorAll('[data-updates-tab]').forEach(button => button.addEventListener('click', () => switchUpdatesTab(button.dataset.updatesTab)));
      updatesShell.querySelector('[role="tablist"]')?.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        switchUpdatesTab(event.key === 'Home' ? 'messages' : event.key === 'End' ? 'calendar' : messagesOnly ? 'calendar' : 'messages');
        updatesShell.querySelector(`[data-updates-tab="${messagesOnly ? 'messages' : 'calendar'}"]`).focus();
      });
    }
    const tab = messagesOnly ? 'messages' : 'calendar';
    updatesShell.querySelectorAll('[data-updates-tab]').forEach(button => {
      const active = button.dataset.updatesTab === tab;
      button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
    });
    for (const name of ['messages', 'calendar']) {
      const panel = updatesShell.querySelector(`#updates-${name}-panel`);
      if (panel) panel.hidden = name !== tab;
    }
    container = updatesShell.querySelector(`#updates-${tab}-panel`);
    if (standalone) {
      document.body.classList.toggle('cal-messages-body', messagesOnly);
      document.body.classList.toggle('cal-reader-page', !messagesOnly);
    }
    paintUpdatesUnread();
  }
  function switchUpdatesTab(tab) {
    if (!user || !updates || focused || !['messages', 'calendar'].includes(tab) || messagesOnly === (tab === 'messages')) return;
    const feed = updatesShell.querySelector('.cal-announcement-feed');
    if (messagesOnly && feed) feed.dataset.updatesScroll = feed.scrollTop;
    requestNumber++; busy = false;
    messagesOnly = tab === 'messages'; ensureUpdatesShell();
    if (standalone) {
      const url = new URL(location.href);
      if (messagesOnly) url.searchParams.delete('tab'); else url.searchParams.set('tab', 'calendar');
      url.searchParams.delete('messages'); history.replaceState(history.state, '', url);
    }
    if (messagesOnly) {
      draw();
      if (feed) feed.scrollTop = Number(feed.dataset.updatesScroll) || 0;
      announcements.resume();
    } else return loadEvents();
  }

  function previewBackupMarkup() {
    return standalone || messagesOnly ? '' : '<details><summary>Previous device preview</summary><p>Earlier test events stay in the browser that created them. Download a backup from that device to keep a copy. They are not uploaded to the shared calendar.</p><button type="button" data-cal-preview-backup>Download device preview backup</button><p class="cal-error" role="status" data-cal-preview-status></p></details>';
  }
  function bindPreviewBackup(scope) {
    scope.querySelector('[data-cal-preview-backup]')?.addEventListener('click', () => {
      try {
        const raw = localStorage.getItem(CALENDAR_STORAGE_KEY) || JSON.stringify({ version: 1, events: [] });
        const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' })), link = document.createElement('a');
        link.href = url; link.download = 'lakewood-commons-calendar-preview-backup.json'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch { scope.querySelector('[data-cal-preview-status]').textContent = 'The stored preview could not be read for backup. Try again on the device that created it.'; }
    });
  }

  function dialog(html, { onClose } = {}) {
    const previous = document.activeElement, el = document.createElement('dialog');
    const titleId = 'cal-dialog-title-' + ++calendarDialogCount;
    el.className = 'cal-dialog no-print'; el.setAttribute('aria-labelledby', titleId);
    el.innerHTML = `<header class="cal-dialog-header"><h2 id="${titleId}">Calendar</h2><button type="button" data-cal-close aria-label="Close">×</button></header>${html}`;
    let focusFrame;
    const size = () => {
      const view = window.visualViewport;
      el.style.setProperty('--cal-dialog-top', `${(view?.offsetTop || 0) + 16}px`);
      el.style.setProperty('--cal-dialog-height', `${(view?.height || innerHeight) - 32}px`);
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        const field = document.activeElement;
        if (!el.isConnected || !el.contains(field) || !field.matches('input,textarea,select')) return;
        const box = el.getBoundingClientRect(), active = field.getBoundingClientRect();
        if (active.bottom > box.bottom - 16) el.scrollTop += active.bottom - box.bottom + 16;
        else if (active.top < box.top + 12) el.scrollTop -= box.top + 12 - active.top;
      });
    };
    const close = () => {
      if (onClose && onClose() === false) return;
      const wasOpen = el.open;
      el.close(); el.remove(); dialogs.delete(el);
      cancelAnimationFrame(focusFrame);
      window.visualViewport?.removeEventListener('resize', size);
      window.visualViewport?.removeEventListener('scroll', size);
      if (wasOpen && toolPageIsActive() && previous?.isConnected) previous.focus({ preventScroll: true });
    };
    el.querySelector('[data-cal-close]').addEventListener('click', close);
    el.addEventListener('cancel', event => { event.preventDefault(); close(); });
    el.addEventListener('click', event => {
      if (event.target !== el) return;
      const box = el.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    });
    el.calDispose = () => { onClose = null; close(); };
    dialogs.add(el); document.body.appendChild(el); size();
    window.visualViewport?.addEventListener('resize', size);
    window.visualViewport?.addEventListener('scroll', size);
    // Prepared owner tools can load their contents without taking focus away
    // from the active editor. A native modal becomes interactive on reveal.
    el.calActivate = () => { if (!disposed && el.isConnected && !el.open && toolPageIsActive()) el.showModal(); };
    el.calActivate();
    return { el, close, title: text => { el.querySelector('h2').textContent = text; } };
  }

  function sampleEvents() {
    if (!examples) return [];
    const info = calendarMonth(month, settings, tables);
    const firstShabbos = info.days.find(day => day.inMonth && day.shabbos)?.iso || info.first;
    const definitions = [['kiddush', 'Example Kiddush', firstShabbos], ['wedding', 'Example Chasuna', month + '-11'],
      ['bar-mitzva-shabbos', 'Example bar mitzva shabbos', calendarISO(calendarSerial(firstShabbos) + 14)], ['shalom-zachor', 'Example Shalom Zachor', month + '-18']];
    return definitions.map(([type, title, date], index) => ({ ...calendarEvent({ type, title, date, description: 'An example to try the calendar design. This event is not saved.' }), id: 'example-' + index, example: true }));
  }
  const visibleEvents = () => [...events.filter(event => (automaticCalendar || event.createdBy !== 'simcha-message-import') && (!reader() || event.visibility !== 'admins')).map(simchaEventPresentation), ...sampleEvents(), ...(automaticCalendar ? messageEvents : [])];
  const eventName = event => {
    const prefix = calendarEventCategory(event).label + ': ';
    return event.title.startsWith(prefix) ? event.title.slice(prefix.length) : event.title;
  };
  const eventLabel = event => eventName(event) === calendarEventCategory(event).label ? eventName(event) : calendarEventCategory(event).label + ': ' + eventName(event);
  const role = () => congregation ? 'viewer' : user?.role === 'owner' ? previewRole : user?.role;
  const previewing = () => !congregation && user?.role === 'owner' && previewRole !== 'owner';
  const allowed = key => (!standalone || management === key) && hasAccountPermission(congregation || previewing() ? { role: role() } : user, key);
  const reader = () => !!endpoint && !allowed('calendar');
  const sharedLayout = () => !!endpoint && !!user;
  const monthAllowed = value => !reader() || value >= calendarReaderMonths(today).first && value <= calendarReaderMonths(today).last;
  const dateAllowed = value => value >= '1900-01-01' && value <= '2299-12-31' && monthAllowed(value.slice(0, 7));
  const canAdd = () => !endpoint || allowed('calendar');
  const canEdit = event => !event.example && !event.simchaPreview && (!endpoint || allowed('calendar') && (role() === 'owner' || event.createdBy === user.id));
  const hebrewLabel = date => jewishDateString(calendarSerial(date), false, settings.useGregorianBefore1582);
  function eventCard(event) {
    const type = calendarEventCategory(event), adminsOnly = event.visibility === 'admins', editable = canEdit(event);
    const shared = calendarCongregationDetails(event), admin = reader() ? '' : calendarAdminDetails(event);
    const clock = !event.endTime && /^(?:Chuppah|Shacharis|Time): \d{1,2}:/mu.test(shared) ? '' : calendarEventTime(event);
    return `<article class="cal-event-card cal-type-${type.id}"><div class="cal-event-meta"><span class="cal-tag">${calEscape(type.label)}</span>${event.example ? '<span class="cal-example-tag">Example</span>' : ''}${event.simchaPreview ? '<span class="cal-example-tag">From message</span>' : ''}${adminsOnly ? '<span class="cal-visibility-tag">Admins only</span>' : ''}</div>
      ${shared ? `${admin ? '<h4>Congregation information</h4>' : ''}<p class="cal-event-description" dir="auto">${calendarEventHtml(shared)}</p>` : ''}
      ${admin ? `${shared ? '<h4>Admin information</h4>' : ''}<p class="cal-event-description" dir="auto">${calEscape(admin)}</p>` : ''}
      ${clock ? `<p class="cal-event-clock">${calEscape(clock)}</p>` : ''}
      ${event.date !== event.endDate ? `<p class="cal-event-meta">${calEscape(calFullDate(event.date))} to ${calEscape(calFullDate(event.endDate))}</p>` : ''}
      ${updates && automaticCalendar && eventMessages.has(event.id) ? `<button type="button" class="cal-message-event" data-cal-read-message="${escAttr(eventMessages.get(event.id))}">Read announcement</button>` : ''}
      ${admin || editable ? `<div class="cal-event-actions">${admin ? `<button type="button" data-cal-copy-event="${escAttr(event.id)}" title="Copy admin information">Copy</button>` : ''}${editable ? `<button type="button" data-cal-edit="${escAttr(event.id)}">Edit</button><button type="button" data-cal-delete="${escAttr(event.id)}" ${previewing() ? 'disabled' : ''}>Delete</button>` : ''}</div>` : ''}</article>`;
  }
  function dayHtml(date) {
    const info = calendarMonth(date.slice(0, 7), settings, tables), day = info.days.find(item => item.iso === date);
    const list = calendarEventsOn(visibleEvents(), date);
    return `<div class="cal-day-heading"><p class="cal-eyebrow">${date === today ? 'Today' : 'Selected day'}</p><h3>${calEscape(calFullDate(date))}</h3><p lang="he" dir="rtl">${calEscape(day.hebrewLabel)}</p></div>
      ${day.facts.length || day.parsha || day.specialLabel || day.mevarchim ? `<div class="cal-day-facts" lang="he" dir="rtl">${day.specialLabel ? `<p>${calEscape(day.specialLabel)}</p>` : ''}${day.facts.map(fact => `<p>${calEscape(fact)}</p>`).join('')}${day.parsha ? `<p>פרשת ${calEscape(day.parsha)}</p>` : ''}${day.mevarchim ? '<p>מברכים</p>' : ''}</div>` : ''}
      <div class="cal-day-events">${busy ? '<p class="cal-empty">Loading events…</p>' : loadError ? `<p class="cal-error">${calEscape(loadError)}</p><button type="button" data-cal-reload>Try again</button>` : list.length ? list.map(eventCard).join('') : `<p class="cal-empty">${canAdd() ? 'Nothing added yet.<br>Add a simcha, schedule or announcement.' : 'No events for this day.'}</p>`}</div>
      <p class="cal-error cal-day-status" role="status"></p>${canAdd() ? `<button type="button" class="cal-primary cal-day-add" data-cal-add="${date}" ${busy || storageError || loadError ? 'disabled' : ''}>+ Add an event</button>` : ''}`;
  }
  function wireDay(scope, close = () => {}) {
    scope.querySelectorAll('[data-cal-read-message]').forEach(button => button.addEventListener('click', () => { close(); switchUpdatesTab('messages'); announcements.reveal(button.dataset.calReadMessage); }));
    scope.querySelectorAll('[data-cal-copy-event]').forEach(button => {
      const item = events.find(event => event.id === button.dataset.calCopyEvent);
      if (item) wireCopyButton(button, () => calendarAdminDetails(item));
    });
    scope.querySelectorAll('[data-cal-reload]').forEach(button => button.addEventListener('click', () => { close(); loadEvents(); }));
    scope.querySelectorAll('[data-cal-add]').forEach(button => button.addEventListener('click', () => { close(); editEvent(null, button.dataset.calAdd); }));
    scope.querySelectorAll('[data-cal-edit]').forEach(button => button.addEventListener('click', () => { const item = events.find(event => event.id === button.dataset.calEdit); close(); if (item) editEvent(item); }));
    scope.querySelectorAll('[data-cal-delete]').forEach(button => button.addEventListener('click', async () => {
      const event = events.find(item => item.id === button.dataset.calDelete);
      if (!event || !confirm(`Delete “${event.title}” from the calendar?`)) return;
      button.disabled = true;
      try { await saveEvent(event, true); close(); note = 'Event deleted.'; redraw(); }
      catch (error) { note = error.message; button.disabled = false; if (scope.querySelector('.cal-day-status')) scope.querySelector('.cal-day-status').textContent = error.message; redraw(); }
    }));
  }
  function redraw() {
    if (disposed) return;
    keepPosition(container, draw);
  }
  function viewChoice() {
    return `<label class="cal-view-choice">View as<select data-cal-view aria-label="View Shul Updates as"><option value="owner" ${previewRole === 'owner' ? 'selected' : ''}>Main admin</option><option value="editor" ${previewRole === 'editor' ? 'selected' : ''}>Editor</option><option value="viewer" ${previewRole === 'viewer' ? 'selected' : ''}>Congregation</option></select></label>`;
  }
  function bindViewChoice(scope, close = () => {}) {
    scope.querySelector('[data-cal-view]')?.addEventListener('change', event => {
      if ((messagesOnly || updates) && !announcements.canLeave()) { event.target.value = previewRole; return; }
      const next = event.target.value; close(); previewRole = next;
      clearReaderCache();
      if (!monthAllowed(month)) { month = today.slice(0, 7); selected = today; preferredDay = Number(today.slice(8)); }
      loadEvents();
    });
  }
  async function signOut() {
    if ((messagesOnly || updates) && !announcements.canLeave()) return;
    try { await turnOffCalendarPhoneReminders(); } catch { /* Sign-out still ends the session. */ }
    try { await calendarRequest('/api/session', { method: 'DELETE' }); } catch { /* The local session is always removed. */ }
    calendarSession(null); user = null; events = []; messageEvents=[]; simchaReview=[]; signIn();
  }
  const phoneRemindersAvailable = () => standalone && !!reminderPublicKey;
  async function feedbackInbox() {
    let dispose = null, closed = false;
    const cleanup = () => { closed = true; dispose?.(); dispose = null; };
    const view = dialog('<div data-cal-feedback><p role="status">Opening suggestions…</p></div>', { onClose: cleanup });
    view.el.classList.add('cal-feedback-dialog');
    view.el.addEventListener('close', cleanup, { once: true });
    view.title('Comments & suggestions');
    if (!endpoint) { view.el.querySelector('[data-cal-feedback]').textContent = 'Open the shul website online to use suggestions.'; return; }
    try {
      const { mountSiteFeedback } = await import('../site-feedback.js');
      if (!closed && view.el.isConnected) dispose = mountSiteFeedback(view.el.querySelector('[data-cal-feedback]'), { inbox: true });
    } catch {
      if (!closed && view.el.isConnected) view.el.querySelector('[data-cal-feedback]').textContent = 'Suggestions could not be opened. Close and try again.';
    }
  }
  function wireMessageConnections(scope, close) {
    const actions = [
      ['LC Text connection','calEmailImport',() => openCalendarEmailImport({ dialog, timeZone: settings.timezone.id })],
      ['Shul SMS connection','calSmsImport',() => openCalendarSmsImport({ dialog, timeZone: settings.timezone.id })],
      ['Share messages','calMessageFeeds',() => openCalendarMessageFeeds({ dialog, timeZone: settings.timezone.id })],
    ];
    if (!messagesOnly && automaticCalendar) actions.push(['Simchos from messages','calSimchaImport',() => openCalendarSimchaImport({ dialog, onSaved: loadEvents })]);
    for (const [label,key,open] of actions) {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset[key] = '';
      button.addEventListener('click',() => { close(); open(); }); scope.append(button);
    }
  }
  function calendarOptions() {
    if (messagesOnly) {
      const view = dialog(`<p>Signed in as ${calEscape(user.name)}.</p>${user.role === 'owner' && !congregation ? viewChoice() : ''}${management === 'messages' && user.role === 'owner' && !previewing() ? '<details class="cal-extra"><summary>Message connections</summary><div class="cal-person-actions" data-cal-message-connections></div></details>' : ''}<div class="cal-options-actions"><button type="button" data-cal-signout>Sign out</button></div>`);
      view.title('Account'); bindViewChoice(view.el, view.close);
      const connections = view.el.querySelector('[data-cal-message-connections]');
      if (connections) wireMessageConnections(connections, view.close);
      if (forwardedMessages && updates && !management && !congregationPreview) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = 'Connect a system';
        button.addEventListener('click', () => location.assign('/messages/forwarded/'));
        view.el.querySelector('.cal-options-actions').prepend(button);
      }
      view.el.querySelector('[data-cal-signout]').addEventListener('click', signOut);
      return;
    }
    const view = dialog(`${user.role === 'owner' && !congregation ? `${viewChoice()}${previewing() ? '<p class="cal-form-note">Preview only. Choose Main admin here to make changes.</p>' : ''}` : ''}<p>Signed in as ${calEscape(user.name)}.</p><div class="cal-options-actions">
      ${canAdd() ? `<button type="button" data-cal-add="${selected}" ${busy || !tables || storageError || loadError ? 'disabled' : ''}>Add an event</button>` : ''}
      ${!reader() ? '<button type="button" data-cal-choose-month>Go to month</button>' : ''}
      ${user.role === 'owner' && !congregation && !previewing() && simchaReview.length ? `<button type="button" data-cal-simcha-unclear>Review unclear messages (${simchaReview.length})</button>` : ''}
      ${googleButton()}<button type="button" data-cal-signout>Sign out</button></div>
      <details class="cal-extra"><summary>Event colors</summary><div class="cal-legend">${CALENDAR_TYPES.map(type => `<span class="cal-type-${type.id}"><i aria-hidden="true"></i>${calEscape(type.label)}</span>`).join('')}</div></details>`);
    view.title(updates ? 'Account' : 'Calendar options'); bindViewChoice(view.el, view.close);
    wireDay(view.el, view.close);
    view.el.querySelector('[data-cal-choose-month]')?.addEventListener('click',()=>{view.close();chooseMonth();});
    view.el.querySelector('[data-cal-simcha-unclear]')?.addEventListener('click',()=>{view.close();reviewMessages();});
    view.el.querySelector('[data-cal-google]')?.addEventListener('click',()=>{view.close();openCalendarGoogle(dialog);});
    view.el.querySelector('[data-cal-signout]').addEventListener('click', signOut);
  }
  function reviewMessages() {
    const view=dialog(simchaReview.map(item=>`<article class="cal-announcement-message"><p><strong>${calEscape(item.reason)}</strong></p><p dir="auto" style="white-space:pre-wrap">${calEscape(item.text)}</p></article>`).join(''));
    view.title('Simcha messages to review');
  }
  function openDay(date, { event, missingEvent = false, remindToPost = false } = {}) {
    const content = event
      ? `<div class="cal-day-heading"><h3>${calEscape(calFullDate(event.date))}</h3><p lang="he" dir="rtl">${calEscape(hebrewLabel(event.date))}</p></div>
        <div class="cal-day-events">${eventCard(event)}</div><p class="cal-error cal-day-status" role="status"></p>`
      : (missingEvent ? '<p class="cal-form-note">The event in this reminder is unavailable.</p>' : '') + dayHtml(date);
    const view = dialog(content); view.title(event ? 'Event details' : 'Day details'); wireDay(view.el, view.close);
    if (remindToPost && !reader() && canAdd()) {
      view.el.insertAdjacentHTML('beforeend', '<button type="button" data-cal-post-reminder>Post an announcement</button>');
      view.el.querySelector('[data-cal-post-reminder]').addEventListener('click', () => { view.close(); announcements.open(); });
    }
  }
  async function openCalendarSession(session) {
    sessionToken = calendarSession()?.token || '';
    forwardedMessages = session.forwardedMessages === true;
    googleAvailable = session.googleCalendar !== false;
    automaticCalendar = session.simchaImport === true;
    if (!automaticCalendar) { messageEvents = []; simchaReview = []; eventMessages.clear(); }
    if (messagesOnly && !updates) {
      user = session.user; reminderPublicKey = session.reminderPublicKey || '';
      messageAlerts = session.messageAlerts === true;
      openMessages = false; googleReturnState = ''; reminderDate = reminderEventId = '';
      await loadEvents();
      return;
    }
    const googleReturn = /^([a-f0-9]{64}|cancelled)$/.exec(googleReturnState);
    googleReturnState='';
    if (googleReturn) {
      history.replaceState(null,'',location.pathname+location.search);
      setTimeout(()=>{if(!disposed&&user) openCalendarGoogle(dialog,googleReturn[1]);},0);
    }
    user = session.user; reminderPublicKey = session.reminderPublicKey || '';
    const returnPath = accountReturnPath(new URLSearchParams(location.search).get('return'));
    if (returnPath && !document.prerendering) { location.replace(returnPath); return; }
    reminderSchedules = session.reminderSchedules === true;
    eventAudienceDetails = session.eventAudienceDetails === true;
    messageAlerts = session.messageAlerts === true;
    if (updates && !focused && messagesOnly && !navigator.connection?.saveData) calendarTables().catch(() => {});
    const { calendarRefresh, ...historyState } = history.state || {};
    if (calendarRefresh) {
      if (updates && !focused && ['messages', 'calendar'].includes(calendarRefresh.tab)) messagesOnly = calendarRefresh.tab === 'messages';
      history.replaceState(historyState, '');
      if (user.role === 'owner' && !congregation) {
        if (['owner','editor','viewer'].includes(calendarRefresh.role)) previewRole = calendarRefresh.role;
        else if (calendarRefresh.preview) previewRole = 'viewer';
      }
      const first = calendarRefresh.month + '-01', day = calendarRefresh.selected;
      if (Number.isFinite(calendarSerial(first)) && dateAllowed(first)) {
        month = calendarRefresh.month;
        selected = Number.isFinite(calendarSerial(day)) && dateAllowed(day) ? day : first;
      }
    }
    const target = calendarRefresh ? '' : reminderDate;
    const eventId = calendarRefresh ? '' : reminderEventId;
    reminderDate = '';
    reminderEventId = '';
    const requested = Number.isFinite(calendarSerial(target)) && dateAllowed(target);
    if (requested) { month = target.slice(0, 7); selected = target; }
    preferredDay = Number(selected.slice(8));
    const wantsAccess = new URLSearchParams(location.search).get('access') === '1' && !disposed && user?.role === 'owner' && !congregation && !previewing() && !document.prerendering;
    const wantsInbox = management === 'feedback' && new URLSearchParams(location.search).get('inbox') === '1' && !disposed && user?.role === 'owner' && !congregation && !previewing() && !document.prerendering;
    if (wantsInbox && window.frameElement?.dataset.homeToolKey === 'feedback') {
      const url = new URL(location.href); url.searchParams.delete('inbox'); history.replaceState(history.state, '', url);
      await feedbackInbox(); return;
    }
    // The Home tool opens account controls directly, without loading Calendar first.
    if (wantsAccess && window.frameElement?.dataset.homeToolKey === 'access') {
      const url = new URL(location.href); url.searchParams.delete('access'); history.replaceState(history.state, '', url);
      await access(); return;
    }
    const loading = loadEvents();
    if (calendarRefresh?.focus) (updatesShell || container).querySelector('[data-cal-refresh]')?.focus({ preventScroll: true });
    await loading;
    if (wantsInbox && !disposed && user?.role === 'owner') {
      const url = new URL(location.href); url.searchParams.delete('inbox'); history.replaceState(history.state, '', url);
      await feedbackInbox();
    }
    if (wantsAccess) {
      const url = new URL(location.href); url.searchParams.delete('access'); history.replaceState(history.state, '', url);
      await access();
    }
    if (openMessages && !disposed && user === session.user) {
      openMessages = false;
      const url = new URL(location.href);
      if (updates) url.searchParams.delete('tab');
      url.searchParams.delete('messages'); history.replaceState(history.state, '', url);
      announcements.open();
      return;
    }
    if (requested && !disposed && user === session.user) {
      const event = eventId && visibleEvents().find(item => item.id === eventId);
      openDay(target, { event, missingEvent: !!eventId && !event && !loadError, remindToPost: reminderPost && (!eventId || !!event) });
    }
  }
  function fitReader() {
    if (disposed) return;
    if (messagesOnly) {
      const shell = container.querySelector('.cal-messages-shell');
      if (shell) {
        const viewport = window.visualViewport;
        const bottom = (viewport?.height || innerHeight) + (viewport?.offsetTop || 0);
        shell.style.height = Math.max(140, bottom - shell.getBoundingClientRect().top) + 'px';
      }
      return;
    }
    const calendar = container.querySelector('.shul-calendar');
    if (sharedLayout() && calendar) {
      const top = Math.max(0, calendar.getBoundingClientRect().top), bottom = parseFloat(getComputedStyle(container).paddingBottom) || 0;
      const rows = Number(container.style.getPropertyValue('--cal-weeks'));
      const chrome = calendar.getBoundingClientRect().height - calendar.querySelector('tbody').getBoundingClientRect().height;
      container.style.setProperty('--cal-reader-chrome', `${chrome}px`);
      const rowHeight = Math.min(128, Math.max(72, calendar.clientWidth * 1.35 / 7));
      const viewport = window.visualViewport?.height || innerHeight;
      const available = standalone
        ? Math.min(container.clientHeight - bottom, viewport - document.querySelector('.cal-editor-header').getBoundingClientRect().height - bottom)
        : viewport - top - bottom;
      container.style.setProperty('--cal-reader-height', `${Math.max(0, Math.floor(Math.min(available, chrome + rows * rowHeight)))}px`);
    } else container.style.removeProperty('--cal-reader-height');
    fitCalendarDayFacts(container, sharedLayout());
  }
  function gridFacts(day) {
    if (sharedLayout()) return calendarCompactDayFacts(day);
    return `${day.specialLabel ? `<span class="cal-observance">${calEscape(day.specialLabel)}</span>` : ''}${day.facts.map(fact => `<span>${calEscape(fact)}</span>`).join('')}${day.parsha ? `<span class="cal-parsha">${calEscape(day.parsha)}</span>` : ''}${day.mevarchim ? '<span class="cal-observance">מברכים</span>' : ''}`;
  }
  function mobileEvents(list) {
    if (!list.length) return '';
    const types = [...new Set(list.map(event => event.type))];
    const text = list.length > 1 || sharedLayout() ? `${list.length} ${list.length === 1 ? 'event' : 'events'}` : calendarEventCategory(list[0]).compact;
    return `<span class="cal-mobile-events" aria-hidden="true"><span class="cal-event-total">${calEscape(text)}</span><span class="cal-event-colors">${types.map(type => `<i class="cal-type-${type}"></i>`).join('')}</span></span>`;
  }
  function draw() {
    ensureUpdatesShell();
    if (messagesOnly) {
      container.classList.remove('is-cal-congregation');
      container.classList.add('is-messages-host');
      if (standalone) document.body.classList.add('cal-messages-body');
      if (updates && container.querySelector('.cal-messages-page')) { fitReader(); return; }
      container.innerHTML = '<section class="cal-messages-shell"><h2>Shul Messages</h2><div data-cal-message-page></div></section>';
      fitReader();
      announcements.open({ host: container.querySelector('[data-cal-message-page]'), onOptions: calendarOptions, showOptions: !updates });
      return;
    }
    const info = calendarMonth(month, settings, tables), all = visibleEvents();
    const weeks = Array.from({ length: info.days.length / 7 }, (_, i) => info.days.slice(i * 7, i * 7 + 7));
    const isReader = reader();
    const shared = sharedLayout();
    const messages = updates ? '' : announcements.markup({ label: 'Messages', icon: isReader });
    const messageControls = updates ? '' : !isReader ? `<div class="cal-message-links">${messages}<a href="/texts/" class="cal-scheduled-messages" title="Open Scheduled messages">Scheduled messages</a></div>` : messages;
    container.classList.toggle('is-cal-congregation', shared);
    document.body.classList.toggle('cal-reader-page', standalone && shared);
    container.style.setProperty('--cal-weeks', weeks.length);
    container.innerHTML = `${shared ? '' : `<div class="cal-admin-heading"><div><h2>Calendar</h2><p class="hint">Simchas, shul events and announcements, all in one place.</p></div><div class="cal-admin-actions">${!endpoint || role() === 'owner' ? '<button type="button" data-cal-access>Calendar access</button>' : ''}</div></div>`}
      ${shared ? '' : '<div class="cal-preview-banner"><strong>Admin preview</strong><span>Not on the congregation website. Test events are saved only in this browser.</span></div>'}
      <section class="shul-calendar" aria-label="Community calendar"><header class="${shared ? 'cal-reader-heading' + (!isReader ? ' cal-manager-heading' : '') : 'cal-brand'}">${shared ? `<h2>Community Calendar ${previewing() ? '<small data-cal-view-notice>Preview</small>' : ''}</h2><div class="cal-reader-actions">${updates ? '' : '<button type="button" class="cal-reader-refresh" data-cal-refresh aria-label="Refresh calendar" title="Refresh calendar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-1L20 9M4 15l2.3 3a7 7 0 0 0 11.6-1"/></svg></button>'}${messageControls}${updates ? '' : '<button type="button" data-cal-options aria-label="Calendar options" title="Calendar options">⋯</button>'}</div>` : `<div><h3>Community Calendar</h3></div>${canAdd() ? `<button type="button" class="cal-primary" data-cal-add="${selected}" ${busy || storageError || loadError ? 'disabled' : ''}>+ Add event</button>` : ''}`}</header>
        <div class="cal-toolbar"><div class="cal-month-nav"><button type="button" data-cal-step="-1" aria-label="Previous month" ${month === '1900-01' || !monthAllowed(calendarStepMonth(month, -1)) ? 'disabled' : ''}>‹</button><div>${shared ? `<span class="cal-month-title">${calEscape(info.title)}</span>` : `<button type="button" class="cal-month-title" data-cal-jump aria-label="Choose month">${calEscape(info.title)} <span aria-hidden="true">⌄</span></button>`}<p lang="he" dir="rtl">${calEscape(info.hebrewRange)}</p></div><button type="button" data-cal-step="1" aria-label="Next month" ${month === '2299-12' || !monthAllowed(calendarStepMonth(month, 1)) ? 'disabled' : ''}>›</button></div><button type="button" data-cal-today>Today</button></div>
        ${shared ? '' : `<div class="cal-legend" aria-label="Event types">${CALENDAR_TYPES.map(type => `<span class="cal-type-${type.id}"><i aria-hidden="true"></i>${calEscape(type.label)}</span>`).join('')}</div><p class="cal-interaction-hint">Choose a date to view event details.${canAdd() ? ' Use Edit or Delete beside an event to make changes.' : ''}</p>`}
        <div class="cal-content"><div class="cal-grid-wrap"><table role="table" class="cal-grid" aria-label="${escAttr(info.title)}"><thead role="rowgroup"><tr role="row">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Shabbos'].map(day => `<th role="columnheader" scope="col">${day}</th>`).join('')}</tr></thead><tbody role="rowgroup">${weeks.map(week => `<tr role="row">${week.map(day => {
          const list = calendarEventsOn(all, day.iso), labels = list.map(eventLabel);
          const label = [calFullDate(day.iso), day.hebrewLabel, day.specialLabel, ...day.facts, day.parsha ? 'Parshas ' + day.parsha : '', day.mevarchim ? 'מברכים' : '', ...labels].filter(Boolean).join('. ');
          return `<td role="cell" class="${day.inMonth ? '' : 'cal-outside'} ${day.shabbos ? 'cal-shabbos' : ''}"><button type="button" class="cal-day ${selected === day.iso ? 'is-selected' : ''} ${today === day.iso ? 'is-today' : ''}" data-cal-day="${day.iso}" tabindex="${selected === day.iso ? 0 : -1}" aria-pressed="${selected === day.iso}" ${!dateAllowed(day.iso) || isReader && busy ? 'disabled' : ''} ${today === day.iso ? 'aria-current="date"' : ''} aria-label="${escAttr(label)}"><span class="cal-date-numbers"><span class="cal-english-day">${day.day}</span></span>
            <span class="cal-facts" lang="he" dir="rtl">${gridFacts(day)}</span>
            <span class="cal-grid-events">${list.slice(0, 2).map(event => `<span class="cal-event-chip cal-type-${event.type}" title="${escAttr(eventLabel(event))}">${eventName(event) !== calendarEventCategory(event).label ? `<span class="cal-chip-type">${calEscape(calendarEventCategory(event).label)} · </span>` : ''}${calEscape(eventName(event))}</span>`).join('')}${list.length > 2 ? `<span class="cal-more">+${list.length - 2} more</span>` : ''}</span>
            ${mobileEvents(list)}<span class="cal-hebrew-day" lang="he" dir="rtl">${calEscape(day.hebrewDay)}</span></button></td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>
        ${shared ? '' : `<aside class="cal-day-panel" aria-label="Selected day">${dayHtml(selected)}</aside>`}</div>
        ${shared ? `<p class="cal-reader-status cal-error" role="status" aria-live="polite">${calEscape(storageError || note || (messageEventError ? 'Events from messages could not be loaded: ' + messageEventError : ''))}</p>` : `<footer class="cal-footer"><span>Preview your own events or try examples.</span><label class="cal-example-switch"><input type="checkbox" data-cal-examples ${examples ? 'checked' : ''}> Show example events</label></footer>`}
      </section>${shared ? '' : `<p class="cal-status ${storageError ? 'cal-error' : ''}" role="status" aria-live="polite">${calEscape(storageError || note)}</p>`}${examples ? '<p class="hint cal-example-note">Example events are for testing the design. They are not saved.</p>' : ''}`;
    container.querySelectorAll('[data-cal-step]').forEach(button => button.addEventListener('click', () => changeMonth(calendarStepMonth(month, Number(button.dataset.calStep)))));
    container.querySelector('[data-cal-today]').addEventListener('click', () => { selected = today; preferredDay = Number(today.slice(8)); changeMonth(today.slice(0, 7), false); });
    container.querySelector('[data-cal-jump]')?.addEventListener('click', chooseMonth);
    container.querySelector('[data-cal-access]')?.addEventListener('click', access);
    const adminActions = container.querySelector('.cal-admin-actions');
    adminActions?.insertAdjacentHTML('beforeend', googleButton());
    adminActions?.querySelector('[data-cal-google]')?.addEventListener('click',()=>openCalendarGoogle(dialog));
    bindViewChoice(container);
    container.querySelector('[data-cal-options]')?.addEventListener('click', calendarOptions);
    container.querySelector('[data-cal-refresh]')?.addEventListener('click', refreshCalendar);
    announcements.bind(container);
    container.querySelector('[data-cal-examples]')?.addEventListener('change', event => { examples = event.target.checked; redraw(); });
    container.querySelector('[data-cal-signout]')?.addEventListener('click', signOut);
    container.querySelectorAll('[data-cal-day]').forEach(button => {
      button.addEventListener('click', () => {
        selected = button.dataset.calDay; preferredDay = Number(selected.slice(8)); redraw();
        if (sharedLayout() || matchMedia('(max-width: 700px)').matches) openDay(selected);
      });
      button.addEventListener('keydown', event => {
        const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
          Home: -new Date(button.dataset.calDay + 'T12:00:00Z').getUTCDay(), End: 6 - new Date(button.dataset.calDay + 'T12:00:00Z').getUTCDay() };
        if (!(event.key in offsets)) return;
        event.preventDefault(); selected = calendarISO(calendarSerial(button.dataset.calDay) + offsets[event.key]);
        if (!dateAllowed(selected)) { selected = button.dataset.calDay; return; }
        preferredDay = Number(selected.slice(8));
        if (!info.days.some(day => day.iso === selected)) changeMonth(selected.slice(0, 7), false);
        else redraw();
        container.querySelector(`[data-cal-day="${selected}"]`)?.focus({ preventScroll: true });
      });
    });
    wireDay(container);
    if (shared) wireMonthGestures(container.querySelector('.cal-grid-wrap'));
    fitReader(); document.fonts.ready.then(fitReader);
  }
  function chooseMonth() {
    const range = reader() ? calendarReaderMonths(today) : { first: '1900-01', last: '2299-12' };
    const view = dialog(`<form class="cal-form"><label>Month<input type="month" name="month" required min="${range.first}" max="${range.last}" value="${month}"></label><button class="cal-primary" type="submit">Show month</button><p role="status"></p></form>`); view.title('Go to month');
    view.el.querySelector('form').addEventListener('submit', event => {
      event.preventDefault(); const next = event.currentTarget.elements.month.value;
      try { calendarMonth(next, settings, tables); if (!monthAllowed(next)) throw new Error('Choose last month, this month or next month.'); view.close(); changeMonth(next); }
      catch (error) { view.el.querySelector('[role=status]').textContent = error.message; }
    });
  }
  async function changeMonth(next, reset = true) {
    if (!monthAllowed(next)) return;
    // Keep the visible month intact if a quick gesture beats its prefetch.
    if (reader() && !readerCache.has(next)) {
      const number = ++requestNumber;
      try { await readerMonth(next); }
      catch (error) {
        if (disposed || number !== requestNumber) return;
        if (error.status === 401) { calendarSession(null); user = null; events = []; messageEvents=[]; simchaReview=[]; signIn(error.message); return; }
        note = error.message; busy = false; redraw(); return;
      }
      if (disposed || number !== requestNumber) return;
    }
    month = next; if (reset) selected = calendarDateInMonth(selected, month, preferredDay); note = ''; await loadEvents();
  }
  function clearReaderCache() { cacheEpoch++; cancelAnimationFrame(swipeFrame); swipeFrame = 0; readerCache.clear(); readerPending.clear(); }
  async function monthEvents(value) {
    const info = calendarMonth(value, settings, tables);
    const from = info.days[0].iso < '1900-01-01' ? '1900-01-01' : info.days[0].iso;
    const to = info.days.at(-1).iso > '2299-12-31' ? '2299-12-31' : info.days.at(-1).iso;
    const response = await calendarRequest(`/api/events?from=${from}&to=${to}${reader() ? '&view=congregation' : ''}`);
    if (!Array.isArray(response.events)) throw new Error('The calendar returned an invalid event list.');
    return response.events.map(item => ({ ...calendarEvent(item), id: String(item.id), createdBy: String(item.createdBy), updatedBy: String(item.updatedBy || ''), updatedAt: String(item.updatedAt || '') }));
  }
  function readerMonth(value) {
    const saved = readerCache.get(value);
    if (saved && performance.now() - saved.at < 30000) return Promise.resolve(saved.events);
    if (readerPending.has(value)) return readerPending.get(value);
    const epoch = cacheEpoch;
    const pending = monthEvents(value).then(values => {
      if (!disposed && epoch === cacheEpoch) readerCache.set(value, { events: values, at: performance.now() });
      return values;
    }).finally(() => { if (readerPending.get(value) === pending) readerPending.delete(value); });
    readerPending.set(value, pending); return pending;
  }
  function prefetchMonths() {
    if (!reader()) return;
    const range = calendarReaderMonths(today), allowed = new Set([range.first, today.slice(0, 7), range.last]), epoch = cacheEpoch;
    for (const value of readerCache.keys()) if (!allowed.has(value)) readerCache.delete(value);
    for (const value of allowed) if (value !== month) readerMonth(value).catch(error => {
      if (!disposed && epoch === cacheEpoch && error.status === 401) { calendarSession(null); user = null; events = []; messageEvents=[]; simchaReview=[]; signIn(error.message); }
    });
  }
  function wireMonthGestures(grid) {
    grid.addEventListener('pointerdown', event => {
      suppressClickUntil = 0;
      if (!event.isPrimary) { swipe = null; return; }
      if (event.isPrimary && event.button === 0) swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now() };
    }, { passive: true });
    grid.addEventListener('touchmove', event => {
      if (!swipe || event.touches.length !== 1 || !event.cancelable) return;
      const touch = event.touches[0], x = touch.clientX - swipe.x, y = touch.clientY - swipe.y;
      if (Math.abs(x) > 10 && Math.abs(x) > Math.abs(y) * 1.4) event.preventDefault();
    }, { passive: false });
    grid.addEventListener('pointercancel', () => { swipe = null; }, { passive: true });
    grid.addEventListener('pointerup', event => {
      const start = swipe; swipe = null;
      if (!start || start.id !== event.pointerId) return;
      const x = event.clientX - start.x, y = event.clientY - start.y;
      if (Math.abs(x) < Math.max(45, grid.clientWidth * .15) || Math.abs(x) < Math.abs(y) * 1.4 || performance.now() - start.at > 1200) return;
      suppressClickUntil = performance.now() + 500;
      const next = calendarStepMonth(month, x < 0 ? 1 : -1), epoch = cacheEpoch;
      // Finish the native touch sequence before replacing its target elements.
      cancelAnimationFrame(swipeFrame);
      swipeFrame = requestAnimationFrame(() => { swipeFrame = 0; if (!disposed && sharedLayout() && epoch === cacheEpoch) changeMonth(next); });
    }, { passive: true });
    grid.addEventListener('click', event => {
      if (event.detail && performance.now() < suppressClickUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    grid.addEventListener('wheel', event => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.4) return;
      if (event.cancelable) event.preventDefault();
      const now = performance.now();
      if (now - wheel.last > 200) { wheel.distance = 0; wheel.moved = false; }
      wheel.last = now; wheel.distance += event.deltaX * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? grid.clientWidth : 1);
      if (!wheel.moved && Math.abs(wheel.distance) >= 70) { wheel.moved = true; changeMonth(calendarStepMonth(month, wheel.distance > 0 ? 1 : -1)); }
    }, { passive: false });
  }
  function refreshCalendar(event) {
    if (!announcements.canLeave()) return false;
    try {
      const calendarRefresh = { month, selected, role: previewRole, preview: previewing(), tab: messagesOnly ? 'messages' : 'calendar', focus: !!event?.currentTarget && document.activeElement === event.currentTarget };
      history.replaceState({ ...history.state, calendarRefresh }, '');
    } catch { /* The page can still reload if the browser cannot save the view. */ }
    const button = (updatesShell || container).querySelector('[data-cal-refresh]');
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    announcements.dispose();
    location.reload();
    return true;
  }
  async function loadEvents() {
    const number = ++requestNumber;
    if (!endpoint) { redraw(); return; }
    if (document.prerendering) document.addEventListener('prerenderingchange', announceCalendarOpen, { once: true });
    else announceCalendarOpen();
    if (messagesOnly && !updates) announcements.stop();
    if (!focused || messagesOnly) announcements.start(user, { previewRole: previewing() ? previewRole : '', readOnly: congregation || standalone && management !== 'messages' });
    if (messagesOnly) { draw(); return; }
    if (!tables) {
      ensureUpdatesShell();
      container.innerHTML = '<p class="hint" role="status">Opening calendar…</p>';
      try { await calendarTables(); }
      catch {
        if (!disposed && number === requestNumber) {
          container.innerHTML = '<p class="cal-error" role="status">The calendar could not be loaded.</p><button type="button" data-cal-reload>Try again</button>';
          container.querySelector('[data-cal-reload]').addEventListener('click', loadEvents);
        }
        return;
      }
      if (disposed || number !== requestNumber) return;
    }
    const isReader = reader(), saved = isReader ? readerCache.get(month) : null;
    busy = !saved; loadError = ''; events = saved ? saved.events : []; redraw();
    try {
      const values = await (isReader ? readerMonth(month) : monthEvents(month));
      if (disposed || number !== requestNumber) return;
      events = values;
      messageEvents=[];simchaReview=[];
      if (automaticCalendar) await loadMessageEvents(number);
      if (isReader) prefetchMonths();
    } catch (error) {
      if (disposed || number !== requestNumber) return;
      if (error.status === 401) { calendarSession(null); user = null; busy = false; signIn(error.message); return; }
      note = error.message; if (!saved) loadError = error.message;
    }
    if (!disposed && number === requestNumber) { busy = false; redraw(); }
  }
  async function saveEvent(item, remove = false) {
    if (congregation) throw new Error('This calendar is for viewing.');
    if (previewing()) throw new Error('Choose Main admin to change events.');
    clearReaderCache();
    if (endpoint) {
      const result = await calendarRequest('/api/events/' + encodeURIComponent(item.id), { method: remove ? 'DELETE' : 'PUT', body: item });
      events = events.filter(event => event.id !== item.id);
      if (!remove) events.push(result.event);
    } else {
      if (storageError) throw new Error(storageError);
      const latest = calendarReadPreview(), old = latest.find(event => event.id === item.id);
      if ((old?.revision || 0) !== item.revision || remove && !old) throw new Error('This event changed in another tab. Reload before saving.');
      const next = latest.filter(event => event.id !== item.id);
      const now = new Date().toISOString();
      if (!remove) next.push({ ...calendarEvent({ ...item, reminder: item.reminder ?? old?.reminder }, old), id: item.id, revision: item.revision + 1, createdBy: 'device', createdAt: old?.createdAt || now, updatedAt: now });
      calendarWritePreview(next); events = next;
    }
  }
  function editEvent(item, date = selected) {
    const original = item || { id: crypto.randomUUID(), title: '', type: 'kiddush', date, endDate: date, allDay: true, time: '', endTime: '', location: '', description: '', revision: 0 };
    const splitDetails = !endpoint || eventAudienceDetails;
    let saving = false, initial = '';
    const view = dialog(`<form class="cal-form">
      ${splitDetails ? `<label>Admin information<textarea name="adminDetails" dir="auto" maxlength="${CALENDAR_EVENT_DETAILS_MAX}" rows="3"></textarea></label>` : ''}
      <label>${splitDetails ? 'Congregation information' : 'Details'}<textarea name="details" dir="auto" ${splitDetails ? '' : 'required'} maxlength="${CALENDAR_EVENT_DETAILS_MAX}" rows="3"></textarea></label>
      <div class="cal-form-row"><label>Category<select name="type">${[...CALENDAR_TYPES, ...CALENDAR_LEGACY_TYPES.filter(type => type.id === original.type)].map(type => `<option value="${type.id}" ${type.id === original.type ? 'selected' : ''}>${calEscape(type.label)}</option>`).join('')}</select></label><label>Date<input name="date" type="date" required min="1900-01-01" max="2299-12-31" value="${original.date}"></label></div>
      <label data-cal-custom-category ${original.type === 'custom' ? '' : 'hidden'}>Category name<input name="customCategory" maxlength="60" value="${escAttr(original.customCategory || '')}" placeholder="Enter any category name" ${original.type === 'custom' ? 'required' : 'disabled'}></label>
      <p class="cal-form-hebrew" lang="he" dir="rtl"></p>
      <div class="cal-form-row" data-cal-times><label>Starts (optional)<input name="time" type="time" value="${escAttr(original.time)}"></label><label>Ends (optional)<input name="endTime" type="time" value="${escAttr(original.endTime)}"></label></div>
      ${reminderSchedules && !previewing() ? '<p class="cal-form-note" data-cal-reminder-note hidden></p>' : ''}
      <details class="cal-extra"><summary>More options</summary><label>Last date (for a multi-day event)<input name="endDate" type="date" min="${original.date}" max="2299-12-31" value="${original.endDate !== original.date ? original.endDate : ''}"></label></details>
      <p class="cal-form-note">Times use ${calEscape(settings.timezone.id.replaceAll('_', ' '))}. Calendar entries do not change the minyan schedule.</p>
      ${previewing() ? '<p class="cal-form-note">Preview only. Choose Main admin to save changes.</p>' : ''}<p role="status" class="cal-error" aria-live="polite"></p><div class="cal-form-actions"><button type="submit" class="cal-primary" ${previewing() ? 'disabled' : ''}>${item ? 'Save changes' : 'Save event'}</button><button type="button" data-cal-cancel>Cancel</button>${item ? `<button type="button" data-cal-remove-event ${previewing() ? 'disabled' : ''}>Delete event</button>` : ''}</div></form>`,
      { onClose: () => !saving && (new URLSearchParams(new FormData(view.el.querySelector('form'))).toString() === initial || confirm('Discard your unsaved event changes?')) });
    view.title(item ? 'Edit event' : 'Add an event');
    const form = view.el.querySelector('form');
    const { details, adminDetails } = form.elements;
    details.value = splitDetails ? calendarCongregationDetails(original) : calendarEventDetails(original);
    if (adminDetails) adminDetails.value = calendarAdminDetails(original);
    const reminderNote = form.querySelector('[data-cal-reminder-note]');
    form.elements.type.addEventListener('change', () => {
      const custom = form.elements.type.value === 'custom';
      form.querySelector('[data-cal-custom-category]').hidden = !custom;
      form.elements.customCategory.disabled = !custom; form.elements.customCategory.required = custom;
      updateDate();
    });
    const updateDate = () => {
      const value = form.elements.date.value;
      view.el.querySelector('.cal-form-hebrew').textContent = Number.isFinite(calendarSerial(value)) ? hebrewLabel(value) : '';
      form.elements.endDate.min = value;
      if (reminderNote) {
        const visibility = splitDetails ? details.value.trim() ? 'everyone' : 'admins' : original.visibility;
        const reminder = calendarReminderSlot({ date: value, type: form.elements.type.value, visibility, reminder: 'schedule' });
        reminderNote.hidden = !reminder;
        reminderNote.textContent = reminder ? `Uses each phone’s reminder settings. Default reminder is ${calFullDate(reminder.date)} at 9:00 a.m. New York time.` : '';
      }
    };
    updateDate(); form.elements.date.addEventListener('change', updateDate);
    if (splitDetails && reminderNote) details.addEventListener('input', updateDate);
    initial = new URLSearchParams(new FormData(form)).toString();
    view.el.querySelector('[data-cal-cancel]').addEventListener('click', view.close);
    view.el.querySelector('[data-cal-remove-event]')?.addEventListener('click', async () => {
      if (saving || previewing() || !confirm('Delete this event from the calendar?')) return;
      const status = view.el.querySelector('[role=status]');
      saving = true; form.querySelectorAll('button').forEach(button => { button.disabled = true; }); status.textContent = 'Deleting…';
      try {
        await saveEvent(original, true); saving = false; initial = new URLSearchParams(new FormData(form)).toString(); view.close();
        note = 'Event deleted.'; redraw();
      } catch (error) {
        saving = false; form.querySelectorAll('button').forEach(button => { button.disabled = false; }); status.textContent = error.message;
      }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (saving || previewing()) return;
      const status = view.el.querySelector('[role=status]');
      try {
        const { details: _details, adminDetails: _adminDetails, ...fields } = Object.fromEntries(new FormData(form));
        const audience = splitDetails ? { congregationDetails: details.value, adminDetails: adminDetails.value }
          : { ...calendarDetailsFields(details.value, original), visibility: original.visibility };
        const draft = { ...fields, ...audience, id: original.id, allDay: false, revision: original.revision };
        const next = calendarEvent(draft, original);
        if (next.visibility === 'admins') draft.reminder = '';
        else if (reminderSchedules) {
          if (calendarSupportsReminderSchedule(next.type)) draft.reminder = 'schedule';
          else if (next.type !== original.type) draft.reminder = '';
        }
        saving = true; form.querySelector('[type=submit]').disabled = true; status.textContent = 'Saving…';
        await saveEvent(draft); saving = false; initial = new URLSearchParams(new FormData(form)).toString(); view.close();
        selected = next.date; preferredDay = Number(selected.slice(8)); note = 'Event saved.';
        if (month !== next.date.slice(0, 7)) { month = next.date.slice(0, 7); await loadEvents(); } else redraw();
      } catch (error) { saving = false; form.querySelector('[type=submit]').disabled = false; status.textContent = error.message; }
    });
  }
  async function access() {
    if (!endpoint) {
      const view = dialog(`<p>You have full control of this test calendar through the main admin.</p><p>Separate calendar accounts are not active yet. Once connected, you can invite an editor who chooses their own password. You will be able to manage every event and remove editor access.</p><div class="cal-backup-actions"><button type="button" data-cal-backup>Download event backup</button><label class="cal-file-label">Restore event backup<input type="file" accept="application/json,.json" data-cal-restore></label></div><p class="cal-form-note">Backups contain your test events. Restoring replaces the test events on this device.</p><p class="cal-error" role="status"></p>`);
      view.title('Calendar access & backup');
      view.el.querySelector('[data-cal-backup]').addEventListener('click', () => {
        try {
          const stored = localStorage.getItem(CALENDAR_STORAGE_KEY);
          const blob = new Blob([stored || JSON.stringify({ version: 1, events }, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'lakewood-commons-calendar-backup.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch { view.el.querySelector('[role=status]').textContent = 'The stored calendar could not be read for backup.'; }
      });
      view.el.querySelector('[data-cal-restore]').addEventListener('change', async event => {
        try {
          const file = event.target.files[0]; if (!file) return;
          if (file.size > 2 * 1024 * 1024) throw new Error('Choose a calendar backup smaller than 2 MB.');
          const text = await file.text(), next = calendarReadPreview({ getItem: () => text });
          if (!confirm('Replace this device’s test events with the selected backup?')) return;
          calendarWritePreview(next); events = next; storageError = ''; note = 'Calendar backup restored.'; view.close(); redraw();
        } catch (error) { view.el.querySelector('[role=status]').textContent = error.message; }
      });
      return;
    }
    if (user.role !== 'owner') {
      const view = dialog('<p>Your account can read messages and view the calendar. The shul administrator chooses your other tools.</p>'); view.title('Your access'); return;
    }
    // An older account service rejects unrecognized switches. Send only
    // supported keys when editing a person or creating an invitation.
    const switches = ACCOUNT_PERMISSIONS.filter(item => !['billing','officeDemo'].includes(item.key) || user.permissions?.[item.key] === true);
    const permissionSwitches = (permissions, id = '') => `<fieldset class="cal-access-switches"><legend>Tools</legend>${switches.map(item => `<label><span><strong>${calEscape(item.label)}</strong><small>${calEscape(item.description)}</small></span><input type="checkbox" role="switch" name="permission-${item.key}" data-account-permission="${item.key}"${id ? ` data-account="${escAttr(id)}"` : ''} ${permissions[item.key] ? 'checked' : ''}></label>`).join('')}</fieldset>`;
    const view = dialog('<p role="status" class="cal-error" data-cal-access-status></p><section data-cal-access-list><div class="cal-people-toolbar"><input type="search" data-cal-people-search aria-label="Search people" placeholder="Search people…" autocomplete="off"><button type="button" data-cal-show-invite>+ Invite a person</button></div><div data-cal-users>Loading accounts…</div><details class="cal-access-more"><summary>' + (management === 'access' ? 'History' : 'History &amp; connections') + '</summary><div class="cal-person-actions" data-cal-access-more></div></details>' + previewBackupMarkup() + '</section><section data-cal-person-panel hidden><button type="button" class="cal-people-back" data-cal-people-back>‹ People</button><div data-cal-person-detail></div></section><section data-cal-invite-panel hidden><button type="button" class="cal-people-back" data-cal-people-back>‹ People</button><form class="cal-form cal-invite-form"><h3>Invite a person</h3><label>Name<input name="name" required maxlength="60" autocomplete="off"></label><label>Email<input name="email" type="email" required autocomplete="off"></label>' + permissionSwitches(accountPermissions({ role: 'viewer' })) + '<button class="cal-primary" type="submit">Create invitation</button></form></section><div data-cal-invitation hidden><label>Private invitation link<input readonly aria-label="Private invitation link"></label><button type="button" data-cal-copy-invite>Copy invitation</button><p class="cal-form-note">Share this link privately. It expires after seven days and works once.</p></div>');
    bindPreviewBackup(view.el);
    view.title('People & access');
    view.el.classList.add('cal-access-dialog');
    const historyButton = document.createElement('button'); historyButton.type = 'button'; historyButton.textContent = 'Sign-in history';
    view.el.querySelector('[data-cal-access-more]').append(historyButton);
    historyButton.addEventListener('click', () => { view.close(); openCalendarActivity({ dialog, timeZone: settings.timezone.id }); });
    if (!standalone && !previewing()) wireMessageConnections(view.el.querySelector('[data-cal-access-more]'), view.close);
    const status = view.el.querySelector('[data-cal-access-status]');
    // A fresh password can authorize only the action that requested it.
    // Keep the original target, body and revision even if the UI later changes.
    const ownerToken = sessionToken, ownerId = user.id;
    async function postAccess(source, path, body) {
      const current = () => !disposed && toolPageIsActive() && view.el.isConnected && view.el.open
        && view.el.contains(source) && !source.closest('[hidden]') && user?.id === ownerId && user.role === 'owner'
        && ownerToken && sessionToken === ownerToken && calendarSession()?.token === ownerToken;
      const send = () => {
        if (!current()) throw new Error('Reopen People & access before making this change.');
        return calendarRequest(path, { method: 'POST', body });
      };
      try { return await send(); }
      catch (error) {
        if (error.status !== 428 || !current()) throw error;
        if (!await confirmBillingIdentity()) throw new Error('Verification cancelled. No changes were made.');
        return send();
      }
    }
    const accounts = new Map();
    let selectedAccount = '', listScroll = 0, returnPerson = '';
    const panels = { list:view.el.querySelector('[data-cal-access-list]'), person:view.el.querySelector('[data-cal-person-panel]'), invite:view.el.querySelector('[data-cal-invite-panel]') };
    function pane(name) {
      for (const [key, element] of Object.entries(panels)) element.hidden = key !== name;
      status.textContent = ''; view.el.querySelector('[data-cal-invitation]').hidden = true;
    }
    function showPeople() {
      selectedAccount = ''; pane('list'); view.el.scrollTop = listScroll;
      const row = [...view.el.querySelectorAll('[data-cal-person-open]')].find(button => button.dataset.calPersonOpen === returnPerson);
      (row || view.el.querySelector('[data-cal-people-search]')).focus({preventScroll:true});
    }
    function drawPeople() {
      const query = view.el.querySelector('[data-cal-people-search]').value.trim().toLocaleLowerCase();
      const matches = [...accounts.values()].filter(account => (account.name + ' ' + account.email).toLocaleLowerCase().includes(query));
      matches.sort((a,b) => a.name.localeCompare(b.name,undefined,{sensitivity:'base'}) || a.email.localeCompare(b.email));
      view.el.querySelector('[data-cal-users]').innerHTML = matches.map(account => `<button type="button" class="cal-person-row" data-cal-person-open="${escAttr(account.id)}"><span><strong dir="auto">${calEscape(account.name)}</strong><span>${calEscape(account.email)}</span>${account.pending ? '<small>Invitation pending</small>' : account.role === 'owner' ? '<small>Main admin</small>' : ''}</span><span class="cal-person-arrow" aria-hidden="true">›</span></button>`).join('') || '<p>No people found.</p>';
      view.el.querySelectorAll('[data-cal-person-open]').forEach(button => button.addEventListener('click', () => {
        listScroll = view.el.scrollTop; returnPerson = button.dataset.calPersonOpen; pane('person'); drawPerson(returnPerson); view.el.scrollTop = 0;
        view.el.querySelector('[data-cal-person-panel] [data-cal-people-back]').focus({preventScroll:true});
      }));
    }
    function drawPerson(id) {
      const account = accounts.get(id); if (!account) { showPeople(); return; }
      selectedAccount = id;
      view.el.querySelector('[data-cal-person-detail]').innerHTML = `<article class="cal-account cal-person"><div><h3 dir="auto">${calEscape(account.name)}</h3><span>${calEscape(account.email)}</span><small>${account.role === 'owner' ? 'Main admin: full access' : account.pending ? 'Invitation pending' : 'Reading access included'}</small></div>${account.role !== 'owner' ? `${permissionSwitches(accountPermissions(account), account.id)}<p role="status" data-account-status></p><div class="cal-person-actions"><button type="button" data-cal-reinvite="${escAttr(account.id)}">New invite / reset password</button><button type="button" data-cal-revoke="${escAttr(account.id)}">Remove access</button></div>` : ''}</article>`;
      bindPerson();
    }
    view.el.querySelector('[data-cal-people-search]').addEventListener('input',drawPeople);
    view.el.querySelectorAll('[data-cal-people-back]').forEach(button => button.addEventListener('click',showPeople));
    view.el.querySelector('[data-cal-show-invite]').addEventListener('click', () => {
      listScroll = view.el.scrollTop; returnPerson = ''; selectedAccount = ''; pane('invite'); view.el.scrollTop = 0;
      view.el.querySelector('.cal-invite-form [name=name]').focus({preventScroll:true});
    });
    const invitation = result => {
      const area = view.el.querySelector('[data-cal-invitation]'); area.hidden = false;
      area.querySelector('input').value = location.origin + '/messages/#invite=' + result.token;
      status.textContent = 'Invitation ready.';
    };
    const list = async () => {
      const result = await calendarRequest('/api/access'); if (!view.el.isConnected) return;
      accounts.clear(); for (const account of result.users) accounts.set(account.id, account);
      keepPosition(view.el, () => {
        drawPeople(); if (selectedAccount) drawPerson(selectedAccount);
      });
    };
    function bindPerson() {
      view.el.querySelectorAll('[data-account-permission][data-account]').forEach(control => control.addEventListener('change', async () => {
        const account = accounts.get(control.dataset.account), permissions = accountPermissions(account), key = control.dataset.accountPermission;
        const fieldset = control.closest('fieldset'), localStatus = control.closest('.cal-person').querySelector('[data-account-status]'); fieldset.disabled = true; localStatus.textContent = 'Saving access…';
        try {
          const next = updatedAccountPermissions(account, key, control.checked);
          const updates = Object.fromEntries(switches.map(({key}) => [key,next[key]]));
          const result = await postAccess(control, '/api/access/' + account.id + '/permissions', { permissions: updates, revision: account.accessRevision || 0 });
          Object.assign(account, result.user); localStatus.textContent = 'Access updated.';
          fieldset.querySelectorAll('[data-account-permission]').forEach(input => { input.checked = account.permissions[input.dataset.accountPermission]; });
        } catch (error) {
          control.checked = permissions[key]; localStatus.textContent = error.message;
          if (error.status === 409) await list();
        } finally { fieldset.disabled = false; view.el.querySelector(`[data-account="${account.id}"][data-account-permission="${key}"]`)?.focus({preventScroll:true}); }
      }));
      view.el.querySelectorAll('[data-cal-revoke],[data-cal-reinvite]').forEach(button => button.addEventListener('click', async () => {
        const removing = !!button.dataset.calRevoke, id = button.dataset.calRevoke || button.dataset.calReinvite;
        if (!confirm(removing ? 'Remove this person’s account access?' : 'End this person’s sessions and create a new password invitation?')) return;
        button.disabled = true;
        try {
          const path = '/api/access/' + id;
          const result = removing ? await calendarRequest(path, { method: 'DELETE' }) : await postAccess(button, path);
          await list();
          if (!removing) { invitation(result); view.el.querySelector(`[data-cal-reinvite="${id}"]`)?.focus({preventScroll:true}); }
          else { showPeople(); status.textContent = 'Account access removed.'; }
        }
        catch (error) { status.textContent = error.message; button.disabled = false; }
      }));
    }
    view.el.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); const button = event.submitter; button.disabled = true;
      try {
        const form = event.currentTarget, fields = Object.fromEntries(new FormData(form));
        const permissions = Object.fromEntries(switches.map(({ key }) => [key, form.elements['permission-' + key].checked]));
        invitation(await postAccess(button, '/api/access', { name: fields.name, email: fields.email, permissions })); await list();
      }
      catch (error) { status.textContent = error.message; } finally { button.disabled = false; }
    });
    view.el.querySelector('.cal-invite-form').addEventListener('change', event => {
      const key = event.target.dataset.accountPermission;
      if (!['tv','tvView'].includes(key)) return;
      const form = event.currentTarget, permissions = Object.fromEntries(switches.map(item => [item.key,form.elements['permission-' + item.key].checked]));
      const next = updatedAccountPermissions({permissions}, key, event.target.checked);
      for (const item of switches) form.elements['permission-' + item.key].checked = next[item.key];
    });
    view.el.querySelector('[data-cal-copy-invite]').addEventListener('click', async () => {
      const input = view.el.querySelector('[data-cal-invitation] input');
      try { await navigator.clipboard.writeText(input.value); status.textContent = 'Invitation copied.'; }
      catch { input.focus(); input.select(); status.textContent = 'Select and copy the invitation link.'; }
    });
    try { await list(); } catch (error) { status.textContent = error.message; }
  }
  function signIn(error = '') {
    onPageTitle?.('Shul Updates');
    stopUpdatesPull?.(); stopUpdatesPull = null;
    eventMessages.clear();
    if (updates) { container = host; updatesShell = null; host.classList.remove('cal-updates'); }
    sessionToken = '';
    requestNumber++; clearReaderCache(); busy = false;
    container.classList.remove('is-cal-congregation'); document.body.classList.remove('cal-reader-page'); document.body.classList.remove('cal-messages-body');
    container.style.removeProperty('--cal-reader-height');
    if (disposed) return;
    announcements.stop();
    dialogs.forEach(el => el.calDispose());
    document.body.classList.remove('cal-messages-body'); container.classList.remove('is-messages-host');
    const creating = setupToken || inviteToken || registering;
    container.innerHTML = `<section class="cal-login"><h2>${setupToken ? 'Set up message access' : inviteToken ? 'Choose your password' : registering ? 'Create a ' + areaName + ' account' : areaName + ' sign in'}</h2><p>${setupToken ? 'Create your main admin account to manage messages and account access.' : inviteToken ? 'Choose a password for your Shul Messages account.' : registering ? 'Enter your name and email, then choose a password. You can read messages and view the calendar as soon as you register.' : updates ? 'Sign in once for messages and the community calendar.' : 'Sign in to read messages from the shul.'}</p><form class="cal-form">
      ${setupToken || registering ? '<label>Your name<input name="name" maxlength="60" required autocomplete="name"></label>' : ''}${!inviteToken ? '<label>Email<input name="email" type="email" required autocomplete="username"></label>' : ''}
      <label>Password<input name="password" type="password" minlength="12" maxlength="200" required autocomplete="${creating ? 'new-password' : 'current-password'}"></label>
      ${creating ? '<label>Confirm password<input name="confirmation" type="password" minlength="12" maxlength="200" required autocomplete="new-password"></label><p class="cal-form-note">Use at least 12 characters. Save your password for future sign-ins.</p>' : ''}
      <p class="cal-error" role="status">${calEscape(error)}</p><button class="cal-primary" type="submit">${creating ? 'Create account' : 'Sign in'}</button></form>${!setupToken && !inviteToken ? `<button type="button" class="cal-switch-login" data-cal-switch-login>${registering ? 'Already registered? Sign in' : 'New here? Create a viewing account'}</button>` : ''}${previewBackupMarkup()}</section>`;
    bindPreviewBackup(container);
    container.querySelector('[data-cal-switch-login]')?.addEventListener('click', () => { registering = !registering; signIn(); });
    container.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); const button = event.submitter, fields = Object.fromEntries(new FormData(event.currentTarget));
      const status = container.querySelector('[role=status]'); button.disabled = true;
      try {
        if (creating && fields.password !== fields.confirmation) throw new Error('The passwords do not match.');
        delete fields.confirmation;
        const session = await calendarRequest(setupToken ? '/api/setup' : inviteToken ? '/api/invitations/claim' : registering ? '/api/register' : '/api/session', { method: 'POST', body: { ...fields, ...(setupToken ? { setupToken } : {}), ...(inviteToken ? { token: inviteToken } : {}) } });
        calendarSession(session); setupToken = inviteToken = ''; registering = false; await openCalendarSession(session);
      } catch (issue) { status.textContent = issue.message; button.disabled = false; }
    });
  }
  const storageListener = event => {
    if (disposed) return;
    if (endpoint) {
      if (calendarSessionWasCleared(event)) { calendarSession(null); user = null; events = []; messageEvents=[]; simchaReview=[]; signIn(); }
      return;
    }
    if (event.key !== 'lakewood-commons-calendar-preview-v1') return;
    try { events = calendarReadPreview(); storageError = ''; note = 'Calendar updated from another tab.'; } catch (error) { storageError = error.message; }
    redraw();
  };
  window.addEventListener('storage', storageListener);
  const updateToday = () => {
    const now = calendarISO(shulNow(new Date(), settings).serial);
    if (now !== today && container.querySelector('.shul-calendar')) {
      today = now;
      if (!monthAllowed(month)) { month = today.slice(0, 7); selected = today; preferredDay = Number(today.slice(8)); loadEvents(); }
      else if (reader()) loadEvents();
      else redraw();
    }
  };
  const dayTimer = setInterval(updateToday, 60000);
  function announceCalendarOpen() {
    if (disposed || calendarAnalyticsOpened || !user || !calendarSession() || !toolPageIsActive()) return;
    calendarAnalyticsOpened = true;
    window.dispatchEvent(new Event('zmanim-calendar-open'));
  }
  const activateCalendar = () => {
    if (disposed) return;
    if (endpoint && !setupToken && !inviteToken && !registering) {
      const remembered = rememberedCalendarSession();
      if (user && preparedRememberedToken === sessionToken && !remembered) {
        calendarSession(null);
        user = null; events = []; messageEvents = []; simchaReview = []; signIn();
        return;
      }
      // Chrome can replace prerender storage with the homepage's tab storage on
      // activation. Restore the remembered login before prepared readers activate.
      const session = restoreCalendarSession();
      if (session && session.token !== sessionToken) {
        announcements.stop();
        user = null; events = []; messageEvents = []; simchaReview = [];
        startCalendar();
        return;
      }
      if (user && !session) {
        user = null; events = []; messageEvents = []; simchaReview = []; signIn();
        return;
      }
    }
    updateToday(); fitReader();
  };
  document.addEventListener('prerenderingchange', activateCalendar, { once: true });
  const activateTool = () => { if (toolPageIsActive()) { activateCalendar(); dialogs.forEach(el => el.calActivate?.()); announceCalendarOpen(); announcements.resume(); } };
  window.addEventListener('home-tool-activate',activateTool);
  document.addEventListener('visibilitychange', updateToday);
  window.addEventListener('resize', fitReader);
  window.visualViewport?.addEventListener('resize', fitReader);
  const readerResize = standalone ? new ResizeObserver(() => { if (sharedLayout()) fitReader(); }) : null;
  readerResize?.observe(container);
  const retryConnection = () => {
    if (container.querySelector('[data-cal-connection-retry]')) startCalendar();
  };
  async function startCalendar() {
    stopUpdatesPull?.(); stopUpdatesPull = null;
    if (updates) { container = host; updatesShell = null; host.classList.remove('cal-updates'); }
    const opening = ++requestNumber;
    const current = () => !disposed && opening === requestNumber;
    container.innerHTML = `<p class="hint" role="status">Opening ${areaName}…</p>`;
    try {
      endpoint = await calendarConfig(); if (!current()) return;
      if (endpoint) {
        const session = setupToken || inviteToken ? null : restoreCalendarSession();
        if (!session) { signIn(); return; }
        sessionToken = session.token;
        const checkSession = () => calendarRequest('/api/session', { signal: AbortSignal.timeout(8000) });
        let result;
        try {
          result = await checkSession();
        } catch (error) {
          if (!current() || error.status && error.status < 500 && error.status !== 408) throw error;
          await new Promise(resolve => setTimeout(resolve, 400));
          if (!current()) return;
          if (!calendarSession()) { signIn(); return; }
          result = await checkSession();
        }
        if (!current()) return;
        const active = calendarSession();
        if (!active) { signIn(); return; }
        if (active.token !== session.token) { startCalendar(); return; }
        await openCalendarSession(result);
      } else if (messagesOnly) {
        container.innerHTML = '<section class="cal-login"><h2>Shul Messages</h2><p>Message access is temporarily unavailable. Please try again later.</p></section>';
      } else if (standalone) {
        container.innerHTML = '<section class="cal-login"><h2>Shul Messages access</h2><p>Separate calendar accounts are not active yet. The main admin can test the calendar under Admin → Calendar.</p><a href="/admin/#calendar">Open main admin</a></section>';
      } else {
        try { events = calendarReadPreview(); } catch (error) { storageError = error.message; }
        draw();
      }
    } catch (error) {
      if (!current()) return;
      if (error.status === 401) { signIn(error.message); return; }
      const message = endpoint ? 'Couldn’t check your saved sign-in. Try again in a moment.' : error.message;
      container.innerHTML = `<section class="cal-login"><h2>${areaName} connection</h2><p class="cal-error" role="alert">${calEscape(message)}</p><button type="button" data-cal-connection-retry>Try again</button></section>`;
      container.querySelector('[data-cal-connection-retry]').addEventListener('click', retryConnection);
    }
  }
  window.addEventListener('online', retryConnection);
  startCalendar();
  return () => {
    stopUpdatesPull?.();
    readerResize?.disconnect();
    disposed = true; requestNumber++; clearReaderCache(); announcements.dispose(); clearInterval(dayTimer);
    document.removeEventListener('prerenderingchange', announceCalendarOpen);
    document.removeEventListener('prerenderingchange', activateCalendar);
    window.removeEventListener('home-tool-activate',activateTool);
    document.removeEventListener('visibilitychange', updateToday); window.removeEventListener('storage', storageListener);
    window.removeEventListener('online', retryConnection);
    window.removeEventListener('resize', fitReader); window.visualViewport?.removeEventListener('resize', fitReader);
    container.classList.remove('is-cal-congregation'); document.body.classList.remove('cal-reader-page'); document.body.classList.remove('cal-messages-body');
    container.classList.remove('is-messages-host');
    container.style.removeProperty('--cal-reader-height'); host.classList.remove('cal-updates'); dialogs.forEach(el => el.calDispose());
  };
}
