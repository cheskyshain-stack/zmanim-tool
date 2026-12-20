import { websiteNow } from '../website-clock.js';
import { safeHeaderImage } from '../security.js';
import { keepPosition } from './keep-position.js';
// Posters: the sheets the shul hangs that are not the zmanim board.
//
// Two so far, שבת שובה and סליחות, and the tab is shaped for the others to follow rather
// than built around either: pick a poster, pick what it should be built from, and Print
// sends what is on the screen. Announcements and the Yom Tov schedules land here next.
//
// Both are chosen the same way, by the year of the ר"ה they belong to, because that is the
// year written on the sheet that gets hung. Where a poster's times come from is this file's
// problem, not the user's: סליחות works them out from the calendar, and שבת שובה goes and
// finds the chart that covers it. A chart is named for the season it starts in and a קיץ
// season runs through to Sukkos of the year after, so קיץ 5786 is the chart holding שבת
// שובה 5787. Asking "which chart" would have made that everybody's problem.
//
// A poster is a real 8.5in by 11in page in the document, the same way a chart page is, so
// what is on the screen is what comes out of the printer and there is no second layout to
// keep in step. See .poster in app.css and the @page rule in print.css.
import { resolveSettings } from '../settings.js';
import { wireCopyButton } from './copy.js';
import { buildShuvaPoster, buildShuvaFromCalendar, shuvaWeekOf, shuvaSheetsFor, shabbosShuvaSerial, SHUVA_TEXT } from '../posters/shuva.js';
import { buildSlichosPoster, parseTimes, posterDays, SLICHOS_TEXT, SLICHOS_ELSEWHERE, SLICHOS_MOVED }
  from '../posters/slichos.js';
import { buildRoshHashanaPoster, RH_TEXT } from '../posters/roshhashana.js';
import { erevRoshHashanaText } from '../erev-yomtov-text.js';
import { buildYomKippurPoster, buildAfterYomKippurPoster, YK_TEXT } from '../posters/yomkippur.js';
import { buildTzomGedaliaPoster, TZG_TEXT } from '../posters/tzomgedalia.js';
import { buildAsaraBTevesPoster, ASARA_TEXT } from '../posters/asarabteves.js';
import { buildShivaAsarTammuzPoster, TAMMUZ_TEXT } from '../posters/shiva-asar-tammuz.js';
import { buildAsaraShacharisPoster, buildBehabShacharisPoster, BEHAB_SHACHARIS_TEXT, shacharisRoomRows, shacharisDayGroups,
  buildRoshChodeshShacharisPoster, ROSH_CHODESH_SHACHARIS_MONTHS, roshChodeshShacharisTitle } from '../posters/shacharis.js';
import { buildPairPoster, buildSlichosTzomPoster } from '../posters/pair.js';
import { buildSukkosPoster, buildSukkosShuavaPoster, SK_TEXT, SK_SHUAVA } from '../posters/sukkos.js';
import { buildPesachPoster, PS_TEXT } from '../posters/pesach.js';
import { buildVasikinPoster, VS_TEXT } from '../posters/vasikin.js';
import { buildChanukahPoster, CH_TEXT, toCell } from '../posters/chanukah.js';
import { buildTalUmatarPoster, TAL_UMATAR_TEXT } from '../posters/tal-umatar.js';
import { buildOwnPoster } from '../posters/own.js';
import { renderOwnEditor } from './own-view.js';
import { saveState } from '../storage.js';
import { hebrewDateExtended, hebrewYear, roshHashana, jewishDateString, excelWeekday, dateFromHebrew, hasParsha } from '../hebrew-calendar.js';
import { excelSerial, dateFromSerial, shulNow } from '../zmanim/solar.js';
import { printButtonHtml, wirePrintButton, setPrintPage, printDocumentName } from './print-page.js';
import { fontStackFor } from './sheet-view.js';
import { hebrewLang, DAY_NAMES, SLASH, escAttr, useStraightHebrewQuotes } from '../util.js';
import { switchHtml, wireSwitch } from './switch.js';
import { posterTimeExplanationHtml, timeExplanationAttrs } from './time-explanations.js';
import { attachZmanimReference } from './zmanim-references.js';
import { posterReferenceDates } from '../zmanim/references.js';
import { specialScheduleControls, occasionOptions, orderedOccasionChoices, specialOccasionChoices, SPECIAL_COLLECTIONS, specialCollectionEntries } from './special-schedule-controls.js';
import { normalizeHalfPagePairs } from './half-page-pairs.js';
import { newPrintPage, normalizePrintPages, specialPrintPlan } from './special-print-job.js';

/** Times New Roman, the face the Word posters the shul already hangs were set in. Fixed
 *  rather than taken from the sheet style: a poster is its own document and does not
 *  change when somebody picks a different font for the board. fontStackFor() adds the
 *  shipped stand-in behind it, so an Android phone with no Times New Roman still gets a
 *  serif Hebrew rather than falling back to a sans. */
const POSTER_FONT = 'Times New Roman';

/** The next yomim noraim, as a Hebrew year.
 *
 *  Both posters are for one ר"ה and the days around it, so that is what they are chosen by.
 *  The year number turns over at ר"ה, so "this year" stops being the useful answer the
 *  moment יו"כ is past: in אלול 5786 the calendar still says 5786, but the סליחות a week
 *  away are for ר"ה 5787. This asks the question the poster asks, which yomim noraim are
 *  still ahead, and rolls over the day after יו"כ.
 *
 *  `now` reads through shulNow rather than excelSerial's own UTC day, so a visitor (or this
 *  admin's own browser) checking between roughly 7pm and midnight Eastern still gets the
 *  shul's own today, not tomorrow's UTC date. */
export function nextYomimNoraim(settings, now = websiteNow()) {
  const serial = shulNow(now, settings).serial;
  const year = hebrewDateExtended(serial).year;
  const yomKippur = (y) => roshHashana(y - 3761) + 9; // 10 תשרי
  return serial > yomKippur(year) ? year + 1 : year;
}

/** How far either side of the yomim noraim coming up the Year picker reaches.
 *
 *  Back far enough to reprint a sheet the shul already hung, forward far enough that nothing
 *  has to wait for the calendar to turn over. Nothing here is looked up in a table, so a year
 *  costs nothing until it is picked: every date is worked out from the calendar and every time
 *  from the sun. The only poster that needs anything saved is שבת שובה, which reads a chart,
 *  and it says so on its own when there is none.
 *
 *  Ten years rather than everything, because it is a list somebody reads. */
const YEARS_BACK = 2;
const YEARS_AHEAD = 7;

/** The years to offer, and which one to open on.
 *
 *  The one coming up with a few either side of it, plus any year a generated chart covers the
 *  שבת שובה of, which is not the year written on that chart (see shuvaSheetsFor). */
function posterYears(state) {
  const next = hebrewDateExtended(shulNow(websiteNow(), resolveSettings(state.settings)).serial).year;
  const years = new Set();
  for (let y = next - YEARS_BACK; y <= next + YEARS_AHEAD; y++) years.add(y);
  for (const sheet of state.sheets) {
    const week = shuvaWeekOf(sheet);
    if (!week) continue;
    // the year that ר"ה opened days before this שבת שובה
    const y = hebrewDateExtended(excelSerial(new Date(week.date))).year;
    years.add(y);
  }
  return { years: [...years].sort((a, b) => a - b), preferred: next };
}

/** A date the two ways somebody reads it. The Hebrew one comes from jewishDateString, the
 *  same call the charts print their dates with, so a poster and a board never disagree
 *  about what day something is. */
const heDate = (serial) => jewishDateString(serial, false);
/** The day name comes from DAY_NAMES rather than the locale, which would say Saturday.
 *  No locale has Shabbos in it, and there is no reason to call it Saturday on a shul's own
 *  page: same reasoning, and the same list, as the week cards' fmtShabbosDate.
 *
 *  timeZone: 'UTC' is not optional. dateFromSerial builds a Date at UTC midnight, so
 *  formatting it in the reader's own zone moves it back a day anywhere west of Greenwich:
 *  in Lakewood this printed "Shabbos, September 18" for a date that is a Friday, because
 *  the day name comes from the serial and only the numbers had moved. Every other date
 *  formatter in the app passes it for the same reason. */
const enDateFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
const enDate = (serial) => `${DAY_NAMES[excelWeekday(serial) - 1]}, ${enDateFmt.format(dateFromSerial(serial))}`;

/** The dates a poster covers, said in full above it. Not on the sheet itself, which the
 *  shul wants clean, but on the screen it is chosen from, where the whole question is
 *  whether this is the right year. A span reads "from עד to" in Hebrew and "from to to" in
 *  English rather than with a dash, so nothing has to be resolved bidirectionally. */
function when(from, to) {
  return to && to !== from
    ? { he: `${heDate(from)} עד ${heDate(to)}`, en: `${enDate(from)} to ${enDate(to)}` }
    : { he: heDate(from), en: enDate(from) };
}

/** "תשפ״ז · ר"ה 12 Sep 2026". The Hebrew year on its own is what caused the confusion, so
 *  the date ר"ה actually falls on rides along and there is nothing left to work out. */
const yearFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
function yearLabel(y) {
  return `${hebrewYear(y)} · ר"ה ${yearFmt.format(dateFromSerial(roshHashana(y - 3761)))}`;
}

/** The posters this tab knows how to draw. One entry per poster: what to call it, what it
 *  can be built from, and how to draw it. A source is one option in the picker, carrying
 *  its own build() so this table is the only place that knows what a given poster needs. */
const POSTERS = [
  {
    key: 'talumatar', label: TAL_UMATAR_TEXT.title, group: TAL_UMATAR_TEXT.title,
    covers: y => `${TAL_UMATAR_TEXT.title} ${hebrewYear(y)}`,
    when: built => when(built.evening),
    starts: (year, settings) => buildTalUmatarPoster(year, settings)?.evening ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map(year => ({ id: String(year), year, label: yearLabel(year), preferred: year === preferred,
        build: () => ({ poster: buildTalUmatarPoster(year, settings) }) }));
    },
    render: renderTalUmatarPoster,
  },
  ...[
    { key: 'asarashacharis', label: 'עשרה בטבת · שחרית', build: buildAsaraShacharisPoster },
    { key: 'behabcheshvan', label: BEHAB_SHACHARIS_TEXT.afterSukkos, build: (y, s) => buildBehabShacharisPoster(y, 8, s, posterTables) },
    { key: 'behabiyar', label: BEHAB_SHACHARIS_TEXT.afterPesach, build: (y, s) => buildBehabShacharisPoster(y, 2, s, posterTables) },
    ...ROSH_CHODESH_SHACHARIS_MONTHS.map(month => ({
      key: `roshchodesh${month}`, label: roshChodeshShacharisTitle(month), group: 'ראש חודש',
      dated: true,
      build: (y, s) => buildRoshChodeshShacharisPoster(y, month, s),
    })),
  ].map(({ key, label, group = label, dated, build }) => ({
    key, label, group, dated,
    // Supplementary morning handouts are picked separately from the complete schedules.
    handout: true,
    covers: y => `${label} ${hebrewYear(y)}`,
    when: built => when(built.span.from, built.span.to),
    starts: (y, settings) => build(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map(y => ({
        id: String(y), year: y, label: yearLabel(y), preferred: y === preferred,
        build: () => ({ poster: build(y, settings) }),
      }));
    },
    render: renderShacharisHandout,
  })),
  {
    key: 'slichos',
    label: 'סליחות',
    covers: (y) => `סליחות through ערב יו"כ ${hebrewYear(y)}`,
    // First סליחות morning through ערב יו"כ, the last line on the sheet.
    when: (built) => when(built.span.from, built.span.to),
    starts: (y) => buildSlichosPoster(y)?.span.from ?? null,
    sources: (state) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildSlichosPoster(y) }),
      }));
    },
    render: renderSlichosPoster,
  },
  {
    key: 'slichostzom',
    label: 'סליחות וצום גדליה על דף אחד',
    // Two sheets on one page. The run can be asked to leave these out, since somebody
    // printing the lot usually wants one occasion a sheet.
    combined: true,
    covers: (y) => `${SLICHOS_TEXT.title} ${TZG_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    orientations: true,
    starts: (y, settings) => buildSlichosTzomPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildSlichosTzomPoster(y, settings) }),
      }));
    },
    render: renderSlichosTzomPoster,
  },
  {
    key: 'roshhashana',
    label: 'ראש השנה',
    covers: (y) => `${RH_TEXT.title} ${hebrewYear(y)}`,
    // ערב ר"ה through the second day, which is every date on the sheet.
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildRoshHashanaPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildRoshHashanaPoster(y, settings) }),
      }));
    },
    render: renderRoshHashanaPoster,
    /* The message somebody sends out the day before, built off this same sheet so the chat
       and the paper cannot come to disagree. Declared here rather than switched on by name
       further down, so the next sheet that wants one says so beside itself and the button
       appears on its own. See js/erev-yomtov-text.js. */
    erevText: (built) => erevRoshHashanaText(built),
  },
  {
    key: 'pair',
    label: 'ראש השנה ויום כיפור על דף אחד',
    combined: true,
    covers: (y) => `${RH_TEXT.title} ${YK_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    // The one sheet that can be set either way up, so the tab shows an orientation picker
    // for it and hands the choice to the renderer.
    orientations: true,
    starts: (y, settings) => buildPairPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildPairPoster(y, settings) }),
      }));
    },
    render: renderPairPoster,
  },
  {
    key: 'tzomgedalia',
    label: 'צום גדליה',
    covers: (y) => `${TZG_TEXT.title} ${hebrewYear(y)}`,
    // One day, so the two ends of the span are the same date.
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildTzomGedaliaPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildTzomGedaliaPoster(y, settings) }),
      }));
    },
    render: renderTzomGedaliaPoster,
  },
  {
    key: 'chanukah',
    label: 'חנוכה',
    group: 'חנוכה',
    covers: (y) => `${CH_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildChanukahPoster(y, settings, posterTables)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildChanukahPoster(y, settings, posterTables) }),
      }));
    },
    render: renderChanukahPoster,
  },
  {
    key: 'asarabteves',
    label: ASARA_TEXT.title,
    group: ASARA_TEXT.title,
    covers: (y) => `${ASARA_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildAsaraBTevesPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y), year: y, label: yearLabel(y), preferred: y === preferred,
        build: () => ({ poster: buildAsaraBTevesPoster(y, settings) }),
      }));
    },
    render: renderAsaraBTevesPoster,
  },
  {
    key: 'shivaasartammuz',
    label: TAMMUZ_TEXT.title,
    group: TAMMUZ_TEXT.title,
    covers: y => `${TAMMUZ_TEXT.title} ${hebrewYear(y)}`,
    when: built => when(built.span.from, built.span.to),
    starts: (year, settings) => buildShivaAsarTammuzPoster(year, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map(year => ({ id: String(year), year, label: yearLabel(year), preferred: year === preferred,
        build: () => ({ poster: buildShivaAsarTammuzPoster(year, settings) }) }));
    },
    render: renderAsaraBTevesPoster,
  },
  {
    key: 'shuva',
    label: 'שבת שובה דרשה',
    covers: (y) => `שבת שובה ${hebrewYear(y)}`,
    // The one Shabbos it is about, read off the week the chart handed back.
    when: (built) => when(excelSerial(new Date(built.week.date))),
    // From the calendar rather than from that week, because the order has to hold for a year
    // with no chart saved, where this poster cannot be built at all. Measured against the
    // charts that are saved: the same date either way.
    starts: (y) => shabbosShuvaSerial(y),
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => buildShuvaFor(state, settings, y),
      }));
    },
    render: renderShuvaPoster,
  },
  {
    key: 'yomkippur',
    label: 'יום כיפור',
    covers: (y) => `${YK_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildYomKippurPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildYomKippurPoster(y, settings) }),
      }));
    },
    render: renderYomKippurPoster,
  },
  /* The ותיקין sheet: ראש השנה and יום כיפור together, which is the only one the shul wants.
     There were three entries here, this one and a single sheet for each of the two days, and
     the shul asked for the pair alone.
     Not marked combined, and that is the point of the change rather than an oversight. The
     other two-in-one sheets carry that mark so that "one occasion a sheet" leaves them out and
     prints their halves separately instead; there are no halves to print here any more, so
     marking it would mean a run of every sheet with no ותיקין schedule in it at all.
     buildVasikinPoster can still build either day on its own (see `which` there). Nothing asks
     it to, and it is left because a single day is what the shul hung for years and may again;
     it is one argument, not a screen. */
  {
    key: 'vasikinboth',
    label: `${VS_TEXT.who} · ${VS_TEXT.roshHashana} ו${VS_TEXT.yomKippur}`,
    covers: (y) => `${VS_TEXT.who}, ${VS_TEXT.roshHashana} ו${VS_TEXT.yomKippur} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildVasikinPoster(y, settings, 'both')?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildVasikinPoster(y, settings, 'both') }),
      }));
    },
    render: renderVasikinPoster,
  },
  {
    key: 'afteryk',
    label: 'Starting after יום כיפור',
    covers: (y) => `${YK_TEXT.afterHeading} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildAfterYomKippurPoster(y, settings)?.span.from ?? null,
    /* Printed as its own section at the foot of the ראש השנה יום כיפור sheet (see
       ONEPAGE_SECTIONS.afteryk) so whoever kept that sheet on the wall still has a schedule to
       read the week after יו"כ, without it the sheet would have a morning and nothing after it
       - but that stretch is not why the sheet stays up on the congregation's own site. It is
       the same days the Weekday chart already prints (afterYomKippurRow in sheets/weekday.js),
       and the shul asked for the site to stop counting it: a page reading "Special Schedules"
       through ערב סוכות when the actual special schedule ended at יו"כ is the wrong answer,
       since the ordinary weekly page already has that week. See buildEveryPoster's own span,
       which skips an `extra` poster's dates rather than folding them into the occasion's. */
    extra: true,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildAfterYomKippurPoster(y, settings) }),
      }));
    },
    render: renderAfterYomKippurPoster,
  },
  {
    key: 'sukkos',
    label: 'סוכות',
    group: 'סוכות',
    covers: (y) => `${SK_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildSukkosPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildSukkosPoster(y, settings) }),
      }));
    },
    render: renderSukkosPoster,
  },
  {
    key: 'sukkosshuava',
    label: 'שמחת בית השואבה',
    group: 'סוכות',
    covers: (y) => `${SK_SHUAVA.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y) => buildSukkosShuavaPoster(y)?.span.from ?? null,
    sources: (state) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildSukkosShuavaPoster(y) }),
      }));
    },
    render: renderSukkosShuavaPoster,
  },
  {
    key: 'pesach',
    label: 'פסח',
    group: 'פסח',
    covers: (y) => `${PS_TEXT.title} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildPesachPoster(y, settings)?.span.from ?? null,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildPesachPoster(y, settings) }),
      }));
    },
    render: renderSukkosPoster,
  },
  // Last in the list whatever the dates say, because it is a way of looking at the others
  // rather than a poster with a date of its own.
  {
    key: 'all',
    label: 'All of them',
    covers: (y) => `Every poster for ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    last: true,
    // Two ways of being given all of it, and the switch in the bar picks between them: the
    // eight sheets one after another, which is what goes on the wall, or the whole season
    // set small on one sheet. The other two controls belong to the run alone, so they come
    // off the bar when the one-page sheet is showing.
    onepage: true,
    // The Page picker works here too, and a landscape sheet in a run is turned on its side
    // rather than left out. Chrome puts one page size on a whole PDF, so a run genuinely
    // cannot mix the two: set landscape and printed straight, those 11in sheets went onto
    // 8.5in pages and were cut. An 11in by 8.5in sheet rotated a quarter turn is 8.5in by
    // 11in, which is the page the rest of the run is on, so it fits whole and is read by
    // turning the paper.
    orientations: true,
    sources: (state, settings) => {
      const { years, preferred } = posterYears(state);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        // The one-page sheet takes one occasion a sheet: it lays the schedules out itself,
        // so a sheet carrying two of them would put those two on it twice.
        build: () => (chosenSheets === 'all' && chosenScope === 'all'
          ? buildEveryOnePage(state, settings, y)
          : buildEveryPoster(state, settings, y, {
            combined: chosenSheets === 'all' ? false : chosenCombined,
            // null is every sheet of the year, which is what the whole-year run is.
            group: chosenScope === 'all' ? null : chosenGroup,
          })),
      }));
    },
    render: (built, settings, opts) => (chosenSheets === 'all'
      /* A run of gold sheets is those sheets one after another, each drawn the way it is
         drawn on its own, so nothing about a single one had to change to allow the run.
         In the run's own wrapper, which is what puts each on its own sheet of paper:
         .poster-all-item carries break-after: page in print.css, and without it Chrome laid
         all three on top of each other and the PDF came out one page long. Measured. */
      ? (built.sheets
        ? `<div class="poster-all">${built.sheets.map((b) => `<div class="poster-all-item">
            <p class="poster-all-name no-print"${hebrewLang(b.title)}>${escAttr(b.title)}</p>
            ${renderOnePagePoster(b, settings, opts)}
          </div>`).join('')}</div>`
        : renderOnePagePoster(built, settings, opts))
      : renderAllPosters(built, settings, opts)),
  },
];

/** The posters in the order the days actually come, which is the order the picker lists them
 *  and the order the run prints them.
 *
 *  Worked out per year rather than written down once, because two of them change places. ר"ה
 *  can open on a Monday, Tuesday, Thursday or Shabbos; on a Thursday, 3 תשרי is Shabbos, so
 *  שבת שובה is that day and צום גדליה is put off to the Sunday behind it. Every other year the
 *  fast comes first.
 *
 *  Each date is asked of the poster itself, so the order cannot drift from what the sheets
 *  say. Two of them start on the same day as the sheet they are half of, and a stable sort
 *  leaves those in the order the table above is written: the single sheet, then the pair.
 *
 *  A poster that cannot say when it starts keeps its place in the table rather than being
 *  dropped or thrown to the end. */
/** The sheets the shul has written itself, as entries of the same shape as the ones above.
 *
 *  Written here rather than in the table because they are not a list this program knows: they
 *  come out of the state and change while the tab is open. Everything else about them is the
 *  same, which is the point: they sort into the year by date, they sit under an occasion in
 *  the picker, they print with the run, and the tab below does not know the difference.
 *
 *  They are drawn on the one-page sheet, the gold one with the ruled blocks, because that is
 *  the sheet this was asked for: it is the one that takes a list of blocks of any shape and
 *  fits them to the page. See buildOwnPoster, which hands over the blocks already cut. */
function ownPosters(state) {
  return (state?.own || []).filter((s) => s && s.id).map((sheet) => ({
    key: `own:${sheet.id}`,
    label: sheet.name || 'Untitled sheet',
    group: sheet.group || POSTER_GROUP_DEFAULT,
    // What the tab hangs the editor off. Nothing else reads it.
    own: sheet,
    covers: (y) => `${sheet.name || 'Untitled sheet'} ${hebrewYear(y)}`,
    when: (built) => when(built.span.from, built.span.to),
    starts: (y, settings) => buildOwnPoster(sheet, y, settings)?.span.from ?? null,
    sources: (st, settings) => {
      const { years, preferred } = posterYears(st);
      return years.map((y) => ({
        id: String(y),
        year: y,
        label: yearLabel(y),
        preferred: y === preferred,
        build: () => ({ poster: buildOwnPoster(sheet, y, settings) }),
      }));
    },
    render: renderOnePagePoster,
  }));
}

function postersByDate(year, settings, state) {
  const all = [...POSTERS, ...ownPosters(state)];
  const at = new Map();
  all.forEach((p, i) => {
    let from = null;
    try { from = p.last ? null : p.starts?.(year, settings) ?? null; } catch { from = null; }
    at.set(p, { from, i, last: Boolean(p.last) });
  });
  // Omit months absent in this year and occasions that fall entirely on Shabbos.
  const sorted = all.filter(p => !p.dated || at.get(p).from != null).sort((a, b) => {
    const x = at.get(a);
    const y2 = at.get(b);
    if (x.last !== y2.last) return x.last ? 1 : -1;
    if (x.from != null && y2.from != null && x.from !== y2.from) return x.from - y2.from;
    return x.i - y2.i;
  });
  /* The days it worked out, handed back with the order they decided. Each one is a poster
     built, and the occasion picker's Current button wants the same numbers: without this it
     would build every sheet of the year a second time on every draw of the bar. */
  sorted.starts = at;
  return sorted;
}

/** The occasions the picker offers, in the order of the year.
 *
 *  Written out rather than gathered from the sheets that exist, because the picker is meant
 *  to show the whole year from the start: an occasion with nothing behind it yet still has a
 *  place in the list, and says so when it is chosen, rather than turning up the week its
 *  sheets are finished. That way the list is the shul's year and not a report on what has
 *  been built.
 *
 *  Adding sheets to one of them is the whole of filling it in: a poster carries
 *  `group: 'סוכות'`, its name here already has the place, and the posters under it sort by
 *  date like everything else. Additional groups join the picker by their own dates,
 *  so adding a sheet cannot put it after holidays that happen later in the year. */
const POSTER_OCCASIONS = [
  'ראש השנה יום כיפור',
  'סוכות',
  TAL_UMATAR_TEXT.title,
  'חנוכה',
  'עשרה בטבת',
  'פורים',
  'פסח',
  'שבועות',
  'שבעה עשר בתמוז',
  'תשעה באב',
];

/** Which heading a poster sits under when it does not name one. Every sheet so far belongs
 *  to the first occasion, so that is the default and no entry above has to say it. */
const POSTER_GROUP_DEFAULT = POSTER_OCCASIONS[0];

/** Undrawn occasions still have a calendar date, so they stay in order in the picker. */
function posterOccasionStart(name, year) {
  // Purim is sixteen days before Rosh Chodesh Nisan in both common and leap years.
  if (name === 'פורים') return dateFromHebrew(1, 1, year) - 16;
  const dates = {
    'ראש השנה יום כיפור': [1, 7], 'סוכות': [15, 7], 'חנוכה': [25, 9],
    'עשרה בטבת': [10, 10], 'פסח': [15, 1],
    'שבועות': [6, 3], 'שבעה עשר בתמוז': [17, 4], 'תשעה באב': [9, 5],
  };
  return dates[name] ? dateFromHebrew(...dates[name], year) : null;
}

/** The posters cut into those headings, both in date order.
 *
 *  A group takes its place from its earliest sheet, which a Map gives for nothing: the list
 *  handed in is already in date order, so the order the names are first seen is the order the
 *  days come. All of them belongs to no yom tov and sits on its own at the end, outside any
 *  heading, which is where a group of one would look like a mistake. */
function posterGroups(year, settings, state) {
  const byName = new Map();
  const loose = [];
  const sorted = postersByDate(year, settings, state);
  for (const p of sorted) {
    if (p.last) { loose.push(p); continue; }
    const name = p.group || POSTER_GROUP_DEFAULT;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(p);
  }
  /* The last day any of a group's sheets opens on, which is what says whether that occasion
     is still ahead. Off the dates postersByDate already worked out. */
  const lastStart = (items) => {
    const days = items.map((p) => sorted.starts.get(p)?.from).filter((d) => d != null);
    return days.length ? Math.max(...days) : null;
  };
  const firstStart = (items) => {
    const days = items.map((p) => sorted.starts.get(p)?.from).filter((d) => d != null);
    return days.length ? Math.min(...days) : null;
  };
  return [
    ...[...byName].map(([name, items]) => ({ name, items, firstStart: firstStart(items), lastStart: lastStart(items) })),
    ...loose.map((p) => ({ name: null, items: [p], lastStart: null })),
  ];
}

/** Every poster for one year, in the order the picker lists them.
 *
 *  Each is built by its own entry's own source, so this knows nothing about what any of them
 *  needs: it asks the table. One that cannot be built for a year is left out rather than
 *  breaking the run, and the ones that were left out are named under the sheets so it is not
 *  a silent gap. Nothing is left out as things stand: שבת שובה used to be, in a year with no
 *  chart saved, and it now works that week out from the calendar instead.
 *
 *  A שבת שובה built from two charts that disagree takes the first, since this view has no
 *  one poster to hang the "which chart" picker off. Choosing the poster on its own still
 *  offers the choice. */
function buildEveryPoster(state, settings, year, { combined = true, group = null } = {}) {
  const items = [];
  const missing = [];
  const left = [];
  for (const p of postersByDate(year, settings, state)) {
    if (p.last) continue;
    if (p.handout && !group) continue;
    /* Only the occasion showing in the picker. "All of them" used to mean every sheet of the
       year whichever yom tov was chosen, so picking סוכות and asking for a sheet each handed
       over סליחות, ראש השנה and the rest as well. The picker says which yom tov and the switch
       beside it says how many sheets; the two were answering different questions. */
    if (group && (p.group || POSTER_GROUP_DEFAULT) !== group) continue;
    // The two-on-a-page sheets, left out when the run is asked for one occasion a sheet.
    // Named under the run rather than silently dropped, the same as one that would not
    // build, so it is clear they were a choice and not a gap.
    if (!combined && p.combined) { left.push(p.label); continue; }
    const source = p.sources(state, settings).find((s) => s.year === year);
    let result = null;
    try {
      result = source ? source.build() : null;
    } catch {
      result = null;
    }
    if (result && result.poster) {
      items.push({
        key: p.key, label: p.label, poster: result.poster, render: p.render,
        // Whether this one reads the Page picker, which is what decides if it has to be
        // turned on its side to sit in the run.
        orientations: Boolean(p.orientations),
        // A section printed on the combined sheet for its own sake (afteryk, so far) rather
        // than a date this occasion is actually about. Kept in `items` so it still prints; left
        // out of the span below so it cannot keep the occasion "needed" on the congregation's
        // site past its own last real day. See the note on afteryk above.
        extra: Boolean(p.extra),
      });
    }
    else missing.push(p.label);
  }
  if (!items.length) return { missing: 'Nothing to build for this year.' };
  const real = items.filter((i) => !i.extra).map((i) => i.poster.span).filter(Boolean);
  // An occasion built only from extra sections (should not happen; every occasion so far has a
  // real sheet of its own) still needs a span, so the extra ones answer rather than leave the
  // occasion with no window to speak of at all.
  const spans = real.length ? real : items.map((i) => i.poster.span).filter(Boolean);
  return {
    poster: {
      hebrewYear: year,
      // What the one-page sheet calls itself. The yomim noraim have a name of their own that
      // is not any one of their sheets' names, and it is the name the shul uses; every other
      // occasion is called what the picker calls it.
      title: !group || group === POSTER_GROUP_DEFAULT ? ONEPAGE_TEXT.title : group,
      items,
      notBuilt: missing,
      leftOut: left,
      span: spans.length
        ? { from: Math.min(...spans.map((s) => s.from)), to: Math.max(...spans.map((s) => s.to)) }
        : { from: roshHashana(year - 3761), to: roshHashana(year - 3761) },
    },
  };
}

/** One gold sheet per yom tov, for a run that is the whole year of them.
 *
 *  Not one sheet with every occasion on it: the one-page sheet lays a season out in two
 *  columns and fits the type to what is left, and three seasons will not go on one page at any
 *  size worth reading. So each yom tov is built exactly as it is built on its own, and the run
 *  is those sheets one after another. fitOnePage already walks every one of them on the page,
 *  so each is fitted to its own year's worth of blocks.
 *
 *  An occasion with nothing behind it yet is passed over rather than printed empty. */
function buildEveryOnePage(state, settings, year) {
  const sheets = [];
  for (const g of posterGroups(year, settings, state)) {
    if (!g.name || !g.items.length) continue;
    if (g.items.every(p => p.handout)) continue;
    const one = buildEveryPoster(state, settings, year, { combined: false, group: g.name });
    if (one.poster) sheets.push(one.poster);
  }
  if (!sheets.length) return { missing: 'Nothing to build for this year.' };
  const spans = sheets.map((b) => b.span).filter(Boolean);
  return {
    poster: {
      hebrewYear: year,
      // What the run is called where a single sheet would be named. Each sheet inside it keeps
      // its own yom tov's title, which is what a person reads off the paper.
      title: ONEPAGE_TEXT.title,
      sheets,
      span: {
        from: Math.min(...spans.map((x) => x.from)),
        to: Math.max(...spans.map((x) => x.to)),
      },
    },
  };
}

/** Every sheet stacked down the page, each drawn by its own renderer.
 *
 *  Nothing is redrawn for this view: an item is the poster's own markup, so what is in the
 *  run is what comes out when that poster is picked on its own. The name above each is
 *  no-print, so paper gets the sheets and nothing else. */
function renderAllPosters(built, settings, { landscape = false } = {}) {
  // A sheet set landscape is turned a quarter turn and sat on a portrait page, since a run
  // can only be one page size. The turning is .is-sideways in app.css: the wrapper is the
  // portrait page and the sheet inside it is taken out of the flow and rotated, so its 11in
  // width cannot push the page wider.
  const sideways = landscape;
  /* Whether anything in this run can be turned at all, which is what the note under it is
     about. Without this it was printed under every run: סוכות has no sheet carrying two
     schedules and none that can be set landscape, so its run was being told to reach for a
     Paper switch that is not on the bar and about two sheets that are not in it. Asked of the
     run's own items rather than written down, the same way the bar decides whether to offer
     the switch. */
  const turnable = built.items.some((it) => it.orientations);
  return `<div class="poster-all">
    ${built.items.map((it) => {
      const turned = sideways && it.orientations;
      return `<div class="poster-all-item${turned ? ' is-sideways' : ''}">
        <p class="poster-all-name no-print">${escAttr(it.label)}${turned ? ' (turned on its side)' : ''}</p>
        ${it.render(it.poster, settings, { landscape: turned })}
      </div>`;
    }).join('')}
    ${built.notBuilt.length
      ? `<p class="hint no-print">Not in this run, nothing to build them from this year: ${escAttr(built.notBuilt.join(', '))}</p>`
      : ''}
    ${(built.leftOut || []).length
      ? `<p class="hint no-print">Left out, one occasion a sheet: ${escAttr(built.leftOut.join(', '))}</p>`
      : ''}
    ${!turnable || (built.leftOut || []).length ? '' : `<p class="hint no-print">${sideways
      ? 'The two sheets that carry two schedules are on their side here, because one print run can only be one size of paper. They come out whole on the same paper as the rest; turn the sheet to read them.'
      : 'Set Paper to Landscape to have the two sheets that carry two schedules come out that way, turned on their side so they still fit the run.'}</p>`}
  </div>`;
}

/** The same question asked of the whole occasion rather than of one sheet: the yom tov on a
 *  single page, which is what the congregation is given.
 *
 *  One sheet an occasion, laid out the way the admin's "All on one" lays it out and drawn by
 *  the same code, so what a visitor reads is the sheet the shul prints and not a second
 *  telling of it. The shul asked for this in place of the run of separate posters that used to
 *  be listed here: the separate ones are what goes on a wall, where there is room for eight
 *  sheets of paper; a phone has room for one page and the one page holds the same schedule.
 *
 *  Up from ONEPAGE_LEAD_DAYS before the first date on the sheet, and down after the last: the
 *  shul's own rule, and the same shape as the wall, where a sheet goes up a few days early and
 *  comes down when the days it covers are over.
 *
 *  The two-on-a-page sheets are left out, as they are on the printed one-page sheet: both
 *  halves of each are already on it under their own names, and a sheet holding them twice is
 *  the same schedule said twice.
 *
 *  Only two years are looked at: the Hebrew year today is in, and the one before it - between
 *  the two, every occasion from ר"ה through the following אלול is covered once, since a date
 *  either side of a Rosh Hashana falls in whichever of the pair that Rosh Hashana belongs to.
 *  A year nowhere near today is not built at all: this is asked on the page every visitor
 *  lands on, and building a season to find out that none of it is up cost 120ms on a slow
 *  phone. The dates come from the calendar, which costs nothing.
 *
 *  This used to skip a year unless `on` fell within about a month of its own Rosh Hashana -
 *  true of ר"ה, יו"כ and סוכות, which is all POSTER_OCCASIONS held when this was written, but
 *  not of חנוכה, three months later, or anything after it: the live page could never show
 *  them, whatever the admin's own Posters tab could build on demand. Caught the same way the
 *  gap in ONEPAGE_SECTIONS was: asked to make the one-page sheet work for חנוכה and it did not,
 *  anywhere a visitor could actually reach it. The window is the whole Hebrew year now, not a
 *  month of it.
 *
 *  No calendar tables are passed in, so שבת שובה comes off the published chart or not at all.
 *  That is the right way round here rather than a shortcut: the chart is what the board says,
 *  hand edits and all, and the congregation should be reading the same times as the sheet on
 *  the wall. */
export const ONEPAGE_LEAD_DAYS = 10;

/** Every occasion the one-page run can name, across the two years it looks at, with its span
 *  and nothing else worked out - not filtered to what is showing today.
 *
 *  currentOnePageSheets is this exact walk, cut down to what a visitor sees right now and
 *  drawn out to real markup, with one thing this does not have: it skips building a year at
 *  all when `on` is nowhere near it, because that walk runs on every visit to the
 *  congregation's own page and a year nobody is close to costs 120ms on a slow phone to rule
 *  out. This has no visitor to be quick for - it is what the admin's status panel reads to
 *  say what is coming as well as what is showing, which currentOnePageSheets was never asked
 *  and cannot answer - so it simply builds both years' occasions in full. Kept as its own
 *  walk rather than sharing currentOnePageSheets' loop for that reason, not because the two
 *  questions are different: they read the identical `buildEveryPoster` and the identical
 *  ותיקין call, so the two cannot describe two different calendars. */
export function onePageOccasionSpans(state, settings) {
  const next = hebrewDateExtended(shulNow(websiteNow(), settings).serial).year;
  const out = [];
  for (const year of [next - 1, next]) {
    for (const name of POSTER_OCCASIONS) {
      let built = null;
      try {
        built = buildEveryPoster(state, settings, year, { combined: false, group: name })?.poster || null;
      } catch {
        built = null;
      }
      if (!built?.span) continue;
      // The span of a one-page sheet is the whole occasion's: the first date on any of the
      // sheets it holds through the last date on any of them. See buildEveryPoster.
      out.push({ key: `onepage-${year}-${name}`, year, label: name, span: built.span });
    }
    /* And the ותיקין sheet, both occasions on one page, as a sheet of its own beside them.
       It is not part of the one-page run and never has been: that sheet is the shul's own
       schedule, and this is a second מנין with its own times on the same days, which is why
       the shul hangs it as its own paper. Left out of the run it was on nothing the
       congregation could read at all, so here it is the second sheet on the page, the same as
       the second sheet on the wall.
       The two-in-one is the one to show rather than the pair: this page is read on a phone,
       where a sheet is a sheet to scroll past whether it holds one occasion or two. */
    let vasikin = null;
    try {
      vasikin = buildVasikinPoster(year, settings, 'both');
    } catch {
      vasikin = null;
    }
    if (vasikin?.span) out.push({ key: `vasikin-${year}`, year, label: VS_TEXT.who, span: vasikin.span });
  }
  return out.sort((a, b) => a.span.from - b.span.from || a.span.to - b.span.to);
}

export function currentOnePageSheets(state, settings, { on = shulNow(websiteNow(), settings).serial, lead = ONEPAGE_LEAD_DAYS, tables = null } = {}) {
  if (tables) posterTables = tables;
  const next = hebrewDateExtended(shulNow(websiteNow(), settings).serial).year;
  const out = [];
  for (const year of [next - 1, next]) {
    const rh = roshHashana(year - 3761);
    const rhAfter = roshHashana(year - 3761 + 1);
    // lead rather than a fixed number: a sheet can go up this many days before its own first
    // date, and that is as early as this year has anything worth building for.
    if (on < rh - lead || on >= rhAfter) continue;
    for (const name of POSTER_OCCASIONS) {
      let built = null;
      try {
        built = buildEveryPoster(state, settings, year, { combined: false, group: name })?.poster || null;
      } catch {
        built = null;
      }
      if (!built?.span) continue;
      const { from, to } = built.span;
      if (on < from - lead || on > to) continue;
      const handout = Boolean(posterTables && built.items?.length === 1 && HALF_PAGE_POSTERS.has(built.items[0].key));
      out.push({
        key: `onepage-${year}-${name}`,
        year,
        label: name,
        span: built.span,
        when: when(from, to),
        handout,
        html: handout ? `<div class="poster-half-sheet">${renderHalfSchedulePoster(built.items[0].poster, built.items[0].key, settings, { standalone: true })}</div>` : renderOnePagePoster(built, settings),
      });
    }
    let vasikin = null;
    try {
      vasikin = buildVasikinPoster(year, settings, 'both');
    } catch {
      vasikin = null;
    }
    if (vasikin?.span && on >= vasikin.span.from - lead && on <= vasikin.span.to) {
      out.push({
        key: `vasikin-${year}`,
        year,
        label: VS_TEXT.who,
        span: vasikin.span,
        when: when(vasikin.span.from, vasikin.span.to),
        html: renderModernVasikinPoster(vasikin, settings),
      });
    }
  }
  return out.sort((a, b) => a.span.from - b.span.from || a.span.to - b.span.to);
}

/** One saved chart, named so it can be told from another of the same season and year.
 *  Which is the whole reason this is ever shown: the two only differ by when they were
 *  generated and by what has been typed over since. */
function chartLabel(sheet) {
  const made = sheet.createdAt
    ? new Date(sheet.createdAt).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  return `${sheet.season} ${sheet.hebrewYear}${made ? `, generated ${made}` : ''}`;
}

/** The שבת שובה poster for a year, found rather than chosen.
 *
 *  Off a chart where there is one, because a chart can carry a hand edit to that מנחה cell
 *  and the poster on the wall must say what the board says. Which chart is a question with an
 *  answer, so it is not put to the user: shuvaSheetsFor finds every generated chart covering
 *  that שבת שובה, and one of them is normally the only one. Two are only worth asking about
 *  if they actually say different things, so they are built and compared and the picker only
 *  appears when they genuinely disagree.
 *
 *  Off the calendar where there is none. The chart was never the source of the times, only of
 *  the edits: see buildShuvaFromCalendar. */
function buildShuvaFor(state, settings, hebrewYearNum) {
  const sheets = shuvaSheetsFor(state.sheets, hebrewYearNum);
  const built = sheets.map((s) => ({ sheet: s, poster: buildShuvaPoster(s, state, settings) }))
    .filter((b) => b.poster);
  if (!built.length) {
    // No chart for this year, so work the week out from the calendar instead. Same rowFor and
    // so the same Settings and the same rules; what is not there to be had is a hand edit to
    // that one cell, which is why a chart is used wherever there is one.
    const poster = buildShuvaFromCalendar(hebrewYearNum, state, settings, posterTables);
    if (poster) return { poster };
    return { missing: `No generated chart covers שבת שובה ${hebrewYear(hebrewYearNum)}, and the Hebrew calendar tables have not loaded to work it out without one.` };
  }
  const signature = (p) => JSON.stringify([p.drasha, p.mincha]);
  const agree = built.every((b) => signature(b.poster) === signature(built[0].poster));
  if (agree) return { poster: built[0].poster };
  const pick = built[conflictPick] || built[0];
  return { poster: pick.poster, conflict: built };
}


/** One time as the boards write it: plain is the main בית מדרש, underlined is למטה, a
 *  trailing * is בעזרת נשים and ** is באולם השמחות. The same marks as the chart, so
 *  somebody holding a poster and a board is reading one system. */
function timeHtml(t) {
  const body = t.underlined ? `<u>${escAttr(t.text)}</u>` : escAttr(t.text);
  const time = posterTimeExplanationHtml(`${body}${escAttr(t.mark || '')}`, t);
  return t.timeNote
    ? `<span class="poster-annotated-time">${time}<bdi class="poster-time-note" dir="rtl" lang="he">(${escAttr(t.timeNote)})</bdi></span>`
    : time;
}

/** A זמן given both ways, set as two little columns: the name of each reckoning over its own
 *  time. Shared by both sheets, so the two are one design and not a likeness of one.
 *
 *  This shape rather than a name beside the label and a list of times, because that could
 *  only be read the right way round by luck. The names are Hebrew and set right to left, the
 *  times are digits and set left to right, so the leftmost name and the leftmost time belonged
 *  to different reckonings: measured on the sheet, גר"א sat over the מ"א's 9:08. Under each
 *  other there is nothing to pair up wrongly. See posters/reckonings.js, which also puts the
 *  earlier of the two on the left. */
function reckoningPairs(times) {
  return `<bdi class="zman-pairs" dir="ltr">${times.map((t) =>
    `<span class="zman-pair"><span class="zman-pair-name" lang="he">${escAttr(t.name)}</span>`
    + `<span class="zman-pair-time">${timeHtml(t)}</span></span>`).join('')}</bdi>`;
}

/** Whether a row's times are one זמן given two ways rather than a list of מנינים. */
const isReckoned = (times) => times.length > 1 && times.every((t) => t.name);

/** The page every poster is drawn on: the letterhead with the rabbi's line at the right, whatever
 *  the poster itself puts in the middle, and the key to the marks at the foot.
 *
 *  Shared so the two posters cannot drift apart on the parts that are the shul rather than
 *  the occasion. */
function posterShell(settings, body, legend = [], { dense = false, pair = false, landscape = false, chartHead = false, onepage = false, sukkos = false, vasikin = false, modernVasikin = false, both = false, chanukah = false, halfpage = false, shacharis = false, asara = false, asaraDetailed = false, rainNotice = false } = {}) {
  const rabbi = String(settings.headerRabbiLine || '').split('\n').filter(Boolean);
  const cls = `poster${dense ? ' is-dense' : ''}${pair ? ' is-pair' : ''}`
    + `${landscape ? ' is-landscape' : ''}${chartHead ? ' is-chart-head' : ''}`
    + `${onepage ? ' is-onepage' : ''}${sukkos ? ' is-sukkos' : ''}${vasikin ? ' is-vasikin' : ''}`
    + `${modernVasikin ? ' is-modern-vasikin' : ''}${both ? ' is-both' : ''}${chanukah ? ' is-chanukah' : ''}${halfpage ? ' is-halfpage' : ''}${shacharis ? ' is-shacharis' : ''}${asara ? ' is-asara' : ''}${asaraDetailed ? ' is-asara-detailed' : ''}${rainNotice ? ' is-rain-notice' : ''}`;
  const wordmark = `<img class="poster-wordmark" src="/assets/logo-text.png"
         alt="${escAttr(settings.shulName)}"${hebrewLang(settings.shulName)} width="1776" height="237">
    <div class="poster-subtitle"${hebrewLang(settings.headerSubtitle)}>${escAttr(settings.headerSubtitle)}</div>`;
  const rabbiBlock = `<div class="poster-rabbi">${rabbi.map((l) => `<div${hebrewLang(l)}>${escAttr(l)}</div>`).join('')}</div>`;
  // Both letterheads keep the name centered and the same small, bold Rav block at the right.
  // Framed posters retain their original rule artwork below that shared arrangement.
  /* Modern single-page sheets use the configured building photo in the left corner.
     alt="" because the name beside it already identifies the shul. */
  const icon = onepage
    ? `<img class="header-icon" src="${escAttr(safeHeaderImage(settings.headerIconImage, true))}" alt="">`
    : '';
  const head = chartHead
    /* The wall chart's header, copied: the same markup and the same classes, so the two are
       one thing rather than a likeness of one that drifts. The corner held the year until the
       year came off; it is where a chart puts the building, and it is still what balances the
       rabbi's line at the other end whether or not there is anything in it. No rule under the
       row, because a chart does not have one. */
    ? `<div class="page-header" dir="ltr">
         <div class="header-row">
           <div class="header-year"${icon ? '' : ' aria-hidden="true"'}>${icon}</div>
           <div class="header-center">
             <img class="header-logo" src="/assets/logo-text.png"
                  alt="${escAttr(settings.shulName)}"${hebrewLang(settings.shulName)}>
             <div class="header-subtitle"${hebrewLang(settings.headerSubtitle)}>${escAttr(settings.headerSubtitle)}</div>
           </div>
           <div class="header-rabbi">${rabbi.map((l) => `<div${hebrewLang(l)}>${escAttr(l)}</div>`).join('')}</div>
         </div>
       </div>`
    : `<div class="poster-letterhead">${wordmark}${rabbiBlock}</div>
    <img class="poster-rule" src="/assets/poster-rule.png" alt="" width="1897" height="85">`;
  return `<div class="${cls}" dir="rtl" style="--poster-font-family: ${escAttr(fontStackFor(POSTER_FONT))}">
    ${head}
    ${body}
    ${legend.length
      ? `<div class="poster-legend">${legend
          .map((l) => `<div dir="${l.dir}"${hebrewLang(l.text)}>${escAttr(l.text)}</div>`).join('')}</div>`
      : ''}
  </div>`;
}

function renderTalUmatarPoster(poster, settings, { modern = false } = {}) {
  const address = modern ? String(settings.footerAddress || '').trim().replace(/\s+(?=\d)/, '\n') : '';
  const body = `<div class="rain-notice">
    <p class="rain-start" dir="ltr">${TAL_UMATAR_TEXT.starting}</p>
    <p class="rain-night" lang="${poster.nightLanguage}" dir="${poster.nightLanguage === 'he' ? 'rtl' : 'ltr'}">${escAttr(poster.nightLabel)}</p>
    ${poster.hebrewNight ? `<p class="rain-hebrew-night" lang="he">${escAttr(poster.hebrewNight)}</p>` : ''}
    <p class="rain-words" lang="he">${TAL_UMATAR_TEXT.title}</p>
  </div>${address ? `<footer class="rain-footer" dir="ltr">${address.split('\n').map(line => `<p>${escAttr(line)}</p>`).join('')}</footer>` : ''}`;
  return posterShell(settings, body, [], { rainNotice: true, onepage: modern, chartHead: modern });
}

function renderShuvaPoster(poster, settings) {
  const body = `
    <h2 class="poster-title" lang="he">${escAttr(SHUVA_TEXT.title)}</h2>
    ${SHUVA_TEXT.lines.map((l) => `<p class="poster-line" lang="he">${escAttr(l)}</p>`).join('')}
    ${poster.drasha ? `<p class="poster-at" lang="he">${escAttr(SHUVA_TEXT.at)} <bdi>${timeHtml({ text: poster.drasha, trace: poster.drashaTrace, explanation: poster.explanation })}</bdi></p>` : ''}
    <p class="poster-mincha" lang="he"><span class="poster-row-label">${escAttr(SHUVA_TEXT.minchaLabel)}</span>
      <bdi>${poster.mincha.map(timeHtml).join(', ')}</bdi></p>`;
  return posterShell(settings, body, poster.legend);
}

/** The סליחות sheet: one line per part of the yomim noraim, each a label and its מנינים.
 *
 *  The times run left to right inside a right-to-left line, so each list is its own <bdi>.
 *  So is the note in brackets, which is Hebrew with a time inside it: without the isolate
 *  the bracket and the time swap ends. Measured rather than reasoned about, the same as
 *  every other bidi decision in this project. */
/** The סליחות schedule on its own, so the sheet that pairs it with צום גדליה can call it
 *  too and the two cannot drift. */
function slichosBody(poster) {
  const rows = poster.rows.map((r) => {
    // The note is set against the first time, not at the end of the row, because that is
    // the time it is about: it names the days the 6:40 is a 6:35. Written last it was the
    // last thing in the line, which looked right until a half width column wrapped the row
    // and left it on a line of its own with no label beside it, nearer the row underneath
    // than the one it belongs to.
    //
    // dir="ltr" on the times, said out loud rather than left to a bdi's dir="auto". The
    // times are digits, which are not strong characters, so auto was picking LTR by default;
    // with Hebrew now inside the run, the first strong character is the note's and auto would
    // turn the whole list around. Measured after the change, not assumed.
    const parts = r.times.map(timeHtml);
    const note = r.note ? `<bdi class="poster-row-note"${timeExplanationAttrs({ header: r.label, printed: r.note, times: r.noteTimes?.map(t => t.trace) || [], note: r.note })}>${escAttr(r.note)}</bdi>` : '';
    // On the left of the first time, which is the side it has always been on: it says that
    // מנין runs five minutes earlier on the days it names, so it belongs against that time
    // and not against the row's last one.
    //
    // At the end of the row it landed there by accident rather than by arrangement. The row
    // is right to left and the times inside it read left to right, so the first time sits at
    // the far left and anything written after the times ends up just left of it. That held
    // until a half width column wrapped the row, and then the note went to the foot of the
    // row instead, on a line with no label, nearer the row underneath than its own. Written
    // in front of the times it is beside the first one whether the row wraps or not.
    const inner = note ? `${note} ${parts.join(', ')}` : parts.join(', ');
    return `
    <p class="poster-row" lang="he">
      <span class="poster-row-label">${escAttr(r.label)}</span>
      <bdi class="poster-row-times" dir="ltr">${inner}</bdi>
    </p>`;
  }).join('');
  return `<h2 class="poster-title" lang="he">${escAttr(SLICHOS_TEXT.title)}</h2>
    <div class="poster-rows">${rows}</div>`;
}

function renderSlichosPoster(poster, settings) {
  return posterShell(settings, slichosBody(poster), poster.legend);
}

/** The ראש השנה sheet: the ערב ר"ה lines, then a block per day.
 *
 *  Same row shape as the סליחות sheet, so the two read alike and share their spacing. A row
 *  with no times is a line of its own (the דרשה announcements), and `extra` carries the
 *  second label-and-time pair that sits on the שחרית line. */
function rhRow(label, times, extra, sub, sep = SLASH) {
  // Slash separated, which is how this sheet writes a pair: "9:47 / 9:11" reads as the two
  // reckonings its label just named. The סליחות sheet uses commas, because its times are a
  // list of מנינים rather than one זמן given two ways.
  //
  // SLASH is the charts' own separator, a slash with a non breaking space each side. A bare
  // slash sets the two times hard against it and they read as one number.
  const t = !times.length
    ? ''
    : isReckoned(times)
      ? reckoningPairs(times)
      : `<bdi class="poster-row-times">${times.map(timeHtml).join(sep)}</bdi>`;
  const e = extra
    ? `<span class="poster-row-label poster-row-second">${escAttr(extra.label)}</span>`
      + `<bdi class="poster-row-times">${extra.times.map(timeHtml).join(SLASH)}</bdi>`
    : '';
  // `sub` names the reckonings a זמן is given on, as ס"ז ק"ש is given on מ"א and גר"א. It
  // wears the label class as well, so it is held off the name in front of it and off the
  // times after it by the same gap every other row uses.
  const b = sub ? `<span class="poster-row-label">${escAttr(sub)}</span>` : '';
  return `<p class="poster-row" lang="he"><span class="poster-row-label">${escAttr(label)}</span>${b}${t}${e}</p>`;
}

/** The ראש השנה schedule itself, title and all, without the page around it. Split out so the
 *  sheet that carries both schedules can call it too and the two cannot drift. */
function rhBody(poster, { year = true } = {}) {
  const typed = (str) => parseTimes(str);
  return `
    <h2 class="poster-title" lang="he">${escAttr(RH_TEXT.title)}${year ? ' ' + escAttr(hebrewYear(poster.hebrewYear)) : ''}</h2>
    <div class="poster-rows is-dense">
      <!-- The ערב block is named like every other block on this sheet. It was the one block
           without a heading, which was fine while it had nothing to say beyond its rows, and
           is not once it carries עירוב תבשילין in the years ר"ה runs into Shabbos. Off the
           poster, which knows the year; the whole-occasion sheet reads the same string. -->
      <!-- The ערב block is named like every other block on this sheet. It was the one without a
           heading, which was fine while it had nothing to say beyond its rows and is not once it
           carries עירוב תבשילין. Its rows come off the poster now rather than off RH_TEXT, which
           cannot know the year, and the whole-occasion sheet draws the same list. -->
      <h3 class="poster-day" lang="he">${escAttr(poster.erevHeading || RH_TEXT.erevHeading)}</h3>
      ${poster.erevLines.map((ln) => rhRow(ln.label, ln.times)).join('')}
      ${poster.blocks.map((b) => `
        <h3 class="poster-day" lang="he">${escAttr(b.heading)}</h3>
        ${b.lines.map((ln) => rhRow(ln.label, ln.times, ln.extra, ln.sub)).join('')}`).join('')}
    </div>`;
}

function renderRoshHashanaPoster(poster, settings) {
  return posterShell(settings, rhBody(poster), poster.legend || [], { dense: true });
}

/** The approved Netz layout, using the existing day's lines and explanation traces.
 *  Sunrise keeps its seconds, with no generic whole-minute rounding note. */
function renderModernVasikinPoster(poster, settings) {
  const rows = day => `<div class="netz-rows">${day.lines.map(line => `<div class="netz-row">
    <span lang="he">${escAttr(line.label)}</span><strong dir="ltr">${timeHtml({ text: line.text, trace: line.trace })}</strong>
  </div>`).join('')}</div>`;
  const sections = poster.sections.map((section, index) => `<section class="netz-block${index ? ' netz-kippur' : ''}">
    <h3 class="onepage-sec-head" lang="he">${escAttr(section.heading)}</h3>
    ${section.days.length > 1 ? `<div class="netz-days">${section.days.map(day => `<section class="netz-day">
      <h3 lang="he">${escAttr(day.heading)}</h3>${rows(day)}</section>`).join('')}</div>` : rows(section.days[0])}
  </section>`).join('');
  const address = String(settings.footerAddress || '').trim().replace(/\s+(?=\d)/, '\n');
  const body = `<div class="netz-intro">
    <p class="netz-motto" lang="he">${escAttr(VS_TEXT.motto)}</p>
    <h2 class="netz-title" lang="he">${escAttr(VS_TEXT.who)} ${escAttr(hebrewYear(poster.hebrewYear))}</h2>
    <p class="netz-location" lang="he">${escAttr(VS_TEXT.where)} · <bdi dir="ltr">${escAttr(VS_TEXT.address)}</bdi></p>
  </div>${sections}
  ${address ? `<footer class="netz-footer" dir="ltr">${address.split('\n').map(line => `<p>${escAttr(line)}</p>`).join('')}</footer>` : ''}`;
  return posterShell(settings, body, [], { onepage: true, chartHead: true, modernVasikin: true });
}

/** The original framed layout remains available under Old design. */
function renderVasikinPoster(poster, settings) {
  /* The day's heading stands above its rows box rather than inside it, which the other sheets
     do not need and this one does: the rule between יום א' and יום ב' is drawn down the side of
     that box, so with the headings in it the rule ran the whole height of the column and cut
     the two of them apart instead of standing between the two schedules. */
  /* The rows sit in a box of their own inside the block, which is one more box than the other
     sheets need and is there for the rule between the two days. On the single sheets the rows
     square up as a table, which is as wide as its own two columns and no wider; the rule is
     drawn on the block, which stays the width of the column, so it still falls midway between
     the two columns rather than moving in against the words with the table. */
  const day = (d) => `${d.heading ? `<h3 class="poster-day" lang="he">${escAttr(d.heading)}</h3>` : ''}
    <div class="poster-rows is-dense">
      <div class="poster-times">
        ${d.lines.map((ln) => rhRow(ln.label, [{ text: ln.text, underlined: false, mark: '', trace: ln.trace }])).join('')}
      </div>
    </div>`;
  /* Two days side by side, one day down the middle. That is how the Word sheets are built:
     read out of the file, ראש השנה's two days are a two-column section and יום כיפור's one day
     is not. The sheet is dir="rtl", so the first column is the right-hand one, which is where
     יום א' belongs.
     .poster-pair is the two-column box the ראש השנה ויום כיפור sheet already uses, with the
     rule down the middle it already has, so this is that layout and not a second one. */
  /* Both sheets on one page: ראש השנה with its two days beside each other the way its own sheet
     has them, a rule, and יום כיפור under it.
     Across rather than down was tried first and measured: three columns on a portrait page
     broke the occasion headings to "ראש / השנה", wrapped זמן טלית onto two lines, and still
     left 2.29in of the page empty at the foot, because what a portrait page is short of is
     width and what it has spare is height. Stacked, the two sheets are the two sheets, 0.33in
     clear at the foot. Landscape does take the three across, but that is a page the shul did
     not ask for. */
  if (poster.which === 'both') {
    const section = (s) => `<section class="poster-both-part">
        <h3 class="poster-occasion" lang="he">${escAttr(s.heading)}</h3>
        <div class="poster-pair${s.days.length > 1 ? '' : ' is-solo'}">
          ${s.days.map((d) => `<div class="poster-pair-col">${day(d)}</div>`).join('')}
        </div>
      </section>`;
    const stacked = `
      <p class="poster-line" lang="he">${escAttr(VS_TEXT.motto)}</p>
      <h2 class="poster-title" lang="he">${escAttr(poster.title)} · ${escAttr(hebrewYear(poster.hebrewYear))}</h2>
      <p class="poster-line poster-where" lang="he">${escAttr(VS_TEXT.where)}
        <bdi dir="ltr">${escAttr(VS_TEXT.address)}</bdi></p>
      ${poster.sections.map(section).join('<hr class="poster-both-rule">')}`;
    return posterShell(settings, stacked, poster.legend || [], {
      dense: true, pair: true, vasikin: true, both: true,
    });
  }
  const body = `
    <h2 class="poster-title" lang="he">${escAttr(poster.title)} ${escAttr(hebrewYear(poster.hebrewYear))}</h2>
    <p class="poster-line" lang="he">${escAttr(VS_TEXT.motto)}</p>
    <p class="poster-line" lang="he">${escAttr(VS_TEXT.who)}</p>
    ${poster.days.length > 1
      ? `<div class="poster-pair">${poster.days.map((d) => `<div class="poster-pair-col">${day(d)}</div>`).join('')}</div>`
      : poster.days.map(day).join('')}`;
  return posterShell(settings, body, poster.legend || [], {
    dense: true, pair: poster.days.length > 1, vasikin: true,
  });
}

/** The יום כיפור sheet: ערב יו"כ, the day, the morning after, and the box of everyday times
 *  that runs from then until סוכות. Same rows as the ראש השנה sheet, so the two read alike.
 *
 *  The box is a rule around three lines, the way it is on the sheets the shul hangs. Its
 *  מעריב list is ten times long, so the times are allowed to wrap inside it rather than
 *  being forced onto one line and squeezing the rest of the sheet. */
/** The box of everyday times that runs from after יו"כ until סוכות.
 *
 *  Its own function because it does not always sit in the same place: at the foot of the
 *  יום כיפור column on that sheet, and across the width of the sheet that carries both
 *  schedules. Same three lines either way. */
function ykAfterBox(poster) {
  // One span per time, and the commas between them come from CSS rather than from here.
  // That is what lets balanceRuns below cut a run in two by moving spans: the separators
  // work themselves out again around the break, where a comma written into the markup would
  // be left stranded at the end of the first line.
  const boxRow = (label, times) => `<p class="poster-row poster-box-row" lang="he">`
    + `<span class="poster-row-label">${escAttr(label)}</span>`
    + `<bdi class="poster-row-times">`
    + times.map((t) => `<span class="poster-t">${timeHtml(t)}</span>`).join('')
    + `</bdi></p>`;
  return `<div class="poster-box">
        <h3 class="poster-box-head" lang="he">${escAttr(YK_TEXT.afterHeading)}</h3>
        ${boxRow(YK_TEXT.after.shacharis, poster.after.shacharis)}
        ${boxRow(YK_TEXT.after.mincha, poster.after.mincha)}
        ${boxRow(YK_TEXT.after.maariv, poster.after.maariv)}
      </div>`;
}

/** Cuts a run of times in the box into two even lines, the shorter one on top, wherever the
 *  run does not fit on one.
 *
 *  Only the narrow sheet needs it: on the portrait pair the box has half a page to work in
 *  and eleven מעריב times will not sit on one line. Left to the browser that wraps, and a
 *  wrap fills the first line and drops whatever is left over, so it came out seven and four
 *  with the remainder hanging under a full line. Halved it reads as one list on two lines.
 *
 *  Measured rather than assumed, so a row is only cut when it is actually too long: שחרית is
 *  six times and fits, and cutting it too would have cost the sheet 19px of the clearance the
 *  key needs at the foot. Which rows wrap is a question about the box's width and the year's
 *  times together, so it is asked of the browser after the sheet is on the page.
 *
 *  Reading the run first and moving afterwards, because the box is sized to its widest line:
 *  cutting one row narrows the box under the row being measured next. */
function balanceRuns(container) {
  /* Any earlier cut is put back before anything is measured, so this can be run twice over the
     same sheet and balance the whole run rather than the half of it that was left behind. The
     סוכות sheet needs that: its runs are measured once at the size they are written at and
     again after fitSukkos has grown the type, which is what decides whether one wraps at all. */
  for (const more of container.querySelectorAll('.poster-run-more')) {
    const run = more.previousElementSibling;
    if (run) while (more.firstChild) run.appendChild(more.firstChild);
    more.remove();
  }
  /* Whether the run got a second line, asked of layout rather than of paint. offsetTop is
     measured before any transform; getClientRects is measured after, and in the run of every
     poster a landscape sheet is turned a quarter turn, which stands the line up on its end
     and gives every time on it a different top. That read as eleven wrapped lines and cut a
     row that was sitting comfortably on one.
     It is the top of each time that is asked, and that only answers honestly where the break
     falls between two of them rather than inside one. A separator drawn as the next time's own
     ::before puts that time's box on the line above with its comma, and only its digits move
     down, so a run whose last time alone wrapped reads as fitting. Every separator on this
     sheet carries a zero width space that belongs to the time in front of it, which is what
     keeps the break between the two: see .poster-run and the box in app.css. */
  const wrapped = (times) => times.length > 1 && times[times.length - 1].offsetTop > times[0].offsetTop;
  const cuts = [];
  for (const run of container.querySelectorAll('.poster-box-row .poster-row-times, .poster-run, .poster-chanukah-run')) {
    // .poster-chanukah-run's own times sit one level deeper now, inside their own dir="ltr"
    // bdi (see chanukahRunLine) rather than as this run's own direct children, so :scope >
    // would find only its label (if any) and miss every time. A plain descendant search
    // still finds exactly one .poster-t per time on the other two, flat, shapes too.
    const times = [...run.querySelectorAll('.poster-t')];
    if (!wrapped(times)) continue;
    /* A run carrying a נץ note cuts right after it rather than at the halfway mark, asked
       for directly on the חנוכה sheet's own merged שחרית row: the note is about the one
       time in front of it (the ותיקין time, or the first מנין a sukkosRow note is paired
       with), and a plain half-and-half cut can leave an ordinary time or two sitting on the
       note's own line for no reason other than where the midpoint happened to fall, while
       the rest of an unrelated run wraps below it. Only applies where something besides the
       note's own paired time actually precedes the note (a row's label, here, is itself a
       .poster-t) - a sukkosRow note has nothing of its own in front of it, so the first
       .poster-t after it is the very time it is paired with, and an index of 0 there is not
       a cut at all; that case falls back to the even split exactly as before, which is what
       already keeps that note beside its own time. */
    const note = run.querySelector('.poster-row-note');
    const afterNote = note
      ? times.findIndex((t) => note.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING)
      : -1;
    const cut = afterNote > 0 ? afterNote : Math.floor(times.length / 2);
    if (cut) cuts.push({ run, rest: times.slice(cut) });
  }
  for (const { run, rest } of cuts) {
    const more = document.createElement('bdi');
    more.className = `${run.className} poster-run-more`;
    more.dir = run.dir || 'ltr';
    for (const t of rest) more.appendChild(t);
    run.after(more);
  }
}

/** The יום כיפור schedule, with or without that box under it. */
function ykBody(poster, { box = true, year = true } = {}) {
  // A row whose times are a list of מנינים is comma separated; a row naming one זמן on two
  // reckonings keeps the slash. Same split the סליחות and ראש השנה sheets already make.
  const rows = (lines) => lines.map((ln) =>
    rhRow(ln.label, ln.times, ln.extra, ln.sub, ln.sep || (ln.list ? ', ' : SLASH))).join('');
  return `
    <h2 class="poster-title" lang="he">${escAttr(YK_TEXT.title)}${year ? ' ' + escAttr(hebrewYear(poster.hebrewYear)) : ''}</h2>
    <div class="poster-rows is-dense">
      <h3 class="poster-day" lang="he">${escAttr(poster.erevHeading)}</h3>
      ${rows(poster.erevLines)}
      <!-- The day's heading says "· שבת" in a year where 10 תשרי is one. Off the poster
           rather than off YK_TEXT, which cannot know the year. -->
      <h3 class="poster-day" lang="he">${escAttr(poster.dayHeading)}</h3>
      ${rows(poster.dayLines)}
      <hr class="poster-divider">
      ${rhRow(poster.nextMorning.label, poster.nextMorning.times, undefined, undefined, ', ')}
      ${box ? ykAfterBox(poster) : ''}
    </div>`;
}

function renderYomKippurPoster(poster, settings) {
  return posterShell(settings, ykBody(poster), poster.legend || [], { dense: true });
}

/** Both schedules on one sheet, in two columns, under one letterhead and one key.
 *
 *  Each column is the sheet's own body, unchanged: the same rows at the same sizes with the
 *  same spacing as that poster prints on its own page, box and all. Nothing is re-worded,
 *  re-laid-out or shrunk to fit.
 *
 *  An earlier version did shrink it, and moved the box of everyday times out to the foot on
 *  the portrait sheet, on the assumption that two schedules could not sit on one page at full
 *  size. Measured, that was not true: side by side at their own 12pt they leave 153px clear
 *  at the foot with no row wrapping. The columns and the header are in .poster-pair in
 *  app.css and there are no type sizes there any more. */
function renderPairPoster(poster, settings, { landscape = false } = {}) {
  const body = `<div class="poster-pair">
      <div class="poster-pair-col">${rhBody(poster.rh, { year: false })}</div>
      <div class="poster-pair-col">${ykBody(poster.yk, { year: false })}</div>
    </div>`;
  return posterShell(settings, body, poster.legend || [], {
    dense: true, pair: true, landscape, chartHead: true,
  });
}

/** One row of the סוכות sheet.
 *
 *  Its own rather than the ראש השנה sheet's rhRow, for one reason: a run of times here is spans
 *  with the slash between them drawn by CSS, not text with a slash written into it. That is
 *  what lets balanceRuns cut a run of five in half when it will not sit on one line, and the
 *  separators sort themselves out around the break. Written as text, a run that wrapped left a
 *  slash hanging at the end of the first line with nothing after it.
 *
 *  It matters here and nowhere else because this is the sheet that sets its own type as large
 *  as the page will take. Held to one line, "1:15 / 1:35 / 1:50 / 2:15 / 3:00" is the widest
 *  thing on the sheet and it alone held the type down: measured, 1.12 with the run unbreakable
 *  against 1.28 with it free to be cut, on a sheet that had a fifth of its height going spare.
 *
 *  Everything else a row can be is the same as the other sheets': a זמן given on both
 *  reckonings is the shared pair of little columns, a row with an explicit separator (the
 *  שמחת תורה מנחה, "מיד אחר מוסף & 5:55") keeps its own text, `extra` is the second label and
 *  time that sits on the same line, and `note` is the bracket that says what a time was worked
 *  from. */
/** Says the row belongs to the one above it and the column break may not come between them.
 *
 *  One line has it: the מעריב after the משנה תורה on הושענא רבה, which has no time of its own
 *  and names the שיעור above it. Cut from it, it opens a column as "מעריב אחר משנה תורה" with
 *  no משנה תורה anywhere near, which reads as a line about nothing. The same trouble the נץ and
 *  its מנין have inside one line, at the size of a block: see splitColumns, which is the one
 *  place that reads this. */
const keepUpAttr = (ln) => (ln.keepUp ? ' data-keep-up="1"' : '');

function sukkosRow(ln) {
  /* The note in brackets, which on this sheet is the נץ the הושענא רבה מנין is worked from.
     Its own isolate, because it is Hebrew with a time inside it.

     Inside the run and in front of the first time, which is the מנין it is about: that מנין is
     thirty six minutes before it and the two are one answer. Written between the label and the
     times it was at the other end of the line. The row is right to left and the times inside it
     read left to right, so the note ended up against the run's right hand edge, which is its
     *last* time: measured, the נץ sat beside the 8:20 with the 6:18 it belongs to at the far
     left of the line. Inside the run it is beside the 6:18 whichever way the line is read,
     which is where the shul's own sheet has it and where the סליחות sheet puts its
     "(יום ה' 6:20)".

     Joined to the first time by a non-breaking space, so the נץ and the מנין it is the נץ for
     can never be split across two lines. See onePageRows for where that showed. */
  const note = ln.note ? `<bdi class="poster-row-note"${timeExplanationAttrs({ header: ln.label, printed: ln.note, times: ln.noteTimes?.map(t => t.trace).filter(Boolean) || [], note: ln.note })}>${escAttr(ln.note)}</bdi>\u00A0` : '';
  const times = !ln.times.length
    ? note
    : isReckoned(ln.times)
      ? note + reckoningPairs(ln.times)
      : ln.sep
        ? `<bdi class="poster-row-times" dir="ltr">${note}${ln.times.map(timeHtml).join(ln.sep)}</bdi>`
        : `<bdi class="poster-row-times poster-run" dir="ltr">${note}${ln.times
          .map((t) => `<span class="poster-t">${timeHtml(t)}</span>`).join('')}</bdi>`;
  const extra = ln.extra
    ? `<span class="poster-row-label poster-row-second">${escAttr(ln.extra.label)}</span>`
      + `<bdi class="poster-row-times" dir="ltr">${ln.extra.times.map(timeHtml).join(SLASH)}</bdi>`
    : '';
  // A label that is not Hebrew is isolated from the row around it. One is: the address the
  // שמחת בית השואבה line carries. A row is set right to left, so "798 vine ave." left to itself
  // came out with the full stop at the front of the line.
  const name = ln.ltrLabel ? `<bdi dir="ltr">${escAttr(ln.label)}</bdi>` : escAttr(ln.label);
  /* `sub` is a word about the מנין rather than a time of its own, and it goes beside the label
     rather than in with the run: the פסח sheet's "מתחילין לומר ותן ברכה" is the one line that
     has one. Its own label span, so it is held off the name in front of it and off the times
     after it by the same gap every other row uses. */
  const sub = ln.sub ? `<span class="poster-row-label">${escAttr(ln.sub)}</span>` : '';
  return `<p class="poster-row${ln.wrap ? ' is-sentence' : ''}"${keepUpAttr(ln)} lang="he">`
    + `<span class="poster-row-label">${name}</span>${sub}${times}${extra}</p>`;
}

/** The סוכות sheet: seven blocks at most, in two columns with a rule between them.
 *
 *  Two columns because a year with a שבת חול המועד and a שבת בראשית runs to forty seven rows,
 *  which is three times what the ראש השנה sheet holds and will not go down one page in a
 *  column. It is also how the sheets the shul hangs are laid out, so this reads like them.
 *
 *  Every block is written into the first column and fitSukkos hands them out between the two
 *  once the browser has said how tall each one is. Where the break falls is a question about
 *  the page rather than about the days, and it moves with the year: the same seven blocks are
 *  four and three in one year and five and two in another. What does not move is their order,
 *  which is the order the days run in and is settled in the builder.
 *
 *  Each block is one element rather than a heading and some loose rows, because that is what
 *  lets a whole block be moved from one column to the other without a heading being left
 *  behind at the foot of the first. */
/* Two sheets are drawn by this: סוכות and פסח, which have the same shape and the same two
   columns. The heading is the poster's own, falling back to סוכות's for the sheet this was
   written for; without that the פסח sheet printed under the word סוכות. */
function renderSukkosPoster(poster, settings) {
  const block = (b) => `<section class="poster-block">
      <h3 class="poster-day" lang="he">${escAttr(b.heading)}</h3>
      ${b.lines.map(sukkosRow).join('')}
    </section>`;
  const body = `
    <h2 class="poster-title" lang="he">${escAttr(poster.title || SK_TEXT.title)} ${escAttr(hebrewYear(poster.hebrewYear))}</h2>
    <div class="poster-pair">
      <div class="poster-pair-col"><div class="poster-rows is-dense">${poster.blocks.map(block).join('')}</div></div>
      <div class="poster-pair-col"><div class="poster-rows is-dense"></div></div>
    </div>`;
  return posterShell(settings, body, poster.legend || [], {
    dense: true, pair: true, chartHead: true, sukkos: true,
  });
}

/** The שמחת בית השואבה sheet: four lines and a rule, at the size a sheet is read from across
 *  a room. Nothing on it is worked out, so nothing here measures anything. */
function renderSukkosShuavaPoster(poster, settings) {
  const t = poster.text;
  const body = `
    <div class="poster-shuava">
      <h2 class="poster-shuava-head" lang="he">${escAttr(t.title)}</h2>
      <p class="poster-shuava-line" lang="he">${escAttr(t.when)} <bdi${timeExplanationAttrs({ header: t.title, printed: t.at, fixed: true })}>${escAttr(t.at)}</bdi></p>
      <p class="poster-shuava-line" dir="ltr">${escAttr(t.where)}</p>
      <hr class="poster-shuava-rule">
      <!-- Where it is, spelled out. This sheet has no key on it and nothing on it is marked,
           so the words are the only thing that can say it; the schedule says it with a star
           instead and prints the name alone. -->
      <h2 class="poster-shuava-head" lang="he">${escAttr(`${t.mishna} ${t.mishnaWhere}`)}</h2>
      <p class="poster-shuava-line" dir="ltr"${timeExplanationAttrs({ header: t.mishna, printed: t.mishnaAt, fixed: true })}>${escAttr(t.mishnaAt)}</p>
      <p class="poster-shuava-line" lang="he">${escAttr(t.mishnaMaariv)}</p>
    </div>`;
  return posterShell(settings, body, poster.legend || []);
}

/** The everyday schedule from after יו"כ to סוכות, given a sheet of its own.
 *
 *  Same times as the box on the יום כיפור sheet, laid out the way the shul hangs this one:
 *  a heading per תפילה and the times under it, broken over two lines so a run of ten does
 *  not have to be set small enough to fit on one. */
function renderAfterYomKippurPoster(poster, settings) {
  // Halved rather than wrapped, so the two lines are even and always break in the same
  // place rather than wherever the width happens to run out.
  const half = (times) => {
    const cut = Math.ceil(times.length / 2);
    return [times.slice(0, cut), times.slice(cut)].filter((r) => r.length);
  };
  const timeLine = (times) =>
    `<p class="poster-set-line" lang="he"><bdi>${times.map(timeHtml).join(', ')}</bdi></p>`;
  const section = (title, times) => `
    <div class="poster-set">
      <h3 class="poster-set-head" lang="he">${escAttr(title)}</h3>
      ${half(times).map(timeLine).join('')}
    </div>`;
  const a = poster.after;
  const body = `
    <h2 class="poster-title" lang="he">${escAttr(YK_TEXT.afterHeading)}</h2>
    <div class="poster-sets">
      ${section(YK_TEXT.afterBig.shacharis, a.shacharis)}
      ${section(YK_TEXT.afterBig.mincha, a.mincha)}
      ${section(YK_TEXT.afterBig.maariv, a.maariv)}
    </div>`;
  return posterShell(settings, body, poster.legend || []);
}

/** The צום גדליה sheet: the same heading-per-תפילה blocks as the sheet above, but the times
 *  are given in the lines the poster hands over rather than halved, because the morning's
 *  two lines are the two the sheet carries and the afternoon is one line of five.
 *
 *  One block is a note rather than a תפילה: the שקיעה, which stands between מנחה and מעריב
 *  with no heading of its own. */
function fastDayBody(poster, title) {
  const asara = title === ASARA_TEXT.title || title === ASARA_TEXT.fridayTitle;
  const timeLine = (times) =>
    `<p class="poster-set-line" lang="he"><bdi dir="ltr">${times.map(timeHtml).join(', ')}</bdi></p>`;
  const sunset = asara && poster.sets.some(s => s.calc === 'maariv')
    ? poster.sets.find(s => s.calc === 'shkia') : null;
  const note = s => `<p class="poster-set-note${asara && s.calc === 'shkia' ? ' is-asara-shkia' : ''}" lang="he">${escAttr(s.note.label)}
        <bdi>${timeHtml({ text: s.note.text, trace: s.note.trace })}</bdi></p>`;
  const section = (s) => (s.note
    ? `<div class="poster-set">${note(s)}</div>`
    : `
    <div class="poster-set">
      <h3 class="poster-set-head" lang="he">${escAttr(s.head)}</h3>
      ${sunset && s.calc === 'maariv' ? note(sunset) : ''}
      ${s.lines.map(timeLine).join('')}
    </div>`);
  return `
    <h2 class="poster-title" lang="he">${escAttr(title)}</h2>
    <div class="poster-sets">${poster.sets.filter(s => s !== sunset).map(section).join('')}</div>`;
}

function tzomGedaliaBody(poster) {
  return fastDayBody(poster, TZG_TEXT.title);
}

function renderTzomGedaliaPoster(poster, settings) {
  return posterShell(settings, tzomGedaliaBody(poster), poster.legend || []);
}

function renderAsaraBTevesPoster(poster, settings) {
  return posterShell(settings, fastDayBody(poster, poster.title), poster.legend || []);
}

/** One line of times, as a run `balanceRuns` can measure and cut evenly in two if it does
 *  not fit on one - the same mechanism the יום כיפור after-box uses, with the comma this
 *  sheet's own lists want rather than that box's own room-per-line shape. See app.css's
 *  .poster-chanukah-run rule and balanceRuns's own selector.
 *
 *  `label`, where a row has one, is the run's own first item too rather than text set in
 *  front of it, so a label long enough to need it (Rosh Chodesh's own) is part of what
 *  balanceRuns measures and can be cut evenly along with the times after it, not a fixed
 *  width the run's own share of the line has to fit around.
 *
 *  `timesInnerHtml` sits in a second, nested `dir="ltr"` bdi of its own, the same way every
 *  other poster's own list of times already does (rhRow, the יום כיפור after-box) - this one
 *  needed it more than they do and did not have it. A label sharing the *same* bidi run as
 *  the times gives that run a strong Hebrew character of its own, so the browser's own
 *  auto-direction read the whole run right to left and printed the times backwards: last
 *  time nearest the label, first time run off the far end. A line with no label never
 *  showed it - digits alone default to ltr with nothing to override - which is why שחרית's
 *  own two labelled rows read backwards while מנחה and מעריב beneath them, labelless,
 *  already read correctly. Measured directly before this: ראש חודש's own line read 8:40,
 *  8:20*, 8:05 … down to the label, the reverse of the order a reader wants. */
function chanukahLineHtml(label, timesInnerHtml, lineClass) {
  return `<p class="poster-set-line${lineClass ? ` ${lineClass}` : ''}" lang="he">`
    + `<bdi class="poster-chanukah-run">`
    + (label ? `<span class="poster-t"><strong>${escAttr(label)}</strong></span>` : '')
    + `<bdi class="poster-row-times" dir="ltr">`
    + timesInnerHtml
    + `</bdi>`
    + `</bdi></p>`;
}

/** A plain list of cells, no in-between time and no נץ note - every line on this sheet
 *  that is not שחרית (מנחה, מעריב, the ערב שבת menu) still just prints its cells. */
const chanukahRunLine = (cells, label) => chanukahLineHtml(label,
  cells.map((c) => `<span class="poster-t">${timeHtml(c)}</span>`).join(''));

/** Every שחרית row's own times, the group's own in-between ותיקין time first (see
 *  combineShacharisRows's own `vasikin`, chanukahVasikinBetween), then the row's ordinary,
 *  fixed times - the ותיקין time's own `.poster-t` sits right next to the first ordinary
 *  one's, so the sheet's own `.poster-t + .poster-t::before` rule draws the comma between
 *  them the same as it draws every other comma on this sheet, on every row alike now that
 *  the נץ note (see netzLineHtml) is its own line below rather than sharing this one. */
function vasikinLine(row) {
  const { time } = row.vasikin;
  const rest = row.cells.slice(1).map((c) => `<span class="poster-t">${timeHtml(c)}</span>`).join('');
  return `<span class="poster-t">${timeHtml({ text: time, trace: row.vasikin.trace })}</span>${rest}`;
}

/** One group's own list of נץ times, each carrying its own "יום X" above it, asked for
 *  directly the first time this was built: a group's own label ("יום א' ב' ג' ד'") already
 *  says which days share the row, and a reader working out which נץ belongs to which day
 *  had to count slashes against it rather than read the day off the time itself. "יום"
 *  repeats before every time rather than once over the whole list, asked for directly after
 *  a bare letter - the row's own label already says "יום" once over several letters, and a
 *  reader short of that context seeing a bare "א'" over a time had no word telling them it
 *  was a day at all. The letter is its own `<bdi>`, the same isolation every mark on this
 *  sheet near a digit already gets - a bare Hebrew character sitting loose beside a time is
 *  exactly the shape that has turned a run backwards elsewhere on this sheet, so it is
 *  never trusted plain beside a digit here either, small as it is.
 *
 *  No slash between one entry and the next, asked for directly once every entry carried its
 *  own "יום X": the slash was there to tell entries apart, and a label over every time does
 *  that job better than a mark between them does. The gap it leaves is `.poster-netz-day +
 *  .poster-netz-day` in app.css rather than a joined string, so the day and its time stay
 *  one span - a space joined into the string here would sit between the two bdi and could
 *  be read as part of either one. */
function netzDaysHtml(netzDays) {
  return netzDays.map(({ time, letters, trace }) => {
    const label = `יום ${letters.map((l) => `${l}'`).join('/')}`;
    return `<span class="poster-netz-day"><bdi class="poster-netz-day-label">${escAttr(label)}</bdi><bdi dir="ltr">${timeHtml({ text: time, trace })}</bdi></span>`;
  }).join('');
}

/** One שחרית row, label over times: the label (combineShacharisRows's own `row.label`,
 *  "ראש חודש יום ג' ד'" or "יום א' ב' ג' ד'") on its own line, the row's own times under it
 *  (vasikinLine). The row's own נץ note, if it has one, is not here - it moved into
 *  שחרית's own box as its own lines, see netzBlockLines, asked for directly once the two
 *  had to be found one under the other; this is back to the label-and-times shape the row
 *  had before that note existed at all. */
function shacharisRunLines(row) {
  return chanukahLineHtml(row.label, '') + chanukahLineHtml(null, vasikinLine(row));
}

/** The שחרית block's own נץ lines, one per row that needed נץ to explain its own ותיקין
 *  time, in the same order as the rows themselves. Part of שחרית's own box, asked for
 *  directly - not a section of its own the way מנחה and מעריב are, so it opens with a
 *  label line the same weight as a row's own ("ראש חודש...") rather than a full underlined
 *  poster-set-head, and sits inside שחרית's own div rather than closing it and opening
 *  another.
 *
 *  Both the label and the lines under it carry `poster-netz-line` (see its own rule in
 *  app.css), smaller than the rest of the block and centered like every other line here -
 *  asked for directly, after flush left: these read as a reference under the row's own
 *  times, not a second times line the same weight as the first. */
function netzBlockLines(poster) {
  const rows = poster.shacharisRows.filter((row) => row.vasikin.netzDays);
  if (!rows.length) return '';
  return chanukahLineHtml(CH_TEXT.netz, '', 'poster-netz-line')
    + rows.map((row) => chanukahLineHtml(null, netzDaysHtml(row.vasikin.netzDays), 'poster-netz-line')).join('');
}

/** The חנוכה sheet: one row per combined morning (see `combineShacharisRows`), then the
 *  standing weekday מנחה and מעריב, then the one ערב שבת block (see `combineErevShabbos`)
 *  the eight days work out to, whether that is one Friday or two. */
function chanukahBody(poster) {
  const timeLine = (times) => chanukahRunLine(times.map(toCell));
  const section = (head, inner) => `
    <div class="poster-set">
      <h3 class="poster-set-head" lang="he">${escAttr(head)}</h3>
      ${inner}
    </div>`;
  const sections = [
    section(CH_TEXT.shacharis, poster.shacharisRows.map(shacharisRunLines).join('') + netzBlockLines(poster)),
    section(CH_TEXT.mincha, timeLine(poster.weekdayMincha)
      + poster.sundayMinchaRows.map(row => chanukahRunLine(row.times, row.label)).join('')),
    poster.erevShabbos ? section(poster.erevShabbos.title, chanukahRunLine(poster.erevShabbos.cells)) : '',
    section(CH_TEXT.maariv, timeLine(poster.maariv)),
  ].filter(Boolean);
  return `
    <h2 class="poster-title" lang="he">${escAttr(CH_TEXT.title)}</h2>
    <div class="poster-sets">${sections.join('')}</div>`;
}

function renderChanukahPoster(poster, settings) {
  return posterShell(settings, chanukahBody(poster), poster.legend || [], { chanukah: true });
}

const HALF_PAGE_POSTERS = new Set(['chanukah', 'asarabteves', 'shivaasartammuz', 'slichos', 'tzomgedalia', 'afteryk']);
const halfPageSection = (title, rows, { dayHeading = false } = {}) => `<section class="onepage-sec">
  <h3 class="onepage-sec-head${dayHeading ? ' is-day-heading' : ''}" lang="he">${escAttr(title)}</h3>${rows}</section>`;

function halfPageShell(poster, settings, title, sections, { asara = false, chanukah = false, shacharis = false, small = false, dates = '', standalone = false, asaraShacharis = 'compact' } = {}) {
  const heading = `<h2 class="onepage-title" lang="he">${escAttr(title)} ${escAttr(hebrewYear(poster.hebrewYear))}</h2>`;
  const schedule = `${dates}<div class="halfpage-body${asara ? ' is-asara' : ''}${chanukah ? ' is-chanukah' : ''}${shacharis ? ' is-shacharis' : ''}${small ? ' is-small-schedule' : ''}">${sections}</div>`;
  const body = `<div class="halfpage-content">${heading}${schedule}</div>`;
  // Put the shul's name and street address on separate lines on the morning handouts.
  const address = String(settings.footerAddress || '').trim().replace(/\s+(?=\d)/, '\n');
  const legend = shacharis ? (address ? [{ dir: 'ltr', text: address }] : [])
    : [...(poster.legend || []), { dir: 'ltr', text: ONEPAGE_TEXT.rounded }];
  const html = posterShell(settings, body, legend, { onepage: true, chartHead: true, halfpage: true, shacharis,
    asara: title === ASARA_TEXT.title || title === ASARA_TEXT.fridayTitle,
    asaraDetailed: asara && asaraShacharis === 'locations' });
  if (standalone) return html;
  return `<div class="poster-half-sheet${chosenCopiesPerPage === 2 ? ' is-two-copies' : ''}">${html.repeat(chosenCopiesPerPage)}</div>`;
}

/** A handout on half a Letter sheet. Keep the morning groups together and put their
 *  sunrise references in one strip, rather than spending a table row on each day. */
function renderHalfChanukahPoster(poster, settings, options = {}) {
  const sections = ONEPAGE_SECTIONS.chanukah(poster);
  const morning = sections[0];
  const netz = poster.shacharisRows.flatMap((row) => row.vasikin.netzDays || []);
  const sectionsHtml = halfPageSection(morning.title, morning.rows.filter((row) => !row.label.startsWith(CH_TEXT.netz)).map(onePageRows).join('')
        + (netz.length ? `<div class="halfpage-netz"><strong lang="he">${escAttr(CH_TEXT.netz)}</strong>
          <bdi dir="ltr">${netzDaysHtml(netz)}</bdi></div>` : ''))
    + sections.slice(1).map((s) => halfPageSection(s.title, s.rows.map((row) => onePageRows({ ...row,
      label: row.label === s.title ? '' : row.label })).join(''))).join('');
  return halfPageShell(poster, settings, CH_TEXT.title, sectionsHtml, { chanukah: true, ...options });
}

function renderHalfAsaraBTevesPoster(poster, settings, options = {}) {
  const detailed = options.asaraShacharis === 'locations';
  const asara = poster.title === ASARA_TEXT.title || poster.title === ASARA_TEXT.fridayTitle;
  const sections = [];
  let notes = [];
  for (const s of poster.sets) {
    if (s.note) {
      notes.push(`<div class="halfpage-zman${asara && s.calc === 'shkia' ? ' is-asara-shkia' : ''}" lang="he"><span>${escAttr(s.note.label)}</span>
        <bdi dir="ltr">${timeHtml({ text: s.note.text, trace: s.note.trace })}</bdi></div>`);
    } else {
      const rows = detailed && s.calc === 'shacharis'
        ? shacharisRowsHtml(shacharisRoomRows(s.lines.flat()))
        : s.lines.map(times => onePageRows({ label: '', times })).join('');
      const sunsetUnderMaariv = asara && s.calc === 'maariv' && notes.length;
      const section = halfPageSection(s.head, sunsetUnderMaariv
        ? `<div class="asara-maariv-times">${notes.join('')}${rows}</div>` : rows);
      // Asara's sunset belongs below the Maariv heading, followed by its minyan times.
      sections.push(notes.length && !sunsetUnderMaariv ? `<div class="asara-block">${notes.join('')}${section}</div>` : section);
      notes = [];
    }
  }
  // On Friday, candle lighting and sunset stay together below Mincha.
  if (notes.length) sections.push(`<div class="asara-block">${notes.join('')}</div>`);
  const later = poster.sets.filter(set => set.calc !== 'shacharis').flatMap(set => set.lines?.flat() || []);
  const stars = ['*', '**'].filter(mark => later.some(time => time.mark === mark));
  const legend = detailed ? [
    ...poster.legend.filter(line => line.dir !== 'rtl'),
    ...(stars.length ? [{ dir: 'rtl', text: stars.map(mark => mark === '*' ? '*בעזרת נשים' : '**באולם השמחות').join(' ') }] : []),
  ] : poster.legend;
  const content = detailed ? `<div class="asara-detailed-sections">${sections.join('')}</div>` : sections.join('');
  return halfPageShell({ ...poster, legend }, settings, poster.title, content, {
    asara: true, dates: shacharisDaysHtml([poster.span.from], settings), ...options,
  });
}

function renderHalfSchedulePoster(poster, key, settings, options = {}) {
  if (key === 'chanukah') return renderHalfChanukahPoster(poster, settings, options);
  if (key === 'asarabteves' || key === 'shivaasartammuz') return renderHalfAsaraBTevesPoster(poster, settings, options);
  if (key === 'tzomgedalia') return renderHalfAsaraBTevesPoster({ ...poster, title: TZG_TEXT.title }, settings, options);
  const sections = key === 'slichos'
    ? poster.rows.map(row => oneSection(row.label, [{ ...row, label: '' }]))
    : ['shacharis', 'mincha', 'maariv'].map(tefillah => oneSection(YK_TEXT.afterBig[tefillah], [{ label: '', times: poster.after[tefillah] }]));
  return halfPageShell(poster, settings, key === 'slichos' ? SLICHOS_TEXT.title : YK_TEXT.afterHeading,
    sections.map(section => halfPageSection(section.title, section.rows.map(onePageRows).join(''), { dayHeading: key === 'slichos' })).join(''), { small: true, ...options });
}

function shacharisRowsHtml(rows) {
  return rows.map(row => `<div class="onepage-row shacharis-handout-row">
    <div class="shacharis-handout-run">
      <div class="shacharis-handout-location" dir="rtl">
        <bdi class="shacharis-handout-room" lang="he">${escAttr(row.room)}</bdi>
        ${row.timeNote ? `<span class="shacharis-handout-separator" aria-hidden="true">&middot;</span><bdi class="shacharis-handout-note" lang="he">${escAttr(row.timeNote)}</bdi>` : ''}
      </div>
      <bdi class="shacharis-handout-time" dir="ltr">${timeHtml({ ...row, mark: '', underlined: false, timeNote: null })}</bdi>
    </div>
  </div>`).join('');
}

function shacharisDaysHtml(days, settings) {
  const groups = shacharisDayGroups(days, settings, posterTables);
  const label = groups.map(group => group.label).join(' · ו');
  return `<div class="shacharis-handout-dates" dir="rtl">
    <div class="shacharis-handout-date" data-dates="${days.map(serial => dateFromSerial(serial).toISOString().slice(0, 10)).join(' ')}"><div lang="he">${escAttr(label)}</div></div>
  </div>`;
}

/** The same compact half-sheet as the complete schedules, with rooms beside each time. */
function renderShacharisHandout(poster, settings, options = {}) {
  const rows = shacharisRowsHtml(poster.rows);
  const days = poster.dayLabel && !poster.showDates ? `<div class="shacharis-handout-days" lang="he">${escAttr(poster.dayLabel)}</div>` : '';
  const dates = poster.showDates ? shacharisDaysHtml(poster.days, settings) : '';
  return halfPageShell(poster, settings, poster.title, halfPageSection(poster.subtitle, days + rows), { shacharis: true, dates, ...options });
}

/** סליחות and צום גדליה on one sheet, the same two columns under the same header as the
 *  ראש השנה and יום כיפור one.
 *
 *  Same rule: each column is that poster's own body at its own size, with nothing changed
 *  about either of them. These two carry about a third of what ראש השנה and יום כיפור do, so
 *  there is room over in both directions. */
function renderSlichosTzomPoster(poster, settings, { landscape = false } = {}) {
  const body = `<div class="poster-pair">
      <div class="poster-pair-col">${slichosBody(poster.slichos)}</div>
      <div class="poster-pair-col">${tzomGedaliaBody(poster.tzom)}</div>
    </div>`;
  return posterShell(settings, body, poster.legend || [], {
    dense: true, pair: true, landscape, chartHead: true,
  });
}

/* --- Everything on one page ------------------------------------------------------------
   The same yomim noraim the run prints as eight sheets, set as one: two columns of blocks,
   each block a name over a list of label-and-times rows, read down the right-hand column and
   then down the left. It answers a different question from the run. The run is what goes on
   the wall, a sheet per occasion at the size a sheet is read from across a room; this is the
   whole season at a glance, for a hand or a fridge.

   Nothing here works out a time. Every block is a schedule one of the posters has already
   built, taken apart into rows and set small: the same builders, the same settings, the same
   marks. So a time can never differ between the wall and this, and a fix to a poster is a fix
   to this sheet without anything being said here.

   Which blocks and in what order comes from the posters themselves, in the order
   postersByDate puts them, so the year where צום גדליה falls behind שבת שובה comes out in the
   order the days actually run. A poster this table has no entry for is left out rather than
   guessed at. */
const ONEPAGE_TEXT = {
  title: 'ימים נוראים',
  /* The last line of the key, under the marks. Not a mark and not about this sheet's own
     arithmetic: every printed time on it is a whole minute where the זמן behind it carries
     seconds, and the shul asks that people take two minutes off rather than read the printed
     minute as exact.
     Written left to right and given no lang: it is an English sentence with one Hebrew word
     in it, the same shape as the underline line above it, and calling the whole line Hebrew
     would have a screen reader say the English in a Hebrew voice. See hebrewLang in util.js,
     which makes the same judgement about the same kind of line. */
  rounded: 'All zmanim are rounded off. Please be מחמיר two minutes.',
};

/** How many times go on one line before the run is cut in two.
 *
 *  Cut in half rather than left to wrap, the same as the box on the יום כיפור sheet: a wrap
 *  fills the first line and drops the remainder, so twelve times came out as eight and four
 *  with a short line hanging under a full one. Halved, it reads as one list on two lines, and
 *  the shorter half goes on top, which is the way round the shul asked for on that box.
 *
 *  Four, so that every run of מנינים on the sheet is cut and none is left long. It started at
 *  six, which was the number that stopped a row being wider than its column: the מנחה and
 *  מעריב after יו"כ are twelve times each and came out 430px wide in a 348px column, hanging
 *  across the column rule. That fixed the overflow and left the סליחות rows, five and six
 *  times each, on one line beside them, which reads as two different sheets in one column.
 *
 *  Cutting those too costs height, which is what the type is set against: at 1.3 leading it
 *  took the sheet from 98% to 85%. The leading went to 1.2 and the row padding to 0.014in to
 *  pay for it, measured back at 95%, so the whole sheet is cut the same way for about half a
 *  point of type. */
const ONEPAGE_PER_LINE = 4;

/** Cuts every long run of times on the sheet into lines of about the same width.
 *
 *  Where the cut goes is a question about width, not about how many times there are. Six
 *  times split three and three is even only if all six are the same width, and they are not:
 *  a time carrying ** is wider than a bare one, and an underlined 10:30 is wider than 7:00.
 *  Three and three came out with one line visibly longer than the other. So every cut is
 *  tried and the one that leaves the wider line narrowest wins.
 *
 *  Measured after the sheet is on the page, the same as balanceRuns, because the answer is
 *  about what the browser actually drew. offsetWidth rather than a rect: a phone shrinks the
 *  whole sheet with zoom, and a rect read under that is in screen pixels.
 *
 *  It runs before the type is fitted, and the answer holds through the fit: every time on the
 *  line scales by the same factor, so the widths keep their proportions and the best cut stays
 *  the best cut.
 *
 *  The separators come from CSS rather than from the markup, which is what lets a time be
 *  moved to the second line and the slashes work themselves out around the break. A slash
 *  written into the markup would be left stranded at the end of the first line. Same trick,
 *  and the same reason, as the box on the יום כיפור sheet. */
/** Where to cut a run of the given widths into `lines` lines so the widest line is as narrow
 *  as it can be, as a list of indices to break at.
 *
 *  Every split is tried rather than the run divided evenly, because the times are not the same
 *  width: one carrying ** is wider than a bare one and an underlined 10:30 is wider than 7:00.
 *  Small enough to do exhaustively (a dozen times over three lines), and memoised on where the
 *  line starts and how many are left so it stays that way if a run ever gets longer.
 *
 *  `lead` is the width of anything already on the first line before the times, which on this
 *  sheet is the note in brackets some rows carry. */
function evenCuts(wide, lead, lines) {
  const memo = new Map();
  const go = (from, left) => {
    if (left === 1) {
      return { worst: wide.slice(from).reduce((a, x) => a + x, from === 0 ? lead : 0), cuts: [] };
    }
    const key = `${from}:${left}`;
    if (memo.has(key)) return memo.get(key);
    let best = null;
    let head = from === 0 ? lead : 0;
    for (let i = from; i <= wide.length - left; i++) {
      head += wide[i];
      const rest = go(i + 1, left - 1);
      const worst = Math.max(head, rest.worst);
      // Strictly narrower to win, so a tie leaves the cut where it already is, which is the
      // earlier one: fewer on the top line, the way round the shul asked for on the box.
      if (!best || worst < best.worst) best = { worst, cuts: [i + 1, ...rest.cuts] };
    }
    memo.set(key, best);
    return best;
  };
  return go(0, lines).cuts;
}

function balanceOnePageTimes(container) {
  for (const run of container.querySelectorAll('.onepage-line')) {
    const times = [...run.querySelectorAll(':scope > .onepage-t')];
    if (times.length <= ONEPAGE_PER_LINE) continue;
    const wide = times.map((t) => t.offsetWidth);
    /* The note at the head of the run counts towards the first line, because it is on it.
       Left out, the two סליחות rows carrying one came out 180px against 109px: the note is
       79px of that first line and the cut was being chosen as though it were not there.

       Its own width and nothing else. Taking the gap as well, by the distance from the note's
       left edge to the first time's, looked more exact and was wrong: the run is measured
       before it is cut, so it is still wrapping, and a first time that has wrapped to the
       next visual line reports the same offsetLeft as the note above it. That read as no note
       at all, and the row with the widest note of the lot was the one it went wrong on. The
       space between them is about 3px and is not worth a second measurement. */
    const note = run.querySelector(':scope > .onepage-note');
    const lead = note ? note.offsetWidth : 0;
    /* How many lines, from how many times there are rather than from how wide the column is.
       The column's width is the one thing that does not change when the type is fitted: the
       sheet grows its type and the columns stay where they are, so a count taken off the room
       would be right at the size the sheet was written at and wrong at the size it prints at,
       and the fit cannot be asked first because how tall a run is is what it is fitting. Four
       to a line, which is the same number this sheet already calls long.
       It is the חול המועד מעריב that made this more than one cut: eleven and twelve times cut
       in half is six to a line, which ran to the column rule and past it. */
    const lines = Math.ceil(times.length / ONEPAGE_PER_LINE);
    const cuts = evenCuts(wide, lead, lines);
    // The times before the first cut stay where they are; each cut after that is a line of its
    // own, put after the one before it so the run reads down the rows in order.
    let last = run;
    cuts.forEach((from, k) => {
      const more = document.createElement('bdi');
      more.className = 'onepage-line';
      more.dir = 'ltr';
      for (const t of times.slice(from, k + 1 < cuts.length ? cuts[k + 1] : times.length)) more.appendChild(t);
      last.after(more);
      last = more;
    });
  }
}

/** A block: a name and its rows. Rows are the poster's own line shape, `{ label, times }`
 *  with the same optional `sub`, `extra`, `note` and `sep` the sheets already use, so a row
 *  can be handed straight over from a poster without being rebuilt. */
const oneSection = (title, rows) => ({ title, rows });

/** A day block's heading with the yom tov named in it: "יום א' ראש השנה", "יום ב' סוכות".
 *
 *  Only on this sheet. A sheet of its own is headed ראש השנה or סוכות and the days sit under
 *  it, so naming the yom tov again on every block would be the same word four times down one
 *  page. Here the sheet is the whole season, and two of its occasions have a יום א' and a
 *  יום ב': under one title reading ימים נוראים, "יום א'" says nothing about which.
 *
 *  The name goes after the day and before anything else the heading carries, so a Shabbos or
 *  an עירוב תבשילין still reads last: "יום א' ראש השנה · שבת". Off the same separator the
 *  headings are built with, and only where the first piece is exactly one of the day names,
 *  so שבת חול המועד, הושענא רבה and the rest are left as they are. */
const namedDay = (heading, yomtov, days, sep) => {
  const parts = String(heading).split(sep);
  return days.includes(parts[0]) ? [`${parts[0]} ${yomtov}`, ...parts.slice(1)].join(sep) : heading;
};
const onePlain = (text, trace = null, explanation = '') => [{ text, underlined: false, mark: '', trace, explanation }];

/** One poster's schedule, cut into the blocks this sheet stacks. Keyed by the poster's own
 *  key, so adding a poster to the run and adding it here are the same word twice and a
 *  poster with no entry simply does not appear. */
const ONEPAGE_SECTIONS = {
  talumatar: p => [oneSection('', [
    { label: TAL_UMATAR_TEXT.starting, times: onePlain(p.nightLabel), note: p.hebrewNight },
    { label: TAL_UMATAR_TEXT.title, times: [] },
  ])],
  /* Less the three lines that are a whole block further down this same sheet, and less
     עשי"ת, which is a block of its own placed by date below. The סליחות sheet on its own keeps
     all of them: it is hung alone and has to say what happens on every morning it covers. */
  slichos: (p) => [oneSection(SLICHOS_TEXT.title, p.rows.filter(
    (r) => !SLICHOS_ELSEWHERE.includes(r.label) && !SLICHOS_MOVED.includes(r.label)))],
  roshhashana: (p) => [
    /* The day in the label as well as in the heading is the same word twice on two lines
       running, so under a block that is already named these are סליחות and מנחה. Off the
       poster's own rows, so the עירוב row is on this sheet exactly when it is on the other. */
    oneSection(p.erevHeading || RH_TEXT.erevHeading, p.erevLines.map((ln) => ({
      ...ln,
      label: ln.label === RH_TEXT.slichos.label ? RH_TEXT.slichos.short
        : ln.label === RH_TEXT.erevMincha.label ? RH_TEXT.erevMincha.short : ln.label,
    }))),
    ...p.blocks.map((b) => oneSection(
      namedDay(b.heading, RH_TEXT.title, RH_TEXT.day, RH_TEXT.daySep), b.lines)),
  ],
  tzomgedalia: (p) => [oneSection(TZG_TEXT.title, p.sets.map((s) => (s.note
    // The שקיעה, which stands between מנחה and מעריב with no מנין of its own. On the sheet
    // of its own it is a line without a heading; here every line has a label already, so it
    // is a row like the rest.
    ? { label: s.note.label, times: onePlain(s.note.text, s.note.trace) }
    : { label: s.head, times: s.lines.flat() })))],
  asarabteves: (p) => [oneSection(p.title, p.sets.map(s => s.note
    ? { label: s.note.label, times: onePlain(s.note.text, s.note.trace) }
    : { label: s.head, times: s.lines.flat() }))],
  shivaasartammuz: (p) => ONEPAGE_SECTIONS.asarabteves(p),
  shuva: (p) => [oneSection(SHUVA_TEXT.heading, [
    // The announcement itself is not on this sheet. Given a page of its own it is three lines
    // of 24pt down the middle of the sheet; as a row it was a sentence lying across a
    // timetable, and it says nothing the heading over it and the word דרשה do not.
    { label: SHUVA_TEXT.drashaLabel, times: p.drasha ? onePlain(p.drasha, p.drashaTrace, p.explanation) : [] },
    { label: SHUVA_TEXT.minchaLabel, times: p.mincha },
  ])],
  yomkippur: (p) => [
    oneSection(p.erevHeading, p.erevLines),
    oneSection(p.dayHeading, p.dayLines),
    // The morning after names its own day ("שחרית יום ג'"), so the block is named for it and
    // the row inside says only which תפילה it is.
    oneSection(p.nextMorning.label, [{ label: YK_TEXT.shacharis.label, times: p.nextMorning.times }]),
  ],
  // Paired posters use these same compact rows under New design. Keep the paired
  // Selichos sheet complete, since the rest of the occasion is not on this page.
  pair: (p) => [...ONEPAGE_SECTIONS.roshhashana(p.rh), ...ONEPAGE_SECTIONS.yomkippur(p.yk), ...ONEPAGE_SECTIONS.afteryk(p.yk)],
  slichostzom: (p) => [oneSection(SLICHOS_TEXT.title, p.slichos.rows), ...ONEPAGE_SECTIONS.tzomgedalia(p.tzom)],
  /* Every block on this sheet is its own name, on both occasions. They used to carry the yom
     tov in front of them, "ראש השנה - יום א'", because one sheet holds two of them and "יום א'"
     alone does not say which; but the blocks run in date order and each yom tov opens with its
     own ערב, so the day above says which as well as the label did, and the shul asked for the
     names on their own. */
  sukkos: (p) => p.blocks.map((b) => oneSection(
    namedDay(b.heading, SK_TEXT.title, [SK_TEXT.day1, SK_TEXT.day2], SK_TEXT.daySep), b.lines)),
  /* פסח, the same way: one block a section, in the order the days run. Its own builder has
     already sorted them, and the day headings take the yom tov's name here for the same reason
     the סוכות ones do. */
  pesach: (p) => p.blocks.map((b) => oneSection(
    namedDay(b.heading, PS_TEXT.title, [PS_TEXT.day1, PS_TEXT.day2], PS_TEXT.daySep), b.lines)),
  /* No entry for the שמחת בית השואבה sheet, and that is deliberate rather than a gap: both
     halves of it are on the סוכות sheet's own blocks now, the evening under יום ב' and the
     משנה תורה under הושענא רבה, so a section here would put them on this sheet twice. */
  afteryk: (p) => [oneSection(YK_TEXT.afterHeading, [
    { label: YK_TEXT.afterBig.shacharis, times: p.after.shacharis },
    { label: YK_TEXT.afterBig.mincha, times: p.after.mincha },
    { label: YK_TEXT.afterBig.maariv, times: p.after.maariv },
  ])],
  /* The same sections chanukahBody draws on the sheet of its own (see posters/chanukah.js):
     one or two combined mornings with their own נץ note where a day needed it, the standing
     weekday מנחה, מעריב, and the one ערב שבת block the eight days work out to (sometimes two
     Fridays merged into one). Missing before this, not merely unlisted: a poster with no
     entry here is left off the sheet silently (see the table's own note above), and חנוכה had
     none, so "All on one" for חנוכה printed a header and a footer with nothing between them.
     Nothing here works out a time, same as every other entry: these are the poster's own
     rows, cut to this sheet's shape.
     Each שחרית row's own ותיקין time (vasikin) stands in for its first, merged cell exactly the
     way the full sheet's own vasikinLine draws it: that one position is never the group's own
     agreed time the way every other position is, so it cannot be read off row.cells[0] along
     with the rest. */
  chanukah: (p) => {
    const shacharisRow = (row) => ({
      label: row.label,
      times: [{ text: row.vasikin.time, underlined: false, mark: '', trace: row.vasikin.trace }, ...row.cells.slice(1)],
    });
    // One row per day the row's own ותיקין time needed נץ to explain it (netzBlockLines'
    // own rows, on the full sheet), each day labelled rather than run together the way the
    // full sheet's own netzDaysHtml sets them under one heading - this sheet's own row
    // shape has no room for a label over every time, only one label a row.
    const netzRows = (row) => (row.vasikin.netzDays || []).map(({ time, letters, trace }) => ({
      label: `${CH_TEXT.netz} יום ${letters.map((l) => `${l}'`).join('/')}`,
      times: [{ text: time, underlined: false, mark: '', trace }],
    }));
    const oneLine = (label, times) => oneSection(label, [{ label, times }]);
    const sections = [
      oneSection(CH_TEXT.shacharis, p.shacharisRows.flatMap((row) => [shacharisRow(row), ...netzRows(row)])),
      oneSection(CH_TEXT.mincha, p.minchaRows),
      oneLine(CH_TEXT.maariv, p.maariv.map(toCell)),
    ];
    return sections;
  },
};

/** One row: the name on the right, the times on the left, the way a timetable is read.
 *
 *  `extra` becomes a row of its own rather than riding on the end of this one. On a full
 *  sheet המלך sits beside שחרית because there is a page of width to put it in; in a column
 *  an inch and a half wide the pair wraps and the second label ends up under the times it
 *  does not belong to. */
function onePageRows(r) {
  /* `ltrLabel` for a name that is not Hebrew and has to be isolated from the row around it.
     One row has one: the address on the שמחת בית השואבה sheet. A row is set right to left, so
     "798 vine ave." left to itself came out with the full stop at the front of the line. */
  const name = r.ltrLabel ? `<bdi dir="ltr">${escAttr(r.label)}</bdi>` : escAttr(r.label);
  const label = `<span class="onepage-label"${hebrewLang(r.label)}>${name}`
    + `${r.sub ? ` <span class="onepage-sub">${escAttr(r.sub)}</span>` : ''}</span>`;
  /* A list of מנינים and a זמן given two ways are both slash separated here. The full sheets
     tell them apart with commas because they have the room to; at this size the comma and
     the digits either side of it close up into one run and the slash is what keeps them
     apart.

     A run long enough to be cut in two is written as one span a time with the slashes coming
     from CSS, so balanceOnePageTimes can move a span and have the separators work themselves
     out around the break. A short run keeps its slashes in the markup and can carry its own
     separator: the only row that does is קידוש לבנה, whose two answers are joined by an &,
     and two answers are never cut. */
  const long = r.times.length > ONEPAGE_PER_LINE;
  const sep = r.sep || SLASH;
  /* The note and the time it is about are one unbreakable pair, joined by a non-breaking
     space. They are two boxes with a space between them, and a column an inch and a half wide
     broke at that space: the הושענא רבה row came out with "(נץ 6:54)" alone on one line and the
     6:18 it is the נץ for on the next, which reads as a line about nothing. */
  const note = r.note ? `<bdi class="onepage-note"${timeExplanationAttrs({ header: r.label, printed: r.note, times: r.noteTimes?.map(t => t.trace).filter(Boolean) || [], note: r.note })}>${escAttr(r.note)}</bdi>\u00A0` : '';
  // dir="ltr" said out loud, not left to a bdi's dir="auto": times are digits, which are not
  // strong characters, so a note's Hebrew would otherwise turn the whole run around.
  //
  // The note goes on the first line, against the first time, which is the time it is about:
  // it says that מנין runs five minutes earlier on the days it names. The sheets it comes
  // off put it there for the same reason.
  const body = long
    ? r.times.map((t) => `<span class="onepage-t">${timeHtml(t)}</span>`).join('')
    : r.times.map(timeHtml).join(sep);
  /* A row whose times are one זמן given two ways is two lines tall: the reckoning's name sits
     over each time. Marked so the sheet can set its name against the middle of that pair
     rather than against the times' own line, which is where a baseline puts it. See
     .onepage-row.is-pairs in app.css. */
  const pairs = isReckoned(r.times);
  const times = pairs
    ? `<div class="onepage-times">${reckoningPairs(r.times)}</div>`
    : r.times.length || note
      ? `<div class="onepage-times"><bdi class="onepage-line" dir="ltr">${note}${body}</bdi></div>`
      : '';
  return `<div class="onepage-row${pairs ? ' is-pairs' : ''}"${keepUpAttr(r)}>${label}${times}</div>`
    + (r.extra ? onePageRows({ label: r.extra.label, times: r.extra.times }) : '');
}

/** The whole season on one sheet.
 *
 *  Two columns by CSS rather than by handing blocks out between two boxes here. The browser
 *  balances them, which means a year that runs long or short does not need this file to know
 *  about it, and the blocks stay in one list in date order however they fall. Columns run
 *  right to left, so the first block is at the top right, which is where a Hebrew page starts.
 *
 *  Nothing is dropped to make it fit: see fitOnePage, which sets the type instead. */
function onePageSections(built) {
  /* עשי"ת as a block of its own, after the last of the two days it runs between.
   *
   * On the סליחות sheet it is a line among the rest, being a stretch of ordinary mornings
   * rather than a day. Here every other day of the season has a block, and it read as though
   * those mornings belonged to the סליחות before ר"ה rather than to the days after it.
   *
   * Placed by its own first morning, among the days around it, which is what the shul asked
   * for: sometimes שבת שובה comes before these mornings and sometimes after, and the sheet was
   * printing them in one order whatever the year did. It used to go after whichever of צום
   * גדליה and שבת שובה came second, which is the same answer only in a year where ר"ה is on a
   * Thursday. In תשפ"ז, ר"ה on Shabbos, the fast is 3 תשרי, these mornings are the 4th to the
   * 7th and שבת שובה is the 8th, and the block was printing after the Shabbos it runs before.
   *
   * Two of the four years it straddles שבת שובה rather than sitting either side of it: ר"ה on
   * Monday gives 4, 5, 7, 8 תשרי with the Shabbos on the 6th. There is no one right place for
   * it in those years, and the first morning is the honest answer, since that is the day the
   * block starts speaking for. */
  /* A sheet the shul wrote itself arrives with its blocks already cut, because there are no
     other sheets under it to cut them out of: it is one schedule typed on the Posters tab
     rather than a season's worth of posters gathered onto one page. Everything past this
     point is the same for both, which is the whole reason it draws on this sheet at all.
     See posters/own.js. */
  const own = built.own === true && Array.isArray(built.sections);
  const items = own ? [] : built.items;
  const moved = (items.find((it) => it.key === 'slichos')?.poster.rows || [])
    .filter((r) => SLICHOS_MOVED.includes(r.label));
  /* The first of those mornings, off the same walk that decides which mornings they are
     (posterDays in posters/slichos.js), and then the last block that opens before it. A block
     opens on its span's first day, which is the same number postersByDate put them in order
     by, so this reads the order that is already there rather than making a second one. */
  let aseresAfter = -1;
  if (moved.length) {
    let first = 0;
    try { first = posterDays(built.hebrewYear).aseresDays[0] ?? 0; } catch { first = 0; }
    if (first) items.forEach((it, i) => { if ((it.poster?.span?.from ?? Infinity) < first) aseresAfter = i; });
  }
  const sections = own ? [...built.sections] : [];
  const pushMoved = () => sections.push(...moved.map((r) => oneSection(r.label,
    [{ label: SLICHOS_TEXT.title, times: r.times, note: r.note }])));
  // Nothing opens before them, so they open the sheet. Cannot happen while סליחות is on it.
  if (moved.length && aseresAfter < 0) pushMoved();
  for (const [index, it] of items.entries()) {
    const cut = ONEPAGE_SECTIONS[it.key];
    if (cut) sections.push(...cut(it.poster));
    /* A sheet the shul wrote itself is not cut out of anything: its blocks are the blocks.
       Without this it was quietly missing from the whole-occasion sheet, since there is no
       entry in the table above under its key and there never will be.
       On the flag rather than on having a `sections` array: the ותיקין poster has one too and
       means something else by it, a list of days rather than a list of blocks, and reading it
       as blocks took the whole sheet down with "rows is undefined". */
    else if (it.poster.own === true) sections.push(...(it.poster.sections || []));
    // The block takes the line's own name as its heading, and the row under it is called by
    // what is said at those mornings, which is the same word the סליחות sheet is titled with.
    if (moved.length && index === aseresAfter) pushMoved();
  }
  return sections;
}

/** Only fields printed on a schedule page belong in a display projection. */
function publicSections(sections) {
  const publicTime = time => ({text:String(time.text ?? ''),underlined:Boolean(time.underlined),mark:String(time.mark ?? ''),...(time.name ? {name:String(time.name)} : {})});
  const publicRow = row => {
    const result = {label:String(row.label ?? ''),times:(row.times || []).map(publicTime)};
    for (const name of ['note','sub','sep']) if (row[name] != null) result[name] = String(row[name]);
    for (const name of ['wrap','ltrLabel','keepUp']) if (row[name]) result[name] = true;
    if (row.extra) result.extra = {label:String(row.extra.label ?? ''),times:(row.extra.times || []).map(publicTime)};
    return result;
  };
  return sections.map(section => ({title:String(section.title ?? ''),rows:section.rows.map(publicRow)}));
}

/** The same dated poster sections used by the private shul screen. */
export function publicPosterSections(sourceKey, poster) {
  const key = ({rh:'roshhashana',yk:'yomkippur',gedalia:'tzomgedalia'})[sourceKey] || sourceKey;
  const cut = ONEPAGE_SECTIONS[key];
  return cut && poster ? publicSections(cut(poster)) : [];
}

export function publicOccasionSheet(state, settings, year, group = POSTER_GROUP_DEFAULT) {
  const built = buildEveryPoster(state, settings, year, {combined:false,group}).poster;
  if (!built) return null;
  return {title:String(built.title || ONEPAGE_TEXT.title),year:Number(built.hebrewYear),
    span:{from:Number(built.span.from),to:Number(built.span.to)},sections:publicSections(onePageSections(built))};
}

export function renderOnePagePoster(built, settings, { halfLetter = false, asaraShacharis = 'compact' } = {}) {
  if (built.items?.length === 1 && built.items[0].key === 'talumatar') {
    return renderTalUmatarPoster(built.items[0].poster, settings, { modern: true });
  }
  if (halfLetter && built.items?.length === 1 && HALF_PAGE_POSTERS.has(built.items[0].key)) {
    const item = built.items[0];
    return renderHalfSchedulePoster(item.poster, item.key, settings, { asaraShacharis });
  }
  const sections = onePageSections(built);
  const own = built.own === true && Array.isArray(built.sections);
  const items = own ? [] : built.items;
  /* One key at the foot for the whole sheet, gathered off the sheets it is made of.
     Not simply the distinct lines: a poster naming both marks writes "*בעזרת נשים
     **באולם השמחות" and one using only the first writes "*בעזרת נשים", which are two
     different strings saying one thing, and the sheet came out with the key's second line
     under itself. A line is kept only where no other line already covers it. Asked of the
     lines rather than of the times, so the wording stays where it is written and this does
     not become a second place that has to say what a star means. */
  const lines = own ? [...(built.legend || [])] : [];
  for (const it of items) for (const l of it.poster.legend || []) lines.push(l);
  const legend = lines.filter((l, i) =>
    !lines.some((o, j) => j !== i && o.text !== l.text && o.text.includes(l.text))
    // Two identical lines: keep the first.
    && lines.findIndex((o) => o.text === l.text) === i);
  /* And the rounding note, last, under the marks. Added here rather than to each poster's own
     legend because it is about this sheet: it says every time on the page is a whole minute
     and asks for two minutes in hand, and the sheets of their own do not carry it. */
  legend.push({ dir: 'ltr', text: ONEPAGE_TEXT.rounded });
  /* Both columns are written out, and every block starts in the first one. Which of them
     each block ends up in is settled by fitOnePage, after the browser has said how tall
     each is: the split is a measurement, not a number written down here, so a year that
     runs long or short lands where it should without this file knowing about it. */
  const body = `
    <h2 class="onepage-title" lang="he">${escAttr(built.title || ONEPAGE_TEXT.title)} ${escAttr(hebrewYear(built.hebrewYear))}</h2>
    <div class="onepage-cols">
      <div class="onepage-col">
        ${sections.map((s) => `<section class="onepage-sec">
          <h3 class="onepage-sec-head"${hebrewLang(s.title)}>${escAttr(s.title)}</h3>
          ${s.rows.map(onePageRows).join('')}
        </section>`).join('')}
      </div>
      <div class="onepage-col"></div>
    </div>`;
  return posterShell(settings, body, legend, { onepage: true, chartHead: true })
    + ((built.notBuilt || []).length
      ? `<p class="hint no-print">Not on this sheet, nothing to build them from this year: ${escAttr(built.notBuilt.join(', '))}</p>`
      : '');
}

/** Sets the type on the one-page sheet to the largest that still fits the two columns.
 *
 *  How much there is to fit is a question about the year, not about the design: a ר"ה on
 *  Shabbos adds lines, a fast pushed to the Sunday moves a block, and the מעריב after יו"כ is
 *  a list of eleven times in a column an inch and a half wide. Written at one size it would
 *  have to be the size the worst year needs and every other year would print smaller than it
 *  had to, on a sheet whose whole difficulty is that the type is small already.
 *
 *  So it is measured, and upwards rather than downwards: start below anything that could fit,
 *  grow while it still does, and take the last size that did. Content that needs more than the
 *  two columns makes a third, which is what scrollWidth reports and the frame would otherwise
 *  cut off, so "still fits" is one question with one answer.
 *
 *  Coarse then fine, because each step is a reflow of the whole sheet and this runs on a phone
 *  too: eleven steps of 0.05 to find the neighbourhood, then at most five of 0.01 inside it.
 *  Sixteen reflows against the seventy a single pass of 0.01 would have cost.
 *
 *  The ceiling is there because a short year would otherwise grow until the type was larger
 *  than the wall sheets' own; the floor because a year that will not fit at any readable size
 *  should spill visibly rather than print at a size nobody can read. Measured across תשפ"ה to
 *  תשצ"ד, no year has reached either.
 *
 *  It runs after fitPoster rather than before it, and that is the whole of a bug this got
 *  wrong once. Measured on an unscaled sheet the answer was 95%, and 95% is right on a
 *  desktop; a phone then shrank the sheet to fit its screen, and under that zoom every row
 *  rounds to whole device pixels and the column holds a line or two fewer. The first column
 *  overflowed, the overflow made a third column, and the far end of the sheet printed off the
 *  side of the paper. Reported from a phone, and it was a real spill and not the rounding I
 *  first put it down to.
 *
 *  So it is measured in the state the sheet is actually in. What that costs is one step of
 *  type on a phone: at zoom 1 this year fits at 95%, at 0.72 at 94% and at the 0.42 a 375px
 *  screen gives it at 89%. Printing is the safe direction from there, since print.css never
 *  scales a sheet below 0.72 and a desktop does not scale it at all, so a fit made at the
 *  screen's zoom always has room on paper. The extra step off the top is for the difference
 *  between this and a device whose pixels are not the ones measured here. */
const OP_MIN = 0.7;
const OP_MAX = 1.25;
const OP_STEP = 0.01;
/** Hands a sheet's blocks out between two columns so the taller of them is as short as it can
 *  be, and answers with how tall that is.
 *
 *  Shared by the two sheets that have two columns to fill, the one-page sheet and the סוכות
 *  sheet, because the question is the same one and the answer was not: each had its own, each
 *  cut only between whole blocks, and a year whose blocks did not divide evenly came out with
 *  one column full and the other two thirds of the way down. Measured on the סוכות sheet, 570px
 *  of one column against 787px of the other.
 *
 *  So the cut can fall inside a block. What is carried over does not repeat the block's name:
 *  the shul asked for it not to be written twice, and a column opening on the rest of the block
 *  above it reads as the continuation it is. The cut never falls straight after a heading,
 *  which would leave the heading stranded at the foot of the first column with nothing under
 *  it.
 *
 *  Everything is measured with every block in the first column, because a block's height does
 *  not depend on which column it is in: the two are the same width. So one pass of measuring
 *  answers every cut. offsetTop and offsetHeight, which are layout and are in the sheet's own
 *  pixels: a phone shrinks the whole sheet with zoom, and a rect read under that is in screen
 *  pixels and could not be compared with the box it has to fit.
 *
 *  `groups` is one entry per block: the element it lives in, its heading, and its rows. */
function splitColumns(cols, groups, atDayOnly = false) {
  // Everything back where it started, its rows first and then the box that carried them, so a
  // block that was cut last time is one block again before anything is measured.
  for (const g of groups) {
    for (const r of g.rows) if (r.parentElement !== g.box) g.box.appendChild(r);
    if (g.carried) { g.carried.remove(); g.carried = null; }
    if (g.box.parentElement !== cols[0]) cols[0].appendChild(g.box);
  }
  // The blocks and their rows as one list, in the order they are read.
  const items = [];
  for (const g of groups) {
    if (g.head) items.push({ el: g.head, group: g, head: true });
    for (const r of g.rows) items.push({ el: r, group: g, head: false });
  }
  if (items.length < 2) return 0;
  const top = items.map((it) => it.el.offsetTop);
  const tail = items[items.length - 1].el;
  const end = tail.offsetTop + tail.offsetHeight;
  let at = items.length;
  let worst = end - top[0];
  for (let k = 1; k < items.length; k++) {
    // Never straight after a heading: that would strand it at the foot of the first column
    // with nothing under it.
    if (items[k - 1].head) continue;
    // And never between a row and the one it belongs to: see keepUpAttr.
    if (items[k].el.dataset?.keepUp) continue;
    // Asked to break at a day, the only cuts on offer are the headings: the second column then
    // opens on a day rather than on the rest of one. Fewer places to cut, so the two columns
    // come out further apart, which is the trade the switch is there to let somebody make.
    if (atDayOnly && !items[k].head) continue;
    const m = Math.max(top[k] - top[0], end - top[k]);
    if (m < worst) { worst = m; at = k; }
  }
  if (at >= items.length) return worst;

  const cut = items[at];
  const rest = groups.slice(groups.indexOf(cut.group) + (cut.head ? 0 : 1));
  if (!cut.head) {
    /* The block the cut falls inside keeps its box and the rows above the cut; the rows below
       it go into a box of their own at the head of the second column. A shallow clone, so the
       continuation is the same kind of box with the same classes and none of the old children.
       No heading on it: the shul asked for the name not to be written a second time, and a
       column that opens on the rest of the block above it reads as the continuation it is. */
    const g = cut.group;
    const cont = g.box.cloneNode(false);
    g.carried = cont;
    for (const r of g.rows.slice(g.rows.indexOf(cut.el))) cont.appendChild(r);
    cols[1].appendChild(cont);
  }
  for (const g of rest) cols[1].appendChild(g.box);
  /* Measured rather than the estimate handed back, because it is what the caller fits against.
     The estimate is the two columns' heights read off one column, which is close and is not
     the same thing: a block at the head of a column loses the space above it, and a carried
     heading is counted at its own height rather than at what it takes with its margins. Both
     columns are packed to the top, so this is the real ink. */
  return Math.max(...[...cols].map((c) => {
    const kids = [...c.children];
    if (!kids.length) return 0;
    const bottom = kids[kids.length - 1];
    return bottom.offsetTop + bottom.offsetHeight - kids[0].offsetTop;
  }));
}

/** Room left at the foot before a size counts as fitting, in the sheet's own pixels.
 *
 *  A tenth of an inch on eleven, which is the price of not having to be right to the pixel
 *  on a device that cannot be measured from here. Every phone lays a line of type out a
 *  little differently: a different rasteriser, a different pixel ratio, a different fallback
 *  where a webfont did not arrive. Fitted to the last pixel here, some of those come out one
 *  line over there, and one line over is a block off the sheet. */
const OP_ROOM = 11;
function fitOnePage(container) {
  for (const sheet of container.querySelectorAll('.poster.is-onepage')) {
    const cols = sheet.querySelector('.onepage-cols');
    const col = cols?.querySelectorAll(':scope > .onepage-col');
    if (!col || col.length !== 2) continue;
    const secs = [...cols.querySelectorAll('.onepage-sec')];
    if (secs.length < 2) continue;
    /* Before anything is measured: the padding decides how much room the columns have, and
       the search below fits the type to that room. Set on the sheet rather than in the CSS so
       the bar can move it; the CSS still carries 0.35in as the fallback, which is what the
       week's own sheet and a sheet drawn outside this tab get. */
    sheet.style.setProperty('--op-pad', `${chosenMargin}in`);
    // Colour only, so it cannot move the fit; set here with the padding so the two cannot get
    // out of step, and so a sheet redrawn on a turned phone comes back the way it was left.
    sheet.classList.toggle('is-mono', chosenInk === 'mono');
    const set = (v) => sheet.style.setProperty('--op-scale', v);
    /* One entry per block: the box it lives in, its heading, and its rows. splitColumns hands
       them out between the two columns and may cut one block in two to do it.
       Kept on the sheet rather than gathered afresh every call, because this runs again when a
       phone is turned and by then the sheet may already be cut: read off the page a second
       time, the half of a block carried into the second column would be read as a block of its
       own, and putting it back would have nowhere to put it back to. */
    const groups = sheet.posterGroups || (sheet.posterGroups = secs.map((box) => ({
      box,
      head: box.querySelector(':scope > .onepage-sec-head'),
      rows: [...box.querySelectorAll(':scope > .onepage-row')],
      carried: null,
    })));
    const layout = () => splitColumns(col, groups, chosenBreak === 'day');
    const fits = () => layout() <= cols.clientHeight - OP_ROOM;
    // Cleared before the search, not after it: this runs again when a phone is turned, and a
    // gap left over from the last pass would be part of what the type is fitted against.
    sheet.style.setProperty('--op-gap-1', '0px');
    sheet.style.setProperty('--op-gap-2', '0px');
    let best = OP_MIN;
    for (const step of [0.05, OP_STEP]) {
      for (let v = best; v <= OP_MAX + 1e-9; v = Math.round((v + step) * 100) / 100) {
        set(v);
        if (!fits()) break;
        best = v;
      }
    }
    set(best);
    layout();
    /* Whatever is left after the last step of type goes to the rows. The type can only be
       grown in steps and it stops at the last one that fits, and it stops for good at the
       ceiling, which an occasion with little on it reaches with room still to spare: measured
       on סוכות, 1.25 with a sixth of the column unused and the whole of it banked into the
       three gaps between four blocks.
       Per row, and the smaller of the two columns' shares, so neither can overflow. The taller
       column then fills exactly and the other keeps a little slack, which its own space-between
       spreads between its blocks the way it always did. Capped at nine tenths of a row, so an
       occasion with very little on it does not come out a table with holes in it. */
    const gaps = [...col].map((c) => {
      const rows = c.querySelectorAll('.onepage-row');
      const inner = [...c.querySelectorAll('.onepage-sec')];
      if (!rows.length || !inner.length) return 0;
      const ink = inner[inner.length - 1].offsetTop + inner[inner.length - 1].offsetHeight - inner[0].offsetTop;
      const spare = cols.clientHeight - OP_ROOM - ink;
      return Math.min(Math.max(0, spare) / rows.length, rows[0].offsetHeight * 0.9);
    });
    gaps.forEach((g, i) => sheet.style.setProperty(`--op-gap-${i + 1}`, `${g}px`));
  }
}

/** Sets the type on the סוכות sheet to the largest that still fits, and hands its blocks out
 *  between the two columns so the taller of them is as short as it can be.
 *
 *  Same problem and same answer as fitOnePage above: the year decides how much there is, so
 *  neither the size nor the split is written down. A year with a שבת חול המועד and a שבת
 *  בראשית has forty seven rows in seven blocks where a year opening on Shabbos has thirty five
 *  in five, and one size for both means the shorter year prints smaller than it needs to.
 *
 *  Every split is tried rather than the halfway point taken, because the blocks are not the
 *  same size: יום א' is eight rows and שמחת תורה is six, and cutting the list in the middle
 *  leaves one column inches longer than the other. Their order is never changed: it is the
 *  order the days run in, and a column is only ever a continuation of the one beside it.
 *
 *  offsetHeight, which is layout and is in the sheet's own pixels: a phone shrinks the whole
 *  sheet with zoom to fit its screen, and a rect read under that is in screen pixels, so it
 *  could not be compared with the box it has to fit. And it runs after that zoom rather than
 *  before it, because under the zoom every row rounds to whole device pixels and a column
 *  holds a line or two fewer. See fitOnePage, which got that wrong once for real. */
const SK_MIN_SCALE = 0.6;
const SK_MAX_SCALE = 1.4;
function fitSukkos(container) {
  for (const sheet of container.querySelectorAll('.poster.is-sukkos')) {
    const pair = sheet.querySelector('.poster-pair');
    const cols = pair ? [...pair.querySelectorAll(':scope > .poster-pair-col > .poster-rows')] : [];
    const blocks = pair ? [...pair.querySelectorAll('.poster-block')] : [];
    if (cols.length !== 2 || blocks.length < 2) continue;
    const set = (v) => sheet.style.setProperty('--sk-scale', v);
    // Kept on the sheet rather than gathered afresh every call: see fitOnePage for why.
    const groups = sheet.posterGroups || (sheet.posterGroups = blocks.map((box) => ({
      box,
      head: box.querySelector(':scope > .poster-day'),
      rows: [...box.querySelectorAll(':scope > .poster-row')],
      carried: null,
    })));
    const layout = () => splitColumns(cols, groups);
    /* Across as well as down. A label is set nowrap on this sheet, so "מנחה ערב שבת" cannot be
       broken in the middle of itself. What that buys in legibility it has to pay for here: a
       label too wide for its column would run off the side of the sheet rather than wrapping,
       so a size that does that is not a size that fits. Same question scrollWidth answers for
       the one-page sheet's third column. */
    const wide = () => cols.some((c) => c.scrollWidth > c.clientWidth + 1);
    const fits = () => layout() <= pair.clientHeight - OP_ROOM && !wide();
    // Cleared before the search: this runs again when a phone is turned, and a gap left over
    // from the last pass would be part of what the type is fitted against.
    sheet.style.setProperty('--sk-gap-1', '0px');
    sheet.style.setProperty('--sk-gap-2', '0px');
    let best = SK_MIN_SCALE;
    for (const step of [0.05, 0.01]) {
      for (let v = best; v <= SK_MAX_SCALE + 1e-9; v = Math.round((v + step) * 100) / 100) {
        set(v);
        if (!fits()) break;
        best = v;
      }
    }
    set(best);
    // The runs of times wrap at the size just chosen, not at the size the sheet was written
    // at, so which of them needs cutting in two is only answerable now. Before the last
    // layout, since cutting a run changes how tall its block is.
    balanceRuns(sheet);
    layout();
    /* And what is left in each column goes to that column's rows, so the two end level. The
       cut has to fall between two rows and a row is a whole line of type, so the closest the
       columns can come to each other on their own is half a row: measured on תשפ״ח, 676px
       against 746px, which is an inch of nothing at the foot of one of them. */
    cols.forEach((c, i) => {
      const rows = c.querySelectorAll('.poster-row');
      const kids = [...c.children];
      if (!rows.length || !kids.length) return;
      const ink = kids[kids.length - 1].offsetTop + kids[kids.length - 1].offsetHeight - kids[0].offsetTop;
      /* A pixel of the spare is left unspent, because the gap is laid on as padding split
         between the two sides of every row and the browser rounds each of those to its own
         device pixels. Spending all of it, the sum of the rows came out a pixel or two past
         the room it was fitted to: measured at 1440px, 750px of ink where the target was 749.
         Nothing overflows at that, the clearance being 11px, but it eats into the margin that
         is there for devices this cannot measure, and a pixel of gap is invisible. */
      const spare = pair.clientHeight - OP_ROOM - ink - 1;
      const gap = Math.min(Math.max(0, spare) / rows.length, rows[0].offsetHeight * 0.9);
      sheet.style.setProperty(`--sk-gap-${i + 1}`, `${gap}px`);
    });
  }
}

// Which sheet is on screen, when they are being shown one at a time. Null until something
// has been picked, which is how a fresh load and a change of occasion both land on the first
// sheet of the list without this having to know what that is.
let chosen = null;
// Preserve the original layout values in saved preferences. The workflow distinguishes
// a single compact poster from a print set using combined posters.
let chosenSheets = 'one';
let chosenWorkflow = 'single';
let chosenSetSelection = {};
let chosenHalfPagePairs = null;
let chosenDesign = 'new';
let chosenPrintPages = null;
let chosenCollection = null;
let pendingAddition = null;
let printSettingsOpen = false;
// Which yom tov. One so far, and the picker has one answer, but the posters have been grouped
// by it from the start and the next set drawn will land in the next group.
let chosenGroup = null;
// The year, stepped by the two buttons. Null means the yomim noraim coming up, which is what
// a fresh load should open on: see posterYears.
let chosenYear = null;
// Told to app.js whenever a picker moves, so the choice can go in the address. Held here
// rather than passed through every redraw, since redrawInPlace calls back in on its own.
let onRoute = null;
// The Hebrew-calendar tables, handed in by app.js once it has loaded them and held here the
// way onRoute is, since redrawInPlace calls back in without them. The שבת שובה calculation
// uses the parsha when no chart is saved, and the BHB date row names each week's parsha.
let posterTables = null;

/** Which poster is on screen and, if it is one that can be set either way up, which way.
 *  app.js writes this into the address so a refresh comes back to the same sheet.
 *
 *  The year is deliberately not in it. It defaults to the yomim noraim coming up, which is
 *  the right answer on a fresh load; carrying a year in the address would mean a link that
 *  goes stale. */
export function posterRoute() {
  if (chosenCollection) return ['category', chosenCollection];
  const key = chosenPrintPages?.[0]?.left || chosenPrintPages?.[0]?.right || chosen;
  if (!key) return [];
  if (key.startsWith('occasion:')) return ['occasion', key.slice(9)];
  return POSTERS.find(p => p.key === key)?.orientations ? [key, chosenOrientation] : [key];
}

export function setPosterRoute(parts = []) {
  recallBar();
  const [key, orient] = parts;
  if (key === 'category' && SPECIAL_COLLECTIONS.some(collection => collection.kind === orient)) {
    chosenCollection = orient; chosenPrintPages = []; chosen = null;
    chosenGroup = orient === 'roshchodesh' ? 'ראש חודש' : POSTER_GROUP_DEFAULT;
  } else if (key === 'all' || key === 'halfpages') {
    if (!chosenPrintPages) chosenWorkflow = key === 'halfpages' ? 'halves'
      : POSTERS.some(p => p.handout && (p.key === chosen || p.group === chosenGroup)) ? 'single' : 'set';
  } else {
    const selection = key === 'occasion' ? `occasion:${orient}` : key;
    const poster = POSTERS.find(p => p.key === selection || selection === 'asaralocations' && p.key === 'asarabteves');
    if (poster || String(selection).startsWith('own:') || key === 'occasion') {
      if (chosenCollection) chosenPrintPages = [];
      chosenCollection = null;
      chosen = selection;
      chosenGroup = key === 'occasion' ? orient : poster?.key === 'asarashacharis' || selection === 'asaralocations'
        ? 'עשרה בטבת' : poster?.group || POSTER_GROUP_DEFAULT;
      if (chosenPrintPages?.length) chosenPrintPages[0].left = selection;
      chosenWorkflow = 'single';
    }
    if (orient === 'portrait' || orient === 'landscape') chosenOrientation = orient;
  }
  pendingAddition = null;
  conflictPick = 0;
  rememberBar();
}
// Which way up the one sheet that can go either way is set. Only the pair poster reads it,
// and it is remembered across a redraw so changing the year does not put it back.
let chosenOrientation = 'portrait';

/* --- Keeping the bar's answers across a refresh ----------------------------------------
   Everything the bar asks is remembered, so coming back to the tab opens on the sheet you
   were last looking at, in the year, for the occasion, laid out the way you left it.

   In localStorage rather than in the address, and the two carry different things on purpose.
   The address is what a link is made of, so it holds what somebody would mean by "this
   poster": which sheet, and which way up. The year is not in it and must not be, or a link
   sent to somebody, or bookmarked, opens on a year that has gone by. But "the year I was
   working in" is exactly the kind of thing a refresh should not lose, so it is kept here,
   against this browser rather than against the link.

   A remembered year expires by itself. The picker offers two years back and seven forward,
   so one left behind for long enough simply stops being on the list and the render falls
   back to the yomim noraim coming up, the same as it does for a sheet that is not in the
   occasion showing. Nothing here has to check how old anything is.

   Wrapped, because localStorage is not always readable: it throws outright in a page inside
   another site where third party storage is blocked, and in a private window in some
   browsers. Which sheet came up last is a convenience; losing the tab over it is not a trade
   worth making, so it falls back to the defaults and carries on. */
const POSTER_BAR_KEY = 'zmanim-poster-bar-v1';
let recalled = false;
function recallBar() {
  if (recalled) return;
  recalled = true;
  try {
    const saved = JSON.parse(localStorage.getItem(POSTER_BAR_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    // Read one at a time and only where the value is the right shape. Everything read here
    // is checked again by the render, which falls back to the first sheet of the occasion
    // and to the year coming up, so a stale or hand edited value costs nothing.
    if (Number.isFinite(saved.year)) chosenYear = saved.year;
    if (typeof saved.group === 'string') chosenGroup = ({
      'בה"ב חשון · שחרית': BEHAB_SHACHARIS_TEXT.afterSukkos,
      'בה"ב אייר · שחרית': BEHAB_SHACHARIS_TEXT.afterPesach,
    })[saved.group] || saved.group;
    if (typeof saved.sheet === 'string') chosen = saved.sheet;
    if (['one', 'each', 'all'].includes(saved.sheets)) chosenSheets = saved.sheets;
    // What the two switches this replaced were remembered as, carried forward so somebody
    // who left the tab on the run comes back to it rather than to a single sheet.
    else if (typeof saved.all === 'boolean') chosenSheets = saved.all ? (saved.onePage ? 'all' : 'each') : 'one';
    if (typeof saved.combined === 'boolean') chosenCombined = saved.combined;
    if (saved.brk === 'even' || saved.brk === 'day') chosenBreak = saved.brk;
    // Snapped to a step and held inside the ends, so a hand-edited value cannot put the
    // select on an option that is not in it or the sheet on a margin the stepper cannot undo.
    if (saved.ink === 'colour' || saved.ink === 'mono') chosenInk = saved.ink;
    if (saved.copiesPerPage === 1 || saved.copiesPerPage === 2) chosenCopiesPerPage = saved.copiesPerPage;
    if (saved.asaraShacharis === 'locations') chosenAsaraShacharis = 'locations';
    if (saved.design === 'old' || saved.design === 'new') chosenDesign = saved.design;
    if (SPECIAL_COLLECTIONS.some(collection => collection.kind === saved.collection)) chosenCollection = saved.collection;
    if (Array.isArray(saved.printPages)) chosenPrintPages = saved.printPages;
    if (saved.scope === 'one' || saved.scope === 'all') chosenScope = saved.scope;
    if (['single', 'set', 'halves'].includes(saved.workflow)) chosenWorkflow = saved.workflow;
    else chosenWorkflow = chosenSheets === 'each' || chosenSheets === 'all' && chosenScope === 'all' ? 'set' : 'single';
    // Old handout links used Compact and Whole year even though they printed one morning.
    if (!saved.workflow && POSTERS.some(p => p.handout && (p.key === chosen || p.group === chosenGroup))) chosenWorkflow = 'single';
    if (saved.setSelection && typeof saved.setSelection === 'object' && !Array.isArray(saved.setSelection)) {
      chosenSetSelection = Object.fromEntries(Object.entries(saved.setSelection).filter(([key, value]) => typeof value === 'boolean' && key.length < 200));
    }
    chosenHalfPagePairs = normalizeHalfPagePairs(saved.halfPagePairs,
      POSTERS.filter(poster => poster.handout || HALF_PAGE_POSTERS.has(poster.key)).map(poster => poster.key));
    if (typeof saved.advanced === 'boolean') printSettingsOpen = saved.advanced;
    // Adopt the requested narrower default once, then retain later custom margins.
    if (saved.marginDefault === OP_PAD && Number.isFinite(saved.margin)) {
      const v = Math.round(saved.margin / OP_PAD_STEP) * OP_PAD_STEP;
      chosenMargin = Math.min(OP_PAD_MAX, Math.max(OP_PAD_MIN, Math.round(v * 100) / 100));
    }
    if (saved.orientation === 'portrait' || saved.orientation === 'landscape') {
      chosenOrientation = saved.orientation;
    }
  } catch {
    // Nothing to do: the bar opens on its defaults, which is where it opened before any of
    // this was remembered at all.
  }
}
function rememberBar() {
  try {
    localStorage.setItem(POSTER_BAR_KEY, JSON.stringify({
      year: chosenYear, group: chosenGroup, sheet: chosen, sheets: chosenSheets,
      combined: chosenCombined, orientation: chosenOrientation, brk: chosenBreak,
      margin: chosenMargin, marginDefault: OP_PAD, ink: chosenInk, scope: chosenScope, copiesPerPage: chosenCopiesPerPage,
      workflow: chosenWorkflow, setSelection: chosenSetSelection, halfPagePairs: chosenHalfPagePairs, advanced: printSettingsOpen,
      asaraShacharis: chosenAsaraShacharis,
      design: chosenDesign, printPages: chosenPrintPages, collection: chosenCollection,
    }));
  } catch {
    // The choice still holds for this page, it just will not be there next time.
  }
}
/* Whether the run carries the two-in-one sheets. Left out by default, and the first of the
   two sides: one occasion a sheet is the run somebody wants nearly every time, and including
   them puts two of the schedules on the run twice over, once on their own sheet and once
   doubled up. Only the run reads it, and it is remembered across a redraw the same way. Not
   in the address: the orientation is there because it decides what paper comes out, and this
   only decides how many sheets. */
let chosenCombined = false;
let chosenAsaraShacharis = 'compact';
/* Where the one-page sheet's second column is allowed to start.
   'even' cuts wherever the two columns come closest to level, which can fall inside a day: the
   rest of that day carries over to the head of the second column with no heading on it, since
   writing the name twice would read as two days. 'day' only ever cuts between one day and the
   next, so a day is never split, and the columns end wherever the days happen to leave them.
   Even by default, which is what the sheet has always done. Only the one-page sheet reads it:
   the סוכות poster's own two columns are fitted by fitSukkos and are left as they were. */
let chosenBreak = 'even';
/* The white the one-page sheet leaves round itself, in inches, and what the stepper in the
   bar walks through.
 *
 * 0.15in on all four sides is the requested default and what "Original" restores.
 * Existing saved print setups adopt it once through marginDefault. The control
 * still allows wider margins, which remain remembered after that migration.
 *
 * Remembered with the rest of the bar, so a shul that has found its number keeps it. Only the
 * poster's one-page sheet reads it; the week's own sheet keeps the CSS default. */
const OP_PAD = 0.15;
const OP_PAD_MIN = 0.15;
const OP_PAD_MAX = 0.75;
const OP_PAD_STEP = 0.05;
const padSteps = () => {
  const out = [];
  for (let v = OP_PAD_MIN; v <= OP_PAD_MAX + 1e-9; v += OP_PAD_STEP) out.push(Math.round(v * 100) / 100);
  return out;
};
const padLabel = (v) => `${v.toFixed(2)}in`;
let chosenMargin = OP_PAD;
/* Whether the one-page sheet is drawn in its colours or in black and greys.
 *
 * Asked for: some printers make heavy weather of the navy, and a shul running off a hundred of
 * these on the office machine wants to be able to take the colour out without anyone here
 * changing a line. It is three CSS variables and nothing else, so no time and no measurement
 * moves; see .poster.is-onepage.is-mono in app.css.
 *
 * The photo at the head keeps its colour. It is a photograph of the building rather than part
 * of the design, and it is the one thing the shul asked to leave alone.
 *
 * Remembered with the rest of the bar, so a shul that prints in black and white stays there. */
let chosenInk = 'colour';
// A Chanukah handout can leave the other half blank or use it for an identical copy.
// Remember the choice with the bar; full-size posters do not read it.
let chosenCopiesPerPage = 1;
/* Whether the run is one yom tov or the whole year of them.
 *
 * Asked for: ראש השנה, יום כיפור and סוכות printed in one go rather than three trips to the
 * Print button. It only means anything to a run, so the switch is off the bar when a single
 * sheet is showing, and while it is on the whole year the yom tov picker decides nothing and
 * comes off with it: a picker that changes nothing is a control that lies about what is there,
 * which is the rule the rest of this bar already keeps.
 *
 * On the one-page sheet it is one gold sheet per yom tov rather than one sheet with all of
 * them on it: that sheet lays a season out in two columns and three seasons will not go on it.
 * See buildEveryOnePage. */
let chosenScope = 'one';
// Which chart to read when two saved ones cover the same שבת שובה and disagree. Only ever
// looked at in that case, which is why it is not part of the source id.
let conflictPick = 0;
let fitHandler = null;

/** Shrinks the poster until it fits across the screen, which on a phone it does not: the
 *  page is a real 8.5in and a 375px display is less than half of that, so without this the
 *  tab opens onto a strip of the sheet with the rest off the side.
 *
 *  Same mechanism as the charts' Fit to screen, and for the same reason: `zoom` shrinks the
 *  box as well as the paint, while `transform: scale` only paints smaller and leaves the
 *  full-size footprint behind, which is the overflow all over again. print.css forces
 *  `zoom: 1` back on, so what is on paper is always the full 8.5in.
 *
 *  No button beside it, unlike the charts. There is one page and nothing to choose.
 *
 *  Exported because the congregation's Special Schedules page draws the same sheets and has
 *  the same problem, and a second copy of this would be a second thing to keep right. */
/** Everything a sheet needs once it is in the document, in the order it needs it.
 *
 *  One call rather than three, because the three have to happen in this order and a caller
 *  that knew about only some of them is exactly the bug this replaced: the congregation's own
 *  page called the fit alone, so the runs of times on a one-page sheet were never cut in two
 *  and every long row hung off the side of its column. Measured on a 414px phone: 199px of a
 *  334px column, on the same sheet that came out clean in the admin.
 *
 *  The two cuts come before the fit and can: every time on a line scales by the same factor,
 *  so where a run should be cut does not change when the type does, and the heights they
 *  settle are what the fit then measures. */
export function layoutPosters(container) {
  useStraightHebrewQuotes(container);
  balanceRuns(container);
  balanceOnePageTimes(container);
  fitPoster(container);
}

export function fitPoster(container) {
  // All of them at once is a run of sheets rather than one, and they are not all the same
  // width: the two that can be set landscape are 11in where the rest are 8.5in. Each is
  // measured and scaled on its own, so a portrait sheet is not shrunk to fit a landscape
  // one that happens to be under it.
  // A sheet turned on its side is scaled by its wrapper rather than by itself: rotation
  // leaves the sheet's own box 11in wide whatever it looks like, and it is the wrapper, the
  // portrait page it is sitting on, that has to fit the screen.
  const all = [...new Set([...container.querySelectorAll('.poster')]
    .map((el) => el.closest('.is-sideways, .poster-half-sheet') || el))];
  if (!all.length) return;
  const decide = () => {
    for (const el of all) {
      el.style.zoom = ''; // always measure unscaled
      const box = el.parentElement;
      const cs = getComputedStyle(box);
      const avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const wide = el.getBoundingClientRect().width;
      if (avail > 0 && (wide > avail || box.matches('.luach-sheet-page.is-handout'))) el.style.zoom = Math.max(0.15, avail / wide);
    }
    // The one-page sheet's type is set against the zoom just chosen, so the two are decided
    // together and a resize cannot leave one of them behind. See fitOnePage for why it has
    // to be this way round. The סוכות sheet's type is set here for the same reason.
    fitOnePage(container);
    fitSukkos(container);
    fitChanukah(container);
    fitModernVasikin(container);
    fitRainNotices(container);
    fitHalfPage(container);
  };
  decide();
  if (document.fonts.status !== 'loaded' && container.querySelector('.poster.is-halfpage,.poster.is-chanukah,.poster.is-modern-vasikin,.poster.is-rain-notice')) {
    document.fonts.ready.then(() => {
      if (document.body.contains(all[0])) keepPosition(container, decide);
    });
  }
  // Rotating a phone changes what fits. One listener, replaced each render so it always
  // points at the posters currently on screen.
  if (fitHandler) window.removeEventListener('resize', fitHandler);
  fitHandler = () => { if (document.body.contains(all[0])) decide(); };
  window.addEventListener('resize', fitHandler);
}

/** Keep every notice line inside the chosen print margins, including after fonts load. */
function fitRainNotices(container) {
  for (const sheet of container.querySelectorAll('.poster.is-rain-notice')) {
    if (sheet.classList.contains('is-onepage')) {
      sheet.style.setProperty('--op-pad', `${chosenMargin}in`);
      sheet.classList.toggle('is-mono', chosenInk === 'mono');
    }
    const fits = () => {
      const r = sheet.getBoundingClientRect(), css = getComputedStyle(sheet), zoom = r.width / sheet.offsetWidth;
      return [...sheet.querySelectorAll('.rain-notice p,.rain-footer p')].every(line => {
        const range = document.createRange(); range.selectNodeContents(line); const box = range.getBoundingClientRect();
        return box.left >= r.left + parseFloat(css.paddingLeft) * zoom - 1
          && box.right <= r.right - parseFloat(css.paddingRight) * zoom + 1
          && box.bottom <= r.bottom - parseFloat(css.paddingBottom) * zoom + 1;
      });
    };
    for (let size = 1; size >= 0.6; size = Math.round((size - 0.02) * 100) / 100) {
      sheet.style.setProperty('--rain-scale', size);
      if (fits()) break;
    }
  }
}

/** Retain the full-page poster's type while tightening section gaps only when the
 *  Sunday addition would otherwise push its location notes beyond the print margin. */
function fitChanukah(container) {
  for (const sheet of container.querySelectorAll('.poster.is-chanukah')) {
    const zoom = sheet.style.zoom;
    sheet.style.zoom = '1';
    for (let gap = 0.3; gap >= 0.059; gap -= 0.02) {
      sheet.style.setProperty('--chanukah-set-gap', `${gap}in`);
      const limit = sheet.getBoundingClientRect().bottom - parseFloat(getComputedStyle(sheet).paddingBottom);
      if (sheet.querySelector('.poster-legend').getBoundingClientRect().bottom <= limit - 1) break;
    }
    sheet.style.zoom = zoom;
  }
}

// Fit at the preview's actual zoom so phone row rounding cannot crowd the footer.
function fitModernVasikin(container) {
  for (const sheet of container.querySelectorAll('.poster.is-modern-vasikin')) {
    sheet.style.setProperty('--op-pad', `${chosenMargin}in`);
    sheet.classList.toggle('is-mono', chosenInk === 'mono');
    const fits = () => {
      const rect = sheet.getBoundingClientRect(), css = getComputedStyle(sheet);
      const zoom = rect.width / sheet.offsetWidth;
      const bottom = rect.bottom - parseFloat(css.paddingBottom) * zoom;
      const footer = sheet.querySelector('.netz-footer');
      const last = sheet.querySelector('.netz-block:last-of-type');
      return sheet.scrollHeight <= sheet.clientHeight && sheet.scrollWidth <= sheet.clientWidth
        && last.getBoundingClientRect().bottom <= (footer ? footer.getBoundingClientRect().top - 8 * zoom : bottom) + 0.5 * zoom
        && [...sheet.querySelectorAll('.netz-row,.netz-title,.netz-location')].every(el => {
          const box = el.getBoundingClientRect();
          return el.scrollWidth <= el.clientWidth + 1 && box.right <= rect.right - parseFloat(css.paddingRight) * zoom + 0.5
            && box.left >= rect.left + parseFloat(css.paddingLeft) * zoom - 0.5;
        });
    };
    for (let scale = 1; scale >= 0.7; scale = Math.round((scale - 0.025) * 1000) / 1000) {
      sheet.style.setProperty('--netz-scale', scale);
      if (fits()) break;
    }
  }
}

function fitHalfPage(container) {
  for (const sheet of container.querySelectorAll('.poster.is-halfpage')) {
    const wrapper = sheet.closest('.poster-half-sheet') || sheet.parentElement;
    const zoom = wrapper.style.zoom;
    wrapper.style.zoom = '1';
    sheet.style.setProperty('--op-pad', `${chosenMargin}in`);
    sheet.classList.toggle('is-mono', chosenInk === 'mono');
    const legend = sheet.querySelector('.poster-legend');
    for (const property of ['--halfpage-row-pad', '--halfpage-line-gap', '--halfpage-section-gap', '--asara-row-pad', '--asara-morning-pad', '--asara-section-gap']) {
      sheet.style.removeProperty(property);
    }
    const fits = () => {
      const cs = getComputedStyle(sheet);
      const rect = sheet.getBoundingClientRect();
      const limit = rect.bottom - parseFloat(cs.paddingBottom);
      const body = sheet.querySelector('.halfpage-body');
      const content = body.querySelector('.asara-detailed-sections') || body;
      const heading = sheet.querySelector('.onepage-title');
      const inside = [...sheet.querySelectorAll('.shacharis-handout-run')].every(row => {
        const r = row.getBoundingClientRect();
        return r.left >= rect.left + parseFloat(cs.paddingLeft) - 0.5
          && r.right <= rect.right - parseFloat(cs.paddingRight) + 0.5;
      });
      return (!legend || legend.getBoundingClientRect().bottom <= limit + 0.5)
        && heading.offsetTop >= sheet.querySelector('.page-header').offsetTop + sheet.querySelector('.page-header').offsetHeight - 0.5
        && content.getBoundingClientRect().top >= body.getBoundingClientRect().top - 0.5
        && content.getBoundingClientRect().bottom <= (legend ? legend.getBoundingClientRect().top - 6 : limit + 0.5)
        && inside && sheet.scrollWidth <= sheet.clientWidth && sheet.scrollHeight <= sheet.clientHeight;
    };
    for (let size = 1.5; size >= 1; size = Math.round((size - 0.025) * 1000) / 1000) {
      sheet.style.setProperty('--op-scale', size);
      if (fits()) break;
    }
    if (sheet.classList.contains('is-asara-detailed') && !fits()) {
      for (const padding of [0.09, 0.075, 0.065, 0.05]) {
        sheet.style.setProperty('--asara-row-pad', `${padding}in`);
        if (fits()) break;
      }
      if (!fits()) for (const padding of [0.035, 0.025, 0.015]) {
        sheet.style.setProperty('--asara-morning-pad', `${padding}in`);
        if (fits()) break;
      }
      if (!fits()) for (const gap of [0.14, 0.12, 0.1, 0.08]) {
        sheet.style.setProperty('--asara-section-gap', `${gap}in`);
        if (fits()) break;
      }
    }
    // Large print margins can need less row padding even at the minimum type size.
    if (sheet.querySelector('.halfpage-body.is-chanukah,.halfpage-body.is-small-schedule') && !fits()) {
      for (const padding of [0.055, 0.045, 0.035, 0.025, 0.015, 0.01]) {
        sheet.style.setProperty('--halfpage-row-pad', `${padding}in`);
        if (fits()) break;
      }
      if (!fits()) for (const gap of [0.03, 0.02, 0.01]) {
        sheet.style.setProperty('--halfpage-line-gap', `${gap}in`);
        if (fits()) break;
      }
      if (!fits()) for (const gap of [0.12, 0.1, 0.08, 0.06, 0.04]) {
        sheet.style.setProperty('--halfpage-section-gap', `${gap}in`);
        if (fits()) break;
      }
    }
    wrapper.style.zoom = zoom;
  }
}

/** Redraw after a picker changed, without throwing the reader back to the top.
 *
 *  A redraw replaces the whole tab's markup, and for the moment the container is empty the
 *  document has no height, so the browser clamps the scroll position to 0 and it never
 *  comes back. On a desktop this is invisible, because the page is tall enough either way
 *  that there is nothing to clamp; on a phone the poster is zoomed down to fit and the page
 *  is short, so changing the poster or the year jumped straight to the top every time.
 *
 *  The scroll goes back after the redraw rather than before, since fitPoster runs during it
 *  and changes the page's height. Focus goes back to the select that was just used, so the
 *  next arrow key still moves it, and preventScroll keeps that from undoing the restore. */
function redrawInPlace(container, state) {
  keepPosition(container, () => renderPosters(container, state));
}

let additionScrollController = null;

/** Adding schedules deliberately reveals the picker or preview after the redraw. */
function revealPrintAddition(container, id, picker = false) {
  const target = container.querySelector(picker ? `#add-form-${CSS.escape(id)}`
    : `.special-job-page[data-job-id="${CSS.escape(id)}"]`);
  if (!target) return;
  additionScrollController?.abort();
  additionScrollController = null;
  const focus = target.querySelector(picker ? 'select' : '.special-job-heading h4');
  focus?.focus({ preventScroll: true });
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const destination = Math.max(0, Math.min(document.scrollingElement.scrollHeight - window.innerHeight,
    window.scrollY + target.getBoundingClientRect().top - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0)));
  if (!reducedMotion && Math.abs(window.scrollY - destination) > 1) {
    const controller = new AbortController();
    additionScrollController = controller;
    const finish = () => {
      controller.abort();
      if (additionScrollController === controller) additionScrollController = null;
    };
    const interrupt = () => {
      finish();
      window.scrollTo({ left: window.scrollX, top: window.scrollY, behavior: 'instant' });
    };
    for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown']) {
      window.addEventListener(event, interrupt, { capture: true, passive: true, signal: controller.signal });
    }
    // An earlier position restore can queue scrollend before this animation starts.
    window.addEventListener('scrollend', () => {
      if (Math.abs(window.scrollY - destination) < 2) finish();
    }, { signal: controller.signal });
  }
  target.scrollIntoView({ block: 'start', inline: 'nearest',
    behavior: reducedMotion ? 'instant' : 'smooth' });
}

function currentSchedule(groups, state, settings, year, today, { includeExtra = false } = {}) {
  const candidates = [];
  for (const group of groups) for (const poster of group.items) {
    if (poster.extra && !includeExtra || poster.combined) continue;
    const from = poster.starts?.(year, settings);
    if (!Number.isFinite(from)) continue;
    if (from < today) {
      const value = poster.sources(state, settings).find(s => s.year === year)?.build().poster;
      if (!value?.span || value.span.to < today) continue;
    }
    candidates.push({ name: group.name, key: poster.key, from: Math.max(from, today) });
  }
  return candidates.sort((a, b) => a.from - b.from)[0] || null;
}

function selectedScheduleRun(groups, state, settings, year, compact) {
  const entries = [];
  for (const group of groups) {
    const originals = group.items.filter(p => !p.handout);
    if (compact && originals.length) {
      const result = buildEveryPoster(state, settings, year, { combined: false, group: group.name });
      entries.push({ id: `combined:${group.name}`, group: group.name, label: group.name, compact: true,
        half: originals.length === 1 && HALF_PAGE_POSTERS.has(originals[0].key),
        value: result.poster, missing: result.missing,
        render: (value, st) => renderOnePagePoster(value, st, { halfLetter: true }),
      });
    }
    for (const poster of group.items) {
      // Combined schedules replace originals. Vasikin has its own announcement.
      if (compact && originals.length && !poster.handout && poster.key !== 'vasikinboth') continue;
      // The full Asara schedule's morning handout is a separate, explicit choice.
      if (poster.handout && originals.length) continue;
      const result = poster.sources(state, settings).find(s => s.year === year)?.build() || {};
      entries.push({ id: `poster:${poster.key}`, group: group.name, label: poster.label, poster,
        paired: Boolean(poster.combined), handout: Boolean(poster.handout),
        value: result.poster, missing: result.missing || (!result.poster ? 'Not available for this year' : null),
        render: poster.render,
      });
    }
  }
  for (const entry of entries) entry.selected = !entry.missing && (chosenSetSelection[entry.id] ?? (!entry.paired || chosenCombined));
  const pages = entries.filter(e => e.selected);
  const spans = pages.map(p => p.value?.span).filter(Boolean);
  return { entries, result: pages.length ? { poster: { pages, hebrewYear: year,
    span: spans.length ? { from: Math.min(...spans.map(s => s.from)), to: Math.max(...spans.map(s => s.to)) } : null,
  } } : { missing: 'Select at least one available schedule to print.' } };
}

function specialPageCatalog(groups, state, settings, year) {
  const catalog = [];
  const add = (poster, group) => {
    const result = poster.sources(state, settings).find(source => source.year === year)?.build() || {};
    const value = result.poster && !result.poster.span && result.poster.week?.date
      ? { ...result.poster, span: { from: excelSerial(new Date(result.poster.week.date)), to: excelSerial(new Date(result.poster.week.date)) } } : result.poster;
    catalog.push({ key: poster.key, label: poster.label, group, poster, value, missing: result.missing, conflict: result.conflict });
  };
  for (const group of groups) {
    for (const poster of group.items) add(poster, group.name);
    const originals = group.items.filter(poster => !poster.handout && !poster.combined && !poster.own);
    if (originals.length > 1) {
      const result = buildEveryPoster(state, settings, year, { combined: false, group: group.name });
      catalog.push({ key: `occasion:${group.name}`, label: 'Whole occasion on one page', group: group.name,
        value: result.poster, whole: true, missing: result.missing });
    }
  }
  // Keep a selected handout visible if its dates are unavailable in the next year.
  for (const poster of POSTERS.filter(poster => poster.handout && !catalog.some(entry => entry.key === poster.key))) {
    add(poster, poster.key === 'asarashacharis' ? 'עשרה בטבת' : poster.group);
  }
  const full = catalog.find(entry => entry.key === 'asarabteves');
  if (full) catalog.push({ ...full, key: 'asaralocations', label: 'עשרה בטבת · שחרית עם מקומות, מנחה ומעריב', locations: true });
  return catalog;
}

function resolveSpecialPage(entry, settings, year) {
  if (!entry) return null;
  const original = entry.poster;
  const half = Boolean(original?.handout || entry.locations || chosenDesign === 'new' && HALF_PAGE_POSTERS.has(original?.key));
  const modern = entry.whole || original?.own || original?.handout || entry.locations
    || chosenDesign === 'new' && (half || original?.key === 'vasikinboth' || original?.key !== 'shuva' && Boolean(ONEPAGE_SECTIONS[original?.key]));
  const render = () => {
    if (original?.key === 'talumatar') return renderTalUmatarPoster(entry.value, settings, { modern });
    if (modern && original?.key === 'vasikinboth') return renderModernVasikinPoster(entry.value, settings);
    if (original?.handout) return renderShacharisHandout(entry.value, settings, { standalone: true });
    if (half) return renderHalfSchedulePoster(entry.value, original.key, settings, { standalone: true, asaraShacharis: entry.locations ? 'locations' : 'compact' });
    if (modern && original?.key === 'slichos') return renderOnePagePoster({
      own: true, hebrewYear: year, title: entry.label, span: entry.value.span,
      sections: [oneSection(SLICHOS_TEXT.title, entry.value.rows)], legend: entry.value.legend,
    }, settings);
    if (modern && original?.key === 'yomkippur') return renderOnePagePoster({
      own: true, hebrewYear: year, title: entry.label, span: entry.value.span,
      sections: [...ONEPAGE_SECTIONS.yomkippur(entry.value), ...ONEPAGE_SECTIONS.afteryk(entry.value)], legend: entry.value.legend,
    }, settings);
    if (modern) return renderOnePagePoster(entry.whole || original?.own ? entry.value : {
      hebrewYear: year, title: entry.label, span: entry.value.span,
      items: [{ key: original.key, label: original.label, poster: entry.value }], notBuilt: [], leftOut: [],
    }, settings);
    return original.render(entry.value, settings, { landscape: chosenOrientation === 'landscape' });
  };
  return { ...entry, half, modern, render, turned: !modern && original?.orientations && chosenOrientation === 'landscape' };
}

function printAdditionHtml(page, groups, catalog, resolve) {
  if (pendingAddition?.after !== page.id) return '';
  const half = pendingAddition.side !== 'page';
  const available = catalog.filter(entry => entry.value && (!half || resolve(entry.key)?.half));
  const occasions = specialOccasionChoices(groups, available, { selectedKey: pendingAddition.key, availableOnly: true });
  const occasion = (pendingAddition.key && occasions.find(choice => choice.key === pendingAddition.key))
    || occasions.find(choice => !choice.key && choice.group === pendingAddition.group) || occasions[0];
  const group = groups.find(group => group.name === occasion?.group);
  const choices = available.filter(entry => entry.group === group?.name);
  const selected = choices.find(entry => entry.key === pendingAddition.key) || choices[0];
  pendingAddition.group = group?.name;
  pendingAddition.key = selected?.key;
  return `<form class="special-add-page no-print" id="add-form-${escAttr(page.id)}" data-add-after="${escAttr(page.id)}">
    <h4>${half ? 'Add a schedule on the other half' : 'Add another page'}</h4>
    <label>Occasion<select id="add-occasion-${escAttr(page.id)}" data-add-group>${occasionOptions(occasions, occasion?.value)}</select></label>
    <label>Page<select id="add-choice-${escAttr(page.id)}" data-add-choice>${choices.map(entry => `<option value="${escAttr(entry.key)}" ${entry.key === selected?.key ? 'selected' : ''}>${escAttr(entry.label)}</option>`).join('')}</select></label>
    <div class="actions"><button type="submit" class="btn-primary" ${selected ? '' : 'disabled'}>Add ${half ? 'to other half' : 'page'}</button><button type="button" data-job-action="cancel" data-job-id="${escAttr(page.id)}">Cancel</button></div>
    ${half ? '' : `<div class="special-add-all"><button type="button" data-job-action="all-halves" data-job-id="${escAttr(page.id)}">Add all half-page schedules</button><button type="button" data-job-action="all" data-job-id="${escAttr(page.id)}">Add all available pages</button></div>`}
  </form>`;
}

function renderSpecialPrintJob(pages, plan, groups, catalog, resolve, year) {
  const slot = entry => `<div class="poster-half-slot${entry?.value ? '' : ' is-blank'}"${entry ? ` data-half-key="${escAttr(entry.key)}"` : ''}>${entry?.value ? entry.render() : '<span class="no-print">Blank half</span>'}</div>`;
  return `<div class="poster-all special-print-job">${pages.map((page, index) => {
    const frames = plan.frames.filter(frame => frame.page.id === page.id);
    const first = resolve(page.left || page.right);
    const span = frames.flatMap(frame => [frame.left, frame.right]).filter(entry => entry?.value?.span).map(entry => entry.value.span);
    const dates = span.length ? when(Math.min(...span.map(s => s.from)), Math.max(...span.map(s => s.to))) : null;
    const canPair = first?.half && !(page.left && page.right);
    return `<section class="special-job-page" data-job-id="${escAttr(page.id)}">
      <div class="special-job-heading no-print"><h4 tabindex="-1">Page ${index + 1}${first ? `: <bdi dir="auto">${escAttr(first.label)}</bdi>` : ''}</h4><div>
        ${pages.length > 1 ? `<button type="button" data-job-action="up" data-job-id="${escAttr(page.id)}" aria-label="Move page ${index + 1} up" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-job-action="down" data-job-id="${escAttr(page.id)}" aria-label="Move page ${index + 1} down" ${index === pages.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-job-action="remove" data-job-id="${escAttr(page.id)}">Remove page</button>` : ''}
        ${page.left && page.right ? `<button type="button" data-job-action="unpair" data-job-id="${escAttr(page.id)}">Separate pages</button><button type="button" data-job-action="swap" data-job-id="${escAttr(page.id)}">Swap halves</button><button type="button" data-job-action="remove-right" data-job-id="${escAttr(page.id)}">Remove second schedule</button>` : ''}
      </div></div>
      ${dates ? `<div class="poster-when no-print"><div class="poster-when-what" dir="auto">${escAttr(first?.label || '')} ${escAttr(hebrewYear(year))}</div><div class="poster-when-he" lang="he" dir="rtl">${escAttr(dates.he)}</div><div class="poster-when-en">${escAttr(dates.en)}</div></div>` : ''}
      ${frames.length > 1 ? '<p class="hint no-print">These schedules use two sheets with the selected design.</p>' : ''}
      ${plan.issues.filter(issue => issue.id === page.id).map(issue => `<p class="error no-print">${escAttr(issue.label)} is not available for this year. Choose another page or remove it before printing.</p>`).join('')}
      ${frames.map(frame => `<div class="poster-all-item${frame.turned || frame.left?.turned || frame.right?.turned ? ' is-sideways' : ''}${frame === plan.frames.at(-1) ? ' is-last-print-frame' : ''}" data-job-frame="${escAttr(frame.id)}">
        ${frame.half ? `<div class="special-job-half${plan.landscape ? '' : ' special-job-half-mixed'}"><div class="poster-half-sheet is-paired">${slot(frame.left)}${slot(frame.right)}</div></div>` : (frame.left || frame.right).render()}
      </div>`).join('')}
      <div class="special-job-actions no-print">
        ${canPair ? `<button type="button" id="add-half-${escAttr(page.id)}" data-job-action="half" data-job-id="${escAttr(page.id)}">+ Add on the other half</button>` : ''}
        <button type="button" id="add-page-${escAttr(page.id)}" data-job-action="page" data-job-id="${escAttr(page.id)}">+ Add another page</button>
      </div>${printAdditionHtml(page, groups, catalog, resolve)}
    </section>`;
  }).join('')}</div>`;
}

export function renderPosters(container, state, routeChanged, tables) {
  recallBar();
  if (routeChanged !== undefined) onRoute = routeChanged;
  if (tables) posterTables = tables;
  const settings = resolveSettings(state.settings);
  const { years, preferred } = posterYears(state), year = years.includes(chosenYear) ? chosenYear : preferred;
  const drawn = new Map(posterGroups(year, settings, state).filter(group => group.name).map(group => [group.name, group]));
  const groups = [...POSTER_OCCASIONS.map(name => ({ name, items: drawn.get(name)?.items || [],
    firstStart: drawn.get(name)?.firstStart ?? posterOccasionStart(name, year) })),
    ...[...drawn].filter(([name]) => !POSTER_OCCASIONS.includes(name)).map(([name, group]) => ({ ...group, name }))]
    .filter(group => group.name !== 'עשרה בטבת · שחרית').map(group => group.name === 'עשרה בטבת'
      ? { ...group, items: [...group.items, ...(drawn.get('עשרה בטבת · שחרית')?.items || [])] } : group)
    .sort((a, b) => (a.firstStart ?? Infinity) - (b.firstStart ?? Infinity));
  const catalog = specialPageCatalog(groups, state, settings, year), byKey = new Map(catalog.map(entry => [entry.key, entry]));
  const resolve = key => resolveSpecialPage(byKey.get(key), settings, year);
  const current = currentSchedule(groups, state, settings, year, shulNow(websiteNow(), settings).serial);
  chosenPrintPages = normalizePrintPages(chosenPrintPages, catalog.map(entry => entry.key));
  const collectionEntries = chosenCollection ? specialCollectionEntries(catalog, chosenCollection) : [];
  if (chosenCollection) {
    chosenPrintPages = collectionEntries.map(entry => chosenPrintPages?.find(page => page.left === entry.key && !page.right)
      || newPrintPage(entry.key));
    chosen = chosenPrintPages[0]?.left || null;
    chosenGroup = collectionEntries[0]?.group || (chosenCollection === 'roshchodesh' ? 'ראש חודש' : POSTER_GROUP_DEFAULT);
  }
  if (chosenPrintPages === null) {
    if (chosenWorkflow === 'halves' && chosenHalfPagePairs?.length) chosenPrintPages = chosenHalfPagePairs.map(pair => ({ ...pair,
      left: pair.leftShacharis === 'locations' && pair.left === 'asarabteves' ? 'asaralocations' : pair.left,
      right: pair.rightShacharis === 'locations' && pair.right === 'asarabteves' ? 'asaralocations' : pair.right }));
    else if (chosenWorkflow === 'set') {
      const selected = selectedScheduleRun(chosenScope === 'all' ? groups : groups.filter(group => group.name === chosenGroup), state, settings, year, chosenSheets === 'all');
      chosenPrintPages = selected.entries.filter(entry => entry.selected && entry.value).map(entry => {
        const key = entry.poster?.key || (entry.half ? groups.find(group => group.name === entry.group)?.items.find(p => !p.handout)?.key : `occasion:${entry.group}`);
        return newPrintPage(key, chosenCopiesPerPage === 2 && resolve(key)?.half ? key : '');
      });
    } else chosenPrintPages = [];
  }
  let selectedKey = chosenPrintPages[0]?.left || chosenPrintPages[0]?.right || (chosen === '__combined__' ? `occasion:${chosenGroup}`
    : chosen === 'asarabteves' && chosenAsaraShacharis === 'locations' ? 'asaralocations' : chosen);
  if (byKey.get(selectedKey)?.poster?.dated && !byKey.get(selectedKey).value && chosenPrintPages.length <= 1
    && (!chosenPrintPages[0]?.left || !chosenPrintPages[0]?.right || chosenPrintPages[0].left === chosenPrintPages[0].right)) {
    const replacement = catalog.find(entry => entry.group === byKey.get(selectedKey).group && entry.value);
    if (replacement) {
      for (const side of ['left', 'right']) if (chosenPrintPages[0]?.[side] === selectedKey) chosenPrintPages[0][side] = replacement.key;
      selectedKey = replacement.key; chosen = selectedKey; rememberBar(); onRoute?.();
    }
  }
  const selectedEntry = byKey.get(selectedKey);
  const group = groups.find(group => group.name === selectedEntry?.group) || groups.find(group => group.name === chosenGroup)
    || groups.find(group => group.name === current?.name) || groups[0];
  const choices = catalog.filter(entry => entry.group === group?.name && !entry.locations && (!entry.poster?.dated || entry.value || entry.key === selectedKey));
  const primary = selectedEntry || choices.find(entry => entry.value) || choices[0];
  const pageChoices = choices.filter(entry => entry.value), pAt = pageChoices.findIndex(entry => entry.key === primary?.key);
  const pageCurrent = group && currentSchedule([group], state, settings, year, shulNow(websiteNow(), settings).serial, { includeExtra: true })?.key
    || pageChoices[0]?.key;
  const occasions = specialOccasionChoices(groups, catalog, { selectedKey: primary?.key });
  const occasion = (primary?.key && occasions.find(choice => choice.key === primary.key))
    || occasions.find(choice => !choice.key && choice.group === group?.name);
  const collections = SPECIAL_COLLECTIONS.filter(collection => collection.kind === 'yomtov').map(collection => ({ ...collection,
    disabled: !specialCollectionEntries(catalog, collection.kind).length }));
  const occasionValue = chosenCollection === 'yomtov' ? 'all:yomtov' : occasion?.value;
  const occasionSteps = orderedOccasionChoices(occasions, collections).filter(choice => !choice.disabled);
  const occasionAt = occasionSteps.findIndex(choice => choice.value === occasionValue);
  const previousOccasion = occasionSteps[occasionAt - 1]?.value;
  const nextOccasion = occasionSteps[occasionAt + 1]?.value;
  chosenGroup = group?.name;
  chosen = primary?.key || null;
  if (!chosenPrintPages.length && primary && !chosenCollection) chosenPrintPages = [newPrintPage(primary.key, chosenCopiesPerPage === 2 && resolve(primary.key)?.half ? primary.key : '')];
  const plan = specialPrintPlan(chosenPrintPages, resolve);
  chosenWorkflow = 'single';
  rememberBar();
  const entries = plan.frames.flatMap(frame => [frame.left, frame.right]).filter(Boolean);
  const own = primary?.poster?.own;
  const unavailable = chosenCollection === 'yomtov' ? [...new Set(occasions.filter(choice => choice.category === 'Yom Tov').map(choice => choice.group))]
    .filter(name => !collectionEntries.some(entry => entry.group === name)) : [];
  container.className = `is-sheet-view is-special-schedules${plan.landscape ? ' is-half-letter-print is-half-paired-print' : ''}`;
  container.innerHTML = specialScheduleControls({ year, years, at: years.indexOf(year), preferred, yearLabel: y => `${hebrewYear(y)} · ${y}`,
    groups: occasions, group, occasionValue, previousOccasion, nextOccasion, current,
    selected: primary?.key, choices: chosenCollection === 'yomtov' ? [] : choices, design: chosenDesign, collections, collection: chosenCollection, unavailable,
    pAt: chosenCollection === 'roshchodesh' ? -1 : pAt, pCount: pageChoices.length, pageCurrent, allMonths: chosenCollection === 'roshchodesh',
    asara: group?.name === 'עשרה בטבת', count: plan.frames.length, landscape: plan.landscape,
    printable: Boolean(plan.frames.length && !plan.issues.length), advanced: printSettingsOpen,
    margin: chosenMargin, padMin: OP_PAD_MIN, padMax: OP_PAD_MAX, padOriginal: OP_PAD, padSteps: padSteps(), padLabel,
    ink: chosenInk, brk: chosenBreak, orientation: chosenOrientation,
    canPad: entries.some(entry => entry.modern || entry.half),
    canColumns: entries.some(entry => entry.modern && !entry.half && !['vasikinboth', 'talumatar'].includes(entry.poster?.key)), canTurn: entries.some(entry => !entry.modern && entry.poster?.orientations),
    copyText: Boolean(!chosenCollection && primary?.value && primary.poster?.erevText),
    conflict: primary?.conflict, conflictPick, chartLabel,
  }) + `<div id="poster-sheet">${chosenPrintPages.length ? renderSpecialPrintJob(chosenPrintPages, plan, groups, catalog, resolve, year)
    : '<p class="hint no-print">No schedules are available for this occasion yet.</p>'}</div></section></div>`;
  const again = () => redrawInPlace(container, state);
  const commit = () => { rememberBar(); onRoute?.(); again(); };
  const selectCollection = kind => {
    if (!SPECIAL_COLLECTIONS.some(collection => collection.kind === kind)) return;
    chosenCollection = kind; chosenPrintPages = []; chosen = null;
    chosenGroup = kind === 'roshchodesh' ? 'ראש חודש' : POSTER_GROUP_DEFAULT;
    pendingAddition = null; conflictPick = 0; commit();
  };
  const selectPrimary = key => {
    const entry = byKey.get(key); if (!entry) return;
    if (chosenCollection) chosenPrintPages = [];
    chosenCollection = null;
    if (!chosenPrintPages.length) chosenPrintPages.push(newPrintPage(key));
    else chosenPrintPages[0][chosenPrintPages[0].left ? 'left' : 'right'] = key;
    chosen = key; chosenGroup = entry.group; pendingAddition = null; conflictPick = 0;
    if (key === 'asarabteves' || key === 'asaralocations') chosenAsaraShacharis = key === 'asaralocations' ? 'locations' : 'compact';
    commit();
  };
  const toGroup = (name, key) => {
    if (!name) return;
    const entry = catalog.find(entry => entry.key === key && entry.group === name)
      || catalog.find(entry => entry.group === name && entry.value && !entry.whole && !entry.locations)
      || catalog.find(entry => entry.group === name);
    if (entry) selectPrimary(entry.key);
    else { chosenCollection = null; chosenGroup = name; chosen = null; chosenPrintPages = []; pendingAddition = null; commit(); }
  };
  const toOccasion = value => {
    const collection = SPECIAL_COLLECTIONS.find(collection => collection.value === value);
    if (collection) { selectCollection(collection.kind); return; }
    const choice = occasions.find(choice => choice.value === value);
    if (choice?.group === 'ראש חודש') selectCollection('roshchodesh');
    else if (choice) toGroup(choice.group, choice.key || choice.defaultKey);
  };
  container.querySelector('#poster-year').addEventListener('change', event => { chosenYear = Number(event.target.value); pendingAddition = null; commit(); });
  for (const [id, offset] of [['poster-year-back', -1], ['poster-year-next', 1]]) container.querySelector('#' + id).addEventListener('click', () => {
    const next = years[years.indexOf(year) + offset]; if (next != null) { chosenYear = next; pendingAddition = null; commit(); }
  });
  container.querySelector('#poster-year-today').addEventListener('click', () => { chosenYear = null; pendingAddition = null; commit(); });
  container.querySelector('#poster-group').addEventListener('change', event => toOccasion(event.target.value));
  container.querySelector('#poster-group-back').addEventListener('click', () => toOccasion(previousOccasion));
  container.querySelector('#poster-group-next').addEventListener('click', () => toOccasion(nextOccasion));
  container.querySelector('#poster-group-now').addEventListener('click', () => toGroup(current?.name, current?.key));
  container.querySelector('#poster-pick')?.addEventListener('change', event => event.target.value === 'all:roshchodesh'
    ? selectCollection('roshchodesh') : selectPrimary(event.target.value));
  container.querySelector('#poster-page-back')?.addEventListener('click', () => selectPrimary(pageChoices[pAt - 1]?.key));
  container.querySelector('#poster-page-next')?.addEventListener('click', () => selectPrimary(pageChoices[chosenCollection === 'roshchodesh' ? 0 : pAt + 1]?.key));
  container.querySelector('#poster-page-now')?.addEventListener('click', () => selectPrimary(pageCurrent));
  container.querySelector('#poster-conflict')?.addEventListener('change', event => { conflictPick = Number(event.target.value) || 0; again(); });
  wireSwitch(container, 'poster-design', value => { chosenDesign = value === 'old' ? 'old' : 'new'; pendingAddition = null; commit(); });
  wireSwitch(container, 'poster-asara-option', value => selectPrimary(value === 'shacharis' ? 'asarashacharis' : value === 'locations' ? 'asaralocations' : 'asarabteves'));
  container.querySelector('.special-print-settings')?.addEventListener('toggle', event => {
    if (container.contains(event.target)) { printSettingsOpen = event.target.open; rememberBar(); }
  });
  wireSwitch(container, 'poster-ink', value => { chosenInk = value; commit(); });
  wireSwitch(container, 'poster-break', value => { chosenBreak = value; commit(); });
  wireSwitch(container, 'poster-orient', value => { chosenOrientation = value; commit(); });
  const margin = value => { chosenMargin = Math.min(OP_PAD_MAX, Math.max(OP_PAD_MIN, Math.round(Number(value) * 100) / 100)); commit(); };
  container.querySelector('#poster-margin')?.addEventListener('change', event => margin(event.target.value));
  container.querySelector('#poster-margin-back')?.addEventListener('click', () => margin(chosenMargin - OP_PAD_STEP));
  container.querySelector('#poster-margin-next')?.addEventListener('click', () => margin(chosenMargin + OP_PAD_STEP));
  container.querySelector('#poster-margin-reset')?.addEventListener('click', () => margin(OP_PAD));
  container.querySelectorAll('[data-job-action]').forEach(button => button.addEventListener('click', () => {
    const index = chosenPrintPages.findIndex(page => page.id === button.dataset.jobId), page = chosenPrintPages[index];
    const action = button.dataset.jobAction;
    if (action === 'page' || action === 'half') {
      pendingAddition = { after: page.id, side: action === 'page' ? 'page' : page.left ? 'right' : 'left', group: byKey.get(page.left || page.right)?.group, key: page.left || page.right };
      again(); revealPrintAddition(container, page.id, true); return;
    }
    if (action === 'cancel') { pendingAddition = null; again(); return; }
    chosenCollection = null;
    let addedPageId = null;
    if (action === 'remove') chosenPrintPages.splice(index, 1);
    if (action === 'remove-right') page.right = '';
    if (action === 'swap') [page.left, page.right] = [page.right, page.left];
    if (action === 'unpair') { chosenPrintPages.splice(index + 1, 0, newPrintPage(page.right)); page.right = ''; }
    if (action === 'up' || action === 'down') {
      const next = index + (action === 'up' ? -1 : 1);
      if (next >= 0 && next < chosenPrintPages.length) [chosenPrintPages[index], chosenPrintPages[next]] = [chosenPrintPages[next], chosenPrintPages[index]];
    }
    if (action === 'all' || action === 'all-halves') {
      const canonical = key => key === 'asaralocations' ? 'asarabteves' : key;
      const placed = new Set(chosenPrintPages.flatMap(page => [page.left, page.right]).map(canonical));
      const available = catalog.filter(entry => entry.value && !placed.has(entry.key) && !entry.whole && !entry.locations && !entry.poster?.combined
        && (action !== 'all-halves' || resolve(entry.key)?.half))
        .sort((a, b) => (a.value.span?.from ?? Infinity) - (b.value.span?.from ?? Infinity));
      if (action === 'all-halves') for (const existing of chosenPrintPages) {
        if (!available.length) break;
        if ([existing.left, existing.right].filter(Boolean).every(key => resolve(key)?.half) && !(existing.left && existing.right)) {
          existing[existing.left ? 'right' : 'left'] = available.shift().key;
          addedPageId ||= existing.id;
        }
      }
      const additions = [];
      for (const entry of available) {
        const last = additions.at(-1);
        if (action === 'all-halves' && last && !last.right) last.right = entry.key;
        else additions.push(newPrintPage(entry.key));
      }
      chosenPrintPages.splice(index + 1, 0, ...additions);
      addedPageId ||= additions[0]?.id;
    }
    pendingAddition = null; chosen = chosenPrintPages[0]?.left || chosenPrintPages[0]?.right || null; commit();
    if (addedPageId) revealPrintAddition(container, addedPageId);
  }));
  const addition = container.querySelector('.special-add-page');
  addition?.querySelector('[data-add-group]').addEventListener('change', event => {
    const half = pendingAddition.side !== 'page';
    const available = catalog.filter(entry => entry.value && (!half || resolve(entry.key)?.half));
    const choice = specialOccasionChoices(groups, available, { selectedKey: pendingAddition.key, availableOnly: true })
      .find(choice => choice.value === event.target.value);
    if (choice) { pendingAddition.group = choice.group; pendingAddition.key = choice.key || choice.defaultKey || null; again(); }
  });
  addition?.querySelector('[data-add-choice]').addEventListener('change', event => { pendingAddition.key = event.target.value; again(); });
  addition?.addEventListener('submit', event => {
    event.preventDefault();
    chosenCollection = null;
    const index = chosenPrintPages.findIndex(page => page.id === pendingAddition.after);
    let addedPageId;
    if (pendingAddition.side === 'page') {
      const page = newPrintPage(pendingAddition.key);
      chosenPrintPages.splice(index + 1, 0, page); addedPageId = page.id;
    } else {
      chosenPrintPages[index][pendingAddition.side] = pendingAddition.key;
      addedPageId = chosenPrintPages[index].id;
    }
    pendingAddition = null; commit();
    revealPrintAddition(container, addedPageId);
  });
  for (const frame of plan.frames) {
    const holder = container.querySelector(`[data-job-frame="${CSS.escape(frame.id)}"]`);
    const selected = [frame.left, frame.right].filter(entry => entry?.value);
    attachZmanimReference(holder, {
      title: selected.map(entry => entry.label).join(' + '), days: selected.flatMap(entry => posterReferenceDates(entry.value)), settings,
      groups: selected.every(entry => entry.poster?.handout) ? ['shacharis'] : undefined,
    });
  }
  if (primary?.value && primary.poster?.erevText) wireCopyButton(container.querySelector('#poster-copy-btn'), () => primary.poster.erevText(primary.value));
  if (own) renderOwnEditor(container.querySelector('#poster-own'), own, groups.map(group => group.name), {
    onChange: hard => {
      saveState(state);
      if (hard) { again(); return; }
      primary.value = buildOwnPoster(own, year, settings);
      for (const frame of plan.frames) {
        const entry = frame.left || frame.right;
        if (entry?.poster?.own?.id !== own.id) continue;
        entry.value = primary.value;
        const holder = container.querySelector(`[data-job-frame="${CSS.escape(frame.id)}"]`);
        holder.innerHTML = entry.render();
        attachZmanimReference(holder, { title: own.name, days: posterReferenceDates(primary.value), settings });
      }
      const heading = container.querySelector('.poster-when-what');
      if (heading) heading.textContent = `${own.name || 'Untitled sheet'} ${hebrewYear(year)}`;
      layoutPosters(container);
    },
    onDelete: () => { state.own = (state.own || []).filter(sheet => sheet.id !== own.id); saveState(state); chosenPrintPages.shift(); chosen = null; commit(); },
  });
  setPrintPage(plan.landscape ? 'letter landscape' : 'letter portrait', () => {
    const collection = SPECIAL_COLLECTIONS.find(item => item.kind === chosenCollection);
    const names = [...new Set(entries.map(entry => entry.poster?.own?.name || (entry.whole ? entry.group : entry.label)))];
    return printDocumentName(collection?.name || names.join(' + '), year);
  });
  if (plan.frames.length && !plan.issues.length) wirePrintButton(container);
  layoutPosters(container);
}
