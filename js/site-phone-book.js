import { combineAbortSignals } from './abort-signals.js';
import { calendarConfig, calendarRequest, calendarSession, rememberedCalendarSession, restoreCalendarSession, calendarSessionWasCleared } from './calendar/api.js';
import { hasAccountPermission } from './account-permissions.js';
import { PHONE_BOOK_FIELDS, phoneBookTelephone, phoneBookPhoneLabel } from './phone-book.js';
import { PHONE_BOOK_NUMBERS, phoneBookName, phoneBookNames, phoneBookListRows } from './phone-book-list.js';
import { PHONE_BOOK_CHES, phoneBookChes, phoneBookChesLabel } from './phone-book-phases.js';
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

function textStatus(row,key) {
  const number = phoneBookTelephone(row[key])?.replace(/\D/g,'');
  if (!number) return '';
  const known = new Set(['fatherCell','motherCell'].flatMap(cell => {
    const same = phoneBookTelephone(row[cell])?.replace(/\D/g,'') === number;
    const value = String(row[cell === 'fatherCell' ? 'fatherText' : 'motherText'] || '').trim().toLowerCase();
    return same && ['yes','no'].includes(value) ? [value] : [];
  }));
  return known.size === 1 ? [...known][0] : '';
}

function textIcon(row,key) {
  const status = textStatus(row,key); if (!status) return '';
  const label = status === 'yes' ? 'Accepts text messages' : 'Does not accept text messages';
  return `<span class="phone-book-text-icon" data-phone-text-status="${status}" role="img" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/>${status === 'yes' ? '<path d="M7 8h10M7 12h6"/>' : '<path d="m2 2 20 20"/>'}</svg></span>`;
}

function valueHtml(key, value, row) {
  if (['homePhone','fatherCell','motherCell'].includes(key)) {
    const phone = phoneBookTelephone(value);
    return phone ? `<a class="phone-book-detail-number" href="tel:${escAttr(phone)}">${escText(phoneBookPhoneLabel(value))}${textIcon(row,key)}</a>` : escText(value);
  }
  if (['fatherEmail','motherEmail'].includes(key)) {
    const email = value.replace(/^mailto:/i,'');
    if (/^[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(email)) return `<a href="mailto:${escAttr(encodeURIComponent(email))}">${escText(email)}</a>`;
  }
  return escText(value);
}

function rowHtml(row,index,sort,number) {
  const name = phoneBookName(row), address = row.address || 'No address listed', value = row[number] || '', phone = phoneBookTelephone(value);
  const label = PHONE_BOOK_NUMBERS.find(item => item.key === number).label, status = textStatus(row,number);
  const hint = status ? status === 'yes' ? ', accepts text messages' : ', does not accept text messages' : '';
  return `<article class="phone-book-row" role="listitem" data-phone-contact="${index}">
    <button type="button" class="phone-book-row-open" aria-label="${escAttr('View details for ' + name)}"><span class="phone-book-row-main"><strong>${escText(sort === 'address' ? address : name)}</strong>${sort === 'name' && row.lastName && phoneBookNames(row) ? `<small>${escText(phoneBookNames(row))}</small>` : ''}</span><span class="phone-book-row-context" title="${escAttr(sort === 'address' ? name : address)}">${escText(sort === 'address' ? name : address)}</span></button>
    ${phone ? `<a class="phone-book-row-number" href="tel:${escAttr(phone)}" aria-label="${escAttr('Call ' + label.toLowerCase() + ' for ' + name + ' at ' + phoneBookPhoneLabel(value) + hint)}">${escText(phoneBookPhoneLabel(value))}${textIcon(row,number)}</a>` : `<span class="phone-book-row-number is-missing">${escText(value || 'Not listed')}</span>`}
  </article>`;
}

function detailHtml(row) {
  const labels = {fatherName:'Husband',motherName:'Wife',phase:'ח',homePhone:'Home phone',fatherCell:'Husband cell',motherCell:'Wife cell',fatherEmail:'Husband email',motherEmail:'Wife email'};
  const range = phoneBookChes(row);
  const fields = PHONE_BOOK_FIELDS.filter(([key]) => !['lastName','address','addressNumber','fatherText','motherText'].includes(key) && (key !== 'phase' || range) && (row[key] || PHONE_BOOK_NUMBERS.some(item => item.key === key)));
  return `<button type="button" data-phone-list-back>‹ Phone book</button><div class="phone-book-detail-heading"><h3 tabindex="-1">${escText(phoneBookName(row))}</h3>${row.address ? `<p>${escText(row.address)}</p>` : ''}</div><dl class="phone-book-details">${fields.map(([key,label]) => `<div><dt>${escText(labels[key] || label)}</dt><dd>${key === 'phase' ? `<bdi dir="ltr">${range.ches} · ${range.from}–${range.to}</bdi>` : row[key] ? valueHtml(key,row[key],row) : '<span class="phone-book-empty">Not listed</span>'}</dd></div>`).join('')}</dl>`;
}

export function mountPhoneBook(root, {onBack}) {
  root.classList.add('site-phone-book');
  root.innerHTML = `<section data-phone-list><div class="phone-book-heading"><div class="phone-book-topline"><button type="button" data-phone-back>‹ Info</button><label class="phone-book-ches"><span class="luach-sr">Filter by ח</span><select data-phone-ches aria-label="Filter by ח" dir="ltr"><option value="">All &#x2067;ח&#x2069;</option>${PHONE_BOOK_CHES.map(range => `<option value="${range.ches}">${phoneBookChesLabel(range)}</option>`).join('')}<option value="unassigned">No &#x2067;ח&#x2069;</option></select></label><p class="phone-book-status" role="status" aria-live="polite">Loading…</p></div><h3 class="luach-sr" tabindex="-1">Phone book</h3><label><span class="luach-sr">Search phone book by name or address</span><input type="search" data-phone-search maxlength="100" autocomplete="off" placeholder="Search name or address"></label><div class="phone-book-controls"><div class="phone-book-toggle" role="group" aria-label="List by"><button type="button" data-phone-sort="name" aria-pressed="true">Name</button><button type="button" data-phone-sort="address" aria-pressed="false">Address</button></div><div class="phone-book-toggle" role="group" aria-label="Phone number">${PHONE_BOOK_NUMBERS.map(({key,label},index) => `<button type="button" data-phone-number="${key}" aria-pressed="${index === 0}">${label}</button>`).join('')}</div></div></div><div class="phone-book-results" role="list" aria-label="Phone book contacts"></div><div data-phone-admin></div></section><section data-phone-detail hidden></section>`;
  const account = restoreCalendarSession(), token = account?.token;
  const results = root.querySelector('.phone-book-results'), status = root.querySelector('.phone-book-status'), search = root.querySelector('[data-phone-search]'), ches = root.querySelector('[data-phone-ches]');
  const admin = root.querySelector('[data-phone-admin]'), list = root.querySelector('[data-phone-list]'), detail = root.querySelector('[data-phone-detail]'), scroll = root.closest('.luach-info-content');
  const dialog = root.closest('.luach-info-dialog'), title = dialog?.querySelector('#luach-info-title'), oldTitle = title?.textContent;
  dialog?.classList.add('is-phone-book'); if (title) title.textContent = 'Phone book';
  root.querySelector('[data-phone-back]').focus({preventScroll:true});
  let stopped = false, request = null, timer = null, revision = 0, owner = false, loading = false, records = [], loaded = false, sort = 'name', number = 'homePhone', detailIndex = null, listScroll = 0;
  const active = () => !stopped && calendarSession()?.token === token && !!token;
  const controls = disabled => { search.disabled = disabled; ches.disabled = disabled; root.querySelectorAll('[data-phone-sort],[data-phone-number]').forEach(button => { button.disabled = disabled; }); };
  function closeDetail(focus=true) {
    detail.replaceChildren(); detail.hidden = true; list.hidden = false;
    if (scroll) scroll.scrollTop = listScroll;
    if (focus && detailIndex !== null) results.querySelector(`[data-phone-contact="${detailIndex}"] button`)?.focus({preventScroll:true});
    detailIndex = null;
  }
  const clear = message => {
    request?.abort(); records = []; loaded = false; closeDetail(false); results.replaceChildren(); admin.replaceChildren(); controls(true); status.textContent = message;
  };
  const current = () => {
    if (active()) return true;
    if (!stopped) clear('Sign in again to open the phone book.');
    return false;
  };
  const failure = error => {
    if (stopped) return;
    if (error.status === 401) { clear('Your session has ended. Sign in again.'); return; }
    if (!active()) { clear('Sign in again to open the phone book.'); return; }
    if ([401,403].includes(error.status)) { clear(error.status === 401 ? 'Your session has ended. Sign in again.' : 'Your account no longer has access to the phone book.'); return; }
    status.textContent = error.message || 'Could not load the phone book. Try again.';
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Try again'; retry.addEventListener('click',() => load()); status.append(' ',retry);
  };
  function paint(reset=false) {
    if (!current() || !loaded) return;
    const rows = phoneBookListRows(records,{sort,query:search.value,ches:ches.value});
    results.innerHTML = rows.map(({row,index}) => rowHtml(row,index,sort,number)).join('');
    status.textContent = records.length ? rows.length ? `${rows.length} ${rows.length === 1 ? 'contact' : 'contacts'}` : 'No matches' : 'The phone book is being prepared.';
    if (records.length && !rows.length) results.innerHTML = '<p class="phone-book-no-results">No matches. Try another name or address.</p>';
    root.querySelectorAll('[data-phone-sort]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.phoneSort === sort)));
    root.querySelectorAll('[data-phone-number]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.phoneNumber === number)));
    if (reset && scroll) scroll.scrollTop = 0;
  }
  async function load() {
    request?.abort(); const abort = new AbortController(); request = abort;
    if (!active()) { clear('Sign in to open the phone book.'); return; }
    loading = true; records = []; loaded = false; closeDetail(false); results.replaceChildren(); controls(true); status.textContent = 'Loading…';
    try {
      const all = []; let next = 0, snapshot = null;
      do {
        const query = new URLSearchParams({limit:'2000',offset:String(next)});
        if (snapshot !== null) query.set('revision',String(snapshot));
        const data = await calendarRequest('/api/phone-book?' + query,{signal:combineAbortSignals([abort.signal,AbortSignal.timeout(15000)])});
        if (!current() || abort.signal.aborted) return;
        if (!Array.isArray(data.rows) || all.length + data.rows.length > 2000 || snapshot !== null && data.revision !== snapshot || data.next !== null && data.next <= next) throw Error('Could not load the phone book. Please try again.');
        all.push(...data.rows); snapshot = data.revision; next = data.next;
      } while (next !== null);
      if (!current() || abort.signal.aborted) return;
      records = all; revision = snapshot; loaded = true; controls(false); paint(true);
      if (owner && !admin.childElementCount) drawAdmin();
    } catch (error) {
      if (!abort.signal.aborted && !stopped) {
        if (error.status === 409) { status.textContent = 'The phone book changed. Please try again.'; }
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
        const {phoneBookReadSpreadsheet} = await import('./phone-book-import.js');
        const rows = await phoneBookReadSpreadsheet(file);
        if (!current() || reading !== version) return;
        pending = {rows,revision:importRevision}; note.textContent = `${pending.rows.length} ${pending.rows.length === 1 ? 'entry' : 'entries'} ready. Replacing will remove the previous entries.`; save.hidden = false;
      } catch(error) { if (current() && reading === version) note.textContent = error.message; }
    });
    save.addEventListener('click',async () => {
      if (!current() || !pending || loading) return;
      save.disabled = true; input.disabled = true;
      try {
        await calendarRequest('/api/phone-book',{method:'PUT',body:pending});
        if (!current()) return;
        pending = null; save.hidden = true; input.value = ''; search.value = ''; ches.value = ''; await load(); if (current()) note.textContent = 'Phone book updated.';
      } catch(error) { if (!current()) return; if ([401,403].includes(error.status)) failure(error); else note.textContent = error.message; }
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
      if (loaded) controls(false);
    } catch(error) { if (!current()) return; if ([401,403].includes(error.status)) failure(error); }
  }
  const storage = event => {
    if (calendarSessionWasCleared(event)) calendarSession(null);
    if (!active()) clear('Sign in again to open the phone book.'); else void check();
  };
  root.querySelector('[data-phone-back]').addEventListener('click',onBack);
  search.addEventListener('input',() => paint(true));
  ches.addEventListener('change',() => paint(true));
  const click = event => {
    if (stopped) return;
    const sortButton = event.target.closest('[data-phone-sort]'), numberButton = event.target.closest('[data-phone-number]');
    if (sortButton && !sortButton.disabled) { sort = sortButton.dataset.phoneSort; paint(true); return; }
    if (numberButton && !numberButton.disabled) { const top = scroll?.scrollTop || 0; number = numberButton.dataset.phoneNumber; paint(); if (scroll) scroll.scrollTop = top; return; }
    if (event.target.closest('[data-phone-list-back]')) { closeDetail(); return; }
    const row = event.target.closest('[data-phone-contact]');
    if (!row || event.target.closest('a') || !active() || !loaded) return;
    const index = Number(row.dataset.phoneContact), contact = records[index]; if (!contact) return;
    listScroll = scroll?.scrollTop || 0; detailIndex = index;
    detail.innerHTML = detailHtml(contact); list.hidden = true; detail.hidden = false;
    if (scroll) scroll.scrollTop = 0;
    detail.querySelector('h3').focus({preventScroll:true});
  };
  root.addEventListener('click',click);
  window.addEventListener('storage',storage); window.addEventListener('focus',check); document.addEventListener('visibilitychange',check);
  timer = setInterval(check,30000);
  void (async () => {
    if (!active()) { clear('Sign in to open the phone book.'); return; }
    controls(true); await check();
    if (!active()) return;
    try {
      // The book read independently enforces the current permission too.
      await load();
    } catch(error) { failure(error); }
  })();
  return () => {
    stopped = true; request?.abort(); clearInterval(timer); records = []; results.replaceChildren(); detail.replaceChildren(); admin.replaceChildren(); root.replaceChildren();
    dialog?.classList.remove('is-phone-book'); if (title) title.textContent = oldTitle;
    root.removeEventListener('click',click);
    window.removeEventListener('storage',storage); window.removeEventListener('focus',check); document.removeEventListener('visibilitychange',check);
  };
}
