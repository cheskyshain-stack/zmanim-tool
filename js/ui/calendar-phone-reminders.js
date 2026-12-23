import { calendarRequest, calendarSession } from '../calendar/api.js';
import { awaitWithSignal } from '../abort-signals.js';
import { CALENDAR_REMINDER_TYPES, DEFAULT_CALENDAR_REMINDER_RULE } from '../calendar/reminder-date.js';
import { copyToClipboard } from './copy.js';

// Retain the existing worker scope so saved phone subscriptions survive the page move.
const calendarPath = '/admin/calendar/';
const workerPath = calendarPath + 'phone-reminders.js?v=6';
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const appleMobile = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || /Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const waitForPhone = (promise, ms = 15000) => awaitWithSignal(promise, AbortSignal.timeout(ms));
const browserKey = key => Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
const reminderClock = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
const reminderDateTime = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });

async function removePhoneReminder(subscription, mode) {
  return calendarRequest('/api/phone-reminders', { method: 'DELETE', body: { endpoint: subscription.endpoint, mode }, signal: AbortSignal.timeout(4000) });
}

export async function refreshCalendarPhoneReminderWorker() {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration(calendarPath);
  if (registration?.scope === new URL(calendarPath, location.origin).href) await navigator.serviceWorker.register(workerPath);
}

export async function turnOffCalendarPhoneReminders() {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration(calendarPath);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try { await removePhoneReminder(subscription, 'all'); }
  finally { await subscription.unsubscribe(); }
}

function reminderRow(id, label) {
  return `<div class="cal-reminder-row" data-reminder-rule="${id}">
    <div class="cal-reminder-time"><label for="cal-reminder-${id}">${label}</label><input id="cal-reminder-${id}" name="time" type="time" required></div>
    <details class="cal-extra cal-reminder-details"><summary></summary><div class="cal-form-row">
      <label>Weekday reminder<select name="day"><option value="day-of">Day of the simcha</option><option value="day-before">Day before the simcha</option></select></label>
      <label>Friday time (optional)<input name="fridayTime" type="time"></label>
    </div></details>
  </div>`;
}

function showReminderSchedule(container, endpoint, initial, onSaved) {
  container.innerHTML = `<form class="cal-form cal-reminder-schedule" aria-label="Reminder times">
    <label class="cal-reminder-toggle">All the same<input type="checkbox" name="sameTime" role="switch" aria-controls="cal-reminder-shared cal-reminder-categories"><span aria-hidden="true" class="cal-reminder-track"></span></label>
    <p class="cal-form-note">Times are New York time. Shabbos simchos use Friday.</p>
    <fieldset id="cal-reminder-shared" aria-label="All simcha categories">${reminderRow('all', 'Reminder time')}</fieldset>
    <fieldset id="cal-reminder-categories" aria-label="Simcha categories">${CALENDAR_REMINDER_TYPES.map(type => reminderRow(type.id, type.label)).join('')}</fieldset>
    <button class="cal-primary" type="submit">Save reminder times</button><p role="status" aria-live="polite"></p>
  </form>`;
  let schedule = initial, sharedEdited = false;
  const edited = new Set(Object.keys(initial.categories));
  const form = container.querySelector('form'), mode = form.elements.sameTime;
  const shared = form.querySelector('#cal-reminder-shared'), categories = form.querySelector('#cal-reminder-categories');
  const status = form.querySelector('[role=status]'), save = form.querySelector('[type=submit]');
  const rows = Object.fromEntries([...form.querySelectorAll('[data-reminder-rule]')].map(row => [row.dataset.reminderRule, {
    day: row.querySelector('select'), time: row.querySelector('[name=time]'), fridayTime: row.querySelector('[name=fridayTime]'), summary: row.querySelector('summary'),
  }]));
  const readRule = ({ day, time, fridayTime }) => ({ day: day.value, time: time.value, fridayTime: fridayTime.value });
  function summarize({ day, fridayTime, summary }) {
    const friday = fridayTime.value && reminderClock.format(new Date(`2000-01-01T${fridayTime.value}:00Z`));
    summary.textContent = `${day.value === 'day-before' ? 'Day before' : 'Day of'}${friday ? ` · Friday ${friday}` : ''}`;
  }
  function fillRule(row, rule) {
    row.day.value = rule.day; row.time.value = rule.time; row.fridayTime.value = rule.fridayTime;
    summarize(row);
  }
  function displayMode() {
    shared.disabled = shared.hidden = !mode.checked;
    categories.disabled = categories.hidden = mode.checked;
    const standard = readRule(rows.all);
    if (!mode.checked) for (const type of CALENDAR_REMINDER_TYPES) {
      if (!edited.has(type.id)) fillRule(rows[type.id], standard.time ? standard : schedule.standard || DEFAULT_CALENDAR_REMINDER_RULE);
    }
  }
  mode.checked = initial.sameTime ?? !edited.size;
  fillRule(rows.all, initial.standard || DEFAULT_CALENDAR_REMINDER_RULE);
  for (const type of CALENDAR_REMINDER_TYPES) fillRule(rows[type.id], initial.categories[type.id] || initial.standard || DEFAULT_CALENDAR_REMINDER_RULE);
  displayMode();
  mode.addEventListener('change', displayMode);
  form.addEventListener('input', event => {
    status.textContent = '';
    const id = event.target.closest('[data-reminder-rule]')?.dataset.reminderRule;
    if (!id) return;
    if (id === 'all') sharedEdited = true;
    else edited.add(id);
    summarize(rows[id]);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const sameTime = mode.checked, standard = readRule(rows.all);
    const updated = { revision: schedule.revision, sameTime,
      standard: sameTime || sharedEdited && standard.time ? standard : schedule.standard,
      categories: sameTime ? schedule.categories : Object.fromEntries([...edited].map(id => [id, readRule(rows[id])])),
    };
    save.disabled = mode.disabled = shared.disabled = categories.disabled = true;
    status.textContent = 'Saving…';
    try {
      const result = await calendarRequest('/api/phone-reminders/schedule', { method: 'PUT', body: { endpoint, schedule: updated } });
      schedule = result.schedule;
      onSaved(result);
      status.textContent = 'Reminder times saved for this phone.';
    } catch (error) { status.textContent = error.message; }
    finally {
      save.disabled = mode.disabled = false;
      displayMode();
    }
  });
}

function installHelp() {
  return `<details class="cal-install-help"><summary>How to add this as an app</summary>
    <div class="cal-install-devices" role="group" aria-label="Your phone"><button type="button" data-install-device="apple" aria-pressed="false">iPhone / iPad</button><button type="button" data-install-device="android" aria-pressed="false">Android</button></div>
    <div class="cal-install-browser-fallback" data-install-browser-fallback hidden><p class="cal-form-note" data-install-browser-status role="status"></p><button type="button" data-install-copy>Copy link</button><input type="text" readonly aria-label="Shul website link" data-install-url hidden></div>
    <div data-install-steps="apple" hidden><ol>
      <li>Open the <a href="/" target="_top">main page</a> in <a href="/" target="_top" rel="noreferrer" data-install-browser="safari">Safari</a>.</li>
      <li>Tap <strong>Share</strong> (the square with an upward arrow). If you don’t see it, tap <strong>•••</strong>, then <strong>Share</strong>.</li>
      <li>Scroll down and tap <strong>Add to Home Screen</strong>. If it’s missing, tap <strong>Edit Actions</strong> to add it.</li>
      <li>If <strong>Open as Web App</strong> appears, turn it on. Tap <strong>Add</strong>.</li>
      <li>Open the shul icon on your Home Screen. Tap <strong>Shul Updates</strong>, sign in if asked, then tap <strong>Phone alerts</strong> → <strong>Turn on message alerts</strong> → <strong>Allow</strong>.</li>
    </ol><p class="cal-form-note">iPhone and iPad alerts need iOS / iPadOS 16.4 or later. If you opened this inside another app, use its menu to open it in Safari first.</p></div>
    <div data-install-steps="android" hidden><ol>
      <li>Open the <a href="/" target="_top">main page</a> in <a href="/" target="_top" rel="noreferrer" data-install-browser="chrome">Chrome</a>.</li>
      <li>Tap the <strong>⋮</strong> menu at the top right.</li>
      <li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>, then confirm <strong>Install</strong> or <strong>Add</strong>.</li>
      <li>Open the shul icon on your Home Screen or in your apps. Tap <strong>Shul Updates</strong>, sign in if asked, then tap <strong>Phone alerts</strong> → <strong>Turn on message alerts</strong> → <strong>Allow</strong>.</li>
    </ol><p class="cal-form-note">If Chrome shows Create shortcut, that adds a Home Screen shortcut. For alerts, open it in Chrome.</p></div>
  </details>`;
}

function wireInstallHelp(view) {
  // Pass only the public app address to another browser, never account links or tokens.
  const app = new URL('/', location.origin), ua = navigator.userAgent;
  const apple = appleMobile();
  const appleVersion = Number(/(?:CPU(?: iPhone)? OS|iPhone OS) (\d+)/i.exec(ua)?.[1] || (apple ? /Version\/(\d+)/.exec(ua)?.[1] : 0));
  const fallback = view.querySelector('[data-install-browser-fallback]'), status = view.querySelector('[data-install-browser-status]'), copy = view.querySelector('[data-install-copy]'), address = view.querySelector('[data-install-url]');
  let browser = '';
  function showDevice(device) {
    fallback.hidden = address.hidden = true; copy.textContent = 'Copy link';
    view.querySelectorAll('[data-install-device]').forEach(item => item.setAttribute('aria-pressed',String(item.dataset.installDevice === device)));
    view.querySelectorAll('[data-install-steps]').forEach(item => { item.hidden = item.dataset.installSteps !== device; });
  }
  showDevice(/Android/i.test(ua) ? 'android' : 'apple');
  view.querySelectorAll('[data-install-device]').forEach(item => item.addEventListener('click',() => showDevice(item.dataset.installDevice)));
  view.querySelectorAll('[data-install-browser]').forEach(link => {
    const chrome = link.dataset.installBrowser === 'chrome';
    let href = app.href;
    if (chrome && /Android/i.test(ua)) href = `intent://${app.host}${app.pathname}#Intent;scheme=${app.protocol.slice(0,-1)};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(app.href)};end`;
    else if (chrome && apple) href = app.href.replace(/^http(s?):/,(_, secure) => secure ? 'googlechromes:' : 'googlechrome:');
    else if (!chrome && app.protocol === 'https:' && (apple && (!appleVersion || appleVersion >= 17) || !apple && /Macintosh/i.test(ua))) href = app.href.replace(/^https:/,'x-safari-https:');
    link.href = href;
    link.addEventListener('click',() => {
      browser = chrome ? 'Chrome' : 'Safari'; fallback.hidden = false; address.hidden = true; copy.textContent = 'Copy link';
      const native = href !== app.href;
      status.textContent = native ? `If ${browser} doesn’t open, copy the link and paste it into ${browser}.` : `Copy the link, then paste it into ${browser}.`;
      // Keep the browser handoff on this explicit tap; timers lose the user gesture.
    });
  });
  copy.addEventListener('click',async () => {
    copy.textContent = 'Copy link'; address.hidden = true;
    if (await copyToClipboard(app.href)) { copy.textContent = 'Copied'; status.textContent = `Paste the link into ${browser}.`; return; }
    address.value = app.href; address.hidden = false;
    address.focus(); address.select(); address.setSelectionRange(0,app.href.length);
    status.textContent = `Copy this selected link and paste it into ${browser}.`;
  });
}

export async function openCalendarPhoneReminders(dialog, publicKey, schedules = false, mode = 'simcha') {
  const messages = mode === 'messages', setting = messages ? 'message alerts' : 'phone reminders';
  const description = messages ? 'Get a notification on this phone when the Shul posts a new message. Sound follows your phone’s notification settings.'
    : schedules ? 'Get phone alerts for simchos. The default is 9:00 a.m. New York time, on the day of the simcha or on Friday for Shabbos. These settings apply to this device.' : 'Get a phone notification at 9:00 a.m. New York time on mornings when a simcha reminder is scheduled. This setting applies to this device.';
  const view = dialog(`<div class="cal-form"><div data-reminder-schedule hidden></div><p data-reminder-description>${description}</p>
    <div data-reminder-delivery hidden><p data-reminder-next class="cal-form-note"></p><p data-reminder-last class="cal-form-note" hidden></p></div>
    <button type="button" data-reminder-test hidden>Send test alert</button><button type="button" class="cal-primary" disabled>Turn on ${setting}</button><p role="status" aria-live="polite"></p>${messages ? installHelp() : ''}</div>`);
  view.title(messages ? 'Message alerts' : 'Phone reminders');
  const status = view.el.querySelector('[role=status]'), button = view.el.querySelector('.cal-primary');
  const test = view.el.querySelector('[data-reminder-test]'), delivery = view.el.querySelector('[data-reminder-delivery]');
  if (messages) wireInstallHelp(view.el);
  const apple = appleMobile();
  if (apple && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches) {
    status.textContent = 'On iPhone or iPad, open the shul app from your Home Screen to turn on alerts. If you haven’t added it yet, follow the steps below.';
    return;
  }
  if (!supported()) {
    status.textContent = 'Add the shul website to your Home Screen and open its icon. Then choose Shul Updates to turn on alerts. Use Safari on iPhone or iPad, or Chrome on Android.';
    return;
  }
  const actor = calendarSession()?.token;
  function stillOpen() {
    if (!view.el.isConnected) return false;
    if (actor && calendarSession()?.token === actor) return true;
    button.disabled = test.disabled = true;
    status.textContent = 'Your sign-in changed. Close this panel and reopen Phone alerts.';
    return false;
  }
  const permissionHelp = apple
    ? 'Open Settings → Notifications, select the shul app and turn on Allow Notifications. Then reopen the app from your Home Screen.'
    : 'Allow notifications for this site in your browser’s settings, then try again.';
  try {
    status.textContent = 'Checking this phone…';
    // This worker has its own scope. serviceWorker.ready can wait forever on /messages/.
    const registration = await waitForPhone(navigator.serviceWorker.register(workerPath));
    const update = registration.installing || registration.waiting;
    if (update && !registration.active) {
      const deadline = AbortSignal.timeout(15000);
      await awaitWithSignal(new Promise(resolve => {
        const check = () => {
          if (update.state !== 'activated' && update.state !== 'redundant') return;
          update.removeEventListener('statechange', check); resolve();
        };
        update.addEventListener('statechange', check, {signal:deadline}); check();
      }), deadline);
    }
    if (!registration.active) throw new Error('The phone-alert service could not start. Close this panel and try again.');
    let subscription = await waitForPhone(registration.pushManager.getSubscription());
    if (!stillOpen()) return;
    const current = subscription && await calendarRequest('/api/phone-reminders/status', { method: 'POST', body: { endpoint: subscription.endpoint } });
    const key = browserKey(publicKey), existingKey = subscription?.options?.applicationServerKey;
    const wrongKey = existingKey && new Uint8Array(existingKey).toString() !== key.toString();
    let enabled = !!(messages ? current?.messageAlerts : current?.enabled) && !wrongKey;
    let previousEndpoint = wrongKey || !(current?.registered ?? current?.enabled) ? subscription?.endpoint : undefined;
    // A completed permission prompt may return granted before iOS updates its
    // permission property. Keep the result only in this open dialog.
    let grantedHere = false, pendingSubscription = null;
    const allowed = () => Notification.permission === 'granted' || grantedHere && Notification.permission !== 'denied';
    if (!stillOpen()) return;
    const scheduleForm = view.el.querySelector('[data-reminder-schedule]');
    function paintDelivery(result) {
      const next = delivery.querySelector('[data-reminder-next]'), last = delivery.querySelector('[data-reminder-last]');
      next.textContent = result.nextAt ? `Next alert for this phone: ${reminderDateTime.format(result.nextAt)} (New York time).` : 'No upcoming simcha alerts are scheduled for this phone.';
      if (!result.lastDelivery) return;
      const { at, status } = result.lastDelivery;
      last.textContent = `Last scheduled alert: ${reminderDateTime.format(at)} (New York time). ${status >= 200 && status < 300 ? 'Accepted by the notification service.' : status ? `Notification service returned HTTP ${status}.` : 'Could not reach the notification service.'}`;
      last.hidden = false;
    }
    if (enabled) {
      if (!messages) paintDelivery(current);
      if (schedules && current.schedule) showReminderSchedule(scheduleForm, subscription.endpoint, current.schedule, paintDelivery);
    }
    function paint(message = '', action = '') {
      if (!stillOpen()) return;
      scheduleForm.hidden = !scheduleForm.hasChildNodes();
      view.el.querySelector('[data-reminder-description]').hidden = !scheduleForm.hidden;
      test.hidden = !enabled;
      delivery.hidden = messages || !enabled;
      button.classList.toggle('cal-primary', scheduleForm.hidden);
      button.textContent = action || (enabled ? `Turn off ${setting}` : previousEndpoint ? `Reconnect ${setting}` : `Turn on ${setting}`);
      button.disabled = false;
      status.textContent = message || (Notification.permission === 'denied' ? permissionHelp : enabled ? `${messages ? 'Message alerts' : 'Phone reminders'} are on for this device.` : previousEndpoint ? 'Reconnect to get alerts on this phone.' : '');
    }
    paint();
    button.addEventListener('click', async () => {
      if (!stillOpen()) return;
      button.disabled = test.disabled = true;
      let failure = `Couldn’t turn off ${setting}.`;
      try {
        if (enabled) {
          status.textContent = `Turning off ${setting}…`;
          const result = await removePhoneReminder(subscription, mode);
          if (!stillOpen()) return;
          enabled = false;
          scheduleForm.replaceChildren();
          delivery.querySelector('[data-reminder-last]').hidden = true;
          if (!result.registered) try { await waitForPhone(subscription.unsubscribe()); subscription = null; } catch { /* The server has already turned off alerts. */ }
        } else {
          let mayNeedGesture = false;
          if (!allowed()) {
            if (Notification.permission === 'denied') return paint(permissionHelp);
            failure = 'Couldn’t request notification permission.';
            status.textContent = 'Waiting for notification permission. Choose Allow if your browser asks.';
            const permission = await waitForPhone(Notification.requestPermission(), 60000);
            if (!stillOpen()) return;
            if (permission !== 'granted') {
              paint(permission === 'denied' ? permissionHelp : 'Permission was not granted. Try again and choose Allow.');
              return;
            }
            grantedHere = true;
            mayNeedGesture = true;
          }
          failure = 'The browser couldn’t register this phone for notifications.';
          status.textContent = `Registering this phone for ${setting}…`;
          if (subscription && subscription.endpoint === previousEndpoint) {
            await waitForPhone(subscription.unsubscribe());
            if (!stillOpen()) return;
            subscription = null; mayNeedGesture = true;
          }
          if (!subscription) {
            // Try immediately. If the prompt consumed the gesture, Finish setup
            // reaches subscribe synchronously on the next tap, before any await.
            const deadline = AbortSignal.timeout(15000);
            try {
              pendingSubscription ||= registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
              subscription = await awaitWithSignal(pendingSubscription, deadline);
              pendingSubscription = null;
            } catch (error) {
              // Native subscriptions cannot be cancelled. A retry can await the
              // same result, but a late resolution alone never enrolls a phone.
              if (deadline.aborted) {
                paint('This phone took too long to respond. Try again. If it keeps happening, close and reopen the app.', 'Try again');
                return;
              }
              pendingSubscription = null;
              if (error.name !== 'NotAllowedError') throw error;
              if (mayNeedGesture && allowed()) paint('Notifications are allowed. Tap Finish setup to connect this phone.', 'Finish setup');
              else paint(permissionHelp);
              return;
            }
          }
          if (!stillOpen()) return;
          failure = `The shul couldn’t save ${setting} for this phone.`;
          status.textContent = `Saving ${setting}…`;
          const result = await calendarRequest('/api/phone-reminders', { method: 'PUT', body: { mode, subscription: subscription.toJSON(), ...(previousEndpoint ? { previousEndpoint } : {}) } });
          if (!stillOpen()) return;
          if ((messages ? result?.messageAlerts : result?.enabled) !== true) throw new Error('Please try again.');
          enabled = true;
          previousEndpoint = undefined;
          if (!messages) paintDelivery(result);
          if (schedules && enabled && result.schedule) showReminderSchedule(scheduleForm, subscription.endpoint, result.schedule, paintDelivery);
        }
        paint();
      } catch (error) { paint(`${failure} ${error.name === 'TimeoutError' ? 'The request timed out. Try again.' : error.message || ''}`.trim()); }
      finally { if (stillOpen()) test.disabled = false; }
    });
    test.addEventListener('click', async () => {
      if (!stillOpen()) return;
      if (!allowed()) {
        paint('Allow shul notifications in this browser before sending a test alert.');
        return;
      }
      test.disabled = button.disabled = true;
      status.textContent = 'Sending a test alert…';
      try {
        const result = await calendarRequest('/api/phone-reminders/test', { method: 'POST', body: { endpoint: subscription.endpoint, mode } });
        if (result.expired) {
          previousEndpoint = subscription.endpoint; enabled = false;
          scheduleForm.replaceChildren();
          delivery.querySelector('[data-reminder-last]').hidden = true;
          paint(`The notification service says this registration expired. Tap Reconnect ${setting}.`);
        } else if (result.accepted) paint('Test alert accepted. Check this phone’s notifications.');
        else if (result.status === 404 || result.status === 410) paint('The new registration is still getting ready. Try again in a minute.');
        else paint(result.status ? `The notification service rejected the test alert (HTTP ${result.status}).` : 'Could not reach the notification service. Try again.');
      } catch (error) { paint(error.message); }
      finally { if (stillOpen()) test.disabled = false; }
    });
  } catch (error) {
    if (stillOpen()) status.textContent = error.name === 'TimeoutError' ? 'Checking this phone timed out. Close this panel and try again.' : error.message;
  }
}
