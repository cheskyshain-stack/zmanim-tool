// The congregation's site, which is the front door: baismedrashoflakewoodcommons.org. The admin app
// lives at /admin and none of it is loaded here.
//
// Shared settings come from /data/published.json. Seasonal charts are recalculated
// automatically from the same formulas as the admin app.
//
// Each of the three pages has an address of its own: /week/, /chart/, /donate/. They are
// real files, written by build-offline.py out of this page, which is what a static host
// needs in place of a rewrite rule. See the routing block near the bottom of this file.
import { loadPublished } from './publish.js';
import { hebrewLang, escAttr } from './util.js';
import { resolveSettings } from './settings.js';
import { nextMinyan, todaysCandleLighting, clock, meridiem, howFar, candleCountdown } from './upcoming.js';
import { wireSecretDoor } from './ui/nav-helpers.js';
import { keepPosition } from './ui/keep-position.js';
import { wireCopyButton, copyToClipboard } from './ui/copy.js';
import { showBlocked } from './ui/blocked.js';
import { renderWeek } from './ui/week-view.js';
import { renderChartBrowser, chartSpreads, spreadIndexForNow, CHART_EARLY_DAYS } from './ui/chart-view.js';
import { currentOnePageSheets, layoutPosters } from './ui/posters-view.js';
import { printButtonHtml, wirePrintButton, setPrintPage, printDocumentName } from './ui/print-page.js';
import { shulNow, dateFromSerial } from './zmanim/solar.js';
import { loadTables } from './data-loader.js';
let congregationScheduleTables = null;
import { hasParsha } from './hebrew-calendar.js';
import { wireInstalledSystemBars } from './ui/system-bars.js';
import { enableWebsitePreview, isWebsitePreview, websiteNow, websitePreviewURL } from './website-clock.js';
import { installWebsitePreviewBanner } from './ui/website-preview-banner.js';
import { wireCandleLightingDialog } from './ui/candle-lighting-dialog.js';
import { preloadCalendar } from './calendar-preload.js';
import { SHUL_USEFUL_CONTACTS } from './site-contacts.js';

enableWebsitePreview(location.search);

const main = document.getElementById('main');
/** Which week /week/ is currently showing, moved by Previous/This week/Next - see
 *  renderWeekPage. Module level rather than a closure inside it so a stale-tab reload
 *  (watchForStaleTab, saveRestorePoint) can read it without renderWeekPage knowing that
 *  reloading is a thing that happens. null means "whichever is next", the page's own
 *  default. */
let weekShowing = null;
let candleDialogCleanup = null;
let chartViewCleanup = null;

/** Reload this tab after it has sat open a full day, so a page left running on a kiosk or a
 *  phone that is never actually closed eventually picks up fresh data - a republished
 *  chart, a new season, code from a deploy - rather than running forever on whatever
 *  loaded whenever it was first opened. http(s) only: the offline copy has nothing newer
 *  to fetch, and a file:// reload is a page sitting on a USB stick, not a stale tab.
 *
 *  Never in the middle of anything. A reload only ever happens at one of two kinds of
 *  moment: the instant a new page is about to open - a menu tap, back, forward - where the
 *  reader has already left for somewhere else and reloading there is simply opening that
 *  page fresh instead of from this old script; or, on the page the reader is already on,
 *  only once they have stopped touching it for a while (IDLE_BEFORE_REFRESH_MS) or have
 *  just come back to a tab that sat in the background (visibilitychange, pageshow's own
 *  bfcache restore, focus) - never mid-scroll, mid-tap, or while they are actively reading.
 *  A plain interval alone would have reloaded under a thumb mid-swipe; checking idle time
 *  first is what rules that out.
 *
 *  Timed by checking elapsed time rather than a single 24-hour setTimeout, because a
 *  background tab's timers are throttled or paused by the browser and a long setTimeout is
 *  not reliable sleep there.
 *
 *  Held back while a donation panel is open (see wireDonateFrames): pulling the page out
 *  from under somebody mid-payment is a worse cost than a day-old price sitting on screen
 *  a little longer. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
const IDLE_BEFORE_REFRESH_MS = 5 * 60 * 1000;
const RELOAD_RESTORE_KEY = 'zmanim-reload-restore';

const openedAt = Date.now();
let lastInteraction = openedAt;
const tabIsStale = () => Date.now() - openedAt >= REFRESH_AFTER_MS;
const donationPanelOpen = () => Boolean(document.querySelector('.luach-give-frame:not([hidden])'));
const publicDialogOpen = () => Boolean(main.querySelector('.luach-candle-dialog[open], .luach-info-dialog[open]'));

/** What it takes to land back where the reader was. The page itself needs nothing saved -
 *  reload() repeats the same address - so this is only the scroll position and, on
 *  /week/, which week was showing: the one piece of this site's own state that Previous,
 *  This week and Next (see renderWeekPage, weekShowing) keep off the address bar. Read
 *  once, by takeRestorePoint below, and cleared the moment it is read, so a reader who
 *  closes this tab and opens a fresh one later is never silently scrolled somewhere old. */
function saveRestorePoint() {
  try {
    sessionStorage.setItem(RELOAD_RESTORE_KEY, JSON.stringify({
      path: location.pathname, scrollY: window.scrollY, weekShowing,
    }));
  } catch { /* no sessionStorage - the reload still happens, just without the memory of it */ }
}

/** Reload now, on the page the reader is already on: the only one of the two safe moments
 *  (see watchForStaleTab) that needs saveRestorePoint, since reload() alone would otherwise
 *  land back at the top of the same page rather than where they actually were. */
function reloadInPlace() {
  saveRestorePoint();
  location.reload();
}

/** Consumed once, before the very first render on a fresh load: what to put back if this
 *  load is the other end of reloadInPlace. Null on an ordinary load, or when the saved page
 *  is not the one this address is actually on - typing a different address, or reloading by
 *  hand, must never scroll a reader somewhere that page never asked for. */
function takeRestorePoint() {
  try {
    const raw = sessionStorage.getItem(RELOAD_RESTORE_KEY);
    sessionStorage.removeItem(RELOAD_RESTORE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    return saved && saved.path === location.pathname ? saved : null;
  } catch {
    return null;
  }
}

function watchForStaleTab() {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  const markActive = () => { lastInteraction = Date.now(); };
  for (const type of ['pointerdown', 'touchstart', 'keydown', 'scroll', 'wheel']) {
    window.addEventListener(type, markActive, { passive: true, capture: true });
  }
  // The only trigger that waits rather than acting the moment it is asked: everything
  // else below is already a safe moment on its own.
  setInterval(() => {
    if (!tabIsStale() || donationPanelOpen() || publicDialogOpen()) return;
    if (Date.now() - lastInteraction < IDLE_BEFORE_REFRESH_MS) return;
    reloadInPlace();
  }, 60000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && tabIsStale() && !donationPanelOpen() && !publicDialogOpen()) reloadInPlace();
  });
  window.addEventListener('pageshow', (ev) => {
    // persisted: restored from the back-forward cache, i.e. a tab that sat aside for a
    // while - not the ordinary pageshow every fresh load also fires, which openedAt being
    // brand new already keeps tabIsStale() from acting on.
    if (ev.persisted && tabIsStale() && !donationPanelOpen() && !publicDialogOpen()) reloadInPlace();
  });
  window.addEventListener('focus', () => {
    if (tabIsStale() && !donationPanelOpen() && !publicDialogOpen()) reloadInPlace();
  });
}


/* The two marks on the menu, and the chevron on the end of each. The clock goes on the
   week, which is a list of times, and the calendar on the chart, which is the whole
   season laid out by date. Inline rather than image files: they are three small shapes,
   they take their colour from the text beside them, and a file each would be three more
   things to fetch on a page whose whole point is opening fast on a phone. aria-hidden
   because the words beside them already say it. */
const ICON_CALENDAR = `<svg class="luach-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
  <rect x="3" y="5" width="18" height="16" rx="2.6"/><path d="M8 2.6v4M16 2.6v4M3 10h18"/>
  <path d="M7.6 13.6h.01M12 13.6h.01M16.4 13.6h.01M7.6 17.4h.01M12 17.4h.01M16.4 17.4h.01" stroke-width="2.3"/>
</svg>`;
const ICON_COMMUNITY_CALENDAR = `<svg class="luach-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/><path d="M6 9h10M6 14h7"/></svg>`;
const ICON_CALENDAR_CLOCK = `<svg class="luach-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
  <path d="M10.5 21H5.6A2.6 2.6 0 0 1 3 18.4V7.6A2.6 2.6 0 0 1 5.6 5h12.8A2.6 2.6 0 0 1 21 7.6v3M8 2.6v4M16 2.6v4M3 10h18"/>
  <circle cx="17" cy="17" r="5.2"/><path d="M17 14v3l2 1.2"/>
</svg>`;
const ICON_HEART = `<svg class="luach-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 20V13h3l4-3h5a2 2 0 0 1 0 4h-4m4 0 4-3a2 2 0 0 1 3 3l-7 6H3"/><circle cx="13" cy="5" r="3"/>
</svg>`;
/* The same heart as the menu's, at the size the navy bar wants. Its own string rather than
   the menu's with a second class on it: that one is sized and stroked for a card two thirds
   of an inch tall, and reusing it here meant overriding both in CSS to undo what the class
   is for. aria-hidden, since the word beside it says it. */
const ICON_HEART_SMALL = `<svg class="luach-bar-give-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M3 20V13h3l4-3h5a2 2 0 0 1 0 4h-4m4 0 4-3a2 2 0 0 1 3 3l-7 6H3"/><circle cx="13" cy="5" r="3"/>
</svg>`;
/* Special Schedules: a sheet of paper with a star over it. Drawn in the same weight and on
   the same 24 grid as the clock and the calendar, so the menu reads as one set. */
const ICON_SHEET = `<svg class="luach-item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M6.2 2.9h7.4l4.2 4.2v14H6.2z"/><path d="M13.4 2.9v4.4h4.4"/>
  <path d="M9.2 11.4h5.6M9.2 14.6h5.6M9.2 17.8h3.4"/>
</svg>`;
const CHEVRON = `<svg class="luach-item-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4.5l7.5 7.5L9 19.5"/></svg>`;
/* An arrow leaving a box rather than the chevron the other two carry. A chevron says the
   site goes on somewhere; this one leaves the site altogether, and the mark should say so
   before it is pressed rather than after. */
const OUTWARD = `<svg class="luach-item-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M14 4.5h5.5V10M19.5 4.5l-8 8M17 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 4 18.5v-10A1.5 1.5 0 0 1 5.5 7H10"/>
</svg>`;

/** The two things this site offers, named once.
 *
 *  The button on the menu and the bar at the top of the page it opens say the same words,
 *  so pressing one lands somewhere that confirms what you pressed. They used to disagree:
 *  Weekly Zmanim opened a page headed "This week's schedule" and Zmanim chart opened one
 *  headed "The chart", which is two names for each of two things on a site that only has
 *  two things. Written here rather than in both places, so they cannot drift apart again. */
const PAGE_NAMES = { week: 'Weekly Zmanim', chart: 'Zmanim Chart', schedules: 'Special Schedules', donate: 'Donate' };

/* The marks on the giving cards, drawn in the same weight as the menu's own and ringed in
   gold, so a card is recognisable before its title is read. */
const GIVE_ICONS = {
  shul: '<path d="M4.4 20.6V11l7.6-4.8 7.6 4.8v9.6"/><path d="M2.8 20.6h18.4"/><path d="M12 6.2V3.1M12 3.1h3l-1 1.2 1 1.2h-3"/><path d="M9.9 20.6v-3.9a2.1 2.1 0 0 1 4.2 0v3.9"/><path d="M7.4 12.6h.01M16.6 12.6h.01"/>',
  crane: '<path d="M6.4 20.6V4.4"/><path d="M4.2 20.6h4.4"/><path d="M6.4 6.6h13.4"/><path d="M6.4 4.4l3.2 2.2M6.4 4.4l-2.6 2.2"/><path d="M17.4 6.6v3.2"/><path d="M15.6 9.8h3.6l-1.8 2.4z"/><path d="M11 13.6h7.8v7h-7.8z" opacity="0.9"/>',
  /* The Donors' Fund's own mark: one unit is a broad crescent with a thin one tucked behind
     it, and the mark is that unit at 0, 120 and 240 degrees. Traced off the artwork the user
     supplied, since the container cannot reach thedonorsfund.org to take the real file: the
     gold was masked out of the picture, the six shapes separated, and the outline of one
     pair followed and simplified to within a pixel. Drawn once and turned, rather than all
     six traced, so the three units are exactly alike where the picture's were a few degrees
     out. If the real SVG turns up, replace these two strings with its paths. */
  swirl: [0, 120, 240].map((a) => [
    'M19.12 9.81L19.68 10.68L20.08 11.64L20.39 12.71L20.59 13.98L20.59 16.42L20.34 17.95L20.08 18.91L19.57 20.24L19.22 20.9L18.71 21.61L17.85 22.42L17.19 22.83L16.42 23.08L15.46 23.13L14.9 23.03L14.14 22.73L13.42 22.22L13.12 21.86L13.88 21.71L14.59 21.46L15.41 21.05L16.07 20.59L16.73 19.98L17.19 19.42L18.1 17.85L18.86 15.81L19.32 13.73L19.42 11.75L19.32 10.73Z',
    'M18.46 9.25L18.66 10.07L18.81 11.54L18.71 13.73L18.3 15.71L17.8 17.13L17.29 18.2L16.58 19.27L15.71 20.08L15.05 20.44L14.29 20.64L13.47 20.64L12.76 20.44L12 20.03L11.49 19.52L11.39 19.27L12.61 19.17L13.47 18.91L14.14 18.61L14.95 18.05L16.42 16.47L17.49 14.69L18.25 12.61L18.51 11.08Z',
  ].map((d) => `<path fill="currentColor" stroke="none" transform="rotate(${a} 12 12)" d="${d}"/>`).join('')).join(''),
  /* Zelle's own Z, the published glyph rather than a drawing of one: the outline from the
     simple-icons set, which takes it from zellepay.com and puts the icons under CC0. The
     name and the mark stay Zelle's; this is here to say which service the card means, which
     is what a payment mark is for. It fills the box top to bottom, so the size that suits
     the line icons leaves it looking shrunken. See .luach-give-mark-svg.is-brand. */
  zelle: '<path fill="currentColor" stroke="none" d="M13.559 24h-2.841a.483.483 0 0 1-.483-.483v-2.765H5.638a.667.667 0 0 1-.666-.666v-2.234a.67.67 0 0 1 .142-.412l8.139-10.382h-7.25a.667.667 0 0 1-.667-.667V3.914c0-.367.299-.666.666-.666h4.23V.483c0-.266.217-.483.483-.483h2.841c.266 0 .483.217.483.483v2.765h4.323c.367 0 .666.299.666.666v2.137a.67.67 0 0 1-.141.41l-8.19 10.481h7.665c.367 0 .666.299.666.666v2.477a.667.667 0 0 1-.666.667h-4.32v2.765a.483.483 0 0 1-.483.483Z"/>',
  heart: '<path d="M3 20V13h3l4-3h5a2 2 0 0 1 0 4h-4m4 0 4-3a2 2 0 0 1 3 3l-7 6H3"/><circle cx="13" cy="5" r="3"/>',
  building: '<path d="M5 21V5.4A1.4 1.4 0 0 1 6.4 4h11.2A1.4 1.4 0 0 1 19 5.4V21"/><path d="M3.2 21h17.6"/><path d="M9 8h.01M15 8h.01M9 12h.01M15 12h.01"/><path d="M10.3 21v-4.2h3.4V21"/>',
  hand: '<path d="M3.4 13.6l3-1.2a3 3 0 0 1 2.2 0l2.6 1a2.4 2.4 0 0 0 .9.2h2.3a1.5 1.5 0 0 1 0 3h-3.6"/><path d="M3.4 13.6V20m0-1.4l4.2 1.6a3 3 0 0 0 1.8.1l8.2-2.2a1.9 1.9 0 0 0 1.4-1.8"/><path d="M14.6 9.6s-2.9-1.7-2.9-3.6a1.7 1.7 0 0 1 2.9-1.1 1.7 1.7 0 0 1 2.9 1.1c0 1.9-2.9 3.6-2.9 3.6z"/>',
  book: '<path d="M12 6.6C10.4 5.3 8.4 4.7 5 4.7A1 1 0 0 0 4 5.7v11.1a1 1 0 0 0 1 1c3.4 0 5.4.6 7 1.9 1.6-1.3 3.6-1.9 7-1.9a1 1 0 0 0 1-1V5.7a1 1 0 0 0-1-1c-3.4 0-5.4.6-7 1.9z"/><path d="M12 6.6V19.7"/>',
  send: '<path d="M20.6 3.4L10.4 13.6"/><path d="M20.6 3.4l-6.5 17.2-3.7-7-7-3.7z"/>',
  people: '<circle cx="9.2" cy="8.4" r="2.9"/><path d="M3.8 18.4a5.4 5.4 0 0 1 10.8 0"/><circle cx="17.4" cy="9.8" r="2.2"/><path d="M15.6 15.2a4 4 0 0 1 4.9 3.2"/>',
  drop: '<path d="M12 3.4s5.4 5.6 5.4 9.2a5.4 5.4 0 0 1-10.8 0C6.6 9 12 3.4 12 3.4z"/>',
  flame: '<path d="M12 21c3.3 0 5.6-2.1 5.6-5 0-4.2-4.4-5.6-3.6-9.6-2.4 1-3.6 3-3.6 5 0 1.4-.7 2-1.4 2s-1.3-.6-1.3-1.8C6.9 13 6.4 14.3 6.4 16c0 2.9 2.3 5 5.6 5z"/>',
  // Beside the host name over an embedded form. A form in a frame has no address bar of its
  // own, so this line is the only place a donor can see whose page they are typing into.
  lock: '<path d="M6.6 10.4h10.8a1.6 1.6 0 0 1 1.6 1.6v6.4a1.6 1.6 0 0 1-1.6 1.6H6.6A1.6 1.6 0 0 1 5 18.4V12a1.6 1.6 0 0 1 1.6-1.6Z"/><path d="M8.4 10.4V7.9a3.6 3.6 0 0 1 7.2 0v2.5"/>',
  // A card with its stripe. The one way on this page that is not a named service, so it is
  // drawn as the thing itself rather than as anybody's mark.
  card: '<path d="M4.4 5.6h15.2a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2H4.4a2 2 0 0 1-2-2V7.6a2 2 0 0 1 2-2Z"/><path d="M2.4 10.2h19.2"/><path d="M6 14.6h3.4"/>',
  // The chevron on a closed drawer, which turns to point up when it opens.
  chev: '<path d="M6.4 9.6l5.6 5.4 5.6-5.4"/>',
};
const giveIcon = (key, cls) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GIVE_ICONS[key] || ''}</svg>`;

/** The ways to give, and the page that lists them.
 *
 *  Donate used to be one button that left the site for one payment page. There is more
 *  than one way to give and more than one thing to give to, so it opens a page of them
 *  instead, and this list is that page. Adding a way, or filling one in, is a line here.
 *
 *  The page starts with collapsed campaigns. Each campaign reveals only its accepted
 *  payment methods; selecting one then reveals the form or recipient details below it.
 *  What is inside differs by way:
 *
 *  `accounts` is one or more payment pages, which is what the card and ACH way holds: the
 *  shul and the building fund bill through two separate merchant pages, so each is named
 *  and gets its own Donate. A `href` opens in a new tab if nothing wires it up, and
 *  wireDonateFrames catches the click and brings the form onto this page instead. The tab
 *  is the floor rather than the intent: this site can be installed to a home screen and run
 *  in a window with no address bar, and a payment page in there would have no URL and no
 *  padlock to check it by, so the frame carries the host name itself.
 *
 *  `funds` records the designations available inside a merchant's form. `zelle` on an
 *  account is its confirmed recipient email, scoped to that campaign.
 *
 *  `copy` is something to be typed into another app rather than somewhere to go, which is
 *  what Zelle and The Donors' Fund are: `label` says what it is and `value` is the thing
 *  itself, which gets a button that puts it on the clipboard, since this is read on a phone
 *  and the other app is a tap away. `how` is the sentence above it, for when handing over
 *  the value is not the whole of what somebody has to do. A way with nothing in it yet says
 *  its details are to follow, so the page says what exists rather than pretending it does
 *  not.
 */
/** One federal tax ID for the donation footer and DAF provider searches. */
const SHUL_TAX_ID = '26-4527675';

/** The footer that ends every page: the address.
 *
 *  The tax ID used to sit under it here, on every page, on the reasoning that a donor is
 *  asked for it away from this site entirely and it should be on whatever page they happen
 *  to have open. It has moved into the 501(c)(3) line on the donation page, which is a
 *  better home than that reasoning allowed for: on its own in a footer it was a number with
 *  no account of itself, and beside the words saying what the shul is and that a donation is
 *  deductible it is the thing those words are about. Somebody copying it for an accountant
 *  now copies it from a sentence that says what it is.
 *
 *  Still wrapped in a div rather than left as one loose line. The donation page lays its
 *  children out with a 0.6rem gap and the wrapper is what keeps that gap outside the footer
 *  rather than inside it, which is what used to make the footer a different shape on the two
 *  pages. It matters again the moment a second line comes back. */
const footHtml = (s) => `<div class="luach-footer">
      <p class="luach-foot">${footAddressHtml(s.footerAddress)}</p>
    </div>`;

function usefulContactsHtml() {
  const sections = [
    { id: 'community', name: 'Community services', icon: '<path d="M3 11 12 4l9 7M5 10v10h14V10m-10 10v-7h6v7"/>' },
    { id: 'gabboim', name: 'Gabboim', icon: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a6 6 0 0 1 3 4v2"/>' },
    { id: 'mikva', name: 'Mikva & eruv', icon: '<path d="M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11Z"/>' },
    { id: 'leadership', name: 'Rav', icon: '<path d="M4 19.5h16M7 19.5v-14l5-2 5 2v14M10 8h4m-4 4h4m-4 4h4"/>' },
  ];
  const count = SHUL_USEFUL_CONTACTS.reduce((total, group) => total + group.people.length, 0);
  const icon = contents => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${contents}</svg>`;
  const callIcon = icon('<path d="m7 3 3 5-2 2a15 15 0 0 0 6 6l2-2 5 3-1 4C10 22 2 14 3 4Z"/>');
  return `<section class="luach-info-directory" aria-labelledby="luach-info-directory-title">
    <div class="luach-info-directory-heading"><h3 id="luach-info-directory-title">Useful contacts</h3><span>${count} contacts</span></div>
    <p class="luach-info-search-status" role="status" aria-live="polite" hidden></p>
    ${sections.map(section => {
      const groups = SHUL_USEFUL_CONTACTS.filter(group => group.section === section.id);
      const total = groups.reduce((sum, group) => sum + group.people.length, 0);
      return `<details class="luach-info-section" data-info-section="${escAttr(section.name)}">
        <summary><span class="luach-info-section-icon">${icon(section.icon)}</span><span class="luach-info-section-label"><span>${escAttr(section.name)}</span><small data-info-count>${total} contact${total === 1 ? '' : 's'}</small></span>${icon('<path d="m7 10 5 5 5-5"/>')}</summary>
        <div class="luach-info-section-body">${groups.map(group => `<section class="luach-info-group">
          <h4${group.description ? ' class="luach-sr"' : ''}>${escAttr(group.category)}</h4>
          ${group.description ? `<p class="luach-info-group-note">${escAttr(group.description)}</p>` : ''}
          <ul>${group.people.map(person => `<li class="luach-info-person">
            <a class="luach-info-phone" href="tel:+1${person.phone.replace(/\D/g, '')}" aria-label="${escAttr('Call ' + (person.name ? person.name + ', ' : '') + group.category + ' at ' + person.phone)}"><span class="luach-info-person-copy">${person.name ? `<span class="luach-info-person-name">${escAttr(person.name)}</span>` : ''}<span class="luach-info-number">${escAttr(person.phone)}</span></span><span class="luach-info-call">${callIcon}</span></a>
          </li>`).join('')}</ul>
        </section>`).join('')}</div>
      </details>`;
    }).join('')}
  </section>`;
}

const siteInfoDialogHtml = (s, legal = '') => `<dialog id="luach-info-dialog" class="luach-info-dialog no-print" aria-labelledby="luach-info-title">
    <div class="luach-info-header">
      <div class="luach-info-heading"><h2 id="luach-info-title">Info</h2><button type="button" class="luach-info-close" data-site-info-close aria-label="Close Info">&times;</button></div>
      <label class="luach-info-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input type="search" data-info-search aria-label="Search contacts" placeholder="Search contacts" autocomplete="off"></label>
    </div>
    <div class="luach-info-content" tabindex="0" role="region" aria-label="Shul information and useful contacts">
    <div class="luach-info-contact">
      ${footHtml(s)}
      <p class="luach-home-email"><a href="mailto:info@baismedrashoflakewoodcommons.org" class="luach-contact-email" aria-label="Email info@baismedrashoflakewoodcommons.org">Email the shul</a></p>
    </div>
    ${usefulContactsHtml()}
    <details class="luach-info-about"><summary>About &amp; privacy</summary>
      ${legal}
      <p class="luach-calculation-credit">Zmanim calculations by <a href="mailto:rambamkh@gmail.com">Shai Hershfeld</a></p>
      <p class="luach-calculation-credit"><a href="/privacy/google-calendar/">Google Calendar privacy</a></p>
    </details>
    </div>
  </dialog>`;

const siteFooterHtml = (s, legal = '') => `<footer class="luach-site-footer no-print">
  <button type="button" class="luach-info-button" data-site-info aria-haspopup="dialog" aria-controls="luach-info-dialog"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 10v7m0-10v1"/></svg>Info</button>
  ${siteInfoDialogHtml(s, legal)}
</footer>`;

/** Delegate once from main for the homepage header and the Donate footer. */
function wireSiteInfo() {
  let trigger = null;
  const fitInfoViewport = () => {
    const dialog = main.querySelector('.luach-info-dialog[open]');
    if (!dialog) return;
    const view = window.visualViewport;
    const width = view?.width || innerWidth, height = view?.height || innerHeight;
    dialog.style.setProperty('--info-view-width', `${width}px`);
    dialog.style.setProperty('--info-view-height', `${height}px`);
    dialog.style.setProperty('--info-view-x', `${(view?.offsetLeft || 0) + width / 2}px`);
    dialog.style.setProperty('--info-view-y', `${(view?.offsetTop || 0) + height / 2}px`);
  };
  window.visualViewport?.addEventListener('resize', fitInfoViewport);
  window.visualViewport?.addEventListener('scroll', fitInfoViewport);
  window.addEventListener('resize', fitInfoViewport);
  const searchStates = new WeakMap();
  const filterContacts = input => {
    const dialog = input.closest('.luach-info-dialog');
    const content = dialog.querySelector('.luach-info-content');
    const sections = [...dialog.querySelectorAll('.luach-info-section')];
    const query = input.value.trim().toLocaleLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
    if (query && !searchStates.has(dialog)) searchStates.set(dialog, { openStates: new Map(sections.map(section => [section, section.open])), scrollTop: content.scrollTop });
    dialog.classList.toggle('is-searching', Boolean(query));
    const numeric = query && /^[\d\s()+.\-]+$/.test(query) ? query.replace(/\D/g, '') : '';
    let total = 0;
    sections.forEach(section => {
      let visible = 0;
      section.querySelectorAll('.luach-info-group').forEach(group => {
        let matches = 0;
        group.querySelectorAll('.luach-info-person').forEach(person => {
          const text = `${section.dataset.infoSection} ${group.querySelector('h4').textContent} ${group.querySelector('.luach-info-group-note')?.textContent || ''} ${person.textContent}`.toLocaleLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
          const show = numeric ? person.querySelector('a').getAttribute('href').replace(/\D/g, '').includes(numeric) : text.includes(query);
          person.hidden = !show;
          if (show) matches++;
        });
        group.hidden = matches === 0;
        visible += matches;
      });
      section.hidden = visible === 0;
      section.querySelector('[data-info-count]').textContent = `${visible} contact${visible === 1 ? '' : 's'}`;
      if (query) section.open = visible > 0;
      else if (searchStates.has(dialog)) section.open = searchStates.get(dialog).openStates.get(section);
      total += visible;
    });
    if (query) content.scrollTop = 0;
    else if (searchStates.has(dialog)) {
      content.scrollTop = searchStates.get(dialog).scrollTop;
      searchStates.delete(dialog);
    }
    const status = dialog.querySelector('.luach-info-search-status');
    status.hidden = !query;
    status.textContent = total ? `${total} matching contact${total === 1 ? '' : 's'}` : 'No contacts found. Try another name or service.';
  };
  main.addEventListener('input', event => {
    if (event.target.matches('[data-info-search]')) filterContacts(event.target);
  });
  main.addEventListener('click', event => {
    const opener = event.target.closest('[data-site-info]');
    if (opener) {
      const dialog = main.querySelector('.luach-info-dialog');
      if (dialog.open) return;
      trigger = opener;
      const search = dialog.querySelector('[data-info-search]');
      if (search.value) { search.value = ''; filterContacts(search); }
      dialog.showModal();
      fitInfoViewport();
      dialog.querySelector('.luach-info-content').scrollTop = 0;
      updateFootDots();
      return;
    }
    const dialog = event.target.closest('.luach-info-dialog');
    if (!dialog) return;
    const summary = event.target.closest('.luach-info-section > summary, .luach-info-about > summary');
    if (summary) {
      event.preventDefault();
      const section = summary.parentElement, opening = !section.open;
      const content = dialog.querySelector('.luach-info-content');
      const top = summary.getBoundingClientRect().top;
      dialog.querySelectorAll('.luach-info-section, .luach-info-about').forEach(other => {
        other.open = other === section && opening;
      });
      content.scrollTop += summary.getBoundingClientRect().top - top;
      return;
    }
    if (event.target.closest('[data-site-info-close]')) dialog.close();
    else if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    }
  });
  main.addEventListener('close', event => {
    if (event.target.matches('.luach-info-dialog') && trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, true);
  window.addEventListener('beforeprint', () => main.querySelector('.luach-info-dialog[open]')?.close());
}

/** The address, cut so that where it takes two lines the break falls between the shul's name
 *  and its street address.
 *
 *  It is one line at 600px and up and two below that, which is every phone. Left to the
 *  browser the break went wherever the last word fitted, which on a 375px phone was
 *  "Bais Medrash of Lakewood Commons 44 / Coles Way Lakewood, NJ 08701": the street number
 *  stranded at the end of the name, reading as though the shul were on 44. The shul asked for
 *  the name on one line and the address on the other, which is how anybody would write it out.
 *
 *  **Cut in front of the first word that begins with a digit**, which for a street address is
 *  its house number. Read off the string rather than stored as two fields, because this is one
 *  line somebody types in Settings and it is not worth two boxes; and a value with no such
 *  word (a shul with no number in its address, a line typed some other way) is handed back
 *  whole and wraps as it always did, rather than being cut somewhere that makes no sense.
 *
 *  The two halves are inline-block, not flex items. Inline-block gives the same thing a flex
 *  row would, the second half moving to a line of its own rather than breaking mid-address,
 *  and keeps two things flex would take away: the space between them is still a real space in
 *  the markup, so copying the address off the page still gets one, and a half too wide for the
 *  screen wraps inside itself instead of running off the side. */
function footAddressHtml(value) {
  const text = String(value ?? '');
  const at = text.search(/\s\d/);
  const part = (s) => `<span class="luach-foot-part">${escAttr(s)}</span>`;
  if (at < 0) return part(text);
  return `${part(text.slice(0, at))} <span class="luach-foot-part" style="position:relative"><span class="luach-foot-dot" aria-hidden="true" style="position:absolute;right:100%;top:0;text-align:center;visibility:hidden">·</span>${escAttr(text.slice(at + 1))}</span>`;
}


// Show the separator only while the name and address share a rendered line.
function updateFootDots() {
  main.querySelectorAll('.luach-foot-dot').forEach(dot => {
    const address = dot.parentElement;
    const name = address.previousElementSibling;
    if (!name) return;
    const parent = address.parentElement;
    const style = getComputedStyle(parent);
    const available = parent.clientWidth - parseFloat(style.paddingLeft || 0) - parseFloat(style.paddingRight || 0);
    const fontSize = parseFloat(getComputedStyle(address).fontSize);
    const fits = name.getBoundingClientRect().width + address.getBoundingClientRect().width + fontSize * 1.2 <= available;
    address.style.marginLeft = fits ? '0.85em' : '0';
    const a = address.getBoundingClientRect();
    const n = name.getBoundingClientRect();
    const gap = a.left - n.right;
    dot.style.width = Math.max(0, gap) + 'px';
    dot.style.visibility = Math.abs(a.top - n.top) < 2 && gap > 0 ? 'visible' : 'hidden';
  });
}
new ResizeObserver(updateFootDots).observe(main);
new MutationObserver(updateFootDots).observe(main, { childList: true, subtree: true });
document.fonts.ready.then(updateFootDots);

const DONATE = {
  name: 'Donate',
  heading: 'Donate',
  thanks: 'Choose a campaign',
  legal: 'New Jersey 501(c)(3) nonprofit',
  deductible: 'Donations are tax deductible to the extent permitted by law.',
  ways: [
    {
      title: 'Card \u00b7 ACH',
      blurb: 'Credit card, debit card, or bank account',
      icon: 'card',
      accounts: [
        {
          title: 'Bais Medrash',

          href: 'https://secure.cardknox.com/bmoflakewoodcommons1',
          funds: [
            { label: 'Aliyos', icon: 'book' },
            { label: 'Membership', icon: 'people' },
            { label: 'Hall', icon: 'building' },
            { label: 'Mikva', icon: 'drop' },
            { label: 'Ner tamid', icon: 'flame' },
            { label: 'Rabbi Fendel\u2019s learning programs' },
            { label: 'Eiruv' },
            { label: 'Tzorchei Yom Tov' },
            { label: 'Ravs Fund' },
            { label: 'Kimcha Dpischa' },
            { label: 'Matanos Le\u2019evyonim' },
          ],
        },
        {
          title: 'Ravs Fund',
          // Zelle is temporarily paused. Restore only when the user requests it.
          href: 'https://secure.cardknox.com/ravsfundtzorcheishchuna',
        },
        {
          title: 'Eiruv / Building Fund',
          href: 'https://secure.cardknox.com/lckerenhabinyan',
        },
        {
          title: 'Neileich',
          zelle: 'donations@neileich.org',
          href: 'https://secure.cardknox.com/neileich',
          websiteHref: 'https://www.neileich.org/',
          websiteLabel: 'Visit Neileich\u2019s full website',
        },
        { title: 'Keren Zichron Zechariah', href: 'https://secure.cardknox.com/kerenzichronzechariah', cta: 'Donate' },
      ],
    },
    {
      title: 'Zelle',
      how: 'Send through Zelle in your banking app.',
      note: 'Please include the purpose in your Zelle note.',
      icon: 'zelle',
      recipient: 'Bais Medrash of Lakewood Commons',
      copy: { label: '', buttonLabel: 'Copy email' },
    },
    {
      // An outside donor-advised fund, not something the shul holds. Somebody with money
      // already in their own Donors' Fund account gives to the shul out of it, so the
      // words are about spending an account they have rather than opening one here.
      title: 'DAF',
      blurb: 'Donor Advised Fund',
      icon: 'shul',
      iconImage: '/assets/daf-providers-transparent.png',
      // Local provider artwork keeps the complete list available without another host.
      providers: [
        { name: 'The Donors Fund', url: 'https://www.thedonorsfund.org/portal/sign-in', logo: '/assets/daf-donors-fund.svg' },
        { name: 'Pledger', url: 'https://pledgercharitable.org/', logo: '/assets/daf-pledger.svg' },
        { name: 'OJC Fund', url: 'https://portal.ojcfund.org/Account/Login', logo: '/assets/daf-ojc.png' },
        { name: 'Matbia', url: 'https://app.matbia.org/welcomebox', logo: '/assets/daf-matbia.svg' },
      ],
      how: 'Search using the shul\u2019s EIN.',
      copy: { label: 'EIN', value: SHUL_TAX_ID, buttonLabel: 'Copy EIN' },
      taxId: SHUL_TAX_ID,
    },
  ],
};

/** A gold hairline with a diamond in the middle. Decoration, so it says nothing to a
 *  screen reader. */
const rule = () => '<div class="luach-rule" aria-hidden="true"><i></i></div>';

/* The two marks on the "what is on next" boxes. A minyan is people, and הדלקת נרות is
   candles: both are drawn in the same line weight as the menu's own marks and take their
   colour from the box they sit in. */
const ICON_MINYAN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="12" cy="8.4" r="2.9"/><path d="M6.6 18.4a5.4 5.4 0 0 1 10.8 0"/>
  <circle cx="4.4" cy="10.6" r="2"/><path d="M1.6 17.4a3 3 0 0 1 3.4-2.9"/>
  <circle cx="19.6" cy="10.6" r="2"/><path d="M22.4 17.4a3 3 0 0 0-3.4-2.9"/>
</svg>`;
const ICON_CANDLES = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M9 6.2c0-1.6 1.4-2.4 1.4-3.9 1.3 1 1.9 2.3 1.9 3.9a1.65 1.65 0 0 1-3.3 0z" fill="currentColor" stroke="none"/>
  <path d="M15.4 8.1c0-1.3 1.1-2 1.1-3.2 1.1.8 1.6 1.9 1.6 3.2a1.35 1.35 0 0 1-2.7 0z" fill="currentColor" stroke="none"/>
  <path d="M8.6 9.4h3.4v10.2H8.6zM15.1 11.3h3.3v8.3h-3.3z"/>
  <path d="M5.4 19.6h13.6"/>
</svg>`;
/* The little hourglass before "in 27 minutes". */
const ICON_WAIT = `<svg class="luach-next-wait" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M7 3h10M7 21h10M7 3c0 4.5 5 5.6 5 9 0-3.4 5-4.5 5-9M7 21c0-4.5 5-5.6 5-9 0 3.4 5 4.5 5 9"/>
</svg>`;

/** What is on next: the next מנין, and on an ערב שבת or an ערב יום טוב הדלקת נרות beside it.
 *
 *  The first thing on the page, because it is the one question the site is opened to
 *  answer most of the time. Everything it says comes out of upcoming.js, which reads the
 *  published charts rather than working the times out again, so this can never quote a
 *  time the week's own page disagrees with.
 *
 *  One box on most days and two on a Friday, which is why they are a wrapping row rather
 *  than a fixed pair: alone, a box takes the whole width; together they share it, and on a
 *  narrow enough phone they stack instead of being squeezed.
 *
 *  Either box can be missing. Past the end of what has been published there is no מנין
 *  left to name, and הדלקת נרות appears only on a day that has one: an ערב שבת with a chart
 *  row, or an ערב יום טוב off the sheet the shul hangs for it. Nothing is drawn at all rather
 *  than a box with a dash in it.
 *
 *  aria-live, so that when the card redraws itself on the timer a screen reader is told
 *  what changed instead of the page silently becoming something else. */
// Homepage minyan visibility, independent of candle lighting.
const SHOW_NEXT_MINYAN = true;
function nextUpState(published, settings) {
  const state = { settings: published.settings, sheets: published.sheets, rules: published.rules || [] };
  const now = websiteNow();
  // A chart that cannot be read must not take the page down with it: the menu below is
  // the point of this screen and it works whether or not this card has anything to say.
  const safely = (fn) => { try { return fn(); } catch { return null; } };
  return [
    SHOW_NEXT_MINYAN ? safely(() => nextMinyan(now, state, settings)) : null,
    safely(() => todaysCandleLighting(now, state, settings)),
  ];
}

function nextUpHtml([minyan, candles]) {
  if (!minyan && !candles) return '';
  const paired = Boolean(minyan && candles);

  // Keep the name and its room together when a narrow card puts the time on its own row.
  // Both Hebrew pieces retain their own direction inside the shared description.
  const box = (kind, icon, item, tone) => {
    if (!item) return '';
    const candle = tone === 'is-candles' ? candleCountdown(item) : null;
    const when = candle ? candle.text : howFar(item);
    const description = `<bdi class="luach-next-what"${hebrewLang(item.name)}>${escAttr(item.name)}</bdi>
      ${item.place ? `<bdi class="luach-next-where"${hebrewLang(item.place)}>${escAttr(item.place)}</bdi>` : ''}`;
    const lookup = tone === 'is-candles' ? ` role="button" tabindex="0" aria-haspopup="dialog" aria-label="Candle lighting, ${escAttr(clock(item.mins))} ${escAttr(meridiem(item.mins))}. Look up another ZIP code" data-candle-date="${escAttr(item.serial)}"` : '';
    return `<div class="luach-next-box ${tone}${candle?.urgent ? ' is-urgent' : ''}"${lookup}>
      <p class="luach-next-head">${escAttr(kind)}</p>
      <div class="luach-next-body">
        <span class="luach-next-mark" aria-hidden="true">${icon}</span>
        <div class="luach-next-main">
          ${paired ? `<div class="luach-next-description">${description}</div>` : description}
          <span class="luach-next-time">${escAttr(clock(item.mins))}<small>${escAttr(meridiem(item.mins))}</small></span>
        </div>
      </div>
      ${when ? `<p class="luach-next-when">${ICON_WAIT}<span class="luach-next-countdown">${escAttr(when).replace(/(\d+) (hours?|minutes?|seconds?)/g, '$1&nbsp;$2')}</span></p>` : ''}
    </div>`;
  };
  return `<div class="luach-next${paired ? ' is-paired' : ''}" aria-live="polite">
    ${box('Next minyan', ICON_MINYAN, minyan, 'is-minyan')}${box('Candle lighting', ICON_CANDLES, candles, 'is-candles')}
  </div>`;
}

/** The navy cap at the top of every screen here, curved and edged in gold. It carries
 *  nothing on the menu and the way back on the pages behind it, so that going in and
 *  coming out look like one site.
 *
 *  It also carries Donate, at the far end, on the two pages that are not the donation
 *  page. The reason is what these pages are: somebody opens the week's times twice a day
 *  for years, and the donation page perhaps once, so the times are the only thing that
 *  regularly puts this site in front of the people who daven here. Before this, a person
 *  looking up mincha had no way to give without backing out to the menu first and going
 *  in again, which is a road nobody takes while checking a time.
 *
 *  Takes the route rather than the title now, because it has to know which page it is on:
 *  a link to the page you are already reading is furniture, so the donation page gets the
 *  bar without it.
 *
 *  In the bar rather than anywhere else on the page for two reasons. The bar is already
 *  marked no-print, so this can never reach the printed board, and the chart underneath it
 *  is a sheet of paper that must not be written on. And it stays at the top rather than
 *  moving with a long list of times, so it is in the same place on both pages. */
function backBar(where) {
  const schedulePage = where === 'chart' || where === 'schedules';
  return `<div class="luach-bar no-print">
    <a class="luach-back" href="${schedulePage ? '/week/' : '/'}" aria-label="${schedulePage ? 'Back to Weekly Zmanim' : where === 'donate' ? 'Back to Home' : 'Back to Menu'}">&larr; ${schedulePage ? 'Zmanim' : where === 'donate' ? 'Home' : 'Menu'}</a>
    <h1 class="luach-bar-title">${escAttr(where === 'week' ? 'Zmanim' : PAGE_NAMES[where] || '')}</h1>
    ${where === 'donate' ? '' : `<a class="luach-bar-give" href="/donate/">${ICON_HEART_SMALL}Donate</a>`}
  </div>`;
}

/** The masthead is a sibling of the menu rather than sitting inside it, so that its navy
 *  band reaches both edges of the window the way the band on the pages behind it does. In
 *  the middle of the centred column it stopped at the column's own 34rem and read as a
 *  navy card floating in the page: measured at 1280px, it ran 352 to 928 instead of 0 to
 *  1280. On a phone the two are the same thing, which is how it went unnoticed. */
function homeHtml(published) {
  const s = published.settings;
  // The build copies this same template into the initial HTML, before scripts arrive.
  return `${document.getElementById('luach-home-header').innerHTML}
    <div class="luach-home-layout">
    <div class="luach-home">
    ${nextUpHtml(nextUpState(published, resolveSettings(published.settings)))}
    <nav class="luach-menu">
      <a class="luach-item luach-home-primary" href="/week/">
        ${ICON_CALENDAR_CLOCK}<span class="luach-item-copy"><span class="luach-item-title">Zmanim</span><span class="luach-item-description">Daily minyanim &amp; Shabbos times</span></span>${CHEVRON}
      </a>
      <a class="luach-item" href="/donate/">
        ${ICON_HEART}<span class="luach-item-copy"><span class="luach-item-title">${escAttr(DONATE.name)}</span><span class="luach-item-description">Support our shul and community</span></span>${CHEVRON}
      </a>
      <a class="luach-item luach-calendar-card" href="/messages/" data-community-calendar>
        ${ICON_COMMUNITY_CALENDAR}<span class="luach-item-copy"><span class="luach-item-title">Shul Messages</span><span class="luach-item-description">Updates from our shul</span></span>${CHEVRON}
      </a>
    </nav>
    </div>
    </div>
    ${siteInfoDialogHtml(s)}`;
}

/** Read both the date and parsha in the shul's calendar, including after a tab wakes. */
async function refreshHomeDate(settings) {
  const label = main.querySelector('.luach-home-date');
  if (!label) return;
  const { serial } = shulNow(websiteNow(), settings);
  const date = dateFromSerial(serial);
  const text = new Intl.DateTimeFormat('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(date).replace(/^Saturday,/, 'Shabbos,');
  label.textContent = text;
  try {
    const tables = await loadTables();
    if (!label.isConnected) return;
    const shabbos = serial + (6 - date.getUTCDay() + 7) % 7;
    const parsha = hasParsha(shabbos, { ...settings, english: true }, tables);
    label.textContent = text + (parsha ? ` · Parshas ${parsha}` : '');
  } catch { /* The date remains useful if the calendar tables cannot be read. */ }
}

/** When the card next needs redrawing: the moment the number on it changes.
 *
 *  howFar rounds the minutes up, so a מנין 25 minutes and 7 seconds off reads "in 26
 *  minutes" and becomes "in 25" in 7 seconds' time, not in 30. Waiting a fixed half minute
 *  meant the change landed up to half a minute late and never twice in the same place;
 *  waiting exactly the remainder puts every change on the second it is true, and every one
 *  after it a minute apart.
 *
 *  The fraction of a minute still to run is the wait, except when there is none left,
 *  which is the boundary itself and means a whole minute to the next one. Where the card
 *  shows two boxes it is the earlier of the two that decides. It can never be more than a
 *  minute, so nothing here needs a ceiling, and the floor is for a timer that fires a
 *  hair early: rather than redraw in three milliseconds and again straight after, it
 *  waits a moment and lands the far side of the boundary. */
function untilNextChange(items) {
  const waits = items.map((item, index) => {
    if (!item) return 60000;
    if (index === 1 && candleCountdown(item).urgent) {
      const ms = Math.round(item.in * 60000);
      return ((ms % 1000) + 1000) % 1000 || 1000;
    }
    const left = item.in - Math.floor(item.in);
    return (left === 0 ? 1 : left) * 60000;
  });
  return waits.length ? Math.max(items[1] && candleCountdown(items[1]).urgent ? 25 : 250, Math.min(...waits)) : 60000;
}

/** Keeps the "what is on next" card honest on a page nobody has closed.
 *
 *  Two things drive it, and the second is the one that matters on a phone.
 *
 *  A timer that is re-set after every redraw for exactly as long as the number showing has
 *  left to live (see untilNextChange), for a page somebody is looking at. It is also less
 *  work than the fixed half minute it replaced: at most one redraw a minute instead of two,
 *  and each one actually changes something.
 *
 *  And the moment the page comes back, because a phone stops running timers for a page
 *  that is not on the screen. Lock the phone or switch apps and the timer stops; come back
 *  and the card is still showing the count from whenever you left, which is exactly what
 *  was reported: it said "in 25 minutes" long after those minutes had gone, and only a
 *  refresh put it right. visibilitychange covers the screen going off and the app being
 *  switched away from, pageshow covers coming back through the browser's back button, when
 *  the whole page is restored from a cache rather than run again, and focus covers a
 *  desktop window being clicked back into. All three can fire for one return, which is
 *  harmless: drawing the same card twice looks like drawing it once.
 *
 *  Only the card is redrawn, never the menu, so a finger already on its way to Weekly
 *  Zmanim does not have the button rebuilt underneath it. */
let nextUpTimer = null;
let nextUpWake = null;
let nextUpFit = null;
/** Say which "what is on next" rows ended up with the time beside the words rather than
 *  under them, so only those draw the rule between the two.
 *
 *  CSS cannot answer this. It can ask how wide the box is, which is a different question
 *  from whether this particular row fits in it, and the difference is not small: the widest
 *  row this card is ever asked to hold needs 402px of content box, while the threshold that
 *  used to turn the rule on was 304px. On a 393px phone that said yes at 333px and rows like
 *  "שחרית בעזרת נשים 10:45PM" wrapped regardless, leaving the rule hanging off the end of a
 *  line with nothing after it.
 *
 *  A bigger threshold would not have settled it. The case that was reported wrapped a
 *  combination that measures as fitting in the browser this was written in, so how wide the
 *  row really is depends on the face the device resolves for Hebrew, which is not knowable
 *  from here. This asks the row after it has been laid out, which is right everywhere.
 *
 *  Same line is decided by whether the two boxes overlap vertically, not by a shared top:
 *  the row is baseline aligned and the time is set larger than the room beside it, so their
 *  tops differ by a few pixels while they sit on one line. */
function markNextInline(root) {
  for (const row of root.querySelectorAll('.luach-next-main')) {
    const time = row.querySelector('.luach-next-time');
    const what = row.querySelector('.luach-next-what');
    if (!time || !what) continue;
    // Measured with the rule on, always, and that is not incidental. The rule and the
    // padding beside it are about 14px of width, so they are part of what has to fit: asking
    // the question with them off can answer yes, and adding them then pushes the row over and
    // wraps it. Worse, the answer would depend on what the last call left behind, which is a
    // loop that never settles: on, too wide, off, fits, on. Turning it on first and reading
    // the row in that one state gives the same answer every time, from any starting point.
    row.classList.add('is-inline');
    const t = time.getBoundingClientRect();
    const w = what.getBoundingClientRect();
    row.classList.toggle('is-inline', t.top < w.bottom - 1 && w.top < t.bottom - 1);
  }
}

function stopNextUp() {
  clearTimeout(nextUpTimer);
  nextUpTimer = null;
  if (nextUpWake) {
    document.removeEventListener('visibilitychange', nextUpWake);
    window.removeEventListener('pageshow', nextUpWake);
    window.removeEventListener('focus', nextUpWake);
    nextUpWake = null;
  }
  if (nextUpFit) {
    window.removeEventListener('resize', nextUpFit);
    nextUpFit = null;
  }
}

function startNextUp(published) {
  stopNextUp();
  const settings = resolveSettings(published.settings);
  const draw = () => {
    // The menu, not the card, is what says we are still on this page. Watching for the
    // card instead meant a day with no schedule stopped the clock for good: there is no
    // card to find on such a day, the first tick took that for having left the page, and
    // the card could not come back when midnight rolled into a day that has one.
    const home = main.querySelector('.luach-home');
    if (!home) return stopNextUp(); // the page moved on
    if (publicDialogOpen()) {
      clearTimeout(nextUpTimer);
      nextUpTimer = setTimeout(draw, 60000);
      return;
    }
    refreshHomeDate(settings);
    const items = nextUpState(published, settings);
    const html = nextUpHtml(items);
    const card = home.querySelector('.luach-next');
    // Replaced rather than written into, so a card that has just become empty (or has
    // just gained a box it did not have) comes out right either way, and put back at the
    // top of the menu when there was none at all.
    if (card) card.outerHTML = html || '';
    else if (html) home.insertAdjacentHTML('afterbegin', html);
    // The card is replaced whole on every tick, so the class goes on again each time.
    markNextInline(home);
    clearTimeout(nextUpTimer);
    nextUpTimer = setTimeout(draw, untilNextChange(items));
  };
  nextUpTimer = setTimeout(draw, untilNextChange(nextUpState(published, settings)));
  nextUpWake = () => {
    // visibilitychange fires on the way out as well as on the way back.
    if (document.visibilityState === 'hidden') return;
    draw();
  };
  document.addEventListener('visibilitychange', nextUpWake);
  window.addEventListener('pageshow', nextUpWake);
  window.addEventListener('focus', nextUpWake);
  // Turning a phone on its side changes what fits without changing what is on the card, so
  // the row has to be asked again without redrawing it.
  nextUpFit = () => markNextInline(main);
  window.addEventListener('resize', nextUpFit);
}

/** The one-device flag for the "new chart" pop-up: which chart this browser has already
 *  been told about. A single value rather than a growing list, since only one chart is
 *  ever eligible to announce at a time (see chartAnnouncement below) and the one before it
 *  has nothing left to say once a new one replaces it here. */
const CHART_ANNOUNCE_KEY = 'zmanim-chart-announced';
function announcedChartId() {
  try { return localStorage.getItem(CHART_ANNOUNCE_KEY); } catch { return null; }
}
function markChartAnnounced(id) {
  if (isWebsitePreview()) return;
  try { localStorage.setItem(CHART_ANNOUNCE_KEY, id); } catch { /* no localStorage, no pop-up either */ }
}

/** Whether there is a chart worth telling the congregation about right now, and which one.
 *
 *  "Right now" is the chart spreadIndexForNow has released. During the early week,
 *  /chart/ shows it above the previous chart. Whether it has
 *  started showing at all (its own CHART_EARLY_DAYS early window) is spreadIndexForNow's
 *  call entirely, not re-asked here: it answers off the current week, which on a Friday is
 *  already tomorrow's Shabbos, not literally today's calendar date, and a second, plainer
 *  "today" computed here could disagree with it by a day or two right at the boundary.
 *
 *  What is asked here is the other half: whether it has been showing too long to still be
 *  news. CHART_EARLY_DAYS again, now counted forward in calendar days in the shul's own
 *  time zone (shulNow, not a plain new Date() reading) from the chart's own first date, so
 *  the pop-up survives one more week once that date has actually arrived and then stops -
 *  the window the shul asked for is seven days on each side of that date, and the early
 *  side is already given by spreadIndexForNow's own pick.
 *
 *  The id is the spread itself (season, Hebrew year, and which of that season's pages),
 *  so a page turning within the same season is its own announcement, same as a new season
 *  starting - both are "a new chart" on the question the shul was asked. */
function chartAnnouncement(published) {
  try {
    const state = { settings: published.settings, sheets: published.sheets, rules: published.rules || [] };
    const settings = resolveSettings(published.settings);
    const spreads = chartSpreads(state);
    if (!spreads.length) return null;
    const at = spreadIndexForNow(spreads, state, settings);
    const spread = spreads[at];
    const start = Math.min(...spread.serials);
    const today = shulNow(websiteNow(), settings).serial;
    if (today > start + CHART_EARLY_DAYS) return null;
    return { id: `${spread.sheet.season}:${spread.sheet.hebrewYear}:${spread.index}`, season: spread.sheet.season };
  } catch {
    return null; // a chart that cannot be read must not take the home page down with it
  }
}

function chartAnnouncementHtml(announcement) {
  const season = announcement.season === 'choref' ? 'Winter Zmanim' : announcement.season === 'kayitz' ? 'Summer Zmanim' : 'Zmanim';
  return `<dialog class="luach-announce no-print" aria-labelledby="luach-announce-season luach-announce-title">
    <button type="button" class="luach-announce-close" aria-label="Close">&times;</button>
    <div class="luach-announce-header">
      <span class="luach-announce-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 11h16m-12 5 2 2 5-5"/></svg></span>
      <p id="luach-announce-season" class="luach-announce-season">${escAttr(season)}</p>
      <h2 id="luach-announce-title" class="luach-announce-title">New chart is up</h2>
    </div>
    <div class="luach-announce-footer"><a class="luach-announce-open" href="/chart/">View Chart<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></a></div>
  </dialog>`;
}

/** Wired once, right after the dialog is put on the page. Closing it is the only thing
 *  this needs to do for itself: the "first time only" rule is already settled by the
 *  moment it was marked announced, before it was ever shown, and the Open link is a plain
 *  same-origin link that wireNav already takes over like any other. */
function wireChartAnnouncement(root) {
  const dialog = root.querySelector('.luach-announce');
  if (!dialog) return;
  dialog.querySelector('.luach-announce-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

function renderHome(published) {
  // Home and Donate use the approved compact design; charts keep their own layout.
  main.className = 'is-home';
  main.innerHTML = homeHtml(published);
  main.querySelector('.luach-header-info')?.removeAttribute('hidden');
  if (!isWebsitePreview()) preloadCalendar();
  refreshHomeDate(resolveSettings(published.settings));
  fitContactEmail();
  // The card is drawn here as well as by the ticker, so the row is asked here too rather
  // than waiting for the first tick, which may be an hour off.
  markNextInline(main);
  candleDialogCleanup = wireCandleLightingDialog(main, resolveSettings(published.settings));
  openTheDoor();
  startNextUp(published);

  const toAnnounce = chartAnnouncement(published);
  if (toAnnounce && announcedChartId() !== toAnnounce.id) {
    // Marked before it is shown, not after it is dismissed: "the first time" means the
    // first time it is put on the screen, not the first time somebody closes it.
    markChartAnnounced(toAnnounce.id);
    main.insertAdjacentHTML('beforeend', chartAnnouncementHtml(toAnnounce));
    wireChartAnnouncement(main);
  }
}

/** Three taps in the navy cap go to the generator. Wired after every render, since each
 *  one builds a new cap. */
function openTheDoor() {
  wireSecretDoor(main.querySelector('.luach-bar'), '/admin/');
}

function renderWeekPage(published) {
  stopNextUp();
  const state = { settings: published.settings, sheets: published.sheets, rules: published.rules || [] };
  const draw = () => keepPosition(main, () => {
    clearTimeout(nextUpTimer);
    // Keep the minute refresh from dismissing room details while someone reads them.
    if (main.querySelector('.reader-room-dialog[open]')) {
      nextUpTimer = setTimeout(draw, 60000 - Date.now() % 60000 + 50);
      return;
    }
    const expanded = new Map([...main.querySelectorAll('[data-agenda-key]')].map(el=>[el.dataset.agendaKey,el.open]));
    main.className = '';
    main.innerHTML = backBar('week') + '<div id="week-host"></div>';
    openTheDoor();
    renderWeek(
      main.querySelector('#week-host'),
      state,
      (next) => {
        weekShowing = next;
        draw();
      },
      weekShowing,
      { luach: true }
    );
    /* Previous, Today and Next used to live in a More options dropdown, whose open state had
       to be carried across the once-a-minute redraw or it shut itself. They are three plain
       buttons now, so there is nothing left to remember. */
    for (const el of main.querySelectorAll('[data-agenda-key]')) {
      if (expanded.has(el.dataset.agendaKey)) el.open = expanded.get(el.dataset.agendaKey);
    }
    nextUpTimer = setTimeout(draw, 60000 - Date.now() % 60000 + 50);
  });
  draw();
}

/** The sheets the shul has up right now, or an empty list.
 *
 *  Asked in two places, the menu and the page itself, so it is one call here rather than the
 *  same three lines twice. A sheet is current from ten days before the first date on it
 *  through the end of the last, which is currentOnePageSheets' own rule.
 *
 *  One sheet an occasion, the whole yom tov on a page, rather than the run of separate
 *  posters this used to list: that run is what goes on a wall, and a phone has room for the
 *  one page that holds the same schedule. */
function schedulesNow(published) {
  const state = { settings: published.settings, sheets: published.sheets, rules: published.rules || [] };
  try {
    return currentOnePageSheets(state, resolveSettings(published.settings), { tables: congregationScheduleTables });
  } catch (err) {
    // A sheet that will not build must not take the whole site down with it. The menu then
    // has one fewer thing on it, which is the same as there being nothing up.
    return [];
  }
}

/** Special Schedules: the sheets on the wall, on a phone.
 *
 *  The same markup the poster tab draws, so what the congregation reads is the sheet, not a
 *  second telling of it. Each is a real 8.5in page scaled to the window, the way the wall
 *  chart is on its own page.
 *
 *  The dates are given twice, the Hebrew above the English, the same way the poster tab
 *  gives them: the sheet itself carries no dates at all, so this line is the whole answer to
 *  "is this the one that is up now". The English one names a Saturday Shabbos, which it does
 *  by itself: enDate reads the day out of DAY_NAMES rather than out of a locale, and no
 *  locale has Shabbos in it.
 *
 *  Print takes whatever is up, one sheet a page. It used to appear only where there was a
 *  single sheet, because a run of them came out as one page and the rest thrown away, and a
 *  button that does that is worse than no button. Both halves of that are fixed: see
 *  setPrintPage for the pagination and the .luach-sheet block in print.css for the box the
 *  sheets are laid out in. */
function renderSchedulesPage(published) {
  stopNextUp();
  const sheets = schedulesNow(published);
  if (!sheets.length) {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      const home = new URL('/', location.href), target = isWebsitePreview() ? websitePreviewURL(home) : home;
      history.replaceState(null, '', target.pathname + target.search);
    }
    stampPage('');
    window.scrollTo(0, 0);
    return renderHome(published);
  }
  const allHandouts = sheets.length > 0 && sheets.every(sheet => sheet.handout);
  const mixedHandouts = !allHandouts && sheets.some(sheet => sheet.handout);
  setPrintPage(allHandouts ? 'letter landscape' : 'letter portrait', () =>
    [...new Set(sheets.map(sheet => printDocumentName(sheet.label, sheet.year)))].join(' + '));
  main.className = '';
  main.innerHTML = backBar('schedules') + `<div class="luach-sheets${allHandouts ? ' is-half-letter-print' : mixedHandouts ? ' has-mixed-handouts' : ''}">
    ${sheets.length ? `<div class="luach-sheet-print no-print">${printButtonHtml('sheet-print')}</div>` : ''}
    ${sheets.length
      ? sheets.map((sh) => `<section class="luach-sheet">
          <h2 class="luach-sheet-name no-print"${hebrewLang(sh.label)}>${escAttr(sh.label)}</h2>
          <p class="luach-sheet-when-he no-print" lang="he" dir="rtl">${escAttr(sh.when.he)}</p>
          <p class="luach-sheet-when no-print">${escAttr(sh.when.en)}</p>
          <div class="luach-sheet-page${sh.handout ? ' is-handout' : ''}">${sh.html}</div>
        </section>`).join('')
        + `<p class="luach-sheet-caveat no-print">Times are subject to change.</p>`
      : `<p class="luach-sheet-none">Nothing extra is up at the moment. The week's times are on
          <a href="/week/">${escAttr(PAGE_NAMES.week)}</a> and the season's board on
          <a href="/chart/">${escAttr(PAGE_NAMES.chart)}</a>.</p>`}
  </div>`;
  openTheDoor();
  if (sheets.length) {
    layoutPosters(main.querySelector('.luach-sheets'));
    wirePrintButton(main, 'sheet-print');
  }
  const checkActive = () => {
    if (!schedulesNow(published).length) return route(published);
    nextUpTimer = setTimeout(checkActive, 60000 - Date.now() % 60000 + 50);
  };
  nextUpTimer = setTimeout(checkActive, 60000 - Date.now() % 60000 + 50);
  nextUpWake = () => { if (document.visibilityState === 'hidden') return; clearTimeout(nextUpTimer); checkActive(); };
  document.addEventListener('visibilitychange', nextUpWake);
  window.addEventListener('pageshow', nextUpWake);
  window.addEventListener('focus', nextUpWake);
}

function renderChartPage(published) {
  stopNextUp();
  const state = { settings: published.settings, sheets: published.sheets, rules: published.rules || [] };
  main.className = '';
  main.innerHTML = backBar('chart') + '<div id="chart-host"></div>';
  openTheDoor();
  // Put the newly released part above the previous chart. Three taps open
  // browsing the remaining parts without changing either chart’s release dates.
  chartViewCleanup = renderChartBrowser(main.querySelector('#chart-host'), state, { confine: true, highlightCurrentWeek: true, showUpcoming: true });
}

/** Campaigns come first; each owns its payment choices and recipient details. */
function donateAccountHtml(acc, index) {
  const prefix = `campaign-${index}`;
  const card = DONATE.ways.find(way => way.icon === 'card');
  const daf = DONATE.ways.find(way => way.providers);
  const zelle = DONATE.ways.find(way => way.icon === 'zelle');
  const ways = [card, daf, ...(typeof acc.zelle === 'string' && acc.zelle ? [{ ...zelle, copy: { ...zelle.copy, value: acc.zelle } }] : [])];
  return `<div class="luach-give-account luach-campaign" data-campaign="${prefix}">
    <h2 class="luach-campaign-heading"><button type="button" class="luach-fund-row luach-campaign-toggle" id="${prefix}-heading" aria-expanded="false" aria-controls="${prefix}-details">
      <span class="luach-account-title">${escAttr(acc.title)}</span>
      <span class="luach-fund-action" aria-hidden="true">&#8964;</span>
    </button></h2>
    <div class="luach-campaign-details" id="${prefix}-details" role="region" aria-labelledby="${prefix}-heading" hidden>
      <div class="luach-payment-tabs" role="group" aria-label="Payment method for ${escAttr(acc.title)}" style="--payment-methods:${ways.length}">
          ${ways.map(way => donateTabHtml(way, prefix)).join('')}
      </div>
      ${ways.map(way => donateWayHtml(way, prefix, acc)).join('')}
    </div>
  </div>`;
}

function donateCardHtml(acc) {
  const website = acc.websiteHref
    ? ` data-website-href="${escAttr(acc.websiteHref)}" data-website-label="${escAttr(acc.websiteLabel || 'Visit website')}"`
    : '';
  return `<a class="luach-give-go luach-reopen-form" href="${escAttr(acc.href)}"${website} target="_blank" rel="noopener noreferrer">Open secure card or bank form</a>
    <div class="luach-give-frame" hidden></div>`;
}

/** One payment method, kept mounted so switching tabs preserves an entered form. */
function donateWayHtml(way, prefix, account) {
  const copy = way.copy?.value
    ? `<div class="luach-copy">
        <span class="luach-copy-info">
          ${way.copy.label ? `<span class="luach-copy-label">${escAttr(way.copy.label)}</span>` : ''}
          <bdi class="luach-copy-value">${escAttr(way.copy.value)}</bdi>
        </span>
        <button type="button" class="luach-copy-btn" data-copy="${escAttr(way.copy.value)}" aria-live="polite">${escAttr(way.copy.buttonLabel || 'Copy')}</button>
      </div>`
    : '';
  const providers = (way.providers || []).map(p => `<a class="luach-daf-provider" data-tax-id="${escAttr(way.taxId || '')}" href="${escAttr(p.url)}" target="_blank" rel="noopener noreferrer"><img src="${escAttr(p.logo)}" alt="${escAttr(p.name)}" loading="lazy" referrerpolicy="no-referrer"><svg class="luach-daf-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-6-6 6 6-6 6"/></svg></a>`).join('');
  const card = way.icon === 'card';
  const heading = providers ? 'Choose a provider' : `Give with ${way.title}`;
  const intro = providers ? `${way.how} Designate your gift for ${account.title}.` : way.how || way.blurb;
  return `<div class="luach-payment-panel${way.icon === 'zelle' ? ' is-zelle' : card ? ' is-card' : ''}" role="region" id="${prefix}-panel-${way.icon}" aria-labelledby="${prefix}-tab-${way.icon}" tabindex="-1" hidden>
    ${card ? donateCardHtml(account) : `
    ${way.icon === 'zelle' ? `<span class="luach-zelle-roundel" aria-hidden="true">${giveIcon('zelle', 'luach-zelle-logo')}</span>` : ''}
    <h2 class="luach-payment-heading">${escAttr(heading)}</h2>
    <p class="luach-payment-intro">${escAttr(intro)}</p>
    ${way.recipient ? `<p class="luach-zelle-recipient">${escAttr(way.recipient)}</p>` : ''}
    ${copy}
    ${way.note ? `<p class="luach-payment-note">${escAttr(way.note)}</p>` : ''}
    ${providers ? `<div class="luach-daf-providers">${providers}</div>` : ''}
    `}
  </div>`;
}

function donateTabHtml(way, prefix) {
  const mark = way.icon === 'card' || way.icon === 'zelle'
    ? giveIcon(way.icon, `luach-payment-icon${way.icon === 'zelle' ? ' is-zelle' : ''}`)
    : '';
  return `<button type="button" class="luach-payment-tab" data-method="${way.icon}" id="${prefix}-tab-${way.icon}" aria-expanded="false" aria-controls="${prefix}-panel-${way.icon}">${mark}${escAttr(way.title)}</button>`;
}

/** Payment choices reveal one method, without replacing an entered payment form. */
function wireDonateTabs(root) {
  const tabs = [...root.querySelectorAll('.luach-payment-tab')];
  const select = (tab, focus = false) => {
    donationScrollCleanup?.();
    donationOpeningCleanup?.();
    keepPosition(root, () => {
      for (const item of tabs) {
        const active = item === tab;
        item.setAttribute('aria-expanded', String(active));
        root.querySelector(`#${item.getAttribute('aria-controls')}`).hidden = !active;
      }
      if (focus) tab.focus({ preventScroll: true });
      if (tab.dataset.method === 'card' && !root.querySelector('.luach-frame')) root.querySelector('.luach-give-go').click();
      fitDonationScrollRoom(root.closest('main'), root.querySelector('.luach-campaign-toggle'));
    }, { focus: false });
    revealDonationCampaign(root.querySelector('.luach-campaign-toggle'));
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', event => {
      const at = tabs.indexOf(tab);
      let next;
      if (event.key === 'ArrowRight') next = (at + 1) % tabs.length;
      if (event.key === 'ArrowLeft') next = (at + tabs.length - 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        select(tabs[next], true);
      }
    });
  }
}

let donationScrollCleanup = null;
let donationOpeningCleanup = null;

/** Unfold the payment choices in place, keeping their final height automatic. */
function animateDonationOpening(panel) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const height = panel.getBoundingClientRect().height;
  panel.classList.add('is-opening');
  const animation = panel.animate([
    { height: '0px', opacity: 0 },
    { height: `${height}px`, opacity: 1 },
  ], { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)' });
  const finish = () => {
    animation.cancel();
    panel.classList.remove('is-opening');
    if (donationOpeningCleanup === finish) donationOpeningCleanup = null;
  };
  donationOpeningCleanup = finish;
  animation.onfinish = finish;
}

function fitDonationScrollRoom(root, target) {
  root.style.removeProperty('--donation-scroll-room');
  if (!target || target.getAttribute('aria-expanded') !== 'true') return;
  const offset = document.querySelector('.luach-bar')?.getBoundingClientRect().bottom || 0;
  const destination = Math.max(0, scrollY + target.getBoundingClientRect().top - offset - 8);
  const needed = Math.max(0, destination - (document.scrollingElement.scrollHeight - innerHeight));
  root.style.setProperty('--donation-scroll-room', `${Math.ceil(needed)}px`);
}

/** A short, cancellable reveal puts the campaign immediately below the fixed cap. */
function revealDonationCampaign(target) {
  donationScrollCleanup?.();
  const offset = document.querySelector('.luach-bar')?.getBoundingClientRect().bottom || 0;
  const destination = Math.max(0, scrollY + target.getBoundingClientRect().top - offset - 8);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.scrollTo({ top: destination, behavior: 'instant' });
    return;
  }
  const from = scrollY, started = performance.now();
  const controller = new AbortController();
  let animation;
  const finish = () => {
    cancelAnimationFrame(animation);
    controller.abort();
    if (donationScrollCleanup === finish) donationScrollCleanup = null;
  };
  donationScrollCleanup = finish;
  for (const event of ['wheel', 'touchmove', 'pointerdown', 'keydown', 'resize', 'pagehide']) {
    window.addEventListener(event, finish, { capture: true, passive: true, signal: controller.signal });
  }
  const move = now => {
    if (!target.isConnected) return finish();
    const progress = Math.min(1, (now - started) / 360);
    window.scrollTo({ top: from + (destination - from) * (1 - (1 - progress) ** 3), behavior: 'instant' });
    if (progress < 1) animation = requestAnimationFrame(move);
    else finish();
  };
  animation = requestAnimationFrame(move);
}

function wireDonateCampaigns(root) {
  const campaigns = [...root.querySelectorAll('.luach-campaign')];
  for (const campaign of campaigns) {
    wireDonateTabs(campaign);
    const toggle = campaign.querySelector('.luach-campaign-toggle');
    toggle.addEventListener('click', () => {
      donationScrollCleanup?.();
      donationOpeningCleanup?.();
      const opening = toggle.getAttribute('aria-expanded') !== 'true';
      keepPosition(root, () => {
        for (const item of campaigns) {
          const active = item === campaign && opening;
          item.querySelector('.luach-campaign-toggle').setAttribute('aria-expanded', String(active));
          item.querySelector('.luach-campaign-details').hidden = !active;
        }
        if (opening && campaign.querySelector('[data-method="card"]').getAttribute('aria-expanded') === 'true'
          && !campaign.querySelector('.luach-frame')) campaign.querySelector('.luach-give-go').click();
        fitDonationScrollRoom(root, opening ? toggle : null);
      });
      if (opening) animateDonationOpening(campaign.querySelector('.luach-campaign-details'));
    });
  }
}

/** Put a card's detail on the clipboard, since the app it is wanted in is a tap away.
 *
 *  See ui/copy.js for the two routes and for what happens when a browser allows neither. The
 *  value beside the button is selectable text in the page regardless, so this one was never
 *  the dead end the message buttons were. */
const copiedDonationIds = new Set();
const pendingDonationIds = new Set();
async function copyDonationIdOnce(taxId) {
  if (copiedDonationIds.has(taxId)) return true;
  if (pendingDonationIds.has(taxId)) return null;
  pendingDonationIds.add(taxId);
  try {
    const ok = await copyToClipboard(taxId);
    if (ok) copiedDonationIds.add(taxId);
    return ok;
  } finally { pendingDonationIds.delete(taxId); }
}
function wireDonateCopy(root) {
  for (const link of root.querySelectorAll('.luach-daf-provider[data-tax-id]')) {
    link.addEventListener('click', () => {
      const taxId = link.dataset.taxId;
      if (!taxId) return;
      // Copy silently; the normal link still opens the provider immediately.
      copyDonationIdOnce(taxId);
    });
  }
  for (const btn of root.querySelectorAll('.luach-copy-btn')) {
    const taxId = btn.dataset.copy || '';
    if (root.querySelector('.luach-daf-provider[data-tax-id]')?.dataset.taxId === taxId) {
      btn.addEventListener('click', async () => {
        const ok = await copyDonationIdOnce(taxId);
        if (ok !== null) btn.textContent = ok ? 'Copied' : 'Try again';
      });
    } else wireCopyButton(btn, () => btn.dataset.copy || '');
  }
}

/** The panel that holds a payment form, built when the button is first pressed.
 *
 *  The bar across the top is not decoration. A form inside a frame has no address bar of its
 *  own, and this site can be run from a home screen in a window that has no address bar
 *  either, so without this a donor has nothing to tell them whose page they are typing a
 *  card into. It names the host, and it keeps a way out to a real tab, which is also the
 *  answer if the form will not frame at all: a payment page is entitled to refuse to be
 *  embedded, and when one does the frame comes up blank with nothing to catch from here. */
function donateFrameHtml(href, label, websiteHref = '', websiteLabel = 'Visit website') {
  let host = '';
  try { host = new URL(href, location.href).host; } catch (err) { host = ''; }
  const out = `href="${escAttr(href)}" target="_blank" rel="noopener noreferrer"`;
  const barOut = websiteHref
    ? `<a class="luach-frame-out luach-frame-website" href="${escAttr(websiteHref)}" target="_blank" rel="noopener noreferrer">${escAttr(websiteLabel)} <span aria-hidden="true">&#8599;</span></a>`
    : `<a class="luach-frame-out" ${out}>New tab <span aria-hidden="true">&#8599;</span></a>`;
  // The waiting state sits over the frame rather than in place of it, so the frame is
  // loading underneath the whole time and there is nothing to swap in when it arrives: the
  // cover is simply taken away. It is opaque because a form paints itself in pieces, and
  // half a form showing through would look broken rather than unfinished.
  return `<div class="luach-frame-bar">
      <span class="luach-frame-where">${giveIcon('lock', 'luach-frame-lock')}${escAttr(host)}</span>
      ${barOut}
      <button type="button" class="luach-frame-shut" aria-label="Close the donation form">&times;</button>
    </div>
    <div class="luach-frame-wrap">
      <iframe class="luach-frame" title="${escAttr(label)}" src="${escAttr(href)}" allow="payment"></iframe>
      <div class="luach-frame-load" role="status">
        <span class="luach-frame-spin" aria-hidden="true"></span>
        <span>Loading the secure form&hellip;</span>
      </div>
    </div>
    <p class="luach-frame-help">Nothing showing? <a ${out}>Open the form in a new tab</a>.</p>`;
}

/** Bring the payment page onto this page rather than sending the donor to a tab.
 *
 *  The link is left as a link and its click intercepted, so this is the enhancement and the
 *  tab is the floor. A modified or middle click is left alone: someone asking for a tab
 *  outright should get one. Only one form is ever loaded, and closing empties the panel, so
 *  a card's form is not sitting live behind another card's. */
function wireDonateFrames(root) {
  const panels = [...root.querySelectorAll('.luach-give-frame')];
  const frameFits = new Map();
  // Scoped to the account and not to the card, which is the whole of a bug this had: the
  // card and ACH way holds multiple payment pages, so asking the card for "the" frame
  // handed every Donate button the first one. Pressing Building Fund opened its form in the panel
  // belonging to Give to the Shul, under that heading, which on a page about money is not a
  // cosmetic mix-up.
  const accountOf = (el) => el.closest('.luach-give-account');
  const shut = (panel) => {
    frameFits.get(panel)?.disconnect();
    frameFits.delete(panel);
    panel.hidden = true;
    panel.innerHTML = '';
    const go = accountOf(panel).querySelector('.luach-give-go');
    if (go) go.setAttribute('aria-expanded', 'false');
  };
  for (const go of root.querySelectorAll('.luach-give-go')) {
    const card = go.closest('.luach-payment-panel');
    const panel = accountOf(go).querySelector('.luach-give-frame');
    if (!panel) continue;
    go.setAttribute('aria-expanded', 'false');
    go.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      keepPosition(root, () => {
        const opening = panel.hidden;
        for (const other of panels) if (other !== panel && !other.hidden) shut(other);
        if (!opening) { shut(panel); return; }
        // The account's own name where there is one, so the merchant forms are told apart
        // by anything reading the frame's title out.
        const title = accountOf(go).querySelector('.luach-account-title')
          || card.querySelector('.luach-payment-heading');
        panel.innerHTML = donateFrameHtml(go.href, `${title ? title.textContent.trim() : DONATE.name} donation form`, go.dataset.websiteHref, go.dataset.websiteLabel);
        panel.hidden = false;
        go.setAttribute('aria-expanded', 'true');
        // Cardknox's narrow layouts still need 360px for their fixed-width sections.
        // Resize the viewport rather than touching cross-origin payment content, and
        // keep the same live frame when the phone rotates so entered fields survive.
        const wrap = panel.querySelector('.luach-frame-wrap');
        const fit = (width) => {
          if (width > 0) wrap.style.setProperty('--luach-frame-scale', Math.min(1, width / 360));
        };
        fit(wrap.clientWidth);
        const observer = new ResizeObserver(([entry]) => {
          if (!panel.isConnected) { observer.disconnect(); return; }
          fit(entry.contentRect.width);
        });
        observer.observe(wrap);
        frameFits.set(panel, observer);
        panel.querySelector('.luach-frame-shut').addEventListener('click', () => keepPosition(root, () => {
          shut(panel); go.focus({ preventScroll: true });
        }));
        // Uncover the form once it is there. A cross-origin frame tells us nothing about what
        // it holds, but load still fires on the element, which is all this needs to know.
        // The timer is for the case where it never does: better a blank frame under the help
        // line asking whether anything is showing than a spinner turning for ever, which
        // claims something is still on its way when nothing is.
        const frame = panel.querySelector('.luach-frame');
        const cover = panel.querySelector('.luach-frame-load');
        const uncover = () => cover.remove();
        frame.addEventListener('load', uncover, { once: true });
        setTimeout(uncover, 20000);
      });
    });
  }
}

function renderDonatePage(published) {
  stopNextUp();
  main.style.removeProperty('--donation-scroll-room');
  const s = resolveSettings(published.settings);
  const campaigns = DONATE.ways.find(way => way.accounts).accounts;
  main.className = 'is-give';
  main.innerHTML = `${backBar('donate')}
    <div class="luach-home luach-give-page">
      <header class="luach-give-head-block">
        <h1 class="luach-give-heading">${escAttr(DONATE.heading)}</h1>
        <p class="luach-give-thanks">${escAttr(DONATE.thanks)}</p>
      </header>
      <section class="luach-payments luach-campaigns" aria-label="Donation campaigns">
        ${campaigns.map(donateAccountHtml).join('')}
      </section>
      ${siteFooterHtml(s, `<div class="luach-give-legal">
        <p>${escAttr(DONATE.legal)} <span class="luach-give-ein">· EIN: <bdi>${SHUL_TAX_ID}</bdi></span></p>
        <p>${escAttr(DONATE.deductible)}</p>
      </div>`)}
    </div>`;
  wireDonateFrames(main);
  wireDonateCampaigns(main);
  wireDonateCopy(main);
  openTheDoor();
}

/* --- Where we are, and how we got there ---------------------------------------------
 *
 * The three pages have addresses of their own now: /week/, /chart/, /donate/. They used
 * to be hashes, and a hash never reaches a server, so every one of them arrived at a
 * search engine as the same blank address and the site was one page as far as the world
 * outside the browser was concerned. Each of those folders is a real file with its own
 * title and its own description, written by build-offline.py out of this same page, so
 * the address a phone shares is the address that says what is on the other end of it.
 *
 * Inside the browser nothing has changed: a tap still swaps the contents of <main> and
 * never reloads, which is what keeps the week's times up in the same tick. The links are
 * real links to real files all the same, so a middle click, a long press, "open in new
 * tab" and a crawler with no JavaScript all get a page rather than nothing.
 */
const ROUTES = ['week', 'chart', 'schedules', 'donate'];

/** The route from the address bar, whichever of the two ways it is written. */
function whereAmI() {
  // A hash still answers. Links to #week went out on WhatsApp before these pages had
  // addresses, they are printed on a board somewhere by now, and they must keep landing
  // where they always did. route() rewrites the bar to the real path once it is here.
  const hash = location.hash.replace('#', '');
  if (ROUTES.includes(hash)) return hash;
  // A path only means anything over http. Opened off a disk the pathname is a folder
  // somebody's file happens to sit in, and reading a route out of it would send the page
  // somewhere on the strength of what a directory is called.
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return '';
  const first = location.pathname.split('/').filter(Boolean)[0] || '';
  return ROUTES.includes(first) ? first : '';
}

const PAGE_TITLE = {
  '': 'Lakewood Commons · Shul Zmanim & Community',
  week: 'Weekly Zmanim · Lakewood Commons',
  chart: 'Zmanim Chart · Lakewood Commons',
  schedules: 'Special Schedules · Lakewood Commons',
  donate: 'Donate to Support Our Shul · Lakewood Commons',
};

/** Keep the tab, the canonical link and the address bar saying the same thing.
 *
 *  The file the server hands over already has all three right; this is for the taps that
 *  never touch the server. Google reads the rendered page, so a canonical left pointing
 *  at the menu would tell it these are all the one address after all, which is the whole
 *  thing this change is undoing. */
function stampPage(where) {
  document.title = PAGE_TITLE[where] || PAGE_TITLE[''];
  const canon = document.querySelector('link[rel="canonical"]');
  if (canon) canon.href = new URL(where ? `/${where}/` : '/', location.href).href;
}

function route(published, { preserveWeekShowing = false } = {}) {
  chartViewCleanup?.(); chartViewCleanup = null;
  donationScrollCleanup?.();
  donationOpeningCleanup?.();
  candleDialogCleanup?.();
  candleDialogCleanup = null;
  const where = whereAmI();
  setPrintPage('letter landscape');
  // One address per page. Arriving on /#week leaves the bar reading /#week, which is a
  // second way of writing an address that already has a first one: replaceState rather
  // than pushState, so the back button still goes back where it came from rather than
  // to the same page written the other way.
  if (location.protocol.startsWith('http') && location.hash) {
    const path = where ? `/${where}/` : '/';
    history.replaceState(null, '', isWebsitePreview() ? websitePreviewURL(new URL(path, location.href)).href : path);
  }
  stampPage(where);
  // Every ordinary way of arriving here - a menu tap, back, forward, a #week link from
  // outside - opens /week/ fresh, on whichever week is next, the same as it always has.
  // Only a stale-tab reload asks to be put back on the week it already had open (see
  // takeRestorePoint), which is the one caller that passes preserveWeekShowing.
  if (!preserveWeekShowing) weekShowing = null;
  if (where === 'week') return renderWeekPage(published);
  if (where === 'chart') return renderChartPage(published);
  if (where === 'schedules') return renderSchedulesPage(published);
  if (where === 'donate') return renderDonatePage(published);
  return renderHome(published);
}

/** One listener for every link on the site, added once rather than after each render.
 *
 *  Only a plain left click on a link of ours is taken over. A modifier, a middle click,
 *  a download, a target, another origin: all of those are the browser's business and it
 *  does them better than this would. */
function wireNav(published) {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  document.addEventListener('click', (ev) => {
    if (ev.defaultPrevented || ev.button !== 0) return;
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target.closest && ev.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download')) return;
    if (a.dataset.websiteLive) return;
    let url;
    try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
    if (url.origin !== location.origin) return;
    const first = url.pathname.split('/').filter(Boolean)[0] || '';
    // The menu is '' and the three pages are named. Anything else on this origin is a
    // real page of its own: /admin/, a PDF, the manifest.
    if (first !== '' && !ROUTES.includes(first)) return;
    ev.preventDefault();
    if (url.pathname === location.pathname) return;
    const destination = isWebsitePreview() ? websitePreviewURL(url) : url;
    history.pushState(null, '', url.pathname + (isWebsitePreview() ? destination.search : ''));
    // The reader has already left for a new page - the address now says so - so a stale
    // tab reloads right here rather than rendering the old script's idea of that page.
    // See watchForStaleTab: this is one of the moments nothing is ever interrupted.
    if (tabIsStale() && !donationPanelOpen()) return void location.reload();
    route(published);
    // A tap that swaps the page but leaves the scroll where it was reads as a page that
    // did not answer: on a long week list the new page opens halfway down itself.
    window.scrollTo(0, 0);
    if ((first === 'week' || first === 'donate') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const content = main.querySelector(first === 'week' ? '#week-host' : '.luach-give-page');
      content?.getAnimations().forEach(animation => animation.cancel());
      content?.animate([
        { opacity: 0.2, transform: 'translateY(18px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 360, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
  });
  window.addEventListener('popstate', () => {
    // Back or forward is the same "already left for a new page" moment a menu tap is.
    if (tabIsStale() && !donationPanelOpen()) return void location.reload();
    route(published);
  });
}


(async () => {
  wireInstalledSystemBars();
  watchForStaleTab();
  let published;
  try {
    for (let attempt=0; attempt<2; attempt++) {
      try { published = await loadPublished({ automatic: true }); break; }
      catch (err) {
        if (attempt || err?.blockedUrl || err?.message==='blocked') throw err;
        await new Promise(resolve=>setTimeout(resolve,700));
      }
    }
  } catch (err) {
    const home = document.createElement('div');
    home.className = 'luach-home';
    main.replaceChildren(home);
    if (err?.blockedUrl || err?.message==='blocked') {
      showBlocked(home, { blockedUrl:err?.blockedUrl, what:'The schedule data could not be read on this phone.' });
    } else {
      home.innerHTML='<h2>The schedule could not load</h2><p>Please try again. If it still does not load, try another internet connection.</p>';
    }
    const retry=document.createElement('button');
    retry.className='luach-item';
    retry.textContent='Try again';
    retry.addEventListener('click',()=>location.reload());
    home.append(retry);
    return;
  }
  try { congregationScheduleTables = await loadTables(); } catch { /* Existing full-page schedules remain available without the calendar tables. */ }
  installWebsitePreviewBanner(resolveSettings(published.settings).timezone.id, ROUTES);
  wireNav(published);
  wireSiteInfo();
  // Consumed once, before the first render: the other end of a stale-tab reload (see
  // watchForStaleTab) names the week /week/ had open and the scroll position to put back,
  // both otherwise lost the moment the old script is gone. Null on every ordinary load.
  const restore = takeRestorePoint();
  if (restore && Number.isFinite(restore.weekShowing)) weekShowing = restore.weekShowing;
  route(published, { preserveWeekShowing: Boolean(restore) });
  if (restore && Number.isFinite(restore.scrollY)) {
    // Applied now and again once layout has actually settled: a webfont or an image
    // landing after the first paint can still grow the page under a scroll position
    // asked for before that happened.
    const applyScroll = () => window.scrollTo(0, restore.scrollY);
    applyScroll();
    requestAnimationFrame(() => requestAnimationFrame(applyScroll));
    document.fonts?.ready?.then(applyScroll);
  }
  // Still listened for: a link with a hash in it can come from outside the page, and the
  // click handler above never sees those.
  window.addEventListener('hashchange', () => {
    if (tabIsStale() && !donationPanelOpen()) return void location.reload();
    route(published);
  });
})();







/** Fit the email to its available line, capped at the surrounding text size. */
let contactEmailObserver;
function fitContactEmail() {
  contactEmailObserver?.disconnect();
  const email = main.querySelector('.luach-contact-email');
  if (!email) return;
  const paragraph = email.parentElement;
  const fit = () => {
    if (!email.isConnected || !paragraph.clientWidth) return;
    const maximum = parseFloat(getComputedStyle(paragraph).fontSize);
    email.style.fontSize = maximum + 'px';
    const available = paragraph.clientWidth;
    const range = document.createRange();
    range.selectNodeContents(email);
    const natural = range.getBoundingClientRect().width;
    if (natural > available) email.style.fontSize = (maximum * (available - 1) / natural) + 'px';
  };
  contactEmailObserver = new ResizeObserver(fit);
  contactEmailObserver.observe(paragraph);
  email.closest('details')?.addEventListener('toggle', fit);
  document.fonts.ready.then(fit);
  fit();
}






