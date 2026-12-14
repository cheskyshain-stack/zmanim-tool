import {hebrewDatePicker} from './hebrew-date-picker.js';
import {keepPosition} from './admin.position.js';
import {dedicationEditorText} from './dedication-content.js';
import {YOM_TOV_CHOICES} from './notice-recurrence.js';
import {previewCalendar} from './preview-calendar.js';
import {mountScreenEditor} from './admin.screen.js';
import { validateAppearance, appearanceSummary } from './appearance.js';
import { DisplayView, cardHTML, escapeHTML as esc, announcementPages } from "./renderer.js";
import { localStamp, localToISO, formatInstant, addDays, phase } from "./time.js";
const app = document.querySelector("#admin"), dialog = document.querySelector("#confirm");
const shulAccount = document.body.hasAttribute('data-shul-account');
const shulSessionKey = 'lakewood-commons-calendar-session-v1';
function shulToken() {
  const read = storage => { try { return JSON.parse(storage.getItem(shulSessionKey) || 'null'); } catch { return null; } };
  const current = read(sessionStorage), remembered = current || read(localStorage);
  if (!remembered || !(remembered.expires > Date.now()) || !/^[a-f0-9]{64}$/.test(remembered.token || '')) return '';
  if (!current) try { sessionStorage.setItem(shulSessionKey, JSON.stringify(remembered)); } catch { return ''; }
  return remembered.token;
}
let me, currentHebrewYear, items = [], filter = "showing", search = "", dirty = false, previewView = null, previewTimer = null;
let screenEditor = null, selectedScreenArea = null, dashboardMode = 'screen', navigation = 0, dashboardLoad = 0;
const categories = ["Rav’s hours", "Simcha hall information", "Donation appeals", "Shiurim and events", "Simcha announcements", "Community services", "General reminders"];
const kindCap = { announcement: "announcements", dedication: "dedications", schedule: "schedules" };
const can = (kind) => me.capabilities.includes("full") || me.capabilities.includes(kindCap[kind] || kind);
async function api(path, method = "GET", data) {
  const token = shulAccount ? shulToken() : '';
  if (shulAccount && !token) throw Object.assign(Error('Sign in with your shul account.'), { status: 401 });
  const r = await fetch((shulAccount ? '/tv/controls/api/admin/' : '/api/display/admin/') + path, { method, cache: 'no-store', headers: { "Content-Type": "application/json", "X-Display-Request": "1", ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: data === void 0 ? void 0 : JSON.stringify(data) });
  if (!r.headers.get("Content-Type")?.includes("application/json")) throw Error("Please reload this admin page to sign in again. Your unsaved form is still here.");
  const value = await r.json();
  if (!r.ok) throw Object.assign(Error(value.error || "Could not save."), { status: r.status });
  return value;
}
function toast(message) {
  document.querySelector("#toast").textContent = message;
  setTimeout(() => document.querySelector("#toast").textContent = "", 4e3);
}
function showError(e) {
  const el = document.querySelector("#error");
  if (el) {
    el.textContent = e.message;
    el.scrollIntoView({ block: "nearest" });
  } else toast(e.message);
}
function page(html) {
  navigation++;
  screenEditor?.destroy();
  screenEditor = null;
  previewView?.destroy();
  previewView = null;
  clearInterval(previewTimer);
  app.innerHTML = html;
  scrollTo(0, 0);
}
function confirm(title, text, yes = "Continue") {
  return new Promise((resolve) => {
    dialog.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="actions"><button id="no">Cancel</button><button class="primary" id="yes">${esc(yes)}</button></div>`;
    dialog.oncancel = () => resolve(false);
    dialog.querySelector("#no").onclick = () => {
      dialog.close();
      resolve(false);
    };
    dialog.querySelector("#yes").onclick = () => {
      dialog.close();
      resolve(true);
    };
    dialog.showModal();
  });
}
async function leave(fn) {
  if (dirty && !await confirm("Discard unsaved changes?", "This draft has not been saved.", "Discard")) return;
  dirty = false;
  fn();
}
addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
async function dashboard() {
  dirty = false;
  const request = ++dashboardLoad, startedOn = navigation;
  try {
    const loaded = await api("items");
    if (request !== dashboardLoad || startedOn !== navigation) return;
    items = loaded;
    const saved = dashboardMode === 'saved';
    page(`<h1>Manage Shul View</h1><p class="subtitle">Choose an area on the screen to edit its announcements or add something there.</p>${me.local ? '<div class="notice">LOCAL DEVELOPMENT · Nothing here has been deployed to the public website.</div>' : ""}<div class="toolbar">${can("announcement") ? '<button data-new="announcement">+ Add announcement</button>' : ""}${can("dedication") ? '<button data-new="dedication">+ Add פרנס היום</button>' : ""}${can("schedule") ? '<button data-new="schedule">Manage display schedules</button>' : ""}<button id="preview-screen">Preview calendar</button>${can("full") ? '<button id="appearance">Appearance</button>' + (!shulAccount ? '<button id="permissions">Permissions</button>' : '') : ""}</div>
      <div class="screen-mode-switch" role="group" aria-label="Display management view"><button id="screen-layout" aria-pressed="${!saved}">Screen layout</button><button id="saved-items" aria-pressed="${saved}">Saved items</button>${!saved ? '<button id="refresh-screen">Refresh screen</button>' : ''}</div>
      <div id="error" class="error" role="alert"></div>
      ${saved ? `<div class="toolbar">${[["showing", "Showing now"], ["scheduled", "Scheduled"], ["draft", "Drafts"], ["expired", "Expired"], ["hidden", "Hidden"], ["archived", "Archive"]].map(([k, v]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${v} <span>${items.filter((i) => (i.phase || phase(i, new Date().toISOString())) === k).length}</span></button>`).join("")}</div><label>Find an item<input id="search" type="search" placeholder="Search title, internal name or sponsor" value="${esc(search)}"></label><div id="list"></div>` : '<section id="screen-editor" aria-label="Edit announcements on the screen"><p class="notice" role="status">Loading your screen…</p></section>'}
      <p class="identity">${esc(me.email)} · All scheduling uses America/New_York · <a href="${shulAccount ? '/messages/' : '/cdn-cgi/access/logout'}">${shulAccount ? 'Account & tools' : 'Sign out'}</a></p>`);
    document.querySelectorAll("[data-new]").forEach((b) => b.onclick = () => edit({ kind: b.dataset.new, status: "draft", data: {} }));
    document.querySelectorAll("[data-filter]").forEach((b) => b.onclick = () => {
      filter = b.dataset.filter;
      dashboard();
    });
    document.querySelector("#preview-screen").onclick = () => preview();
    document.querySelector("#appearance")?.addEventListener("click", appearance);
    document.querySelector("#permissions")?.addEventListener("click", permissions);
    document.querySelector('#screen-layout').onclick = () => {dashboardMode = 'screen';dashboard();};
    document.querySelector('#saved-items').onclick = () => {dashboardMode = 'saved';dashboard();};
    document.querySelector('#refresh-screen')?.addEventListener('click',dashboard);
    if (saved) {
      document.querySelector("#search").oninput = (e) => {search = e.target.value;renderList();};
      renderList();
    } else {
      const host = document.querySelector('#screen-editor');
      try {
        const snapshot = await api('preview','POST',{at:new Date().toISOString()});
        if (!host.isConnected || request !== dashboardLoad) return;
        mountCurrentScreen(host,snapshot);
      } catch (error) {
        if (!host.isConnected || request !== dashboardLoad) return;
        host.innerHTML = '<p class="notice">The screen could not load. Try Refresh screen, or open Saved items to manage your content.</p>';
        showError(error);
      }
    }
  } catch (e) {
    showError(e);
  }
}
function mountCurrentScreen(host,snapshot) {
  screenEditor = mountScreenEditor(host,{snapshot,items,can,onEdit:edit,onAdd:edit,onRemoveDedication:removeDedication,onAnnouncementAction:manageScreenAnnouncement,selectedArea:selectedScreenArea,onSelect:id=>{selectedScreenArea=id;}});
}
async function manageScreenAnnouncement(item,action,button) {
  if (!can('announcement') || item.kind !== 'announcement' || !['duplicate','hide','archive'].includes(action)) return;
  if (action === 'archive' && !await confirm('Archive this announcement?', '“'+item.title+'” will stop appearing and remain saved in Archive.', 'Archive')) return;
  const startedOn = navigation;
  let result;
  try { result = await api(`items/${item.id}/${action}`,'POST',{version:item.version}); }
  catch(error) { if(!button.isConnected) { toast(error.message); return; } throw error; }
  if (startedOn !== navigation) return;
  if (action === 'duplicate') {
    toast('Unpublished draft created. Review its dates.');
    edit(result);
    return;
  }
  const host = document.querySelector('#screen-editor');
  let loaded,snapshot;
  try { [loaded,snapshot] = await Promise.all([api('items'),api('preview','POST',{at:new Date().toISOString()})]); }
  catch {
    const error = Error(`The announcement was ${action === 'hide' ? 'hidden' : 'archived'}, but the list could not refresh. Tap Refresh screen.`);
    if(!button.isConnected) { toast(error.message); return; }
    throw error;
  }
  if (startedOn !== navigation || !host?.isConnected) return;
  const focused = document.activeElement;
  const rect = button.getBoundingClientRect();
  const focusRemoved = focused === button && rect.top>=0 && rect.bottom<=innerHeight;
  const oldRow = button.closest('.screen-item');
  const rowIndex = [...(oldRow?.parentElement?.children || [])].indexOf(oldRow);
  keepPosition(app,()=>{
    items = loaded;
    screenEditor?.destroy();
    mountCurrentScreen(host,snapshot);
    if (focusRemoved) {
      const remaining = [...host.querySelectorAll('.screen-area-items [data-screen-edit]')];
      const fallback = remaining[Math.min(Math.max(0,rowIndex),remaining.length-1)] || host.querySelector('#screen-add-announcement');
      fallback?.focus({preventScroll:true});
    }
  });
  if (focusRemoved) {
    const target = document.activeElement,rect = target.getBoundingClientRect();
    if (rect.top<0 || rect.bottom>innerHeight) target.scrollIntoView({block:'nearest',behavior:'instant'});
  }
  toast(action === 'hide' ? 'Announcement hidden. It remains saved under Hidden.' : 'Announcement archived.');
}
async function removeDedication(item, button) {
  if (!can('dedication') || item.kind !== 'dedication' || item.status !== 'published' || button?.disabled) return;
  const startedOn = navigation;
  const buttons = [...app.querySelectorAll('[data-screen-remove],#remove-dedication,#editor button')];
  buttons.forEach(control => control.disabled = true);
  try {
    await api(`items/${item.id}/hide`, 'POST', {version:item.version});
    toast('Removed from the screen. It remains saved under Hidden.');
    if (startedOn === navigation) { dirty = false; await dashboard(); }
  } catch (error) {
    if (startedOn === navigation) showError(error); else toast(error.message);
  } finally {
    buttons.forEach(control => {if (control.isConnected) control.disabled = false;});
  }
}
function renderList() {
  const selected = items.filter((i) => (i.phase || phase(i, (/* @__PURE__ */ new Date()).toISOString())) === filter && [i.title, i.internalName, i.data.sponsor].join(" ").toLowerCase().includes(search.toLowerCase()));
  document.querySelector("#list").innerHTML = selected.length ? selected.map((i) => `<article class="item"><div><span class="tag">${esc(i.kind)}</span><h3 dir="auto">${esc(i.internalName || (i.kind === "dedication" ? i.data.dedicationName || i.title : i.title) || "Untitled draft")}</h3>${i.kind === "dedication" ? '<p dir="auto">' + esc(i.data.anonymous ? "Anonymous sponsor (private: " + i.data.sponsor + ")" : i.data.sponsor) + "</p>" : ""}<p>${i.data.recurrence ? 'Every year: two weeks before ' + esc(YOM_TOV_CHOICES.filter(([id])=>i.data.recurrence.holidays.includes(id)).map(([,label])=>label).join(', ')) : formatInstant(i.startsAt) + ' → ' + formatInstant(i.endsAt)}</p><p>Updated by ${esc(i.updatedBy)} · ${formatInstant(i.updatedAt)}</p></div><div class="actions"><button data-edit="${i.id}">Edit</button><button data-action="duplicate" data-id="${i.id}">Duplicate</button>${i.status === "published" ? `<button data-action="hide" data-id="${i.id}">Hide now</button>` : ""}${i.status !== "archived" ? `<button data-action="archive" data-id="${i.id}">Archive</button>` : ""}</div></article>`).join("") : '<div class="empty">No items in this section.</div>';
  document.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => edit(items.find((i) => i.id === b.dataset.edit)));
  document.querySelectorAll("[data-action]").forEach((b) => b.onclick = async () => {
    const i = items.find((i2) => i2.id === b.dataset.id);
    if (b.dataset.action === "archive" && !await confirm("Archive this item?", "It will stop appearing and remain saved in Archive.", "Archive")) return;
    try {
      const result = await api(`items/${i.id}/${b.dataset.action}`, "POST", { version: i.version });
      if (b.dataset.action === "duplicate") {
        toast("Unpublished draft created. Review its dates.");
        edit(result);
      } else dashboard();
    } catch (e) {
      showError(e);
    }
  });
}
function input(label, name, value = "", type = "text", extra = "") {
  return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
function select(label, name, options, value) {
  return `<label>${label}<select name="${name}">${options.map((o) => {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(t)}</option>`;
  }).join("")}</select></label>`;
}
function area(label, name, value = "", max = 1200) {
  return `<label class="wide">${label}<textarea name="${name}" maxlength="${max}" dir="auto">${esc(value)}</textarea></label>`;
}
function check(label, name, value) {
  return `<label class="check"><input type="checkbox" name="${name}" ${value ? "checked" : ""}>${label}</label>`;
}
const fold = (name, value = "") => select("If this time occurs twice (November DST change)", name, [["", "Choose only if needed"], ["earlier", "First occurrence (EDT)"], ["later", "Second occurrence (EST)"]], value);
const savedFold = (iso) => {
  if (!iso) return "";
  const local = localStamp(iso);
  try {
    localToISO(local);
    return "";
  } catch {
    return localToISO(local, "later") === iso ? "later" : "earlier";
  }
};
function timing(s) {
  if (s.kind === 'dedication') return `<section class="panel"><h2>Shkia to shkia</h2><input type="hidden" name="startLocal"><input type="hidden" name="endLocal"><p class="exact" id="exact-times">Choose a Hebrew date to see its shkia times.</p></section>`;
  const yearly = s.kind === 'announcement' ? `${select('Schedule', 'repeat', [['once','Choose dates'],['before-yom-tov','Every year before Yom Tov']], s.data.recurrence ? 'before-yom-tov' : 'once')}<div id="yearly-timing" ${s.data.recurrence ? '' : 'hidden'}><fieldset class="yom-tov-choices"><legend>Show before</legend>${YOM_TOV_CHOICES.map(([id,label])=>check(label,'before-'+id,!s.data.recurrence || s.data.recurrence.holidays.includes(id))).join('')}</fieldset><p class="muted">Starts two weeks before each selected Yom Tov and stops at sunset when it begins. Repeats every year using the Hebrew calendar.</p></div>` : '';
  return `<section class="panel"><h2>When it appears</h2>${yearly}<div id="one-time-timing" ${s.data.recurrence ? 'hidden' : ''}><div class="timing-shortcuts"><button type="button" data-shortcut="now">Start now</button><button type="button" data-shortcut="today">Today only</button><button type="button" data-shortcut="friday">Through Friday</button><button type="button" data-shortcut="custom">Choose dates</button></div><div class="grid">${input(s.kind === "schedule" ? "Becomes main schedule" : "Start date and time", "startLocal", s.startsAt ? localStamp(s.startsAt) : "", "datetime-local")}${input(s.kind === "schedule" ? "Regular schedule resumes" : "End date and time", "endLocal", s.endsAt ? localStamp(s.endsAt) : "", "datetime-local")}${fold("startFold", savedFold(s.startsAt))}${fold("endFold", savedFold(s.endsAt))}${s.kind !== "schedule" ? check("Until I turn it off", "untilOff", !!s.startsAt && !s.endsAt) : ""}</div></div><p class="exact" id="exact-times">Choose dates to see the exact New York timestamps.</p></section>`;
}
async function edit(s, unsaved = false) {
  dirty = unsaved;
  const d = s.data, kind = s.kind;
  let fields = "";
  if (kind === "announcement") fields = `${select("Start with a template", "template", [["", "Choose a template"], ...categories], d.category || "")}${input("Internal name (private)", "internalName", s.internalName)}${input("Visible title", "title", s.title, "text", 'maxlength="200" dir="auto"')}${select("Category", "category", categories, d.category || categories[6])}${area("Message", "message", d.message)}${input("Contact name (optional)", "contact", d.contact, "text", 'dir="auto"')}${input("Phone number (optional)", "phone", d.phone, "tel", 'dir="ltr"')}${select("Placement", "placement", [["automatic", "Automatic"], ["left", "Left"], ["right", "Right"], ["chol-hamoed", "Chol Hamoed announcements"]], d.placement || "automatic")}<p class="muted wide">Chol Hamoed announcements appear in the reserved weekday area only while the Chol Hamoed chart is displayed. They still follow the publication dates below.</p>${select("Priority", "priority", [["normal", "Normal"], ["important", "Important"], ["urgent", "Urgent"]], d.priority || "normal")}${select("Announcement area", "displayGroup", [["automatic", "Automatic"], ["hall", "Simcha Hall"], ["rav", "The Rav"], ["community", "Community"], ["support", "Support & services"], ["separate", "Separate area"]], d.displayGroup || "automatic")}${select("Position within area", "sectionPosition", [["automatic", "Automatic"], ["first", "First"]], d.sectionPosition || "automatic")}<p class="muted wide">Related notices share one larger area. Each notice stays complete and remains editable separately.</p>`;
  if (kind === "dedication") fields = `${area('Dedication', 'dedicationText', dedicationEditorText(d), 2000)}<p class="muted wide">Write the full dedication exactly as you want it to appear, including names and the purpose. Line breaks are kept.</p>`;
  if (kind === "schedule") fields = `${input("Schedule name", "title", s.title)}${input("Internal name (private)", "internalName", s.internalName)}${input("Source Hebrew year", "sourceYear", d.source?.split(":")[1] || currentHebrewYear, "number", 'min="5700" max="5900"')}<label>Existing source schedule<select name="source" id="source"><option value="">Loading sources…</option></select></label>${input("Applies from (date)", "appliesFrom", d.appliesFrom, "date")}${input("Applies through (date)", "appliesTo", d.appliesTo, "date")}${input("Upcoming preview begins", "previewLocal", d.previewAt ? localStamp(d.previewAt) : "", "datetime-local")}${fold("previewFold", savedFold(d.previewAt))}${select("Portion replaced", "portion", [["all", "All portions provided by this source"], ["morning", "Shacharis / morning"], ["mincha", "Mincha"], ["maariv", "Maariv"]], d.portion || "all")}${input("Precedence (higher number wins)", "precedence", d.precedence || "", "number", 'min="1" max="999"')}${check("I reviewed overlaps and chose which schedule takes precedence", "overlapAcknowledged", false)}<div class="notice wide">Times come from the existing special schedule, not from this form. Applicable dates are separate from preview and activation dates. Built-in holiday rules still apply when this display rule ends.</div><p id="conflicts" class="warn wide"></p>`;
  const datePicker = kind === 'dedication' ? `<section class="panel dedication-date-picker"><h2>Choose the Hebrew sponsorship date</h2><div id="dedication-calendar" class="dedication-date-calendar wide"></div><input type="hidden" name="sponsorshipDate" value="${esc(d.sponsorshipDate || '')}"><p id="dedication-selection" class="exact" aria-live="polite">Choose a Hebrew date.</p></section>` : '';
  page(`<button id="back">← Display dashboard</button><h1>${s.id ? "Edit" : "Add"} ${kind === "dedication" ? "פרנס היום" : kind === "schedule" ? "display schedule" : "announcement"}</h1><p class="subtitle">Only Publish makes an item eligible to appear. All times are America/New_York.</p>${kind === 'dedication' && s.id && s.status === 'published' && can('dedication') ? '<div class="dedication-remove-bar"><button type="button" id="remove-dedication" class="remove-from-screen">Remove from screen</button><span>Stops this dedication from appearing. Keeps it saved under Hidden.</span></div>' : ''}<div id="error" class="error" role="alert"></div><div class="form-layout"><form id="editor" class="${kind === 'dedication' ? 'dedication-editor' : ''}">${datePicker}<section class="panel"><h2>${kind === "schedule" ? "Schedule source" : "Content"}</h2><div class="grid">${fields}</div></section>${timing(s)}<div class="form-footer"><button type="button" id="cancel">Cancel</button><button type="button" id="draft">Save draft</button><button type="button" id="preview">Preview</button><button type="submit" class="primary">Publish</button></div></form><aside class="card-preview"><h2>Card preview</h2><div id="card-preview"></div><p id="length-warning" class="warn"></p><p class="muted">Parnas Hayom stays in the middle, and announcements rotate in the bottom section. Use the screen preview to check each card.</p></aside></div>`);
  const form = document.querySelector("#editor"), el = (n) => form.elements[n];
  let dateRequest = 0, dateKey = '', dateDetails, dedicationCalendar = null, recurrenceKey = '', recurrenceDates;
  const value = () => {
    const fd = new FormData(form), data = {};
    for (const [key, val] of fd) data[key] = val;
    for (const c of form.querySelectorAll("[type=checkbox]")) data[c.name] = c.checked;
    if (kind === 'dedication') Object.assign(data,{contentMode:'plain',timing:'evening',anonymous:d.anonymous===true,sponsor:d.anonymous?d.sponsor||'':''});
    const yearly = kind === 'announcement' && el('repeat').value === 'before-yom-tov';
    if (yearly) data.recurrence = {type:'before-yom-tov',holidays:YOM_TOV_CHOICES.filter(([id])=>el('before-'+id).checked).map(([id])=>id)};
    return { id: s.id, version: s.version, kind, title: fd.get("title") || s.title || "", internalName: fd.get("internalName") || (kind === 'dedication' ? s.internalName || "" : ""), startLocal: yearly ? "" : el('startLocal')?.value || "", endLocal: yearly || fd.get("untilOff") ? "" : el('endLocal')?.value || "", startFold: fd.get("startFold"), endFold: fd.get("endFold"), data };
  };
  const updateCard = v => {
    document.querySelector('#card-preview').innerHTML = cardHTML({...v,title:v.title||'Your title',data:v.data});
    document.querySelector('#length-warning').textContent = (v.data.message||'').length>220 || (v.data.dedicationText||'').length>180 || (v.title||'').length>70 ? 'This is a longer notice. Preview the full screen to check that its area has enough room before publishing.' : '';
  };
  const update = async () => {
    const request = ++dateRequest;
    const v = value();
    if (kind === 'dedication') {
      try {
        const date = v.data.sponsorshipDate;
        if (date) {
          if (date !== dateKey) { dateKey = date; dateDetails = api('date','POST',{date}); }
          const info = await dateDetails;
          if (request !== dateRequest || !form.isConnected) return;
          el('startLocal').value = localStamp(info.previousSunset);
          el('endLocal').value = localStamp(info.sunset);
          v.data.hebrewLabel = info.label;
          document.querySelector('#dedication-selection').textContent = 'Selected: '+info.label;
          const clock = iso => new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(iso));
          document.querySelector('#exact-times').innerHTML = `Begins at shkia the evening before: <strong>${esc(clock(info.previousSunset))}</strong><br>Ends at shkia on ${esc(info.label)}: <strong>${esc(clock(info.sunset))}</strong>`;
        } else {
          dateKey = '';dateDetails = null;
          el('startLocal').value = el('endLocal').value = '';
          document.querySelector('#dedication-selection').textContent = 'Choose a Hebrew date.';
          document.querySelector('#exact-times').textContent = 'Choose a Hebrew date to see its shkia times.';
        }
      } catch (error) {
        if (request !== dateRequest || !form.isConnected) return;
        dateKey = '';
        document.querySelector('#exact-times').textContent = error.message;
      }
      updateCard(v);
      return;
    }
    const yearly = !!v.data.recurrence;
    if (kind === 'announcement') {
      document.querySelector('#yearly-timing').hidden = !yearly;
      document.querySelector('#one-time-timing').hidden = yearly;
    }
    for (const [field, choice] of [["startLocal", "startFold"], ["endLocal", "endFold"], ["previewLocal", "previewFold"]]) {
      if (!el(choice)) continue;
      let ambiguous = false;
      try {
        if (el(field)?.value) localToISO(el(field).value);
      } catch (error) {
        ambiguous = error.message.includes("twice");
      }
      el(choice).closest("label").hidden = !ambiguous;
    }
    el('endLocal').disabled = !!el('untilOff')?.checked;
    try {
      const start = v.startLocal ? localToISO(v.startLocal,v.startFold) : null, end = v.endLocal ? localToISO(v.endLocal,v.endFold) : null;
      document.querySelector('#exact-times').textContent = `Starts: ${start ? formatInstant(start) : 'Not set'} (New York) · Ends: ${end ? formatInstant(end) : 'Until turned off'}`;
    } catch (error) { document.querySelector('#exact-times').textContent = error.message; }
    if (yearly) {
      const key = JSON.stringify(v.data.recurrence);
      if (key !== recurrenceKey) {
        recurrenceKey = key;
        recurrenceDates = api('recurrence','POST',{recurrence:v.data.recurrence});
      }
      try {
        const windows = await recurrenceDates;
        if (request !== dateRequest || !form.isConnected) return;
        document.querySelector('#exact-times').innerHTML = windows.length ? '<strong>Upcoming dates (New York)</strong>' + windows.map(w=>`<span class="recurrence-date"><b>${esc(w.label)} ${esc(w.year)}</b><br>${esc(formatInstant(w.startsAt))}<br>through ${esc(formatInstant(w.endsAt))}</span>`).join('') : 'Select at least one Yom Tov.';
      } catch (error) {
        if (request !== dateRequest || !form.isConnected) return;
        recurrenceKey = '';
        document.querySelector('#exact-times').textContent = error.message;
      }
    }
    if (kind !== "schedule") {
      updateCard(v);
    } else {
      document.querySelector("#card-preview").innerHTML = '<div class="notice">Use Preview to see this schedule with the actual Shul View layout and next minyan.</div>';
      document.querySelector("#conflicts").textContent = items.some((i) => i.id !== s.id && i.kind === "schedule" && i.status === "published" && i.data.appliesFrom <= v.data.appliesTo && v.data.appliesFrom <= i.data.appliesTo) ? "Another published display schedule covers these dates. Review the overlap and assign a distinct precedence." : "";
    }
  };
  form.oninput = event => {
    if (event.target.closest('#dedication-calendar')) return;
    if (event.target.name === 'sponsorshipDate') dedicationCalendar?.select(event.target.value);
    dirty = true;
    update();
  };
  form.onchange = event => {
    if (event.target.closest('#dedication-calendar')) return;
    if (event.target.name === 'sponsorshipDate') dedicationCalendar?.select(event.target.value);
    dirty = true;
    update();
  };
  if (kind === 'dedication') {
    dedicationCalendar = hebrewDatePicker(document.querySelector('#dedication-calendar'),api,date => {
      el('sponsorshipDate').value = date;
      dirty = true;
      update();
    },{initialDate:d.sponsorshipDate || ''});
    document.querySelector('#remove-dedication')?.addEventListener('click',async event => {
      const button = event.currentTarget;
      if (dirty && !await confirm('Remove this dedication without saving edits?', 'It will stop appearing and remain saved under Hidden. The unsaved edits will be discarded.', 'Remove from screen')) return;
      removeDedication(s,button);
    });
  }
  document.querySelector("#back").onclick = () => leave(dashboard);
  document.querySelector("#cancel").onclick = () => leave(dashboard);
  form.querySelectorAll("[data-shortcut]").forEach((b) => b.onclick = () => {
    const now = localStamp(), date = now.slice(0, 10);
    if (b.dataset.shortcut === "custom") {
      el("startLocal").focus();
      return;
    }
    el("startLocal").value = now;
    let endDate = addDays(date, 1);
    if (b.dataset.shortcut === "friday") {
      const dow = (/* @__PURE__ */ new Date(date + "T12:00Z")).getUTCDay();
      endDate = addDays(date, (5 - dow + 7) % 7 + 1);
    }
    if (b.dataset.shortcut !== "now") {
      el("endLocal").value = endDate + "T00:00";
      if (el("untilOff")) el("untilOff").checked = false;
    }
    dirty = true;
    update();
  });
  if (kind === "announcement") el("template").onchange = () => {
    if (el("template").value) {
      el("title").value = el("template").value;
      el("category").value = el("template").value;
      el("message").placeholder = { "Rav’s hours": "Enter availability, place and how to arrange a time.", "Simcha hall information": "Enter hall details and who to contact.", "Donation appeals": "Enter the purpose and how to contribute.", "Shiurim and events": "Enter topic, speaker, time and location.", "Simcha announcements": "Enter the celebration details approved for public display.", "Community services": "Enter the service, availability and contact.", "General reminders": "Enter a short, clear reminder." }[el("template").value];
      dirty = true;
      update();
    }
  };
  if (kind === "schedule") {
    let sources = [];
    const loadSources = async () => {
      try {
        sources = await api("catalog?year=" + el("sourceYear").value);
        el("source").innerHTML = '<option value="">Choose source</option>' + sources.map((x) => `<option value="${x.id}" ${d.source === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("");
      } catch (e) {
        showError(e);
      }
    };
    el("sourceYear").onchange = loadSources;
    el("source").onchange = () => {
      const x = sources.find((x2) => x2.id === el("source").value);
      if (x) {
        el("appliesFrom").value = x.from;
        el("appliesTo").value = x.to;
        if (!el("title").value) el("title").value = x.name;
        dirty = true;
        update();
      }
    };
    await loadSources();
  }
  async function save(status) {
    const buttons = [...form.querySelectorAll("button"),...app.querySelectorAll('#remove-dedication')];
    buttons.forEach((b) => b.disabled = true);
    try {
      await update();
      const v = value();
      v.status = status;
      if (status === "published") {
        const check2 = await api("preview", "POST", { at: v.startLocal ? localToISO(v.startLocal, v.startFold) : (/* @__PURE__ */ new Date()).toISOString(), item: v });
        if (!await confirm("Publish to Shul View?", document.querySelector("#exact-times").textContent + (check2.warnings.length ? " Review: " + check2.warnings.join(" ") : ""), "Publish")) return;
      }
      await api("items" + (s.id ? "/" + s.id : ""), s.id ? "PUT" : "POST", v);
      dirty = false;
      toast(status === "draft" ? "Draft saved" : "Published on its scheduled dates");
      await dashboard();
    } catch (e) {
      showError(e);
    } finally {
      buttons.forEach((b) => b.disabled = false);
    }
  }
  document.querySelector("#draft").onclick = () => save("draft");
  form.onsubmit = (e) => {
    e.preventDefault();
    save("published");
  };
  document.querySelector("#preview").onclick = () => preview(value(), () => edit({ ...s, ...value(), data: value().data, startsAt: value().startLocal ? localToISO(value().startLocal, value().startFold) : null, endsAt: value().endLocal ? localToISO(value().endLocal, value().endFold) : null }, true));
  update();
}
async function preview(item = null, back = dashboard) {
  let initialAt = localStamp();
  if (item?.kind === 'dedication' && item.data.sponsorshipDate) {
    try { initialAt = localStamp((await api('date','POST',{date:item.data.sponsorshipDate})).previousSunset); }
    catch(error) { showError(error); return; }
  }
  if (item?.data.recurrence) {
    try {
      const windows = await api('recurrence','POST',{recurrence:item.data.recurrence});
      if (!windows.length) throw Error('Select at least one Yom Tov.');
      if (windows[0].startsAt > new Date().toISOString()) initialAt = localStamp(windows[0].startsAt);
    } catch (error) { showError(error); return; }
  }
  dirty = !!item;
  page(`<button id="back">← ${item ? "Editor" : "Dashboard"}</button><h1>Preview calendar</h1><p class="subtitle">Private preview using the same components as Shul View. Nothing here is published.</p><section class="panel" id="preview-calendar"></section><div class="toolbar"><label>Preview date and time (New York)<input id="at" type="datetime-local" value="${initialAt}"></label><label>DST occurrence<select id="fold"><option value="">Automatic</option><option value="earlier">First (EDT)</option><option value="later">Second (EST)</option></select></label><button class="primary" id="apply">Show this time</button></div><div id="error" class="error" role="alert"></div><div id="warnings" class="notice" hidden></div><div class="toolbar"><button id="preview-prev" type="button">← Previous day</button><span>Swipe the preview to change dates</span><button id="preview-next" type="button">Next day →</button></div><div class="preview-host" id="preview-host" tabindex="0" aria-label="Schedule preview. Swipe left for next day or right for previous day."></div><section class="panel"><h2>Content at this time</h2><div id="timeline"></div></section>`);
  document.querySelector("#back").onclick = back;
  previewView = new DisplayView(document.querySelector("#preview-host"));
  let result, previewRequest=0;
  const host=document.querySelector("#preview-host");
  const run = async () => {
    const token=++previewRequest;
    try {
      const loaded = await api("preview", "POST", { at: localToISO(document.querySelector("#at").value, document.querySelector("#fold").value), item });
      if(token!==previewRequest||!host.isConnected)return;
      result=loaded;
      if (item && ['dedication','announcement'].includes(item.kind)) {
        const id = item.id || 'unsaved-preview';
        if (result.items.some(row=>row.id===id)) previewView.slots.set(item.kind,{id,at:Date.now()});
      }
      previewView.update(result, { preview: true });
      const warnings = [...result.warnings, ...previewView.warning];
      document.querySelector("#warnings").hidden = !warnings.length;
      document.querySelector("#warnings").textContent = warnings.join(" ");
      document.querySelector("#timeline").innerHTML = result.timeline.map((i) => `<p><span class="tag">${esc(i.phase)}</span> ${esc(i.title)}</p>`).join("") || "<p>No saved content.</p>";
    } catch (e) {
      showError(e);
    }
  };
  const calendar=previewCalendar(document.querySelector('#preview-calendar'),api,date=>{
    const at=document.querySelector('#at');at.value=date+'T'+(at.value.split('T')[1]||'12:00');
    run();
  },{initialDate:initialAt.slice(0,10)});
  document.querySelector('#at').onchange=()=>{calendar.select(document.querySelector('#at').value.slice(0,10));run();};
  const moveDay=delta=>{
    const at=document.querySelector('#at'),[date,time]=at.value.split('T');
    if(!date)return;
    const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);
    const next=d.toISOString().slice(0,10);if(next<'2000-01-01'||next>'2099-12-31')return;
    at.value=next+'T'+(time||'12:00');document.querySelector('#fold').value='';calendar.select(next);run();
  };
  document.querySelector('#preview-prev').onclick=()=>moveDay(-1);
  document.querySelector('#preview-next').onclick=()=>moveDay(1);
  host.style.touchAction='pan-y pinch-zoom';
  let gesture=null;
  host.addEventListener('pointerdown',e=>{if(!e.isPrimary){gesture=null;return;}gesture={id:e.pointerId,x:e.clientX,y:e.clientY};});
  host.addEventListener('pointercancel',()=>{gesture=null;});
  host.addEventListener('pointerup',e=>{const g=gesture;gesture=null;if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;if(Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy)*1.5){host.dataset.swiped='true';setTimeout(()=>delete host.dataset.swiped,350);moveDay(dx<0?1:-1);}});
  host.addEventListener('click',e=>{if(host.dataset.swiped){e.preventDefault();e.stopPropagation();}},true);
  host.addEventListener('keydown',e=>{if(e.target!==host)return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();moveDay(e.key==='ArrowRight'?1:-1);}});
  document.querySelector('#fold').onchange=run;
  document.querySelector("#apply").onclick = run;
  previewTimer = setInterval(() => {
    if (result) {
      previewView.update(result, { preview: true });
      const notices = [...result.warnings, ...previewView.warning];
      document.querySelector("#warnings").hidden = !notices.length;
      document.querySelector("#warnings").textContent = notices.join(" ");
    }
  }, 1e3);
  run();
}
async function permissions() {
  try {
    const rows = await api("permissions");
    page(`<button id="back">← Dashboard</button><h1>Display permissions</h1><p class="subtitle">Existing Cloudflare sign-in identifies the person. These capabilities decide what they may manage.</p><div id="error" class="error" role="alert"></div><form class="panel" id="permission-form">${input("Admin email", "email", "", "email", "required")}<div class="toolbar">${[["full", "Full display management"], ["announcements", "Announcements"], ["dedications", "פרנס היום"], ["schedules", "Schedules"]].map(([v, t]) => check(t, v, false)).join("")}</div><button class="primary">Save permissions</button><p class="muted">Saving with no capabilities removes access. Bootstrap administrators remain controlled by server configuration.</p></form><section class="panel">${rows.map((r) => `<div class="permission-row"><strong>${esc(r.email)}</strong><p>${esc(JSON.parse(r.capabilities_json).join(", ")) || "No access"}</p></div>`).join("") || "<p>No additional administrators yet.</p>"}</section>`);
    document.querySelector("#back").onclick = dashboard;
    document.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        await api("permissions", "POST", { email: f.get("email"), capabilities: ["full", "announcements", "dedications", "schedules"].filter((c) => f.has(c)) });
        toast("Permissions saved");
        permissions();
      } catch (err) {
        showError(err);
      }
    };
  } catch (e) {
    showError(e);
  }
}
try {
  me = await api("me");
  currentHebrewYear = (await api("date", "POST", { date: localStamp().slice(0, 10) })).hebrew.year;
  dashboard();
} catch (e) {
  page(`<h1>Manage Shul View</h1><div class="error">${esc(e.message)}</div>${shulAccount ? '<p><a class="button primary" href="/messages/?return=%2Ftv%2Fcontrols%2F">Sign in</a> · <a href="/messages/">Shul Updates</a></p>' : '<p>Display management requires server-verified sign-in. The main admin PIN does not grant these permissions.</p>'}`);
}

async function appearance() {
 try {
  let saved=await api('appearance'), snapshot, override=null;
  page(`<h1>Appearance</h1><p>Choose how Shul View looks. Changes take effect after saving.</p><div id="error" class="error" role="alert"></div><form id="appearance-form"><label>Theme<select id="appearance-mode"><option value="light">Light</option><option value="dark">Dark</option><option value="scheduled">Scheduled</option></select></label><div id="appearance-times" class="toolbar"><label>Dark begins<input id="dark-start" type="time" required></label><label>Light begins<input id="light-start" type="time" required></label></div><p id="appearance-summary" aria-live="polite"></p><p>Scheduled times use America/New_York. During a spring clock change, a skipped time starts when the clock resumes. A repeated fall time uses its first occurrence.</p><div class="actions"><button class="primary" type="submit">Save appearance</button><button type="button" id="appearance-cancel">Back</button></div></form><h2>Private preview</h2><p>Preview colors immediately without changing the live screen.</p><div class="toolbar"><button id="preview-light">Preview Light</button><button id="preview-dark">Preview Dark</button><button id="preview-setting">Use selected setting</button><label>Preview at (New York)<input id="appearance-at" type="datetime-local" value="${localStamp()}"></label><button id="appearance-load">Update preview time</button></div><p id="appearance-preview-label" aria-live="polite"></p><div class="preview-host" id="appearance-preview"></div>`);
  const mode=document.querySelector('#appearance-mode'), dark=document.querySelector('#dark-start'), light=document.querySelector('#light-start');
  mode.value=saved.mode;dark.value=saved.darkStart;light.value=saved.lightStart;
  previewView=new DisplayView(document.querySelector('#appearance-preview'));
  const draft=()=>validateAppearance({mode:mode.value,darkStart:dark.value,lightStart:light.value});
  const draw=()=>{if(snapshot)previewView.update({...snapshot,appearance:draft()},{preview:true,theme:override});document.querySelector('#appearance-preview-label').textContent=override?`${override==='dark'?'Dark':'Light'} preview only`: 'Preview follows your selected setting';};
  const change=()=>{document.querySelector('#appearance-times').hidden=mode.value!=='scheduled';try{document.querySelector('#appearance-summary').textContent=appearanceSummary(draft());document.querySelector('#error').textContent='';draw();}catch(e){showError(e);}};
  async function load(){try{snapshot=await api('preview','POST',{at:localToISO(document.querySelector('#appearance-at').value,'earlier')});draw();}catch(e){showError(e);}}
  document.querySelector('#appearance-form').oninput=()=>{dirty=true;override=null;change();};
  document.querySelector('#appearance-form').onsubmit=async e=>{e.preventDefault();try{saved=await api('appearance','PUT',{...draft(),version:saved.version});dirty=false;toast('Appearance saved. Open screens update automatically.');}catch(e){showError(e);}};
  document.querySelector('#appearance-cancel').onclick=()=>leave(dashboard);
  for(const color of ['light','dark'])document.querySelector('#preview-'+color).onclick=()=>{override=color;try{draw();}catch(e){showError(e);}};
  document.querySelector('#preview-setting').onclick=()=>{override=null;change();};
  document.querySelector('#appearance-load').onclick=load;
  change();await load();previewTimer=setInterval(()=>{try{draw();}catch{}},1000);
 } catch(e){showError(e);}
}

if (shulAccount) {
  let checking = false;
  const check = async () => {
    if (!me || checking || document.hidden) return;
    checking = true;
    try { await api('me'); }
    catch (error) {
      if (error.status === 401 || error.status === 403) {
        me = null; dirty = false;
        page(`<h1>Manage Shul View</h1><div class="error">${esc(error.message)}</div><p><a href="/messages/">Open Shul Updates</a></p>`);
      }
    } finally { checking = false; }
  };
  addEventListener('focus', check);
  addEventListener('storage', check);
  document.addEventListener('visibilitychange', check);
  setInterval(check, 30000);
}
