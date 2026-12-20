import { calendarConfig, calendarRequest, calendarSession, rememberedCalendarSession, restoreCalendarSession, calendarSessionWasCleared } from './calendar/api.js';
import { hasAccountPermission } from './account-permissions.js';
import { PHONE_BOOK_FIELDS, phoneBookFromSheet, phoneBookTelephone, phoneBookPhoneLabel } from './phone-book.js';
import { escText, escAttr } from './util.js';

// Passive Info checks never pin a saved account or download the directory.
export async function refreshPhoneBookEntry(entry, session) {
  const token = session.token;
  try {
    const endpoint = await calendarConfig();
    if (!endpoint) return;
    const response = await fetch(endpoint + '/api/session',{headers:{Authorization:'Bearer ' + token},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
    const info = response.ok ? await response.json() : null;
    if (entry.isConnected && (calendarSession() || rememberedCalendarSession())?.token === token) entry.hidden = !hasAccountPermission(info?.user,'phoneBook');
  } catch { /* Opening the book still requires fresh server authorization. */ }
}

function valueHtml(key, value) {
  if (['homePhone','fatherCell','motherCell'].includes(key)) {
    const phone = phoneBookTelephone(value);
    return phone ? `<a href="tel:${escAttr(phone)}">${escText(phoneBookPhoneLabel(value))}</a>` : escText(value);
  }
  if (['fatherEmail','motherEmail'].includes(key)) {
    const email = value.replace(/^mailto:/i,'');
    if (/^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(email)) return `<a href="mailto:${escAttr(encodeURIComponent(email))}">${escText(email)}</a>`;
  }
  return escText(value);
}

function cardHtml(row) {
  const names = [row.fatherName,row.motherName].filter(Boolean).join(' & ');
  const fields = PHONE_BOOK_FIELDS.filter(([key]) => !['lastName','fatherName','motherName','address'].includes(key) && row[key]);
  const labels = {fatherText:'Father cell accepts texts',motherText:'Mother cell accepts texts'};
  return `<article class="phone-book-card"><h4>${escText(row.lastName || names || 'Contact')}</h4>${row.lastName && names ? `<p class="phone-book-names">${escText(names)}</p>` : ''}${row.address ? `<p class="phone-book-address">${escText(row.address)}</p>` : ''}
    <dl>${fields.map(([key,label]) => `<div><dt>${escText(labels[key] || label)}</dt><dd>${valueHtml(key,row[key])}</dd></div>`).join('')}</dl></article>`;
}

export function mountPhoneBook(root, {onBack}) {
  root.classList.add('site-phone-book');
  root.innerHTML = '<div class="phone-book-heading"><button type="button" data-phone-back>‹ Info</button><h3 tabindex="-1">Phone book</h3><label><span class="luach-sr">Search phone book by name or address</span><input type="search" data-phone-search maxlength="100" autocomplete="off" placeholder="Search name or address"></label></div><p class="phone-book-status" role="status" aria-live="polite">Loading phone book…</p><div class="phone-book-results"></div><button type="button" data-phone-more hidden>Show more</button><div data-phone-admin></div>';
  root.querySelector('h3').focus({preventScroll:true});
  const account = restoreCalendarSession(), token = account?.token;
  const results = root.querySelector('.phone-book-results'), status = root.querySelector('.phone-book-status'), more = root.querySelector('[data-phone-more]'), search = root.querySelector('[data-phone-search]');
  const admin = root.querySelector('[data-phone-admin]');
  let stopped = false, request = null, debounce = null, timer = null, revision = 0, next = null, owner = false, loading = false;
  const active = () => !stopped && calendarSession()?.token === token && !!token;
  const clear = message => { request?.abort(); results.replaceChildren(); admin.replaceChildren(); more.hidden = true; search.disabled = true; status.textContent = message; };
  const failure = error => {
    if (stopped) return;
    if (error.status === 401) { clear('Your session has ended. Sign in again.'); return; }
    if (!active()) { clear('Sign in again to open the phone book.'); return; }
    if ([401,403].includes(error.status)) { clear(error.status === 401 ? 'Your session has ended. Sign in again.' : 'Your account no longer has access to the phone book.'); return; }
    status.textContent = error.message || 'Could not load the phone book. Try again.';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.addEventListener('click',() => load(false)); status.append(' ',retry);
  };
  async function load(append=false) {
    request?.abort(); const abort = new AbortController(); request = abort;
    if (!active()) { clear('Sign in to open the phone book.'); return; }
    loading = true; more.disabled = true;
    if (!append) { results.replaceChildren(); next = null; more.hidden = true; status.textContent = 'Searching…'; }
    const query = new URLSearchParams({q:search.value.trim()});
    if (append) { query.set('offset',String(next)); query.set('revision',String(revision)); }
    try {
      const data = await calendarRequest('/api/phone-book?' + query,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)])});
      if (!active() || abort.signal.aborted) return;
      revision = data.revision; next = data.next;
      results.insertAdjacentHTML('beforeend',data.rows.map(cardHtml).join(''));
      status.textContent = data.total ? data.matches ? `${data.matches} ${data.matches === 1 ? 'entry' : 'entries'}${search.value.trim() ? ' found' : ''}` : 'No matches. Try another name or address.' : 'The phone book is being prepared.';
      more.hidden = next === null; more.disabled = false;
      if (owner && !admin.childElementCount) drawAdmin();
    } catch (error) {
      if (!abort.signal.aborted && !stopped) {
        if (error.status === 409) { await load(false); return; }
        failure(error);
      }
    } finally { if (request === abort) loading = false; }
  }
  function drawAdmin() {
    admin.innerHTML = '<details><summary>Update phone book</summary><p>Choose a replacement spreadsheet. Only columns A through M will be used.</p><input type="file" accept=".xlsx,.xls,.csv" aria-label="Replacement phone book"><p data-phone-import-status role="status"></p><button type="button" data-phone-save hidden>Replace entries</button></details>';
    let pending = null, reading = 0;
    const note = admin.querySelector('[data-phone-import-status]'), save = admin.querySelector('[data-phone-save]'), input = admin.querySelector('input');
    input.addEventListener('change',async () => {
      pending = null; save.hidden = true; const version = ++reading, importRevision = revision, file = input.files[0]; if (!file) return;
      if (file.size > 5*1024*1024) { note.textContent = 'Use a file smaller than 5 MB.'; return; }
      note.textContent = 'Reading entries…';
      try {
        const {seatsReadSpreadsheetRows} = await import('./seats/import.js');
        const rows = await seatsReadSpreadsheetRows(file);
        if (!active() || reading !== version) return;
        pending = {rows:phoneBookFromSheet(rows),revision:importRevision}; note.textContent = `${pending.rows.length} ${pending.rows.length === 1 ? 'entry' : 'entries'} ready. Replacing will remove the previous entries.`; save.hidden = false;
      } catch(error) { if (active() && reading === version) note.textContent = error.message; }
    });
    save.addEventListener('click',async () => {
      if (!pending || !active() || loading) return;
      save.disabled = true; input.disabled = true;
      try {
        await calendarRequest('/api/phone-book',{method:'PUT',body:pending});
        if (!active()) return;
        pending = null; save.hidden = true; input.value = ''; search.value = ''; await load(false); note.textContent = 'Phone book updated.';
      } catch(error) { if ([401,403].includes(error.status)) failure(error); else if (active()) note.textContent = error.message; }
      finally { save.disabled = false; input.disabled = false; }
    });
  }
  async function check() {
    if (stopped || document.hidden) return;
    if (!active()) { clear('Sign in again to open the phone book.'); return; }
    try {
      const info = await calendarRequest('/api/session');
      if (!active()) { if (!stopped) clear('Sign in again to open the phone book.'); return; }
      if (!hasAccountPermission(info.user,'phoneBook')) { clear('Your account no longer has access to the phone book.'); return; }
      owner = info.user.role === 'owner'; if (!owner) admin.replaceChildren();
      search.disabled = false;
    } catch(error) { if ([401,403].includes(error.status)) failure(error); }
  }
  const storage = event => {
    if (calendarSessionWasCleared(event)) calendarSession(null);
    if (!active()) clear('Sign in again to open the phone book.'); else void check();
  };
  root.querySelector('[data-phone-back]').addEventListener('click',onBack);
  search.addEventListener('input',() => { clearTimeout(debounce); request?.abort(); debounce = setTimeout(() => load(false),150); });
  more.addEventListener('click',() => load(true));
  window.addEventListener('storage',storage); window.addEventListener('focus',check); document.addEventListener('visibilitychange',check);
  timer = setInterval(check,30000);
  void (async () => {
    if (!active()) { clear('Sign in to open the phone book.'); return; }
    await check(); if (active() && !search.disabled) await load();
  })();
  return () => {
    stopped = true; request?.abort(); clearTimeout(debounce); clearInterval(timer); results.replaceChildren(); admin.replaceChildren(); root.replaceChildren();
    window.removeEventListener('storage',storage); window.removeEventListener('focus',check); document.removeEventListener('visibilitychange',check);
  };
}
