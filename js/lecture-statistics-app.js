import { calendarRequest, calendarSession } from './calendar/api.js';
import { requireAccountAccess, watchAccountAccess, resetAccountAccess } from './account-access.js';
import { escText, escAttr } from './util.js';
import './account-presence.js';

const lectureDay = instant => new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(instant));
const lectureShiftDay = (day,amount) => new Date(Date.parse(day+'T12:00:00Z')+amount*86400000).toISOString().slice(0,10);
const lectureStamp = instant => new Date(instant).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
const lecturePercent = value => value === null ? 'Not recorded' : value.toLocaleString('en-US',{maximumFractionDigits:1})+'%';
const lectureNumber = value => value === null ? 'Not recorded' : value.toLocaleString('en-US');
const validLectureCount = value => Number.isSafeInteger(value) && value >= 0;
const validLecturePercent = value => Number.isFinite(value) && value >= 0 && value <= 100;
const lectureListenerNumber = value => lectureNumber(value.total)+(value.total !== null && value.unidentifiedPlays > 0 ? '+' : '');
const lectureListenerLabel = value => value.total === null ? 'Listeners not recorded' : lectureListenerNumber(value)+' listener'+(value.total===1 && !value.unidentifiedPlays ? '' : 's')+' (est.)';
function validLectureListeners(value, plays) {
  return value && Number.isFinite(Date.parse(value.startedAt)) && ['complete','partial','not-tracked'].includes(value.coverage)
    && validLectureCount(value.identifiedPlays) && validLectureCount(value.unidentifiedPlays) && value.identifiedPlays+value.unidentifiedPlays === plays
    && (value.total === null ? value.accounts === null && value.guestBrowsers === null
      : ['total','accounts','guestBrowsers'].every(key => validLectureCount(value[key])) && value.accounts+value.guestBrowsers === value.total && value.total <= value.identifiedPlays);
}

async function lectureStatisticsEntry() {
  const root = document.getElementById('lecture-statistics');
  if (!root) return;
  const account = await requireAccountAccess(root,'owner');
  if (!account) return;
  let closed = false, revision = 0, preset = 30, snapshot = new Date().toISOString(), end = lectureDay(snapshot), start = lectureShiftDay(end,-29);
  const cache = new Map();
  const current = () => { if (closed) return false; if (calendarSession()?.token === account.token) return true; close(); return false; };
  const close = () => { if (closed) return; closed = true; revision++; cache.clear(); resetAccountAccess(root,'owner'); };
  watchAccountAccess(root,'owner',account,close);
  function shell() {
    root.dataset.lectureStatisticsReady = '1';
    root.innerHTML = `<div class="ls-controls" role="group" aria-label="Lecture statistics dates">${[[1,'Today'],[7,'7 days'],[30,'30 days'],[90,'90 days']].map(([days,label]) => `<button type="button" data-ls-days="${days}" aria-pressed="${preset===days}">${label}</button>`).join('')}<button type="button" class="ls-refresh" data-ls-refresh>Refresh</button></div><details><summary>Choose dates</summary><form class="ls-dates" data-ls-dates><label>From<input type="date" name="start" value="${start}" max="${lectureDay(new Date())}" required></label><label>Through<input type="date" name="end" value="${end}" max="${lectureDay(new Date())}" required></label><button type="submit">Apply</button></form></details><p class="ls-meta" data-ls-stamp>New York time · ${start} to ${end}</p><p class="ls-error" data-ls-error role="status"></p><div data-ls-report aria-live="polite"><p>Loading lecture statistics…</p></div>`;
    root.querySelector('[data-ls-refresh]').addEventListener('click',() => { snapshot = new Date().toISOString(); cache.clear(); void load(); });
    root.querySelectorAll('[data-ls-days]').forEach(button => button.addEventListener('click',() => { preset = Number(button.dataset.lsDays); end = lectureDay(snapshot); start = lectureShiftDay(end,1-preset); shell(); void load(); }));
    root.querySelector('[data-ls-dates]').addEventListener('submit',event => { event.preventDefault(); const form = new FormData(event.target), from = String(form.get('start')), to = String(form.get('end')); if (from>to || to>lectureDay(new Date())) { root.querySelector('[data-ls-error]').textContent = 'Choose dates in order, through today.'; return; } start = from; end = to; preset = 0; if (to>lectureDay(snapshot)) snapshot = new Date().toISOString(); shell(); void load(); });
  }
  function validate(value) {
    if (value.schemaVersion !== 1 || value.timezone !== 'America/New_York' || value.range?.start !== start || value.range?.end !== end || !Number.isFinite(Date.parse(value.startedAt))
      || value.snapshotAt !== snapshot && !(value.range?.snapshotAdjusted && Math.abs(Date.parse(value.snapshotAt)-Date.parse(snapshot)) <= 120000)
      || !['complete','partial','not-tracked'].includes(value.coverage)) throw Error('The report did not return matching dates.');
    return value;
  }
  async function history(details, before = '') {
    const host = details.querySelector('[data-ls-history]'), track = details.dataset.lsTrack, requested = revision;
    const button = host.querySelector('button'); if (button) button.disabled = true;
    try {
      const value = validate(await calendarRequest('/api/lectures/statistics?' + new URLSearchParams({start,end,asOf:snapshot,track,...(before ? {before} : {})})));
      if (!current() || revision !== requested || !details.isConnected) return;
      if (value.track !== track || !Array.isArray(value.plays) || value.plays.some(row => !Number.isFinite(Date.parse(row.at)) || !validLecturePercent(row.percent))) throw Error('The play details could not be read.');
      if (!before) host.innerHTML = '<h3>Recorded plays</h3><table><thead><tr><th>Started, New York time</th><th>Played</th></tr></thead><tbody></tbody></table>';
      host.querySelectorAll('button,[data-ls-history-error]').forEach(node => node.remove());
      host.querySelector('tbody').insertAdjacentHTML('beforeend',value.plays.map(row => `<tr><td>${escText(lectureStamp(row.at))}</td><td>${lecturePercent(row.percent)}</td></tr>`).join(''));
      if (value.next) { const more = document.createElement('button'); more.textContent = 'Earlier plays'; more.addEventListener('click',() => void history(details,value.next)); host.append(more); }
    } catch (error) { if (current() && revision === requested && details.isConnected) { if ([401,403].includes(error.status)) { close(); return; } host.querySelector('[data-ls-history-error]')?.remove(); const p = document.createElement('p'); p.dataset.lsHistoryError = ''; p.className = 'ls-error'; p.textContent = 'Play details are unavailable. '+error.message; host.append(p); if (button) button.disabled = false; else { const retry = document.createElement('button'); retry.textContent = 'Try again'; retry.addEventListener('click',() => void history(details)); host.append(retry); } } }
  }
  function show(value) {
    const totals = value.totals, known = totals !== null;
    root.querySelector('[data-ls-stamp]').textContent = `${start} to ${end} · Report at ${lectureStamp(value.snapshotAt)} New York time. Use Refresh for newer figures.`;
    const host = root.querySelector('[data-ls-report]');
    host.innerHTML = `<div class="ls-summary"><div><strong data-ls-total>${lectureNumber(totals?.plays ?? null)}</strong><span>Plays</span></div><div><strong data-ls-listeners>${lectureListenerNumber(value.listeners)}</strong><span>Listeners (est.)</span></div><div><strong>${lectureNumber(totals?.lectures ?? null)}</strong><span>Different lectures</span></div><div><strong>${totals?.averagePercent === null ? 'No plays' : lecturePercent(totals?.averagePercent ?? null)}</strong><span>Average played</span></div></div>${known ? `<p class="ls-meta">${lectureNumber(totals.halfway)} plays reached 50% · ${lectureNumber(totals.almostAll)} played 90% or more</p>` : ''}<p class="ls-meta">Tracking began ${escText(lectureStamp(value.startedAt))}.${value.coverage==='not-tracked' ? ' These dates were not tracked.' : value.coverage==='partial' ? ' Earlier time in these dates was not tracked.' : ''}</p><p class="ls-meta" data-ls-listener-note>Listener tracking began ${escText(lectureStamp(value.listeners.startedAt))}. Signed-in accounts count once across devices; guests count by browser.${value.listeners.unidentifiedPlays ? ` ${lectureNumber(value.listeners.unidentifiedPlays)} play${value.listeners.unidentifiedPlays===1 ? ' has' : 's have'} no listener information. A + means at least that many.` : value.listeners.coverage!=='complete' ? ' Earlier listeners were not tracked.' : ''}</p>${known && !totals.plays ? '<p>No plays recorded for these dates.</p>' : ''}<div data-ls-lectures>${value.lectures.map(row => `<details class="ls-lecture" data-ls-track="${escAttr(row.track)}"><summary><span><strong dir="auto">${escText(row.title)}</strong><small dir="auto">${escText(row.album)}</small><small data-ls-lecture-counts>${lectureListenerLabel(row.listeners)} · ${lectureNumber(row.plays)} play${row.plays===1 ? '' : 's'} · Details</small></span><span class="ls-percent">${lecturePercent(row.averagePercent)}<small>average played</small></span></summary><div class="ls-progress" aria-hidden="true"><span style="width:${row.averagePercent}%"></span></div><p class="ls-meta">${row.listeners.total===null ? 'Listener information is unavailable for these plays.' : `${lectureNumber(row.listeners.accounts)} signed-in account${row.listeners.accounts===1 ? '' : 's'} · ${lectureNumber(row.listeners.guestBrowsers)} guest browser${row.listeners.guestBrowsers===1 ? '' : 's'}.${row.listeners.unidentifiedPlays ? ` ${lectureNumber(row.listeners.unidentifiedPlays)} plays have no listener information.` : ''}`}</p><p class="ls-meta">Most played in one play: ${lecturePercent(row.mostPercent)}</p><div class="ls-buckets">${[['Under 25%',row.below25],['25% to <50%',row.from25],['50% to <75%',row.from50],['75% to <90%',row.from75],['90% to 100%',row.almostAll]].map(([label,count]) => `<div class="ls-bucket"><span>${label}</span><div class="ls-progress" aria-hidden="true"><span style="width:${100*count/row.plays}%"></span></div><strong>${lectureNumber(count)}</strong></div>`).join('')}</div><div class="ls-history" data-ls-history></div></details>`).join('')}</div><details class="ls-definitions"><summary>What these numbers mean</summary><p>A play begins when audio actually advances. Pausing and continuing stays one play. Switching lectures, reopening the page, or replaying after the end starts another play. Plays are grouped by the day they began.</p><p>Played percentage counts the different sections played during that play. Skipping ahead adds nothing; repeating a section does not raise the percentage twice. At 2× speed, playing half of the recording still counts as 50%.</p><p>Only plays begun in these dates are included, with progress received by the end of the selected dates or the report time. An active play may still be in progress. Updates arrive about every 15 seconds and when pausing or leaving.</p><p>Your excluded devices and accounts are not counted. Listener counts estimate people: one signed-in account counts once across devices, while guests count once per browser. The same person using signed-in and guest listening, another browser, or cleared browser data can count again. A shared account or browser can represent more than one person. No names or listener identifiers appear in this report. Blocked reporting or closing a phone abruptly can leave some listening unrecorded. Earlier listening cannot be recovered.</p></details>`;
    host.querySelectorAll('[data-ls-track]').forEach(details => details.addEventListener('toggle',() => { if (details.open && !details.dataset.historyLoaded) { details.dataset.historyLoaded = '1'; void history(details); } }));
  }
  async function load() {
    const requested = ++revision;
    root.querySelector('[data-ls-error]').textContent = '';
    const key = start+'/'+end+'/'+snapshot;
    try {
      const value = cache.get(key) || validate(await calendarRequest('/api/lectures/statistics?'+new URLSearchParams({start,end,asOf:snapshot})));
      if (!current() || requested !== revision) return;
      if (value.coverage === 'not-tracked' ? value.totals !== null : !value.totals || !['plays','lectures','halfway','almostAll'].every(key => validLectureCount(value.totals[key])) || value.totals.averagePercent !== null && !validLecturePercent(value.totals.averagePercent)) throw Error('The lecture counts could not be read.');
      if (!validLectureListeners(value.listeners,value.totals?.plays ?? 0)) throw Error('The listener counts could not be read.');
      if (!Array.isArray(value.lectures) || value.lectures.some(row => !validLectureListeners(row.listeners,row.plays) || typeof row.title !== 'string' || typeof row.album !== 'string' || !/^[A-Za-z0-9_-]{10,120}$/.test(row.track) || !['plays','halfway','almostAll','below25','from25','from50','from75'].every(key => validLectureCount(row[key])) || !row.plays || !validLecturePercent(row.averagePercent) || !validLecturePercent(row.mostPercent) || row.below25+row.from25+row.from50+row.from75+row.almostAll !== row.plays)
        || value.totals && (value.lectures.reduce((sum,row) => sum+row.plays,0) !== value.totals.plays || value.lectures.length !== value.totals.lectures)) throw Error('The lecture breakdown could not be read.');
      snapshot = value.snapshotAt; cache.set(start+'/'+end+'/'+snapshot,value); show(value);
    } catch (error) { if (current() && requested === revision) { if ([401,403].includes(error.status)) { close(); return; } root.querySelector('[data-ls-report]').replaceChildren(); root.querySelector('[data-ls-error]').textContent = 'Lecture statistics are unavailable. '+error.message+' Use Refresh to try again.'; } }
  }
  const newDay = () => {
    if (!current() || document.hidden || lectureDay(new Date()) === lectureDay(snapshot)) return;
    snapshot = new Date().toISOString(); cache.clear();
    if (preset) { end = lectureDay(snapshot); start = lectureShiftDay(end,1-preset); }
    shell(); void load();
  };
  window.addEventListener('focus',newDay);
  document.addEventListener('visibilitychange',newDay);
  shell(); void load();
}
void lectureStatisticsEntry();
