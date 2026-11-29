import * as dailyZmanim from '../../js/zmanim/zmanim.js';
import { schedulePresentation, ordinaryShabbos, hebrewDay, hebrewPanelDay, prayerPanelHeadings } from './presentation.js';
import { publicPosterSections, publicOccasionSheet } from '../../js/ui/posters-view.js';
import bundledConfig from "../../data/published.json" with { type: "json" };
import parshaChutz from "../../data/parsha_chutz.json" with { type: "json" };
import parshaEY from "../../data/parsha_ey.json" with { type: "json" };
import parshaNames from "../../data/parsha_names.json" with { type: "json" };
import specialDays from "../../data/special_days.json" with { type: "json" };
import { buildAutomaticCharts, withoutRetiredDrasha } from "../../js/publish.js";
import { resolveSettings, DEFAULT_SETTINGS } from "../../js/settings.js";
import { minyanimForDay, chartMinyanimForDay, candleLightingForDay, clock } from "../../js/upcoming.js";
import { dateFromSerial, excelSerial, shulNow } from "../../js/zmanim/solar.js";
import { sunsetElev } from "../../js/zmanim/zmanim.js";
import { hebrewDateExtended, hebrewYear, dateFromHebrew, jewishDateString, JEWISH_MONTHS_HE, hasParsha, excelWeekday, hasTaanis, hasYomTov, hasRoshChodesh } from "../../js/hebrew-calendar.js";
import { agendaDayKind, weeklyAgenda } from "../../js/ui/weekly-agenda.js";
import { readerWeekIndex, weeklyReaderData } from "../../js/ui/weekly-reader.js";
import { buildRoshHashanaPoster } from "../../js/posters/roshhashana.js";
import { buildYomKippurPoster } from "../../js/posters/yomkippur.js";
import { buildSukkosPoster } from "../../js/posters/sukkos.js";
import { buildPesachPoster } from "../../js/posters/pesach.js";
import { buildTzomGedaliaPoster } from "../../js/posters/tzomgedalia.js";
import { localToISO, localStamp, visible } from "../public/display-assets/time.js";
import { MINYAN_HOLD_MS } from '../public/display-assets/minyan-timing.js';
import { holidayDisplayRows } from './holiday-display.js';
import { normalizeShabbosDisplayEvents } from './shabbos-display.js';
export const category = (e) => /מנחה/.test(e.name) ? "mincha" : /מעריב|כל נדרי/.test(e.name) ? "maariv" : e.mins < 720 ? "morning" : "other";

function createScheduleCalendar(config) {
  const settings = resolveSettings({ ...DEFAULT_SETTINGS, ...config.settings, timezoneId: "America/New_York" });
  const tables = { parshaChutz, parshaEY, parshaNames, specialDays };
  const builders = { rh: ["Rosh Hashana", buildRoshHashanaPoster], yk: ["Yom Kippur", buildYomKippurPoster], sukkos: ["Sukkos", buildSukkosPoster], pesach: ["Pesach", buildPesachPoster], gedalia: ["Tzom Gedalia", buildTzomGedaliaPoster] };
  const civil = (s) => dateFromSerial(s).toISOString().slice(0, 10);
  function sunset(date) {
    const serial = excelSerial(/* @__PURE__ */ new Date(date + "T12:00:00Z"));
    const fraction = sunsetElev(dateFromSerial(serial), settings);
    const minutes = Math.round((fraction % 1 + 1) % 1 * 1440);
    return localToISO(`${date}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);
  }
  function dateInfo(date, hebrew) {
    let serial;
    if (hebrew) {
      if (![hebrew.day,hebrew.month,hebrew.year].every(v=>Number.isInteger(+v)) || +hebrew.day<1 || +hebrew.day>30 || +hebrew.month<1 || +hebrew.month>14 || +hebrew.year<5700 || +hebrew.year>5900) throw new RangeError("Choose a valid Hebrew date between 5700 and 5900.");
      serial = dateFromHebrew(+hebrew.day, +hebrew.month, +hebrew.year);
      const check = hebrewDateExtended(serial);
      if (check.year !== +hebrew.year || check.month !== +hebrew.month || check.dayOfMonth !== +hebrew.day) throw new RangeError("That Hebrew date is not valid.");
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || date<"1900-01-01" || date>"2150-12-31") throw new RangeError("Choose a valid date.");
      serial = excelSerial(/* @__PURE__ */ new Date(date + "T12:00:00Z"));
      if (civil(serial) !== date) throw new RangeError("Choose a valid date.");
    }
    const day = civil(serial);
    return { date: day, hebrew: hebrewDateExtended(serial), label: jewishDateString(serial, false), sunset: sunset(day), previousSunset: sunset(civil(serial - 1)), civilStart: localToISO(day + "T00:00"), civilEnd: localToISO(civil(serial + 1) + "T00:00") };
  }
  const catalogs = /* @__PURE__ */ new Map(), dayCache = /* @__PURE__ */ new Map();
  const sheetCatalogs = /* @__PURE__ */ new Map();
  const sheetTimelines = /* @__PURE__ */ new Map();
  const highHolidaySheets = /* @__PURE__ */ new WeakMap();
  const sheetTitles = {rh:'ראש השנה',yk:'יום כיפור',sukkos:'סוכות',pesach:'פסח',gedalia:'צום גדליה'};
  const RETAIN_MS = MINYAN_HOLD_MS;
  let cachedYear, cachedState, cachedReaderIndex;
  const ordinaryAgendaDays = new Map();

  // Read ordinary Friday/Shabbos details with the same parser as the congregation
  // day cards. It knows that a drasha printed inside a Mincha cell is a separate
  // event, and retains the named Plag/reckoning information from the chart.
  function ordinaryAgendaDay(serial,state) {
    if(ordinaryAgendaDays.has(serial))return ordinaryAgendaDays.get(serial);
    const weekday=excelWeekday(serial),kind=agendaDayKind(serial,settings);
    const ordinary=weekday===7&&kind.holy==='Shabbos' || weekday===6&&!kind.holy&&!kind.chol&&agendaDayKind(serial+1,settings).holy==='Shabbos';
    if(!ordinary)return [];
    const showing=serial+7-weekday;
    if(!cachedReaderIndex.has(showing))return [];
    const source=weeklyReaderData(showing,cachedReaderIndex,state,settings);
    const agenda=weeklyAgenda({regular:[],special:[],shabbos:source.shabbos},showing,state,settings,new Date(civil(serial)+'T00:00:00Z'));
    const events=agenda.sections.flatMap(section=>section.events).filter(event=>event.serial===serial)
      .map(({next,started,...event})=>event);
    const normalized=normalizeShabbosDisplayEvents(source.shabbos,showing,serial,events);
    ordinaryAgendaDays.set(serial,normalized);
    return normalized;
  }

  const printedHolidayCache = new Map();
  function printedRows(sourceKey,year,serial) {
    const key=sourceKey+':'+year;
    if(!printedHolidayCache.has(key)) {
      const rows=holidayDisplayRows(sourceKey,builders[sourceKey][1](year,settings),year,settings);
      if(printedHolidayCache.size>=12)printedHolidayCache.delete(printedHolidayCache.keys().next().value);
      printedHolidayCache.set(key,rows);
    }
    return printedHolidayCache.get(key).filter(row=>row.serial===serial);
  }
  function printedRowsForDay(serial,controls,instant,byEventTime) {
    const h=hebrewDateExtended(serial),m=h.month,d=h.dayOfMonth;
    let key=m===6&&d===29?'rh':m===7&&d<=2?'rh':m===7&&d<=4?'gedalia':m===7&&d>=9&&d<=11?'yk':m===7&&d>=14?'sukkos':m===1?'pesach':null;
    let rows=key?printedRows(key,h.year+(m===6?1:0),serial):[];
    const covered=new Set();
    const rowCategory=row=>row.family==='mincha'?'mincha':row.family==='maariv'?'maariv':row.atMinutes<720?'morning':'other';
    for(const control of controls) {
      if(civil(serial)<control.data.appliesFrom||civil(serial)>control.data.appliesTo)continue;
      const [sourceKey,year]=control.data.source.split(':');
      const replacement=printedRows(sourceKey,+year,serial);
      const selected=row=>{
        const portion=control.data.portion;
        if(portion!=='all'&&rowCategory(row)!==portion)return false;
        const at=Number.isFinite(row.atMinutes)?eventInstant({serial,mins:row.atMinutes}):instant;
        return !byEventTime||visible(control,at);
      };
      const take=replacement.filter(row=>selected(row)&&!covered.has(rowCategory(row)));
      if(!take.length)continue;
      const categories=new Set(take.map(rowCategory));
      rows=rows.filter(row=>!categories.has(rowCategory(row))||!selected(row));
      rows.push(...take);categories.forEach(category=>covered.add(category));
    }
    // A Friday second day of RH continues into the saved Shabbos schedule.
    if(m===7&&d===2&&excelWeekday(serial)===6)rows=rows.filter(row=>!['motzeiMaariv','shabbosMotzei'].includes(row.sourceCalc));
    return rows;
  }

  const dayZmanimCache = new Map();
  function zmanimForDate(serial) {
    if(dayZmanimCache.has(serial))return dayZmanimCache.get(serial);
    const zmanim = [
      ['עלות','alos72'],
      [agendaDayKind(serial, settings).holy ? 'טלית' : 'טלית ותפילין','misheyakir10_2'],
      ['נץ','sunrise','sunriseElev'],
      ['סזק"ש מ"א','sofZmanShmaMGA72'],
      ['סזק"ש גר"א','sofZmanShmaGRA'],
      ['סז"ת מ"א','sofZmanTfilaMGA72'],
      ['סז"ת גר"א','sofZmanTfilaGRA'],
      ['חצות','solarNoon'],
      ['שקיעה','sunset','sunsetElev'],
      ["צאת ג' כוכבים",'tzaisGeonim8_5'],
      ['צאת 72','tzais72'],
    ].map(([label,key,calculation = key])=>{
      const f=dailyZmanim[calculation](dateFromSerial(serial),settings);
      const total=Math.round((((f%1)+1)%1)*86400);
      const hour=Math.floor(total/3600),minute=Math.floor(total/60)%60,second=total%60;
      // Keep the published clock text unchanged. An absolute instant lets the
      // screen expire a time without guessing AM or PM from that printed text.
      const minuteAt=localToISO(`${civil(serial)}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`);
      return {key,label,time:(hour%12||12)+':'+String(minute).padStart(2,'0')+':'+String(second).padStart(2,'0'),at:new Date(Date.parse(minuteAt)+second*1000).toISOString()};
    });
    if(dayZmanimCache.size>=100)dayZmanimCache.delete(dayZmanimCache.keys().next().value);
    dayZmanimCache.set(serial,zmanim);
    return zmanim;
  }

  // Calendar dates and resolved minyan events are the source of display boundaries.
  // In particular, neither an English heading nor a printed time is parsed here.
  const eventInstant = e => localToISO(`${civil(e.serial + Math.floor(e.mins / 1440))}T${String(Math.floor(e.mins % 1440 / 60)).padStart(2,'0')}:${String(e.mins % 60).padStart(2,'0')}`);
  function sheetCatalog(year) {
    if (sheetCatalogs.has(year)) return sheetCatalogs.get(year);
    // Gedalya's complete dated changes belong in the weekly panel. Keep its
    // builder available for daily times and admin controls, without a large sheet.
    const result = Object.entries(builders).filter(([key])=>key!=='gedalia').map(([key,[,build]]) => {
      const poster = build(year,settings);
      const {from,to} = poster.span;
      // Printed sheets may finish with next week's regular times. They remain
      // printed in the chart, but do not extend its screen takeover past the last
      // holy day it covers (including an attached Shabbos on the source sheet).
      let displayTo = to;
      while(displayTo>=from&&!agendaDayKind(displayTo,settings).holy)displayTo--;
      if(displayTo<from)return null;
      // A Thursday/Friday Rosh Hashanah continues directly into Shabbos. Its
      // printed poster ends on Friday; the saved Shabbos chart supplies the rest.
      const attachedShabbos=key==='rh'&&excelWeekday(displayTo+1)===7?displayTo+1:null;
      if(attachedShabbos)displayTo=attachedShabbos;
      // The standalone RH closing Maariv is inapplicable when Friday continues
      // into Shabbos. Use the same explicit source calculation identifiers as
      // the connected-group presentation, with that night's saved Shabbos rows.
      const displayPoster=attachedShabbos?{...poster,blocks:poster.blocks.map(block=>({...block,
        lines:block.lines.filter(row=>!['motzeiMaariv','shabbosMotzei'].includes(row.calc)),
      }))}:poster;
      const events = (poster.minyanim || []).filter(e=>e.serial>=from&&e.serial<=displayTo);
      return {key,sourceId:`${key}:${year}`,title:sheetTitles[key],year,yearLabel:hebrewYear(year),from,to,displayTo,attachedShabbos,events,sections:publicPosterSections(key,displayPoster)};
    }).filter(sheet=>sheet?.events.length&&sheet.sections.length);
    if(sheetCatalogs.size>=4)sheetCatalogs.delete(sheetCatalogs.keys().next().value);
    sheetCatalogs.set(year,result);
    return result;
  }

  /** The original page first replaces the Shabbos box, then the weekday box as well.
   * Publication controls still take precedence. This metadata changes presentation only;
   * live minyan selection continues to use the actual daily schedule below. */
  function originalSheetState(instant,year,day,controls,controlKey,state) {
    const instantMs=Date.parse(instant);
    const closing=s=>{
      const actual=day(s).events.map(e=>Date.parse(e.at));
      // Use the existing holy-day closing boundary, including its final saved minyan.
      const night=Date.parse(sunset(civil(s)))+(agendaDayKind(s,settings).holy?72*60000:0);
      return Math.max(night,...actual)+RETAIN_MS;
    };
    const timelineKey=year+'|'+controlKey;
    let candidates=sheetTimelines.get(timelineKey);
    if(!candidates){
      candidates=[...sheetCatalog(year),...sheetCatalog(year+1)].map(sheet=>{
        // The Sukkos builder also supplies the ordinary erev morning to the daily
        // minyan API, but the original page opens with erev Mincha. That morning
        // must remain in the weekday box until its final Shacharis is finished.
        const covered=sheet.events.filter(e=>sheet.key!=='sukkos'||e.serial!==sheet.from||e.mins>=720);
        const firstEvent=Math.min(...covered.map(e=>Date.parse(eventInstant(e))));
        // Strictly preceding Shabbos: a sheet's erev entries belong to the new schedule.
        const previousShabbos=sheet.from-(excelWeekday(sheet.from)%7||7);
        const preview=closing(previousShabbos);
        const earliest=covered.reduce((a,b)=>Date.parse(eventInstant(a))<=Date.parse(eventInstant(b))?a:b);
        const preceding=[];
        for(let s=previousShabbos+1;s<=earliest.serial;s++){
          if(agendaDayKind(s,settings).holy)continue;
          for(const event of day(s).events){
            const at=Date.parse(event.at);
            if(!event.auxiliary&&at<firstEvent)preceding.push({serial:s,at});
          }
        }
        // An afternoon-only erev source can omit that morning's ordinary schedule.
        // If it does, do not guess its end: retain weekdays until the first saved event.
        const hasSameDay=preceding.some(e=>e.serial===earliest.serial);
        const ordinaryEnd=preceding.length&&(earliest.mins<720||hasSameDay)
          ? Math.max(...preceding.map(e=>e.at))+RETAIN_MS : firstEvent;
        const both=Math.max(preview,Math.min(firstEvent,ordinaryEnd));
        const finalSource=Math.max(...sheet.events.map(e=>Date.parse(eventInstant(e))))+RETAIN_MS;
        const end=Math.max(closing(sheet.displayTo),finalSource);
        return {...sheet,preview,both,end,firstEvent,previousShabbos};
      }).sort((a,b)=>a.firstEvent-b.firstEvent);
      if(sheetTimelines.size>=8)sheetTimelines.delete(sheetTimelines.keys().next().value);
      sheetTimelines.set(timelineKey,candidates);
    }
    // Keep an earlier active source until its closing events finish; advertising the
    // next holiday must not take an active holy-day page off the screen.
    const selected=candidates.find(s=>instantMs>=s.preview&&instantMs<s.end);
    const future=candidates.flatMap(s=>[s.preview,s.both,s.end]).filter(t=>t>instantMs);
    for(const c of controls)if(c.status==='published')for(const at of [c.startsAt,c.endsAt,c.data.previewAt])if(at&&Date.parse(at)>instantMs)future.push(Date.parse(at));
    const nextChangeAt=future.length?new Date(Math.min(...future)).toISOString():null;
    const overridden=selected&&controls.some(c=>visible(c,instant)&&c.data.appliesFrom<=civil(Math.max(selected.to,selected.displayTo))&&c.data.appliesTo>=civil(selected.from));
    if(!selected||overridden)return {specialSheet:null,nextChangeAt};
    const s=selected;
    // RH and YK are two visibility windows for the same original ימים נוראים
    // page. Its Selichos, Gedalya and following-week rows remain on the page,
    // but never extend either window: ordinary days still regain the schedules.
    let occasion;
    if(s.key==='rh'||s.key==='yk'){
      let years=highHolidaySheets.get(state);
      if(!years){years=new Map();highHolidaySheets.set(state,years);}
      if(!years.has(s.year))years.set(s.year,publicOccasionSheet(state,settings,s.year));
      occasion=years.get(s.year);
    }
    const sections=occasion?.sections||(s.attachedShabbos?[...s.sections,...attachedShabbosSections(s.attachedShabbos,state)]:s.sections);
    return {specialSheet:{sourceId:occasion?`high-holidays:${s.year}`:s.sourceId,title:occasion?.title||s.title,year:s.year,yearLabel:s.yearLabel,
      ...(occasion?{windowSourceId:s.sourceId}:s.attachedShabbos?{columnBreakAt:s.sections.length}:{}),
      from:civil(occasion?.span.from??s.from),to:civil(occasion?.span.to??Math.max(s.to,s.displayTo)),displayThrough:civil(s.displayTo),previousShabbos:civil(s.previousShabbos),
      placement:instantMs<s.both?'shabbos':'both',
      previewStartsAt:new Date(s.preview).toISOString(),coversBothAt:new Date(s.both).toISOString(),
      endsAt:new Date(s.end).toISOString(),nextChangeAt,sections},nextChangeAt};
  }
  /** Convert the saved chart's presentation text to the public poster row shape.
   * Keep every printed value and underline; no replacement time is calculated. */
  function attachedShabbosSections(serial,state){
    const times=entries=>(entries||[]).flatMap(entry=>{
      let underlined=false;
      return String(entry.text??'').split(/\s*\/\s*|\n/).flatMap(piece=>{
        const marked=underlined||piece.includes('\uE000');
        for(const mark of piece.match(/[\uE000\uE001]/g)||[])underlined=mark==='\uE000';
        const text=piece.replace(/[\uE000\uE001]/g,'').trim();
        return text?[{text,underlined:Boolean(entry.underlined||marked),mark:entry.mark||'',...(entry.name?{name:entry.name}:{})}]:[];
      });
    });
    return ordinaryShabbos(serial,state,settings).map(section=>({
      title:section.heading,
      // Friday is already Rosh Hashanah: its poster owns the early/Plag entries,
      // exactly as in the connected-group presentation below the original page.
      rows:section.rows.filter(row=>!/:([IJKL])$/.test(row.id)).map(row=>({
        label:row.label,times:times(row.times),...(row.note?{note:row.note}:{}),
      })),
    })).filter(section=>section.rows.length);
  }
  function catalog(year) {
    if (catalogs.has(year)) return catalogs.get(year);
    const result = Object.entries(builders).map(([key, [name, build]]) => {
      const p = build(year, settings);
      const events = p.minyanim || [];
      return { id: `${key}:${year}`, name: `${name} ${year}`, from: civil(Math.min(...events.map((e) => e.serial))), to: civil(Math.max(...events.map((e) => e.serial))), events };
    });
    if (catalogs.size >= 4) catalogs.delete(catalogs.keys().next().value);
    catalogs.set(year, result);
    return result;
  }
  function source(id) {
    const [key, y] = String(id).split(":");
    if (!builders[key] || !Number.isInteger(+y) || +y < 5700 || +y > 5900) throw new RangeError("Choose an existing special schedule.");
    return catalog(+y).find((p) => p.id === id);
  }
  function scheduleSnapshot(instant, controls = []) {
    const now = new Date(instant), clockNow = shulNow(now, settings), serial = clockNow.serial;
    const h = hebrewDateExtended(serial), sat = serial + 7 - excelWeekday(serial);
    if (cachedYear !== h.year) {
      cachedState = buildAutomaticCharts(withoutRetiredDrasha(config), tables, now);
      cachedYear = h.year;
      cachedReaderIndex = readerWeekIndex(cachedState);
      ordinaryAgendaDays.clear();
    }
    const state = cachedState;
    const active = controls.filter((c) => visible(c, instant)).sort((a, b) => b.data.precedence - a.data.precedence);
    const controlKey = JSON.stringify(active.map((c) => [c.title, c.data]));
    const day = (s, byEventTime = false) => {
      const datedControls = byEventTime ? controls.filter(c=>c.status==="published"&&c.data.appliesFrom<=civil(s)&&c.data.appliesTo>=civil(s)).sort((a,b)=>b.data.precedence-a.data.precedence) : active;
      const datedKey = byEventTime ? JSON.stringify(datedControls.map(c=>[c.title,c.data,c.startsAt,c.endsAt])) : controlKey;
      const cacheKey = s + "|" + (byEventTime?"dated:":"live:") + datedKey;
      if (dayCache.has(cacheKey)) return dayCache.get(cacheKey);
      const d = civil(s), kind = agendaDayKind(s, settings);
      let events = minyanimForDay(s, state, settings);
      const chartEvents=ordinaryAgendaDay(s,state);
      if(chartEvents.length)events=excelWeekday(s)===6?[...events.filter(event=>event.mins<720),...chartEvents]:chartEvents;
      let note = "";
      const hd = hebrewDateExtended(s);
      if (hd.month === 7 && hd.dayOfMonth === 2 && excelWeekday(s) === 6) {
        // RH's standalone poster ends with weekday Motzei Yom Tov Maariv.
        // On Friday the connected Shabbos chart owns the evening instead.
        // Read its actual F/G minyan cells, keeping RH's daytime services and
        // excluding the ordinary early/Plag and weekday-morning entries.
        const evening = chartMinyanimForDay(s, state, settings, {onlyColumns:['F','G'],includeFridayMorning:false});
        if (evening.length) events = [...events.filter(e => category(e) !== 'maariv'), ...evening];
      }
      if (hd.month === 1) {
        const ps = buildPesachPoster(hd.year, settings).minyanim.filter((e) => e.serial === s);
        if (ps.length) {
          const cats = new Set(ps.map(category));
          events = hd.dayOfMonth >= 14 && hd.dayOfMonth <= 22 ? ps : [...events.filter((e) => !cats.has(category(e))), ...ps];
        }
      }
      if (hd.month === 5 && hasTaanis(s, settings) || kind.holy.includes("Shavuos")) {
        events = [];
        note = "Special times are not available in the existing schedule source. Please confirm with the shul.";
      }
      let names = [];
      const won = /* @__PURE__ */ new Set();
      if(byEventTime) {
        // A future panel describes events on its source date, not which control
        // happens to be active when someone looks at the screen. Resolve each
        // event against its actual instant so separate activation windows and
        // overnight entries cannot overwrite one another.
        const candidates=datedControls.map(control=>{
          const events=source(control.data.source).events.filter(event=>event.serial===s);
          const cats=control.data.portion==="all"?[...new Set(events.map(category))]:[control.data.portion];
          return {control,events,cats};
        });
        const atEvent=event=>eventInstant({...event,serial:s});
        const winner=event=>candidates.find(candidate=>candidate.cats.includes(category(event))&&visible(candidate.control,atEvent(event)));
        const used=new Set();
        events=events.filter(event=>{const selected=winner(event);if(selected)used.add(selected);return !selected;});
        for(const candidate of candidates)for(const event of candidate.events) {
          if(!candidate.cats.includes(category(event))||winner(event)!==candidate)continue;
          used.add(candidate);events.push(event);
        }
        names=candidates.filter(candidate=>used.has(candidate)).map(candidate=>candidate.control.title);
      } else for (const c of active) {
        const x = c.data;
        if (d < x.appliesFrom || d > x.appliesTo) continue;
        const sourceEvents = source(x.source).events.filter((e) => e.serial === s);
        const cats = x.portion === "all" ? [...new Set(sourceEvents.map(category))] : [x.portion];
        const take = cats.filter((k) => !won.has(k));
        if (!take.length) continue;
        const replacement = sourceEvents.filter((e) => take.includes(category(e)));
        events = [...events.filter((e) => !take.includes(category(e))), ...replacement];
        take.forEach((k) => won.add(k));
        names.push(c.title);
      }
      const candles = candleLightingForDay(s, state, settings);
      if (candles) events.push({ ...candles, name: "הדלקת נרות", auxiliary: true });
      const unique = /* @__PURE__ */ new Set();
      events = events.filter((e) => {
        const key = [e.mins, e.name, e.place].join("|");
        if (unique.has(key)) return false;
        unique.add(key);
        return true;
      }).sort((a, b) => a.mins - b.mins);
      const result = { date: d, hebrewTitle: hebrewDay(s,settings), displayTitle: hebrewPanelDay(s,settings), prayerHeadings: prayerPanelHeadings(s,settings), hebrewDate: jewishDateString(s,false), title: names.join(" / ") || kind.holyDay || kind.label || new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(dateFromSerial(s)), note, events: events.map((e) => ({ ...e, name: /^מעריב\s+ג/.test(e.name) ? "מעריב" : e.name, time: clock(e.mins), place: e.auxiliary ? (e.place || "") : (e.place || "בית מדרש"), at: localToISO(`${civil(s + Math.floor(e.mins / 1440))}T${String(Math.floor(e.mins % 1440 / 60)).padStart(2, "0")}:${String(e.mins % 60).padStart(2, "0")}`) })) };
      const displayRows=printedRowsForDay(s,datedControls,instant,byEventTime);
      if(displayRows.length)result.displayRows=displayRows;
      if (dayCache.size >= 100) dayCache.delete(dayCache.keys().next().value);
      dayCache.set(cacheKey, result);
      return result;
    };
    const days = Array.from({ length: 9 }, (_, i) => day(serial + i, i !== 0));
    // Yesterday can own a midnight Maariv. Its hold continues across the date
    // change without changing today's schedule or any resolved special overrides.
    const earliest = Date.parse(instant) - MINYAN_HOLD_MS;
    const next = [day(serial - 1, true), ...days].flatMap((d) => d.events).filter((e) => !e.auxiliary && Date.parse(e.at) >= earliest).sort((a, b) => a.at.localeCompare(b.at))[0] || null;
    // Keep the full civil week and extend each sacred block across week boundaries.
    const weekStart = serial - (excelWeekday(serial) - 1);
    const week = Array.from({length:7}, (_,i)=>day(weekStart+i));
    const sacredGroups = [];
    for(let cursor=weekStart;cursor<=weekStart+6;cursor++) {
      if(!agendaDayKind(cursor,settings).holy) continue;
      let first=cursor,last=cursor;
      while(agendaDayKind(first-1,settings).holy) first--;
      while(agendaDayKind(last+1,settings).holy) last++;
      if(!sacredGroups.some(g=>g.from===civil(first))) sacredGroups.push({from:civil(first),to:civil(last),days:Array.from({length:last-first+2},(_,i)=>day(first-1+i))});
      cursor=last;
    }
    const eveningHebrew = instant >= sunset(civil(serial)) ? serial + 1 : serial;
    const presentation = schedulePresentation({serial,state,settings,tables,day,instant,sunset});
    const {specialSheet,nextChangeAt} = originalSheetState(instant,h.year,day,controls,controlKey,state);
    const zmanim = zmanimForDate(serial);
    const displayDays = Array.from({length:9},(_,index)=>{const sourceSerial=serial+index-1;const value=day(sourceSerial,sourceSerial!==serial);return {...value,zmanim:zmanimForDate(sourceSerial)};});
    return { presentation, specialSheet, nextChangeAt, zmanim, displayDays, week, sacredGroups, today: days[0], shabbos: [day(sat - 1), day(sat)], next, clock: localStamp(now).slice(11), date: civil(serial), hebrewDate: jewishDateString(eveningHebrew, false), parsha: hasParsha(sat, settings, tables) || agendaDayKind(sat, settings).holyDay, shulName: settings.shulName, sourcePublishedAt: config.publishedAt, year: h.year };
  }


  function previewMonth(month) {
   if(!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(month||''))throw new RangeError('Choose a month between 2000 and 2099.');
   const first=new Date(month+'-01T12:00:00Z'),offset=first.getUTCDay(),count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
   const he={...settings,english:false};
   return {month,offset,days:Array.from({length:count},(_,i)=>{
    const date=month+'-'+String(i+1).padStart(2,'0'),serial=excelSerial(new Date(date+'T12:00:00Z'));
    return {date,day:i+1,hebrew:jewishDateString(serial,false),holidays:[...new Set([hasYomTov(serial,he,specialDays),hasTaanis(serial,he),hasRoshChodesh(serial,he)].filter(Boolean))]};
   })};
  }
  const hebrewMonthYears = new Map();
  function hebrewPreviewMonth({year,month,date} = {}, instant = new Date().toISOString()) {
    const localDate = localStamp(instant).slice(0,10), info = dateInfo(localDate);
    const today = instant >= info.sunset ? civil(excelSerial(new Date(localDate+'T12:00Z'))+1) : localDate;
    const selected = dateInfo(date || today).hebrew;
    year = year === undefined ? selected.year : Number(year);
    month = month === undefined ? selected.month : Number(month);
    if (!Number.isInteger(year) || year<5700 || year>5900) throw new RangeError('Choose a Hebrew year from 5700 to 5900.');
    if(!hebrewMonthYears.has(year)) {
      const values=[],first=dateFromHebrew(1,7,year),end=dateFromHebrew(1,7,year+1);
      // Read month boundaries from the authoritative day-by-day Hebrew calendar.
      // This also retains both Adars and the variable Cheshvan/Kislev lengths.
      for(let serial=first;serial<end;serial++) {
        const h=hebrewDateExtended(serial);
        if(values.at(-1)?.month!==h.month) values.push({month:h.month,label:JEWISH_MONTHS_HE[h.month-1],serial});
      }
      if(hebrewMonthYears.size>=8)hebrewMonthYears.delete(hebrewMonthYears.keys().next().value);
      hebrewMonthYears.set(year,values);
    }
    const months=hebrewMonthYears.get(year);
    const index=months.findIndex(m=>m.month===month);
    if(index<0)throw new RangeError('Choose a valid Hebrew month for this year.');
    const first=months[index].serial,end=months[index+1]?.serial || dateFromHebrew(1,7,year+1),he={...settings,english:false};
    const previous=index?{year,month:months[index-1].month}:{year:year-1,month:6};
    const next=index<months.length-1?{year,month:months[index+1].month}:{year:year+1,month:7};
    return {year,month,label:JEWISH_MONTHS_HE[month-1]+' '+hebrewYear(year),yearLabel:hebrewYear(year),today,previous,next,
      months:months.map(({serial,...m})=>m),offset:excelWeekday(first)-1,days:Array.from({length:end-first},(_,index)=>{
        const serial=first+index,label=jewishDateString(serial,false);
        return {date:civil(serial),day:index+1,dayLabel:label.split(' ')[0],hebrew:label,
          holidays:[...new Set([hasYomTov(serial,he,specialDays),hasTaanis(serial,he),hasRoshChodesh(serial,he)].filter(Boolean))]};
      })};
  }
  return { settings, sunset, dateInfo, catalog, source, scheduleSnapshot, previewMonth, hebrewPreviewMonth };
}

let cachedConfigKey;
let cachedCalendar;
const defaultCalendar = createScheduleCalendar(bundledConfig);
export const { settings, sunset, dateInfo, catalog, source, scheduleSnapshot, previewMonth, hebrewPreviewMonth } = defaultCalendar;

export function scheduleCalendar(published) {
  if (!published) return defaultCalendar;
  const configKey = JSON.stringify(published);
  if (configKey !== cachedConfigKey) {
    cachedCalendar = createScheduleCalendar(published);
    cachedConfigKey = configKey;
  }
  return cachedCalendar;
}
