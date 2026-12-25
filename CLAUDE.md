# Working on this project

A concise current route, architecture and access map is in [docs/site-architecture.md](docs/site-architecture.md). The audit and verification record is in [docs/site-audit-2026-12-23.md](docs/site-audit-2026-12-23.md). Later explicit user requirements below supersede historical workflows.

Printable zmanim boards for קהל לב מנחם (Bais Medrash Lakewood Commons, 44 Coles Way,
Lakewood NJ). Three charts: שבת קיץ, שבת חורף, and a Weekday chart. Ported 1:1 from
`../Lakewood Commons Zmanim tables.xlsx`, the user's supplied reference workbook.
Its **FUNCTIONS** sheet, workbook defined names, **SETTINGS**, time zones and calendar
tables are the source of truth for astronomical zmanim and calendar calculations.
The two chart tabs are schedule and layout examples, not the calculation authority.
Keep the user's later minyan schedules, rounding rules and configured shul location.
If a calculated zman looks wrong, the calculation definitions decide, not a zmanim library.

The supplied file's SHA256 is `64d2c2289a8b359cf1438a79dcaaf1a9798d6f46791e97db3b540e5293185c2f`.
`fixtures/workbook-zmanim.json` preserves the exact shared named formulas, source cell
locations, original Settings values and time-zone table, excluding both chart templates.
Re-extract with `python scripts/extract-workbook-zmanim.py` (or pass the workbook path).
`node --test tests/workbook-zmanim.mjs` independently evaluates those Excel definitions
and compares the site's shared functions across a full year and elevation/chatzos settings.
Degree-based Alos 16.1, Misheyakir 10.2 and Tzais 8.5/16.1 explicitly use zero elevation.
Minute-based zmanim retain the workbook's elevation toggle. Preserve the UTC instant
in `calcTIMEZONE`; use local wall time in `calcDST_LOCAL`. Both have 2am boundaries,
and the workbook uses the standard UTC offset for both UTC transition thresholds.
The actual homepage clock uses IANA timezone rules separately from that calculation rule.

Live at https://baismedrashoflakewoodcommons.org (GitHub Pages from `main`, CNAME in the repo).
The public site's preferred name is Lakewood Commons. Keep the homepage WebSite
structured data, og:site_name, visible desktop brand and public page titles consistent
with that short name. Keep the Synagogue entity's full name, confirmed address and
existing aliases. Naming changes help search engines understand the site; they do
not guarantee a ranking or submit a Google Search Console indexing request.
The homepage has a small Info button at the top right of its navy header, opposite
the shul photo. Do not duplicate it at the bottom. The Donate page retains its footer
Info button. Their shared native dialog contains
the shul's contact details, the donation page's nonprofit details and
**Zmanim calculations by Shai Hershfeld**, with his name linking
to `mailto:rambamkh@gmail.com`. Keep the quiet 12px credit below the contact details.
Retain Escape, backdrop/close dismissal, keyboard focus and the reader's scroll
position. The Info button and dialog stay off paper. Do not mention a spreadsheet in the
visible credit. This is website attribution, excluded from printed sheets.
The Info panel lists 21 contact entries based on the supplied Useful_Information.xlsx
in `js/site-contacts.js`, arranged in this order: Community services, Gabboim,
Mikva & eruv, then Rav. All four sections start collapsed. Opening one Info section
closes the previous one, including About & privacy. Keep exact category
labels, names and phone numbers, including contacts repeated for separate roles. Use labelled tap-to-call cards,
search by name/service/number, and an internally scrolling body so the close button
stays visible on short screens. The fixed search field stays above the list, including
when the phone keyboard opens. Search shows all matching contacts with dropdown
headings hidden; clearing it restores the previous single open section and scroll
position. Credits, privacy and nonprofit details are in
the About & privacy disclosure below the directory.
Info has an account Sign in / Sign out button above Comments & suggestions. It uses a passive
saved-session hint, including before the full homepage loads; opening Info never pins
a remembered account or fetches private feeds. Sign in uses the existing shared
account page and returns to Home or Donate. Sign out revokes that session, clears
its local sign-in and phone alerts, and immediately refreshes tools/badges. Keep the
early Info script self-contained and lazy-load account actions from this site's own
/js/site-account.js, never beside the analytics beacon. The Comments & suggestions
form opens inside Info, with one required message and optional name/contact details.
Visitors need no account to send a suggestion.
Info also has a separate private Phone book for the owner and accounts explicitly given
`phoneBook` in People & access. This is reading access and must not show My tools by
itself. Keep Useful contacts public and unchanged. Phone book searches match partial
names, addresses and phone digits, including an address fragment such as `293`. Show
all supplied columns A:M in contact details, with labeled home/cell/text/email fields
and tap-to-call links. Omit the redundant Address Number field from the interface;
use the full address. The main view is a compact continuous list, with Name/Address
sorting at the top left and Home/Husband/Wife number selection at the top right.
The selected name/address is on the left, the other in small text above the selected
phone number on the right. Missing numbers say Not listed without substituting a
different person's number. Keep rows compact at about 60px, retaining a 44px call
target. Represent known text-message support beside numbers with a message icon or a crossed-out message icon,
with accessible labels and hover titles. Do not show separate Yes/No text-status rows.
Unknown or contradictory status has no icon. A home number can use the recorded status
of a matching cell number; do not infer support from a different number. Selecting a
row opens all its information and all three numbers. Returning preserves the list's search, controls and scroll position. Load
the authorized snapshot once with a bounded limit so searching and both controls
work immediately in memory. Do not add Show more pagination or store contacts locally.
Search orders exact name/address matches first, then word prefixes, substrings and
nearby name/street spellings, including adjacent swapped letters. Require every query
term to match and do not approximate numeric address or telephone digits. Use the
chosen Name/Address order to break equal relevance scores.
The phone book uses all 17 Coles Way ranges as ח. The dropdown has All ח, each numbered
ח with its inclusive house-number range (for example ח 1 · 1–21), and No ח. Contact
details show ח and the same range. Preserve the legacy phase storage/import field
while presenting it as ח. The six-phase scheme is not used. Combine the ח filter
with search, both sorting modes and phone selection in memory; returning from details
preserves the choice. Use plain-text bidi isolates in native options so Hebrew labels
and numeric ranges keep their order. Rules live in PHONE_BOOK_CHES in
js/phone-book-phases.js. Contact records and saved classifications stay unchanged.
A single historical durable migration, after initial
seeding, applies them only to existing matching addresses, updating only phase values.
Leave omitted house-number gaps, other streets and all other fields unchanged. Read
the full address rather than the legacy address-number field. The atomic receipt and
revision update prevent reapplying it to later owner edits or replacements. Public
readiness exposes only the completed migration version, never names or addresses.
The owner removed one exact unnamed email-only record. Its one-time private cleanup
matches a normalized email fingerprint and requires every other field to be empty.
Preserve named contacts and unrelated email-only records. Delete the stored row rather
than hiding it in the interface; update the total/revision and completion receipt
atomically. Keep the email itself out of source and logs, and never reapply the cleanup
to a later deliberate owner replacement. Readiness exposes only the completion version.
Only the owner can replace entries, with an explicit preview and revision check.
Server-side session and grant checks protect every search, page and replacement. Use
no-store responses; never put records in browser storage, bundles or public data files.
Clear open records on sign-out or revoked access. A remembered login is only an Info
entry hint; opening Info does not pin it or fetch records. Validate it before opening
the phone book. The initial workbook is encrypted locally by scripts/encrypt-phone-book.py
to the service's public RSA-OAEP recipient, with AES-GCM authenticated content. Its
private key remains in the existing Durable Object. Only ciphertext can be committed
under worker/calendar/phone-book-seed.js, which is excluded from dist. The reviewed
deployment module can seed an empty book once. The public recipient endpoint accepts
no imports and exposes no private key or contacts. Existing or owner-replaced data is
never overwritten by a deployment seed. Check tests/phone-book.mjs,
tests/phone-book-service.cjs and tests/phone-book-browser.cjs with synthetic contacts.
On explicit submission, send an existing valid tab or remembered sign-in token without
pinning the remembered login or changing the public form. The service independently
verifies that token and snapshots only the account name/email into the new private note.
Show that separately as Signed-in account in the owner-only inbox, preserving any name
and contact details typed into the form. Clients cannot submit account metadata, and the
public acknowledgment and badge summary never include it. Guest, expired, revoked and
signed-out submissions stay accepted without attribution. Do not infer an account from
an old browser visit, retain sign-out history for this purpose, or identify older notes
retroactively. A retry keeps the first saved identity, including an unidentified original;
deletion removes account metadata too. No sender notice, email or message is added.
Deploy siteFeedbackAccounts:true before publishing the client. Verify
tests/site-feedback-accounts-service.cjs and the saved/current-login browser cases.
Use the existing private service's `/api/feedback`; preserve a failed send for
retrying with the same UUID, and acknowledge success only after the service does.
Keep unsent text and the inbox in memory, never browser storage or a public feed.
Info is a writing-only form for everyone, including the owner. It has no Inbox
switch, received-note panel or administrative unread counts. Reading and managing
suggestions belongs only in My tools > Comments & suggestions, where the owner sees
only the inbox and its read/delete controls. Editors and viewers cannot read it.
Show the owner’s unread suggestion count on the homepage My tools link and the
Comments & suggestions tool entry, before the inbox is opened.
Bridge feedback-change events from the active tool frame to its parent, so marking
notes read or deleting them updates the navigation immediately. Hidden prepared tools
must not send these events to the parent. A direct inbox visit with no parent badge
target invalidates the refresh interval, so returning to My tools obtains fresh counts.
Refresh a prepared suggestions inbox on activation so a newly badged note is visible
when the owner opens it. Opening or preparing the inbox still never marks notes read.
Entering My tools or returning Home obtains a fresh count even within the normal
polling interval, so a note received just before navigation is not missed.
Fetch only
the owner-only `/api/feedback/summary` aggregate, keeping the count in memory.
Read a valid tab login or remembered login without pinning the remembered account
into the homepage's tab merely to count suggestions.
Hide the badge for zero unread, failed requests, guests, other roles, sign-out or
expiry. Update after feedback changes, when returning to the page and once per
minute while visible. Counting and opening Info never mark notes read. Keep early
Info controls account-free and the form lazy-loaded. Verify with
`tests/feedback-badges-browser.cjs` using only isolated records.
Comments stay escaped plain text, newest first, with read
and unread controls, pagination and refresh. The owner can delete a received note
after confirming. Remove it only after server acknowledgment, keep it visible on
failure, and handle a note already deleted on another device. Deleting the last
note on an older page returns to a newer page. The service removes the content and
index atomically and retains only an opaque retry marker, so a sender retry cannot
restore a deleted note. Sign-out or expiry clears private
content. The service must authorize every inbox read and update independently.
Keep contact search, single-open sections, Info focus and early homepage controls
working. Lazy-load the form only on its explicit button, including before the full
homepage has loaded. `tests/site-feedback-browser.cjs` checks this flow with
isolated Workerd records; never submit production test comments.
Resolve the lazy feedback module at this site's /js/site-feedback.js, never beside
the first script[type=module] in the document. Counted visitors have an analytics
beacon in the head before the application script; using that script's URL sent the
form import to the analytics host and broke comments for members. Keep the existing
import map, lazy opening and early Info flow. The feedback browser fixture includes
an inert external analytics module to cover members and the early opening script.
The Rav section follows the owner's latest appointment notice: short Tuesday-night
appointments, 9:00-10:30 PM, through R' Pinchos Englander at (848) 226-7186;
leave a message for the Rav at (732) 806-1369; urgent matters or longer appointments
through the Rebbetzin at (848) 300-3565. Keep the wording brief and respectful and
label the Rav's number for leaving a message. This replaces the earlier instruction
to show only the Rebbetzin's appointment number. Retain the tap-to-call cards and
the initially collapsed Rav section.
It was on lczmanim.cjaffa.com until the shul took a domain of its own. The address is written
in `SITE_URL` in `build-offline.py` and in `CNAME`, and everything else is stamped from there.
Read `README.md` for how a user runs it. This file is about changing it.

## Shul Updates, December 14, 2026

The owner now assigns independent account permissions: calendar management, message
management, schedule messages, seating, the Yahrzeit Calendar, screen viewing and screen management. This supersedes the older shared editor
role and public schedule-message/seating-PIN decisions below. Keep existing editor
accounts' calendar/message/schedule tools, with seating granted only by the owner.
Everyone signed in can read Messages and the congregation calendar. Owner authority,
account invitations, password resets, statistics and suggestions remain owner-only.
The ordinary Shul Updates Messages and Calendar tabs are reading views for every
account, including owners and managers. Posting, scheduling a post's date, editing,
deleting, private calendar information and owner View as controls belong in My tools.
The Manage messages and Manage calendar child pages receive their management context
from the My tools frame and enable only that tool's assigned controls, using the real
server-verified account grants. Each management page contains only its own panel,
without Messages/Calendar tabs or the other panel's feed requests. Keep both tabs on
the ordinary Shul Updates reading page and the original private admin editor.
The existing My tools preparation still warms separate permitted documents for fast
entry. Do not remove useful steps within a tool, such as seating charts, calendar
event editing, Yahrzeit members or reports. The old Seating-to-Yahrzeit shortcut is
removed; Schedule messages returns to My tools. People & access keeps account actions
and sign-in history. Its old LC Text/SMS/share-message connection buttons now belong
in the owner's Manage messages Account menu under Message connections.
Direct /messages/ links, including tab=calendar, never
enable management through a query parameter. Keep normal message reads, unread markers,
alerts, refresh and sign-out working for owners in the reading view; this is not an
admin preview. Legacy access=1 and inbox=1 shortcuts go to their My tools pages.
The original main admin editor remains available through its existing private entry.
People & access under My tools provides real switches, including
for pending invitations. Its opening view is a compact searchable list of names and
emails. Select one person to see only their eight switches, reset and removal actions.
People returns to the same list position, search and focused name. Keep the invite
form behind Invite a person, and history/connections in the collapsed section below
the list. Pending invitations stay labelled and editable. New invitations start with reading access. Members find
only their assigned tools on My tools. Keep private invitation delivery manual.
New registrations, owner-created invitations and initial owner setup use free email
syntax and mail-domain checks in worker/calendar/account-email.js. Query only the domain
through Cloudflare DNS-over-HTTPS. Accept valid MX records or standard A/AAAA fallback
when MX is absent; reject nonexistent domains and explicit null MX. Temporary DNS
failures return a retry message without creating an account or labelling the address
invalid. Existing sign-ins, current sessions, invitation claims and password resets
never depend on DNS and retain their established address handling. These checks do
not verify an individual mailbox, send emails or set a verified-account flag. Keep the
small cache in memory, keyed only by domain, with bounded TTL and 256-entry maximum.
Tests use synthetic DNS via outboundService, never a production bypass. Validate with
tests/account-email.mjs, tests/account-email-service.cjs and the mobile signup fixture.
Do not show the sentence about names, email and successful sign-in times being
visible to the administrator. Keep the underlying account records and history.
Enforce every calendar/message write on the server from the current stored switches.
Permission changes retain logins and pending invitations, use accessRevision to
reject stale saves, and never let a client create owner authority. Legacy role changes
and password resets still invalidate their sessions as before. The main owner always
has full access. The seating service's SHUL_ACCOUNTS binding validates the same login
on HTTP requests, incoming socket messages and outgoing broadcasts. Production
SEATS_ACCOUNT_ACCESS_ONLY=true requires that account, except the temporary exact
SEATS_PIN_NAMES profiles Yoel Mordechai Gottlieb and Rosenberg. Only these two may
continue using the existing seating PIN and their unexpired stored PIN sessions.
Normalize case and whitespace, never match part of a name. Check the allowlist on
every HTTP/socket operation; all other old PIN sessions are denied. These exceptions
grant seating only, never Yahrzeits, Messages, Calendar or TV. Do not change the PIN.
Yahrzeit access uses its own switch with the same account and does not grant seating. data/seats-sync.json accounts:true opens
Seats through the shul account, without another PIN. Gate /texts/ with scheduleMessages, /seats/ with seating and /yahrzeits/ with yahrzeits, rechecking on return and while open. Keep file-based offline
schedule messages and legacy isolated Seats fixtures working. Never trust cached
permissions as authorization. Verify independent combinations, direct requests,
revocation, socket delivery and invitation controls with
tests/account-permissions-service.cjs and tests/account-permissions-browser.cjs.
The homepage shows a compact My tools row below Shul Updates, with only Info in
the header. A tiny separate inline home-tools-link script shows the public link
immediately from a valid saved sign-in with extra tools, including calendar/messages-only
managers. This is only a display hint: My tools and its private documents still wait
for a private GET /api/session to verify the current grants. The full controller
keeps the hint visible while that check is pending, then follows its result. Guests,
expired logins and regular reading accounts have no button. Keep validation passive: do not pin
a remembered login into the tab or open/read message feeds. The row links to /tools/,
a full page listing assigned tools only. Owners also have People & access and
Comments & suggestions, with direct full-page inbox access. Recheck
on return, account changes and while visible.
Keep home-opening's public clock account-free. The separate link script reads only
browser-held sign-in data and makes no requests or authentication writes. An explicit
early My tools click carries a one-minute public navigation breadcrumb in session storage
so Back works across the initial document load; passive display writes no storage.
The hint stops its listeners when the full tool controller takes over. Never embed
private account data in HTML.
tests/home-tools.cjs and tests/seats-pin-exceptions.cjs cover the homepage, exact PIN
exceptions, old-session validation, scopes, socket checks and server sign-out.
My tools is a real page with its own /tools/ address, a Home link and no modal.
Individual tools use /tools/?tool=... with a shared navy title bar and Back to My tools.
Their Back and Home links traverse an existing matching parent entry. Direct entry
falls back by replacing the current entry, never by pushing a fake Back destination.
Keep route metadata in browser history across refresh; canceling native Back/Forward
restores the original entry and draft without adding a history loop or prompting twice.
Embedded Seats home/chart/folder steps use parent entries and its existing restore/save
logic, so removed iframes leave no invisible steps behind. Hidden prepared documents
never add entries. Standalone Seats keeps its normal navigation unchanged.
Keep the visible page heading and the browser title naming the selected tool. The
regular Shul Updates reader's top heading says Messages or Calendar as tabs change;
the login page returns to Shul Updates. Keep these short labels in the existing header
rather than adding a second large heading above the tabs.
Refresh reopens the selected tool after validating the login. After My tools opens,
prepare only its server-verified permitted same-origin pages, two background loads
at a time, and prioritize a clicked tool immediately. Preserve each tool's own authentication, editing, downloads and printing,
and hide its old site header on screen only. Wait for the actual tool before revealing
it, including the direct People & access view, so loading and redirect pages do not flash.
Keep ordinary links and browser navigation available. Warn before losing a message, screen or calendar draft; cancel
keeps the open tool. Seating commits the current edit on home-tool-leave as well as
pagehide. Detected revocation, sign-out and expiry remove the child page, even
if it has a draft. Keep prepared documents in memory within My tools, never on Home
or in persistent caches. Hidden preparation must not record analytics, feed opens or
message reads. Reveal the existing iframe without reparenting it, and activate it
through home-tool-activate only when ready and selected. Dispose used editors on
leaving them and prepare a fresh copy, preserving the normal save/discard and unread
boundary behavior. Leaving My tools, account changes or permission changes clear
the prepared documents. tests/home-tools.cjs checks this with delayed document loads.
Run tests/home-tools.cjs with SHUL_TV_SOURCE pointing to the matching TV checkout
to include the real private screen and controls in the connected navigation checks.
The TV lives on feature/tv-display in a different Cloudflare account. Shul Screen
View at /tv/ requires tvView (or the existing tv management permission), including
every live/offline data request through /api/tools/tvView. Keep tv for management
and /api/tools/tv for the controls. Managers retain viewing access automatically.
The View shul screen and Manage shul screen switches are separate: granting management
checks viewing; removing viewing also removes management. An old six-switch client
preserves a separate viewing grant, but turning its combined TV switch off revokes both.
The former public IndexedDB and service-worker cache are retired and cleared.
Keep authenticated screen content only in memory until the verified session expiry.
The Shul Updates three-dot menu contains account/view settings and Sign out,
plus local Calendar actions on the Calendar tab. Tool shortcuts, People & access
and the suggestions inbox belong only in My tools. Info keeps only the public
writing form. One Account options button stays beside Refresh on both tabs,
outside the panels, so tab switches, loading and calendar redraws never replace it.
Order the shared row as Refresh, centered Messages/Calendar tabs, then Account.
Omit the repeated shul name and signed-in-only explanation from the Calendar account
panel. The message toolbar keeps Latest and Phone alerts. Keep Calendar month and
color controls available, with Add event restricted to Manage calendar. Show the screen
in My tools for tvView accounts and controls only for tv accounts. /tv/controls/ serves the shared-login editor, with each
/tv/controls/api/admin/ request verified over HTTPS by /api/tools/tv on this account
service. Keep legacy Cloudflare Access management unchanged. Never cache credentials
or private TV responses in any service worker. Shared-login TV users
manage account grants through People & access, not the legacy display permission table.
Run tests/account-tv-browser.cjs with SHUL_TV_SOURCE set to the matching TV checkout
to verify both real services, the D1 audit and account revocation together.

The homepage's **Shul Updates** card opens `/messages/`. Messages is the initial tab;
Calendar is equally visible and uses the same validated account, token and roles.
`?tab=calendar` opens the calendar directly. Legacy calendar links preserve account
hashes and query strings; ordinary calendar links open the Calendar tab, while
`?messages=1` and invitation/setup links retain their message/account destination.
Do not rename session storage keys, the Durable Object, PWA id or phone-alert worker
scope. Existing accounts, events, messages and push subscriptions must keep working.
The admin's Calendar route uses the same Shul Updates tabs. Retain the live Messages
DOM across tabs so unread markers, scroll position and unsent drafts survive. Calendar
requests, prefetch and hidden message panels never mark messages read or record feed
opens. Message status badges can update without opening the feed. Sign-out and session
expiry remove both private panels. Calendar viewers cannot edit or see admin-only fields.
Load and warm the public Hebrew calendar tables independently of the message feed.
Keep the tabs directly below the site header without repeating a large Shul Updates
heading or subtitle. One compact Refresh button serves both tabs. Refresh preserves
the selected tab, calendar month/date and account preview, and asks once before
discarding an unsent message. Latest visibly scrolls to the bottom, while initial/unread positioning remains immediate
and reduced-motion preferences are respected. Phone pull-to-refresh works on Calendar and at the top
of Messages; ordinary feed scrolling and horizontal month swipes retain their behavior.
Messages and Calendar are independent. Never infer or display calendar entries from
message text, and do not show message-to-calendar import/review controls or links.
`CALENDAR_MESSAGE_IMPORT_ENABLED=false` disables all automatic post/edit/email/SMS
imports and import endpoints. On deployment, a paged, idempotent cleanup removes only
events whose server-recorded createdBy is simcha-message-import. Preserve manual and
explicitly reviewed entries, messages, read markers and accounts. Archive removed
originals privately under removed-message-event: and retain deletion tombstones.
`CALENDAR_EVENTS_ENABLED=true` keeps authenticated manual event management active.
`CALENDAR_REMINDERS_ENABLED=false` and `GOOGLE_CALENDAR_ENABLED=false` keep
previously paused outbound integrations paused independently of the calendar itself.
Verify with `tests/shul-updates.cjs`, `tests/shul-updates-service.cjs`, the existing
message/unread/prerender browser checks and isolated synthetic records only.
The homepage prepares `/messages/` with native browser prerendering after first
paint, with public document/module/style warming as a fallback. Keep authenticated
prepared messages only in the browser's memory. Do not mark messages read, record
message/page views, or update phone-alert workers before activation. Recheck local
session expiry/sign-out on activation and open invitation/reset fragments afresh.
Respect Save Data and restart preparation when the homepage returns from its cache.
On activation, Chrome can replace the prerender's session storage with the
homepage's tab storage. Restore a remembered login before the prepared feed checks
its session or records views and reads. Track the token that owns the prepared view;
if the active token changed, discard that view and validate the active login afresh.
Preserve a valid tab's pinned account when another tab changes the remembered login.
Explicit sign-out, expiry and invitation/reset links must still reject prepared access.
`tests/calendar-preload.cjs` measures real Chrome preparation and activation with
isolated accounts/messages, including unread/view writes, expiry, sign-out,
invitation fragments, remembered-only logins, sign-ins after preparation, account
changes, the public-file fallback and Save Data.
The homepage menu is visible in its initial HTML, before JavaScript or schedule data
arrive. `luach-home-menu` in `index.html` is the single template for those initial
buttons and `homeHtml`; `build-offline.py` stamps it alongside the shared header.
Keep the four cards Zmanim, Donate, Shul Updates and Shiurim throughout loading,
including with JavaScript unavailable. Shul Updates links to `/messages/` and Shiurim
to `/lectures/`. Verify delayed
modules, delayed data and the loaded page with `tests/home-menu-loading.cjs`.
The deployed homepage also embeds a small opening view, built by
`scripts/home-opening.mjs` when `scripts/build-schedule-api.mjs` runs after the site
build. Its public schedule rows cover ten days, with another week for lookahead.
It selects the current minyan and date on the visitor's clock without network
requests, account access or activity writes. Expired rows never display an old time.
Reuse `home-card.js`, the existing time formatters, `upcoming-local.js` and
`site-info.js` for both the opening view and the full app. Keep the served buttons
and an already open Info dialog in place during hydration. `data-home-ready` marks
completion of the full app, since visible buttons and Info are ready earlier.
Run both build commands locally; the second also writes the opening view into
`dist/index.html`. `tests/home-opening.cjs` compares the opening and loaded layouts,
including candle lighting, DST, future dates, an expired build and early Info use.

## Ground rules

The congregation's fourth card is Shiurim, `/lectures/`. It uses the supplied Lecture
Flow listening design, persistent positions, album browsing and RNNoise speech cleanup.
The compact bottom bar opens a full player and has no seek slider. Seeking, ±15 seconds,
previous/next, speed and cleanup are in that expanded player. Keep its play/pause
button independent.

Normal playback automatically continues in the current published album's order at
both natural and saved trim endings. Start the next lecture at its saved trim start,
ignoring an old bookmark for this automatic transition. Use the playing album even
while browsing/searching elsewhere; skip unpublished tracks and stop at the last
recording without wrapping or entering another album. Manual pause/paused seeking,
audio errors and trim authoring/preview endings never advance. Keep the same audio
element, refresh all player titles/controls and start a separate listening play for
the next recording. If the browser blocks automatic playback, leave that recording
selected for an explicit Play retry. Verify tests/lecture-autoplay-browser.cjs.

Manage lectures belongs in My tools with its own `lectures` account switch, enforced
on every management and draft-media request. Keep the ordinary
library public and published-only. The fresh LectureLibrary Durable Object and its
alarm are separate from calendar data and message/reminder delivery. The supplied Drive
folder imports initially as drafts. Check Drive every 15 minutes: new folders remain
drafts, but new tracks in already published albums automatically publish, as the owner
explicitly requested. Individual unpublishing, display-name edits, ordering and moved
recordings survive refresh. Retain the handoff's third-party notices. See
docs/lecture-library.md and tests/lecture-service.cjs/tests/lecture-browser.cjs.
Manage lectures includes a per-album raster cover upload with a live preview and the
editable album name beneath it. Save image and metadata atomically under the album's
revision; old clients and Drive scans preserve the image. Keep small image bytes in
separate catalog records. Published image routes recheck publication and private reads
recheck lecture access. Do not assign a logo or publish existing albums automatically.
The open album uses the original side-by-side header on phones and desktop: image
on the left, album name and information on the right. Custom covers use this same
layout. Keep names beneath images only in library tiles and the editor preview.
Published content-hashed covers use a seven-day private immutable browser cache; keep
the catalog and private preview images no-store. Network image requests still check
publication and the current hash. Fresh catalogs omit unpublished albums and use the
new hash after replacement. Use anonymous CORS consistently for displayed images and
local artwork conversion so cached covers can be reused. The Media Session supplies
a 512px opaque PNG with the website's green background, retaining the full image, plus
the playing title/album. Convert locally, never modify Drive or the stored cover. Keep
at most 24 prepared covers in memory; late image loads must not replace a newer
recording's Now Playing. Browsing does not change it. Compatible phones/cars choose
their own presentation. Verify tests/lecture-artwork-browser.cjs.
See tests/lecture-covers.mjs for raster validation and limits.

Lecture trimming is an explicit exception to management-only navigation: show Trim next
to each published recording and Trim lecture in the full player only after verifying
the current owner's or delegated lectures grant. Keep editing on /lectures/ with the
same audio element and selected lecture. The inline panel uses original recording
times, Set start/end here, Play from start, Play last 10 seconds, Save trim, reset and
Done. Hide excess artwork/settings while editing so controls fit phones. Drafts need
explicit Save; preserve failed/conflicting edits and offer Reload saved trim without
navigating away. Guard unsaved dismissal. Expiry/revocation clears authoring immediately
when detected. Public listeners retain the normal player without editing controls.
Private /api/lectures/manage/albums/:album/tracks/:track/trim GET/PUT routes enforce the
lectures grant server-side. Save only website metadata, never write/re-encode a Drive
file. Validate cuts against the decoded source duration and a per-track trim revision;
Drive scans, moves and old album-name/publication editors preserve cuts. The album
revision also advances, so old album editors cannot overwrite concurrent changes.
Normal playback uses the saved start/end, a zero-based shortened timeline, bounded
seek/skip/media controls, native media fragments and an end timer. Keep raw/original
time only in the editor, with draft-limited start/end previews. Editing previews never
write resume positions or enter listening statistics, including for delegated managers.
New public plays measure the shortened duration and positions; retain each historical
play's existing duration rather than rescaling old percentages. Reset restores full
playback. Deploy lectureTrimming:true before publishing the client. Verify
tests/lecture-trim.mjs, tests/lecture-trim-service.cjs and tests/lecture-trim-browser.cjs,
plus the existing player/statistics checks, using isolated audio and metadata only.

Lecture statistics is a separate owner-only My tools page at /lectures/statistics/.
The public player reports cumulative sections that actually played, with a random
in-memory UUID per play. Pause/resume keeps it, changing tracks/reopening the page or
replaying after the end creates a new play. Seeking, preloading, metadata and failed
play attempts do not count. Merge overlaps so repeats cannot inflate the percentage;
playback speed measures media time. Preserve actual background listening and flush on
pause, leaving and every 15 seconds of playback. Never delay audio for reporting.
Keep existing live-host, preview, browser and owner/self-account exclusions. The owner
requested distinct listeners in addition to plays. Signed-in accounts deduplicate across
devices; guest listeners use a separate random browser UUID, created in localStorage only
after eligible actual playback. The verified account service derives a salted, namespaced
digest from its own account ID or the guest UUID, then strips the guest UUID before
forwarding. Keep its random salt in private account-service configuration. No raw listener
UUID, account ID, name, email or IP belongs in listening records. The verified account
service excludes owner/self accounts again and protects every statistics read, including
per-play details, from delegated managers. Internal owner/tracking headers are constructed
by the account service, never accepted as external authorization.
The LectureLibrary SQLite tables keep retry-safe cumulative play state plus received-time
versions. Reports share the New York start/end/asOf contract and hold the latest version
received before that snapshot. Group a play by its first recorded progress date and cap
progress at the selected end/snapshot. Keep first-tracking coverage, including unavailable
earlier history, separate from zero. Names follow current catalog edits/moves; history
survives unpublishing and failed Drive refreshes. Only anonymous times/percentages appear
in paged play details. Sign-out clears private reports. Deploy lectureStatistics:true before
the frontend. Verify tests/lecture-listening.mjs, tests/lecture-statistics-service.cjs and
tests/lecture-statistics-browser.cjs with synthetic records only.
The separate lecture_listeners table assigns at most one first-known digest/kind to each
play, with its server receipt time. Snapshot queries join only identities known before
the selected end/snapshot, so later identification cannot rewrite earlier reports. Count
distinct listeners per recording and across the whole selected library, never sum the
per-recording counts into a global total. The metric is an estimate of people: guest and
signed-in use, another browser or clearing browser data can duplicate a person; shared
accounts/browsers can combine people. Show that plainly and expose only aggregate counts,
never digests or identities, even in private per-play details. Keep a separate listener
tracking start; older players and plays without identity retain their plays/percentages
and show unavailable or incomplete listener information, with + for a known lower count.
Deploy lectureListeners:true before publishing this frontend. Preserve owner-only access.

**No em dashes.** Anywhere. Not in the interface, not in comments, not in commit
messages, not in replies to the user. This was an explicit instruction and the entire
codebase was swept once to remove them. Use a comma, a colon, parentheses, or two
sentences.

**Verify in a real browser, do not reason about it.** Especially for anything involving
Hebrew, row heights, or print layout. Several confident conclusions in this project's
history turned out to be wrong and had to be retracted. Measure with
`getBoundingClientRect`, then say what you measured.

**The user prints these boards.** A visual regression on paper is a real cost, not a
cosmetic one. Layout invariants below are not preferences.

Controls that update the current page must keep the clicked control in the same screen
position, preserve open panels, and restore keyboard focus. Use `ui/keep-position.js`
around redraws and late chart fitting. Restore synchronously so a later manual scroll
or navigation is never pulled back. New pages still open at the top; pressing an already
active page button stays put. Rule editors open beside their row.
Donation campaigns expand in place. Only selecting a payment method deliberately
scrolls that campaign's heading just below the public header in 360ms; respect reduced
motion and cancel on manual input or navigation.
`tests/button-scroll.cjs`
checks public and admin controls, copy fallbacks, and delayed statistics at phone and
desktop widths.
Adding a special-schedule page deliberately scrolls: smoothly reveal the inline
picker, then the added page or updated half-page pair. Bulk additions reveal the
first added or filled page. Focus the picker or preview heading without an extra
focus scroll, honor reduced motion, and cancel animation on user wheel, touch,
pointer or keyboard input. Remove interruption listeners when scrolling ends or a
new reveal starts. Do not schedule a later scroll that could pull the user back
after a manual scroll.

## Donation checkout preview

The proposed donation checkout is an admin-only design at `/admin/#donations`,
labelled Donation checkout preview on Admin home and in the menu. It must not
replace or add links to the congregation's current donation page until the owner
has working, tested credentials and approves the replacement. The prototype keeps
all donor details in memory, uses fixed masked read-only payment samples, makes no
payment requests and has no live switch or place to enter API keys. Phone numbers
format locally with the pinned libphonenumber-js formatter. Only deliberately
typed addresses use Photon/OpenStreetMap suggestions, with country filtering,
debouncing, request bounds, cancellation and attribution. No names, phone numbers,
emails or payment details go to address search. Distinguish street-only matches
from provider house matches, keep manual entry available and clear stale lookups
on reset, country changes and navigation. Address search is disabled for file
mode; offline forms still accept manual addresses. The prototype
offers the existing five funds, the Bais Medrash purposes, one-time/monthly giving,
card/debit and ACH, review, consent examples and an explicit sample confirmation.
See `docs/donation-checkout-plan.md` for the unverified account mappings and future
provider-hosted fields, private server credentials, idempotency, ACH status and
recurring/receipt requirements. Verify `tests/donation-preview.mjs`,
`tests/donation-preview-browser.cjs` and the admin navigation tests. Never test with
production payment details or submit a live payment from this preview.

## Special schedules and chart printing

Native Print / Save as PDF uses the selected document's name and Hebrew year,
including saved charts, weekly schedules and multi-page special-schedule jobs.
Keep this print-specific title separate from the normal browser/SEO title.
Use `setPrintPage(size, name)` and `printDocument` from `ui/print-page.js`;
restore the browser title on `afterprint`, not when `window.print()` returns,
because Android can return while its native preview is still open.
`tests/print-document-names.cjs` checks names, title restoration and native PDFs.

The rejected Schedules/Pages/Appearance navigation remains removed. Special schedules
now start with **Year**, **Occasion**, and one **New design / Old design** switch.
New design uses the compact page and is the default; Old design uses the framed original where available.
This includes both paired posters, Rosh Hashanah/Yom Kippur and Selichos/Tzom Gedalia.
Their compact rows come from the same paired builders, with every Selichos morning
retained on its standalone pair. Do not fall back to the framed pair under New design.
Standalone Yom Kippur and its paired page also retain the after-Yom-Kippur schedule
in compact form. The whole-occasion page has that section separately, so do not repeat it there.
Pages with just one design remain available with either selection. Keep
plus/minus/Current controls and position/focus during changes.
The admin Special schedules controls offer Download Word letterhead, linking to
`assets/downloads/Lakewood-Commons-Letterhead.docx`. This is a blank Letter Word
document with the current shul building/logo header and 10pt name/address footer
in real, repeating header/footer sections. Keep the shul name bold and the body
editable. This download control stays off paper and is not a conversion of the
selected schedule. The assets build also carries the file in the offline copy.
The ותן טל ומטר notice is under Other schedules and uses this same design switch.
New design uses the chart header and building picture; Old design keeps the framed
letterhead and underlined reference copy. New design fits the Hebrew highlight to
the text with a little padding and uses a 10pt shul name/address footer, with the
shul name bold. The main wording is enlarged in both designs to fill the page better,
with more space between the lines. New design uses 48pt Starting, an 80pt starting
night and 100pt ותן טל ומטר before fitting to the selected margins. Keep its lighter
highlight fitted to the text. The starting night is מוצאי שבת in Hebrew in both
designs, matching the user's reference. Keep מוצאי שבת together on one line in both designs, with
the approved spacing around the phrase. The weekly page retains Motzai Shabbos
in English. Keep the shared Netz footer at its original size.
Keep the notice wording to Starting, the starting night,
the reference (אור ליום ...) line on ordinary weeknights, and ותן טל ומטר.
For מוצאי שבת, omit אור ליום because the starting night is already clear.
Do not add explanatory wording, dates or לברכה to the printed notice. Screen-only
dates identify the selected year's notice. `rain-prayer.js` shares the calendar's
first-recitation rule, including Friday-night deferral and civil-calendar drift.
`tests/tal-umatar.mjs` and `tests/tal-umatar-browser.cjs` check the dates, exact copy,
both designs, margins, saved selections, mixed print jobs and congregation view.
The Occasion dropdown has Yom Tov, Rosh Chodesh and Other schedules sections.
Rosh Hashana and Yom Kippur are one choice, opening the whole-occasion page with
all its schedules. Netz is a separate direct choice for their combined Vasikin page.
Netz has the approved New design: the original building picture and chart header,
with the divider immediately below that header, then its motto, title and location.
The two Rosh Hashana days appear side by side above the centered Yom Kippur schedule,
with shaded section bars, ruled rows and the shul address at the foot. Keep all 15
source times, including sunrise seconds and explanation traces. Old design retains
the framed original. The public Special Schedules page uses the new Netz layout.
Fit large margins without clipping text or splitting the portrait Letter page.
`tests/modern-netz-design.cjs` checks both designs, years with Shabbos headings,
margin extremes, original photo, explanation traces, public pages and native PDFs.
Individual and paired pages remain in the Page dropdown. Selichos, Tzom Gedalia,
Shabbos Shuva and the after-Yom-Kippur page are also separate other occasions.
Rosh Chodesh appears once in the main Occasion dropdown and the Add-page Occasion
picker. Selecting that main occasion opens all available months for the year.
The separate Month picker offers **All Rosh Chodesh** and each available month,
including both leap-year Adars and omitting Shabbos-only handouts. Keep its stepper.
The main Occasion dropdown also offers **All Yom Tov**. These selections open the
matching available pages using the normal multi-page print job. All Yom Tov uses the
whole Rosh Hashana/Yom Kippur page once, plus the Netz page, without duplicate individual
Yomim Noraim or alternate paired posters. Show unavailable holiday
groups, including Shavuos, clearly without adding an empty printed page.
Save the active collection and its `category/yomtov` or `category/roshchodesh`
route. Changing year rebuilds the applicable set; design and margin changes retain
it and its page IDs. Selecting an individual schedule leaves the collection for
one page. Adding, removing, pairing or reordering pages leaves the automatic set
and preserves the user's edited print job, including after reload.
Use `specialOccasionChoices` for the main and Add-page dropdowns. Direct dropdown
values use `poster:` without changing the canonical saved poster keys, group names
or routes. Older paired/whole-occasion selections remain accessible in the Page
dropdown under their occasion. Occasion plus/minus follow the displayed dropdown order,
including All Yom Tov and the boundaries between its three sections.
Page (and the Rosh Chodesh Month selector) also has minus/plus/Current controls.
Keep the selection panel compact, capped at 30rem rather than filling a wide screen.
Each dropdown comes first with its minus/plus pair on the right; Current sits beside
the field label. Margin uses the same layout with Original. Phone touch buttons
remain at least 44px tall. These are screen controls, not printed layout changes.
Font-ready preview fitting preserves its current scroll position synchronously,
including after a reset moves focus to that field's dropdown.
Current chooses the active or next page within the selected occasion, falling back
to its first available page when that occasion has ended. Hebrew occasion routes
must encode individual URL segments and decode them before comparing or selecting,
so whole-occasion pages survive selection, reload and browser Back/Forward.
Under New design, standalone Selichos, Tzom Gedalia and the schedule after Yom Kippur
use real half-page handouts, with all rows and notes retained. Their Old design stays
full size. Reuse the same margin/ink controls, pairing and regular 6.5pt footer size.

The **+ Custom schedule** button is removed. Retain already saved custom sheets and
editing them. Asara B'Teves has three top choices: regular Shacharis/Mincha/Maariv,
Shacharis only, and Shacharis with locations plus Mincha/Maariv on one page.
Use the original full/half-page renderers and calculations. On Friday, retain that
Friday's canonical schedule rather than adding weekday Maariv times.

Each open page offers **Add another page**. Half pages also offer **Add on the other
half**. The inline picker replaces separate Print a set / Pair half pages screens.
It also offers bulk additions; reuse empty halves and avoid duplicate selections.
`js/ui/special-print-job.js` retains logical selections when a design needs separate
physical sheets. Mixed jobs use portrait Letter with half-page pairs turned together;
all-half jobs use landscape Letter. Keep real 5.5 x 8.5 inch halves and fixed footers.
Remember jobs in `zmanim-poster-bar-v1.printPages`, preserving old settings and migrating
old pairings, location styles, sets and duplicate copies. Skip Shabbos-only Rosh
Chodesh selections in a standalone handout when stepping to a new year; explicitly
queued unavailable pages must be resolved before printing.

Automatic seasons use two parts, except winter in a Hebrew leap year uses three.
Use `defaultSeasonPageCount` for the automatic charts, Generate defaults and the
summer first-page badge range. Keep matching weekday parts aligned by date. Older
published sheet splits must not restore the retired three-part default; explicit
`chartLayouts` and saved local print copies retain their chosen layouts.
Three-part winters use a balanced split, putting an extra week in the middle
first: 28 weeks is 9/10/9. Default winter boundaries must keep all Chanukah rows
on one part, on both the
Shabbos and weekday charts. Use `defaultSeasonPageSizes`, including each Shabbos
anchor's preceding weekdays, so a Sunday tail is not split off. When a boundary
cuts Chanukah, compare the safe boundaries before and after the holiday and
rebalance the remaining parts. Choose the most even allocation, breaking ties
before Chanukah. Thus 5784 and 5787 use 10/9/9 rather than 8/10/10. In 5790 the
split remains 9/10/9, matching the approved PDF: part one ends with
Vayeshev, part two runs Miketz through Terumah, and part three starts Tetzaveh.
Keeping Chanukah together takes priority over balancing the parts evenly.
Generate's default allocations use the same rule.

Seasonal charts and saved charts print on separate Letter pages without a visible
paper/layout label above Print. Together on Letter and 11 x 17 choices are removed;
old remembered combined values fall back to separate pages without changing stored
charts. Weekly schedule cards keep their own layout
options. Keep the fractional-measurement correction below.

Weekly card fitting compares text and available height in the same painted coordinates,
including the preview zoom inherited by a full-season run. Refit after preview zoom
changes. Do not compare a zoomed `getBoundingClientRect` with an unzoomed
`clientHeight`: that enlarges phone printouts
until their final rows are clipped. `tests/weekly-season-print.cjs` covers the actual
53-page winter job and summer runs at phone and desktop widths, including native PDFs
with every clock, room underline and footer retained.

Weekly printed morning groups appear in order of their first weekday, with matching
schedules still grouped together. Sort ordinary, Selichos, fast, Chanukah and Rosh
Chodesh blocks by the earliest day they actually cover, including ordinary mornings
that start after a holiday. `weekdayMornings.everydayDays` supplies those ordinary days.
`tests/weekly-morning-order.cjs` checks separate and combined cards, chronological
holiday weeks, all clocks and the native PDFs at phone and desktop widths.

Current browser checks: `tests/contextual-special-printing.cjs` covers the new controls,
all Asara choices, fallbacks, additions, pairing, bulk jobs, migration, existing custom
sheets, fixed footers and actual PDF geometry. `tests/shacharis-handouts-print.cjs`
checks the complete BHB/Asara/Rosh Chodesh handouts, and `tests/button-scroll.cjs`,
`tests/time-explanations.cjs` and `tests/saved-chart-fit.cjs` retain their broader checks.
The older control-specific suites for retired workflow/copy/combined-chart pickers
are consolidated into these current tests. Their prior fixtures remain in Git history.
The original setup remains backed up at `backup/print-navigation-2026-10-12`.

## Deploy loop

Every change follows this, in order:

1. Edit `js/`, `css/`, `index.html`, `data/`, or `assets/`.
2. `python build-offline.py` (always, even for CSS only, see below), followed by
   `node scripts/build-schedule-api.mjs` with Node.js 24 to generate the public API.
3. Serve and test locally on a **fresh, unused port**: `python -m http.server 8907`.
   Reusing a port you served from earlier in the session gets you a cached page and a
   false pass.
4. `git add -A && git commit && git pull origin main --no-edit && git push origin main`
5. Poll the live site until the change is actually there. The workflow builds and then
   deploys, so give it about two minutes:
   `curl -s "https://baismedrashoflakewoodcommons.org/?b=$(date +%s)" | grep -o 'app.css?v=[0-9a-f]*'`
   and compare against the local `index.html`. Do not tell the user it is live until the
   hash matches.

### build-offline.py does seven jobs

Run it after **any** change to `js/`, `css/`, `data/`, or `assets/`:

- Builds `offline/`, a self-contained copy for a USB stick. It flattens every module into
  one plain script (no ES modules), inlines `data/*.json` (no `fetch`), and inlines the
  webfonts as base64 data URIs. All three of those are blocked under `file://`.
- Stamps `css/*.css` links in `index.html` with a content hash.
- Generates the JS **import map** in `index.html`, giving every module a content-hashed
  URL.
- Stamps the whole-address tags (canonical, `og:url`, `og:image`) from `SITE_URL`, the one
  place the domain is written. Moving to another domain is that line and a rebuild.
- Writes `dist/`, **the copy of the site that gets published**, with every comment taken out.
  `dist/` is gitignored and is built again by `.github/workflows/pages.yml` on every push to
  `main`, which is what deploys it. Pages will only publish a branch root or `/docs`, so
  reaching `dist/` at all is why that workflow exists rather than a setting. For a long time it
  did not, the root was published, and every comment here was on the live site.
  **Comments live in this repository and must not reach a browser.** They were 54% of what
  a visitor downloaded and they carry the reasoning behind every decision here. The
  strippers scan rather than pattern-match, because `accept="image/*"`, `data/*.json` and
  `https://secure.cardknox.com/...` all look like comments to a regex and breaking any of
  them is silent. The build refuses to write `dist/` if its own scanners still find a
  comment in the output. `/*!` licence banners are kept and `vendor/` is copied byte for
  byte. HTML comments written into markup by the JS are stripped too: they become real
  comment nodes in the DOM and are just as readable in devtools.
- Stamps the analytics loader into `index.html` from `ANALYTICS_TOKEN`, before the route pages
  are written so they inherit it. Empty means nothing is written and anything an earlier run
  wrote is taken out, so turning analytics off is emptying that line. The online `/admin/`
  also carries a loader, which waits for `zmanim-admin-open` after the PIN is accepted or
  remembered. Its `spa: false` setting counts document opens, not changes between tabs.
  The offline build strips the loader, so a USB stick never sends analytics.
  It is a loader rather than the beacon's own tag because the answers to "who is
  being counted" have to be given before the request goes out. It asks for the beacon only when
  `location.hostname` is `SITE_URL`'s own host, so a local `python -m http.server` and any
  preview count nothing, and only when this browser has not asked to be left out. **Opening the
  live site once with `?count=off` marks that device and it stops being counted; `?count=on`
  undoes it.** The mark is `zmanim-nocount` in localStorage, per device and per browser like the
  admin's unlock, and it is lost when site data is cleared. A browser that refuses localStorage
  is counted rather than broken.
  Measure this the way it was measured the first time, since the beacon is not reachable from a
  container: run Chromium with `--host-resolver-rules=MAP baismedrashoflakewoodcommons.org 127.0.0.1:<port>`
  and watch whether the page asks for `static.cloudflareinsights.com` at all.
- Writes `week/`, `chart/` and `donate/` out of `index.html`, and `sitemap.xml` with them.
  Those three folders and the sitemap are **build output**: do not hand-edit them, the same
  as the import map and `offline/`. The per-page titles and blurbs live in the `ROUTES`
  table at the top of the script, which is the only place to change them.

`make-icons.py` is separate and is **not** part of the deploy loop. It builds `icons/*`
and `favicon.ico` from `icons/source.png`, plus `assets/logo-text-navy.png` from the black
`assets/logo-text.png`, needs Pillow, and is only run when the artwork itself changes.
The navy wordmark is a real file rather than a CSS trick on purpose: a mask over an
`<img>` only clips it and the black artwork still paints through, and the filter chain
that fakes a tint is a row of magic numbers nobody can check. The icon links live in the head of both `index.html` and
`admin/index.html`; the admin one is wrapped in `<!-- icons --> ... <!-- /icons -->` and
`build-offline.py` strips that block, because the paths are site absolute and a web
manifest cannot be fetched over `file://` at all.

Calendar, Seating and Yahrzeit have their own installable identities. The manifests
use `/seats/` and `/yahrzeits/` as their respective id, scope and start_url. Shul Updates
keeps its installed id `/admin/calendar/` and now opens the main page with root scope.
The old manifest is copied from the canonical manifest by the builder. Seating and
Yahrzeit open their respective tools. Their matching navy, cream and gold
artwork lives under `icons/calendar/`, `icons/seats/` and `icons/yahrzeits/`.
Run `node scripts/make-tool-icons.cjs` with the test Playwright and Chrome setup after
editing a source SVG. Pass a tool folder name to rebuild only its art. Commit the
generated PNGs. It creates ordinary 192/512px icons,
maskable versions with all artwork inside the central 80%-diameter safe circle,
180px Apple touch icons and mark-only 16/32px favicons. Keep the page icon URLs
and manifest icon URLs versioned when changing artwork. Leave the original
Zmanim/admin icons and application identities intact.

The main shul app now uses standalone display on iPhone as well as Android so the
main Home Screen app can receive opt-in message alerts. Keep its id `/`, root scope,
navy theme and home start URL. Legacy Shul Updates apps retain id `/admin/calendar/`
and their subscriptions, but now start at the same home page with root scope.
Seating/admin/Yahrzeit keep their own existing identities and print-capable manifests.
iOS Home Screen web views cannot print natively. The small ios-print-navigation
script sends print-capable public pages and tools to the browser before the person
chooses a chart or edits a document. Keep Messages, Calendar, Info, My tools and the
ordinary home navigation in the main app. Only iOS installed contexts use this
handoff; normal Safari, Android and desktop printing retain their native paths.
Do not reintroduce the retired raster-PDF exporter or cache private print snapshots.
The public clock stays account-free and the print-navigation bootstrap makes no
network or storage requests. Verify the manifest and installed navigation with
`tests/installed-system-bars.cjs` and the existing print checks.
Message alerts includes a collapsed How to add this as an app guide, available even
when browser push is unsupported. Show iPhone/iPad Safari or Android Chrome steps
according to the device, with buttons to switch. Include Safari's More/Share path,
Add to Home Screen, Open as Web App when offered, and returning through the app
icon, then opening Shul Updates to opt in to alerts. Both device guides and their
browser links install the main page, never a separate Messages app. Reading the guide must not request
notification permission or change any phone subscription.
The Safari and Chrome names in the install steps are clickable. Use an explicit-tap
Android intent targeting com.android.chrome with a clean HTTPS browser fallback,
Chrome's googlechrome/googlechromes links on iOS, and x-safari-https for supported
Apple devices. iOS 16 and unsupported devices use Copy link instructions without
trying an unsupported Safari scheme. Always pass only / at this site's
origin, never a query, invitation fragment or session token. When a browser-specific
handoff is unavailable, let the ordinary HTTPS link open Home instead of cancelling
navigation and leaving Calendar visible. New installs from the Messages document use
the main /site.webmanifest and the main Apple icon/title; keep the legacy manifest
files available for existing apps. Keep a Copy link fallback after the tap, with
selected manual-copy text when clipboard access is refused. Clipboard fallback fields
must live inside the active modal and receive focus before copying: background fields
are inert and can report success without replacing a stale clipboard link. Verify actual
Home navigation and native clipboard content with tests/install-home-links.cjs.
Do not claim a phone accepted the browser handoff based on desktop emulation.
The public HTML `theme-color` remains cream (`#faf7f0`) for browser tabs and older
installed app copies. The manifest `theme_color` is navy (`#142b46`), with the cream
`background_color` retained. Keep the public head's `color-scheme: light` and the
public root's `color-scheme: only light` for page controls.
The user's actual Chrome 155 reports confirm Android standalone mode, a 384 x 750
fitted viewport inside a 384 x 832 screen, and zero safe-area insets even with
`viewport-fit=cover`. Do not guess a bottom strip from the combined screen-height gap.
Chrome's fitted installed-app navigation bar uses the saved manifest theme, while
the page's theme can change before that installed metadata updates. An early navy
page-only change hid the bottom buttons on this phone.
`js/ui/system-bars.js` now waits for the updated manifest launch URL,
`/?app-theme=navy-v1`, before requesting navy in a fitted installed Android app.
Chrome updates `start_url` and `theme_color` together. Keep the manifest `id: "/"`
stable. Remove the launch parameter from the visible URL before it can be shared,
and remember it in sessionStorage across page navigation/reloads. A browser tab must
never set that installed-app marker. Do not ask an old app to open that versioned URL
manually, since that would bypass the native-theme update safeguard.
Older installed copies retain cream until Chrome refreshes their app metadata. If
an actual bottom inset is exposed, its measured navy background can also permit
navy; observe inset changes, reserve footer clearance, respect the top inset, and
omit this area from print. Do not force edge-to-edge to try to expose native bars.
Regular browser tabs, desktop and iOS retain their existing layout.
The public entry heads are copied from `index.html` by `build-offline.py`. Browser
emulation can verify the hints and light/dark preferences but does not render Android's
native Home/Back/Recents buttons, so do not claim a device-level visual verification.
`tests/installed-system-bars.cjs` checks old/new installed app launches, the browser
case, blocked storage, session continuity, safe-area fallback/painting, rotation,
footer clearance and print. The temporary Check app display control has been removed.
Chrome's installed manifest refresh can take a day and waits for the app to close;
the documented manual update uses `chrome://webapks` while charging on WiFi.
Reference: https://web.dev/articles/manifest-updates#updates_on_chrome_for_android
Chromium implementation: `WebappIntentDataProvider.ColorProviderImpl.getNavigationBarColor`
and `BaseCustomTabActivity.updateNavigationBarColor` use the installed theme for
the fitted system bar. Do not claim native button verification from desktop tests.

The user has said the offline copy does not need to keep gaining new features, so do not
contort a design to fit it. Keep running `build-offline.py` regardless: the cache
stamping the live site depends on happens in the same script.

The import map exists because GitHub Pages serves everything with a 10 minute max-age.
Stamping only the entry would not reach the modules it imports, and the mismatch bit us
for real: a phone ran new CSS against 10 minute old JS and showed the wrong thing, which
reads as "your fix didn't work". Never hand-edit the import map or anything in
`offline/`; both are build output.

## Layout invariants for the charts

All Mincha Gedola-based schedule rules use **Mincha Gedola Lechumra**, the later
of Gra Mincha Gedola and astronomical Chatzos plus 30 regular minutes. The weekly
Sunday-Friday limit excludes full Yom Tov and rounds up to the whole minute.
Friday's 12:30 opening uses that Friday's Lechumra value and rounds directly up
to five minutes, preserving seconds until rounding. Holiday opening checks also
round their lower limit up, never to the nearest minute. Custom calculated Mincha
Gedola rows use Lechumra and offer only upward one- or five-minute rounding;
older saved rounding choices resolve the same way. Keep the MGA 16.1° calculation
available as a comparison zman and retain the workbook definitions themselves.
`tests/mincha-gedola-lechumra.mjs` checks limits, seasonal branches, holiday
openings, downstream schedules and legacy custom rows.

Chart printing uses separate landscape Letter pages, with Shabbos page 1 followed
by its matching weekday page 1, and so on. Each physical chart is 1056 by 816px
(11 by 8.5 inches). Preserve every source cell, saved override, rule, room mark,
Molad note and explanation attribute. Keep print controls and screen scaling off
paper. Previously stored combined-layout preferences must not restore those removed
choices. The legacy combined renderer remains internal; no live chart picker uses it.
Admin saved copies with a matching Weekday chart offer a Print layout toggle,
**Separate pages / One page**, for Shabbos and Weekday together.
This uses portrait Letter, Shabbos above Weekday, with each chart reflowed to 8.5 by
5.5 inches rather than shrinking two landscape sheets. Preserve both headers, footers,
all dates, times, room marks, Molad and overrides. Store `style.chartPrintLayout` on
both saved companions. Its separate `stackedPaddingX/Y` default to 0.25in / 0.15in and must
not replace the saved separate-page margins or become defaults for new charts.
Every chart has at least 0.25in of side padding for printer clearance, including
older saved copies requesting less. Apply that minimum before paper fitting and
show the effective value in the margin control, without rewriting old saved styles.
Check the actual PDF ink, including rules and images, stays inside the side margins.
Its Header and footer toggle offers Each chart (the default) or One per sheet.
Store `style.stackedLetterhead` on both companions, without changing new-chart defaults.
One per sheet keeps only the first header and last footer, consolidating the saved
general notes and room key from both charts. Reclaim the removed letterhead's space
for the tables. Switching back restores both copies on screen and paper.
Seasonal chart letterhead uses photo/name images at 85% of the shared header size,
or 75% on paired portrait halves. Multiply the saved header scale, keep the subtitle
and Rav's text readable, and let paper fitting reclaim the height for rows. Scope
these proportions to `.page`; weekly cards and posters retain their own header sizes.
The shared Rav block is 7pt bold with the same configured two-line wording, right-aligned
beside the centered shul name on charts, weekly pages and every poster design. It does not
scale with the schedule's body type. Framed posters put it above their decorative rule.
New-design Asara B'Teves half-sheets, including the morning and written-location variants,
use a smaller 5.5pt bold Rav block. Keep the same wording and right alignment; other
letterheads retain 7pt. Identify the occasion explicitly, since other fast-day handouts
share the Asara schedule body.
Community subtitles are always bold, 2.75pt above body size with an 8.5pt minimum;
framed posters use 16pt. Weekly and handout name/photo sizes are reduced by 10%,
other poster headers by 15%, independently of the existing chart proportions above.
Fit every half at paper size before screen scaling and use the existing SVG print
viewport for the whole portrait sheet so phone printing does not shrink it again.
Hide `.combined-chart-print-run` in app.css, which applies on screen. print.css is
linked with media=print and cannot hide the retained copy after returning. Keep
the cached copy for Android's native-preview reprints. Screen fitting must wait
until print media ends, including afterprint before that change; refit on return,
focus and visibility without deleting the printable copy or changing its contents.
The admin **View charts** browser uses the same `renderSheet` print controls as Saved
copies: layouts (including Four sections), shared letterhead, padding, spring headers,
Ink, Molad and format. Fit the entire matching season before hiding other parts with
`is-hidden-chart-part`, inert and aria-hidden, on screen and paper. Refit all parts
before each native print, then restore the selected part before making any SVG copy.
Only that part prints, with its own dates/year filename. Retain Previous/Today/Next
and swiping the chart. Store automatic-sheet print styles in the device's
`settings.adminChartPrintStyles`, without creating saved sheets, changing custom page
splits or replacing Saved copies' styles. Ink/Molad remain the existing shared admin
preferences. None of these choices changes the public chart or its print picker.
`tests/admin-chart-print.cjs` checks all controls, navigation/reload, original values,
native PDFs, printer margins and independent saved/public preferences.
The congregation's Print
button first opens a native dialog with only a Two pages / One page toggle and a
live preview built from the selected pair's original announced cells. Each physical
page has one header and one footer: One page always consolidates them, while Two
pages retains each chart's own. Do not show a public header/footer option; admin
Saved copies retains its independent choice. Keep preview controls/actions reachable
on phones and dispose its fitting listeners before native print or dismissal.
Only its final Print button applies the choice and opens native print. Cancel, Escape
and backdrop dismissal keep the chart unchanged. Remember the accepted choice in
`zmanim-public-chart-print`, independently of admin settings and old combined choices.
Use the same stacking, room keys, paper fitting and SVG print viewport as Saved copies.
Keep compact Molad, current-week decoration and printing the previous released pair
working in both layouts. Print only the selected pair, with its own date/year filename.
Fit congregation charts and the chooser preview against all matching season parts,
using the Saved copies paper fitter, before showing only the selected pair. Fitting
each pair alone enlarged its text (9.7pt versus admin's 8.6pt in winter 5787) and
crowded the rows. Keep the off-screen measuring job inert, inaccessible and outside
every printable `.pages` container; remove it and its listeners on redraw/close.
Always preserve the congregation's announced values and independent compact Molad.
The congregation prepares both print layouts after its chart paints and fonts settle,
using idle time. Keep a bounded in-memory cache of fitted whole-season originals,
keyed by source sheets, layout, compact Molad choice and available font faces. Reuse
copies for the page and chooser, so toggling, resizing and reopening do not rebuild
or measure the season again. Font changes invalidate the cache; a transient loading
event with no newly available face does not. Prepared originals
stay detached, with temporary measuring jobs removed immediately; native printing
must still contain only the selected pair. Cancel warm-up work and release the cache
and font listeners when leaving the chart view. Preserve Cancel, date/year filenames,
the printable-copy lifecycle and the minimum side margins.
Admin Saved copies also offers **Four sections** when a matching pair has an eligible
part. This is one landscape Letter sheet with the original Shabbos table above regular
Shacharis, Rosh Chodesh/fast-day Shacharis, Mincha and Maariv. The special morning
heading and every one of its times are regular weight (400), at 94% of body size. Keep the congregation's
view and its existing print choices unchanged until the owner approves a public change.
Only collapse a part whose rendered weekday Mincha and Maariv cells all match, whose
dates match the Shabbos rows, and whose morning panel has one regular and one special
schedule. Changing times, extra sunrise-dependent morning blocks, Chanukah or unmatched
dates retain their original separate pages in the same print job. Never hide an exception.
Store `style.chartPrintLayout: 'four-sections'` on both saved companions, with independent
`fourSectionPaddingX/Y` (0.35in / 0.25in defaults), retaining the quarter-inch side minimum.
Do not copy these choices into new-chart defaults. Preserve source cells, explanations,
underlines, stars, Molad and saved notes. The native SVG print run must include every
fallback page along with the condensed parts. `tests/four-section-chart.cjs` checks
current/future parts, mixed jobs, ordinary-weight special mornings, saved state, exact
PDF clocks, actual printer margins and the unchanged public view.
The congregation's `/chart/` enables `highlightCurrentWeek` on the chart browser.
Show a gold This week badge, light row bands and a pointer in each page's right
margin. Draw them outside `.pages`, as a screen-only sibling, without modifying
the printable tables or their cells. Draw each band continuously behind the standing
Shacharis box, masking only the box's actual rectangle so there are no inner gold
end borders and the band continues across the space above/below the inset box.
Leave the standing Weekday Shacharis panel
unshaded. Follow the shul's clock, Website preview and the existing end-of-week
rule from the last printed Shabbos minyan. If the week has no row in the displayed
chart, omit the indicator rather than marking a later week. Resize/font changes
must keep pointers centered; navigation must dispose timers and observers.
Admin/saved charts do not enable it. `tests/chart-current-week.cjs` measures phone
and desktop alignment, holiday gaps, previews, automatic rollover and identical
native print/PDF pixels with the screen decoration present and removed.
Chart location underlines use a text-relative 0.1em offset so they stay close to the
digits when a crowded chart shrinks. Keep each location underline continuous.

When fitting chart height, ignore DOMRect differences smaller than 1/256 CSS pixel.
Fractional screen placement can
report an exact 816px page as 816.00024px; a strict comparison repeatedly shrinks
every page to the 10% floor and falsely warns of zero pixels of overflow. Always
start each fit from the saved font size, keep detecting genuine content overflow,
and leave saved styles untouched. `tests/saved-chart-fit.cjs` reproduces fractional
placement in the restored controls on mobile/desktop and verifies full-size fonts,
recovery, saved data and native six-page landscape Letter PDFs.

The standard chart palette uses neutral gray (`#cecece`) with neutral borders and
shadows, plus black print text on white paper. Upgrade the old blue-gray default in
saved charts and published settings. Black and white mode sets gray colour values
directly, preserving PDF text; CSS grayscale filters rasterize the tables and text.
`tests/chart-print-colors.cjs` checks actual PDF colours and selectable text in both
ink modes, including saved defaults and a custom colour.

CMYK controls belong only in Seats. Public charts, weekly pages, the luach, special
schedules and other admin tools keep ordinary browser printing without a CMYK
button, converter import or converter stylesheet. Browser Print / Save as PDF
cannot guarantee CMYK output. In Seats, **Print options > Convert saved PDF**
converts an already saved PDF locally using pinned, lazily loaded PDF.js under
`vendor/pdfjs-6.5.438/`. `cmyk-document.js` writes Flate-compressed DeviceCMYK images
at 1200 dpi using the shared `js/print-quality.js` policy. Both PDF exporters draw
bounded 4096 by 1024 pixel tiles instead of allocating a page-sized bitmap or
silently reducing resolution on large paper. Compression is lossless. The generic
converter preserves physical page sizes and rotation. Neutral pixels use K
only. This explicit copy flattens text; native printing must retain selectable text.
For this saved-file converter, do not label native printing as CMYK, claim PDF/X
compliance, or imply a specific ICC profile. No printer profile was supplied.
Seats also has a direct, profiled SVG export described in its section below. The file picker never uploads its input.
Keep conversion separate from HTML rendering: the old html2canvas/jsPDF exporter
remains disabled. The USB copy keeps native printing without this hosted-only tool.
Default modern building photos use the existing 1400px source rather than its
240px thumbnail. Preserve custom images and the original workbook artwork.
`node --test tests/cmyk-document.mjs` checks ink separations; `node tests/cmyk-pdf.cjs`
checks the absence of CMYK outside Seats, conversion of saved chart/Netz/Seats
PDFs from the seating tool, rotated mixed paper, mobile geometry,
invalid/encrypted files, cancellation, download, colour spaces and page appearance.

The Chanukah morning block uses a light neutral 4% gray (`#f5f5f5`). Draw it as
decorative SVG artwork behind selectable text as well as a CSS background, so browsers
can retain it when background graphics are disabled. Add the artwork after building the
schedule grid; it must not change time parsing, explanations or chart geometry.
Center the standing weekday Shacharis information and the Chanukah addition together
as one block in the white panel, with the usual small gap between their schedules.
`tests/chart-print-colors.cjs` checks its pixels with background printing disabled and
economy colour adjustment on desktop and phone PDFs. Printer toner-saving controls can
still change how light shading appears on paper.

From Vayigash 5787 onward, Shabbos has another downstairs Mincha during standard
time, recurring each winter from Vayigash until daylight saving begins. Use exact
Shabbos sunset minus 60 minutes, rounded UP to the next whole minute, matching
the existing 45-minute and 30-minute Minchas. Underline it for downstairs and
retain all existing Minchas, room marks and the special drasha afternoons.
The shared `shabbosMinchaParts` rule feeds the seasonal charts, weekly schedules,
Next minyan and public schedule API. Keep earlier years and pre-Vayigash weeks
unchanged. This extra minyan is temporary until the owner asks to remove it.

From Chanukah 5787 onward, Fridays and Sundays have an extra downstairs Mincha.
Start at 12:15 or that day's exact Mincha Gedola Lechumra rounded UP to five minutes,
whichever is later. Preserve seconds until the upward rounding. Friday includes
the afternoon before the first candle when 25 Kislev falls on Shabbos. The following
12:30 downstairs minyan moves later in five-minute steps to leave at least fifteen
minutes after the new minyan. For 5787, both Fridays and the Sunday use 12:20 and
12:35. Future years calculate from their actual dates; do not hard-code those times.
Keep pre-5787 schedules intact. Other weekdays and ordinary Fridays stay unchanged.
Use `js/chanukah-mincha.js` and the shared Sunday pair for the poster, seasonal charts,
daily schedule, next minyan, API, weekly agenda and schedule messages. Both times
carry the downstairs underline. On the weekday chart keep the Sunday pair in one
compact **חנוכה יום א׳** tag beside 1:00, above the remaining regular times.
Full-page posters label the Sunday-only pair; compact handouts include it in Sunday's
complete menu. If separate Fridays or Sundays require different menus, retain their
date/parsha labels and calculation traces. Tests cover 51 Hebrew years, archived
schedules, exact limits, rooms, Sunday/Friday scope and the fifteen-minute gap.

Admin Chanukah posters use a 5.5in by 8.5in handout on landscape Letter paper only
under **New design**. **Old design** keeps the original full-page
portrait poster, including its original headings, spacing and location notes; they
never show or apply the Copies per page switch, even when two copies was remembered.
Keep the original full-page type sizes. Tighten section gaps only when the extra
Sunday line needs room to keep the location notes within the print margins.
The original poster's last schedule block has no trailing margin; the legend provides
the gap so its location notes stay clear of the frame even with six sunrise references.
The contextual **Add on the other half** action selects another handout, including
a second copy of the same page, for a manual cut. The default is one;
both choices keep the same design and physical size.
The half-page letterhead uses a 2.43in wordmark, with balanced 1.1in corner
columns for the photo and rabbi's line. Let the wordmark shrink within its column
when a wider print margin reduces the space, keeping all three parts clear.
Reserve the logo's aspect ratio before loading so the fit includes its full height.
The Shacharis day-group labels are bold. Keep Shacharis together,
including all sunrise day labels in a compact strip with clear gaps between each
day/time pair, followed by one Mincha section and Maariv. In New design, every
Mincha day group has its complete menu under the single **מנחה** heading, including
Sunday's extra time and Erev Shabbos. Order groups by their earliest actual date.
Use weekday labels and Erev Shabbos parsha labels; when two Sundays or Fridays have
different menus, keep separate rows with their own parsha names. The original
full-page poster retains its separate **מנחה ערב שבת** heading. The printed Erev Shabbos list ends at
3:00: omit the trailing candle-lighting reference from the shared poster menu, without
adding a separate candle-lighting section. Retain the earlier Mincha times and location
notes. Fit the type
at full size and refit when fonts arrive; a phone's preview zoom must not reach paper.
If a large margin leaves too little room at the minimum type size, tighten the
compact Chanukah row padding, then extra line and section gaps, enough to keep all
menus and the footer within the margin. Retain at least 9.5pt times, including years
with two distinct Sunday menus at the largest margin. Outer row padding may reach
0.01in and extra section gaps 0.04in only when needed to fit those dense pages with the fixed 18pt headings;
retain the time lines' leading and verify clearance above the footer rule.
Mixed whole-year runs keep portrait Letter paper and rotate the half-size handouts
onto the top half, or both halves, of their own page. Public Special Schedules keep their full-page layout.
`tests/contextual-special-printing.cjs` checks native half-page and mixed-job
pagination, both designs, additions, remembered choices, margin extremes and content
retention at phone and desktop widths.

The after-Sukkos extra 9:00 Maariv is kept through Thursday, October 8, 2026 in Lakewood
and omitted from Friday onward, including future years previewed before that date.
`buildSukkosAfter` applies the cutoff to the shared list read by posters and weekday
charts. The after-Yom-Kippur and Chol Hamoed lists keep their own 9:00 minyanim.

Asara B'Teves has its own Special Schedule, built from the seasonal chart's fast-day
Shacharis list. Add `סליחות קודם שחרית` at 6:40 only when sunrise is later than 7:05.
Center that note directly beneath 6:40 in a column wide enough for its wording,
with extra space before 7:00. Keep the original words and clock sizes in public
and admin layouts and on paper, so it clearly applies only to the first minyan.
The shared minyan collector must preserve each timeNote on both computed and listed
times. The weekly phone page shows it directly beneath its own clock, as escaped
right-to-left text, and includes it in the room button's accessible label. Keep notes
in schedule-group comparisons, so dated exceptions cannot disappear into ordinary
days. Do not attach this note to later minyanim or dates whose sunrise rule omits it.
From Asara B'Teves 5787 onward, weekday Mincha begins at 1:00 downstairs, replacing
the former 12:45. Preserve pre-5787 schedules and the shared summer fast's existing
opening rules. The remaining list is 1:15 Ezras Nashim, 1:35 downstairs, 1:50 main,
3:30 downstairs, and a final main minyan at least 40 minutes before true sunset,
rounded down to the earlier five-minute mark. Maariv is 35 minutes after sunset in
the main Bais Medrash and 50 minutes after downstairs. From 5787 onward, weekday
Asara's 10:30 Maariv is downstairs: underline it on public/admin posters, use the
downstairs room in weekly/next-minyan data and 10:30d in copied fast-day text.
Earlier Asara years and Shiva Asar B'Tammuz retain 10:30 in the main Bais Medrash.
The shared fast-day builder defaults lateMaarivDownstairs to false so this Asara
exception cannot change other fasts. See docs/proposals/asara-1030-downstairs.md.
Round the displayed Asara sunset up to the later whole minute on weekdays and Friday.
On weekday Asara posters, put sunset directly below the Maariv heading and above
its minyan times, in the public handout and the admin's original, compact and detailed
print versions. Keep the Friday candle-lighting/sunset block below Mincha.
Set the Asara sunset time and label in regular weight in every poster design,
including Friday. The minyan times retain their bold weight.
For weekday Maariv, add 35 or 50 minutes to true sunset first, then round up, so the
full interval has elapsed. Keep before-sunset Mincha and candle lighting on their
earlier rules; do not calculate those deadlines from the rounded sunset display.
On Friday, use the current regular early-Friday Mincha list and a final main Mincha
25 minutes before true sunset with seconds dropped. This exception also appears on
the seasonal Friday chart and Erev Shabbos message. The Friday poster has candle
lighting and sunset, without a weekday Maariv block; the weekly page and next-minyan
engine retain the chart's regular Friday-night Maariv. The same builder feeds the
posters, public Special Schedules, weekly agenda, schedule API and fast-day message.
Its admin **New design** uses the same 5.5in by 8.5in half-page handout as Chanukah.
Add another schedule, or the same one, through Add on the other half. Keep the
Selichos note beside 6:40 and every time and location mark. **Old design** and public
Special Schedules retain the original full-page poster. Mixed jobs rotate complete
half-page pairs together onto their own portrait sheet.
The Asara half-page body keeps the tefillah blocks together as a centered group,
with modest fixed gaps instead of distributing three blocks across the page.
Retain comfortable leading within each list. Keep weekday sunset beside Maariv,
and Friday candle lighting and sunset together below Mincha. Leave a clear gap
above the location notes, and fit the schedule at the actual printed size.
Do not draw divider lines between compact time rows within a half-page Asara tefillah.
Asara's three top schedule choices include the regular compact full schedule and
**Shacharis locations + Mincha/Maariv**, as well as morning only. The detailed option
uses the morning handout's seven time/room rows and conditional Selichos note, followed
by the original compact Mincha, sunset and Maariv. Friday retains its own Mincha,
candle lighting and sunset and does not gain a weekday Maariv section. Use subtle row
rules only in this detailed morning section. Preserve every later location mark and
limit the footer's star key to marks actually used by Mincha/Maariv. Center the full
title, weekday/parsha and tefillah group between the fixed letterhead and 6.5pt regular footer.
At wide margins, reduce afternoon row padding if the minimum type size still needs
room, then detailed morning outer padding and extra section gaps only when needed. Keep the inner room/time
spacing and font sizes. Verify the full permitted 0.75in margin, not only 0.5in.
`tests/contextual-special-printing.cjs` checks the variants, original times/marks,
Friday rules, native Letter pages, widest margin, saved styles, pairing and swaps.
`tests/asara-bteves.mjs` checks reference years, sunrise and rounding boundaries,
51 calendar years, rooms and shared schedule output.

Shiva Asar B'Tammuz now has a full Special Schedule under `שבעה עשר בתמוז`.
`posters/shiva-asar-tammuz.js` uses the same `buildFastDayPoster` as Asara B'Teves,
evaluated on 17 Tammuz, or Sunday 18 Tammuz when the 17th is Shabbos. Keep the
standing special Shacharis list and conditional Selichos note. Final Mincha is
true sunset minus 40 minutes rounded down to five; displayed sunset rounds up
to a minute; Maariv is true sunset plus 35/50 minutes rounded up, then 10:30.
The shared early Mincha list respects that day's Mincha Gedola Lechumra: omit
12:45 when too early, use 1:15/1:20 only when eligible, advance the early
downstairs 1:35 to the later five-minute time when needed, and retain eligible
1:50 main and 3:30 downstairs. Never transplant winter times before summer
Mincha Gedola. Both print designs, public schedules, messages, weekly agenda,
upcoming minyanim and schedule API read this builder. New design uses the
existing half-page fast-day layout and pairing; Old design uses the framed full
page. `tests/shiva-asar-tammuz.mjs` checks 51 years, postponement, offsets and
shared outputs; `tests/shiva-asar-tammuz-print.cjs` checks native Letter PDFs,
both designs, margin extremes, pairs and actual message/public schedule output.

Separate admin Shacharis-only handouts are available for Asara B'Teves and both BHB
rounds, titled `בה"ב אחר סוכות` and `בה"ב אחר פסח`, followed by the Hebrew year.
Place the BHB title and Hebrew year directly above its actual weekdays and upcoming
Shabbos parsha, together in the centered schedule block above שחרית. Keep the
letterhead's rule at the top rather than a rule between those two heading lines.
All similar half-page schedules use this title placement and fixed 18pt size for
both the title and tefillah section headings, including Chanukah, Rosh Chodesh, fast days
and after Yom Kippur. Selichos also groups its title with the schedule, retaining
the smaller day/date headings. Keep each occasion's existing day labels and times.
Chanukah retains its day groups within each section. Combine
days belonging to the same upcoming Shabbos with a ו, and join all groups into one
centered header with a middle dot and ו between parsha groups, for example
`יום ב' וה' לך לך · ויום ב' וירא`, reading chronologically
from right to left. Keep all three BHB days together, rather than spreading the two
parsha groups across columns. Longer headers may wrap naturally within the full
width of the handout at wide print margins. Do not print a calendar
date or month underneath. The same grouped weekday/parsha header is used by Rosh
Chodesh and Asara morning handouts and both complete Asara half-page layouts.
Print only `שחרית` in their section bar, without a month name. These always use the compact 5.5in by 8.5in design on landscape
Letter paper, sharing the complete schedules' letterhead, ruled title and section bar,
with the remembered one-or-two Copies per page switch. Spell out each
room beside its time instead of printing location marks or a location key. Include the
shul name and address from `settings.footerAddress` under a bottom rule on every
morning handout, including Rosh Chodesh. Put the name above the street address;
this footer contains the address, without the compact rounding reminder.
Anchor it at the bottom inside each copy's print margin;
do not add location keys when the rooms are already written beside the times. Read the
times from the seasonal special Shacharis list. Both Asara and BHB add `סליחות קודם שחרית`
beside the written location in the 6:40 row when exact sunrise is later than 7:05,
without rounding sunrise first. Keep the short note on the same baseline as the room,
in smaller type, separated from the location by a middle dot. Longer notes identifying particular BHB dates wrap within that
location group, clear of the time at the left.
Keep every half-page list with written locations in a centered 3.5in-wide block,
limited to the available width at larger margins. Align all times along the left
and locations along the right, with tabular numerals. Retain the current text size,
row spacing, full-width section bands and fixed footer. Apply this to BHB, Rosh
Chodesh and fast-day morning handouts and the morning portion of the detailed
fast-day layout, matching the approved closer-column mockup.
Check each of BHB's three dates separately. If all three qualify, print only
`סליחות קודם שחרית`. If only some qualify, add their weekdays and upcoming Shabbos
parsha in parentheses, grouping days in the same week, for example
`סליחות קודם שחרית (יום ב׳ וה׳ לך לך)`. If none qualify, omit the note.
Use Hebrew parsha names in either admin language.
BHB dates come from the same `hasBehab` rule as the charts. All morning
rows have a plain background, without alternating location shading. The Yom Tov
picker orders all groups by the first date they cover, including BHB and undrawn
occasions, and older saved BHB month labels map to their renamed choices. These supplementary handouts are
selected separately and do not duplicate the complete schedules in public or
whole-year print runs. `tests/shacharis-handouts.mjs` checks 51 years of calendar and
room data; `tests/shacharis-handouts-print.cjs` checks actual half-page PDFs, Hebrew
coordinates, content, copies, margins, saved choices, and original schedule retention.

Rosh Chodesh morning handouts use that same design under the `ראש חודש` occasion,
with a Month picker in calendar order. Print the month and Hebrew year in the title,
and label the applicable weekdays. Use `nextRoshChodesh` for one- and two-day dates,
including both leap-year Adars. These handouts cover Sunday through Friday only;
skip a month when Rosh Chodesh falls entirely on Shabbos. Keep the weekday portion
of a two-day Rosh Chodesh that also includes Shabbos. Omit Tishrei, which has its Rosh Hashana poster.
Read posted Rosh Chodesh times from `roshChodeshSchedule` in `posters/rosh-chodesh-schedule.js`.
The first two minyanim use the later of their standing times (6:40 and 7:00) and
the latest weekday sunrise minus 25 minutes, rounded upward to a whole minute.
Use the workbook's `sunriseElev` with the configured location and elevation settings.
For two-day occasions, ignore any Shabbos date when finding the latest sunrise.
For Chanukah, when all weekday candidates are pushed later by netz, both ordinary
and Rosh Chodesh first-minyan rows use one average of all those days' unrounded
candidates, rounded down to a whole minute. This is the user's requested
Chanukah exception to the first Rosh Chodesh minyan's latest-day floor. Keep
the second Rosh Chodesh minyan's limit and all later times/room marks. Otherwise
Teves retains its latest-weekday first-minyan floor. The shared posted provider
quotes the complete Chanukah row, including on partial weeks and split charts.
For Rosh Chodesh during Chanukah 5787 only (December 10 and 11, 2026), the user
confirmed that the first minyan was already printed as **6:43**, so retain that fixed
announced time instead of the calculated 6:44 in every view and explanation. Keep
ordinary Chanukah at 6:50, the second and later minyanim, the underlying sunrise
calculation, later occasions and other years unchanged. Scope this exception to the
event dates, so archived sheets agree with the paper and future Chanukah stays calculated.
`tests/chanukah-shared-average.mjs` covers 51 years, daily views and the screenshot
year 5788, where both first rows print 6:53. The base calculation stays separate
in `special-shacharis.js` so building the posted Chanukah rows cannot recurse.
Seasonal chart panels, weekly cards/One sheet, messages and upcoming minyanim
share these times. Group equal seasonal panel schedules. When all Rosh Chodesh
occasions on a chart page share one schedule, label it `ראש חודש`, even for a
single month. Include the Chanukah Rosh Chodesh when comparing schedules. Show
month names only when distinct Rosh Chodesh schedules need to be distinguished;
name every month covered by each block, including months with matching times.
Separate every occasion in a combined heading with a middle dot, including
BHB, Taanis and Rosh Chodesh, rather than joining BHB and Taanis with a vav.
When BHB or Taanis is present and a Rosh Chodesh block matches the complete standing
schedule, including room marks, print that schedule once under a shared heading,
for example `בה"ב · ראש חודש` or `תענ"צ · ראש חודש` for matching multiple months.
Retain separate blocks whenever their printed times or rooms differ.
Upcoming Rosh Chodesh minyanim read traced morning values directly: the first
two can share a start in different rooms, and must not roll the second into PM.
`tests/shacharis-handouts.mjs` checks all weekday occasions across 51 years;
`tests/rosh-chodesh-netz-floor.mjs` checks rounding boundaries and shared views. Do not carry
Asara's Selichos note into these charts. Preserve the selected month in the address
and saved bar, falling back to an available month when the year changes. These are
supplementary handouts and do not join full-year or public Special Schedule runs.

The admin's **Explain times** switch stays available on every tab. Shared chart, week and
poster renderers register their own time traces through `ui/time-explanations.js`; the
congregation's page never installs that registry and emits no inspector markup. Clicks
use measured text ranges to select one time inside a cell, without wrapping or changing
chart text. All seasonal and weekday chart cells are read-only, including admin print
layouts and saved copies. Tapping a chart cell must not open the keyboard. Print controls
remain available, and the `readOnly` renderer option still selects the congregation's
announced times rather than controlling editing. Explain mode adds temporary focus and
click targets and restores their original attributes when turned off. Saved manual overrides
and rules replace the corresponding traces with explicitly
entered times, so a changed value cannot claim its old solar formula. The modal closes
before printing. `tests/time-explanations.cjs` checks actual clicks and chart geometry.
Rounding steps show the rule, the actual earlier or later movement, and the values before
and after rounding. Traces also record nearest-minute display rounding separately from
the arithmetic, while times printed with seconds retain that precision.
The separate Calculation guide was removed. Old `#calc` bookmarks open Seasonal charts;
calculation details come from clicking a time with Explain times enabled.

Special schedules keeps Year, Occasion and Design first. The occasion dropdown has
Yom Tov and Other schedules sections, each chronological. Current includes active
and upcoming morning handouts and selects the actual Rosh Chodesh month. Asara's
three options share its occasion; public builders keep their existing group names.
Check zmanim and Explain times stay beside the preview, backed by shared controllers.
Other admin screens retain their sidebar switches. Clear special-screen and
half-Letter classes when leaving the screen. Controls and existing custom editors
stay off paper. Pages are added beside their preview instead of on separate setup
screens; physical sheets are calculated from the selected designs and placements.

Half-page schedules center their title, dates and schedule together between the letterhead rule and
the footer rule. Keep the header and footer fixed and retain the existing row spacing.
Compact special-schedule printing now defaults to 0.15in margins on all four sides,
including top and bottom. Adopt this default once for older remembered print setups
through `zmanim-poster-bar-v1.marginDefault`, retaining the rest of each saved job.
Later custom margin selections still persist, and Original restores 0.15in.
Rosh Chodesh and fast-day morning handouts use BHB's grouped Hebrew weekday and
upcoming Shabbos parsha before the Shacharis section, without a date/month subline.
Center one week's label and give separate weeks equal-width columns. For example,
two Rosh Chodesh days in the same week appear as `יום א' ב' נח`.
Remove the duplicate weekday label below the Rosh Chodesh section heading. Keep
skipping the Shabbos portion of Rosh Chodesh as before.
Declare standard `justify-content: center` before `safe center` so browsers that do
not support overflow-safe alignment still center the morning handouts on screen.
The shared renderer must use the same centering for individual, duplicate, paired and
mixed print sets. Fuller handouts fit within the available space through the existing
type-size fitter rather than stretching their rows.
Choose the other half or a new sheet through the contextual add picker. Retain swaps,
page ordering, removal and separation. Asara location styles travel with their
selection as the stable `asaralocations` key in printPages. Old leftShacharis /
rightShacharis preferences migrate without losing their layout. Bulk half-page
additions fill existing empty halves, then append remaining schedules chronologically.
All-half jobs use landscape Letter; mixed jobs turn the full pair canvas together
on portrait Letter. Render actual halves at 5.5 by 8.5 inches throughout.

Half-page footers use fixed 6.5pt regular-weight text, including the shul name and
address on morning handouts. Combined special schedules and paired full-page posters
use fixed 7.5pt regular-weight footers, independent of the fitted schedule font size.
Chanukah's location note uses the same "All underlined מנינים will be בבית מדרש למטה"
wording as the other special schedules. The weekly One sheet retains its own footer style.
Bulk addition offers all half-page schedules or all available pages. Skip missing
entries when building a bulk job. Explicit unavailable selections in existing jobs
warn and disable Print until resolved. Comparison contexts include all dates on each
physical sheet. Clear is-half-paired-print when leaving Special schedules.
`tests/contextual-special-printing.cjs` verifies actual PDF page counts, slot geometry,
fixed footer type, all available schedules, remembered selections and mobile widths.

Admin also has a remembered **Show zmanim** switch for comparing every seasonal page,
saved print layout, weekly schedule and special poster with the actual day's zmanim.
Shared renderers register their own covered dates only after the admin installs
`ui/zmanim-references.js`; public renderers emit no comparison metadata or controls.
The screen-only panel sits immediately before the charts, outside all scaled or
printed pages, and stays visible while scrolling on desktop. It selects the schedule,
date and Shacharis/Mincha/Maariv group, with additional references under More zmanim.
BHB exposes only its three mornings. Weekday chart rows include Sunday through Friday;
Shabbos pages also include the weekdays which determine early Mincha. Clicking a chart
cell chooses its tefillah and the correct Friday, Shabbos or weekday-row date.
Read raw times from the same named solar functions and settings as the schedules,
including the chart's actual MGA Plag reckonings, and show seconds before minute
rounding. Distinguish the always-elevated sunrise/sunset where they differ from the
zmanim elevation setting. The weekly Mincha Gedola limit uses the chart's shared rule
and explicitly retains its upward whole-minute rounding. This is a comparison tool, never
a change to a schedule or to how any zman is rounded. `tests/zmanim-references.mjs`
checks dates, reckonings and rounding boundaries; `tests/zmanim-references.cjs` checks
all chart families, cell/date navigation, mobile widths, saved choices and unchanged
actual PDF text, sizes and rows with the option on or off.

Admin print layouts have a **Spring clock change** switch on winter charts (also when
opening their Weekday companion). **Separate headers** gives weeks before spring DST
their own winter columns and puts the summer header below them on the same page. The
choice lives in the winter sheet's `style.splitSpringDst` and is remembered in
`settings.sheetStyle` for new print layouts. The default is one header. Only the admin's
`renderSheet` passes it into `buildSheetPages`; congregation charts keep their layout.
Both tables share one measured row height, including both headers, and the existing
shrink-to-fit loop makes room for the extra header. Keep the summer cell keys and rules
on a mixed page, including `L` for the winter section's Erev Shabbos menu, so changing
the header layout cannot move or lose a saved override. Browser coverage is in
`tests/dst-print-layout.cjs`.
In the saved chart's print controls, show **Molad format** only while Molad is on.
Keep the selected format when switching Molad off and on. Put explanatory copy,
the format example and the shrink-to-fit notice inside the initially closed
**Explain settings** disclosure. Show the example only with Molad on. Preserve the
disclosure's open state, control focus and scroll position during settings redraws.
Actual print-overflow errors stay visible outside the disclosure.
Measure and shrink the full-size pages before applying Fit to screen. Measuring a
phone's zoomed preview hid the overflow and put page 5's address on page 6. Browser
coverage must start on a phone viewport and check footer placement in the actual PDF.
All charts in a print job share the same top and bottom edges for double-sided printing.
Saved-copy padding controls apply the changed margin to both the Shabbos chart and
its Weekday companion, including older pairs found by season/year. Updating only
one chart lets the companion's old padding hold the shared frame in place. Keep
all other saved styles, times, overrides and page splits intact; opening a copy
alone does not change its saved margins. Original resets the chosen margin on both
charts and stays available if either chart differs from the original value.
Each physical chart page explains the location stars it prints: `*בעזרת נשים` and
`**באולם השמחות`. Build this key from the rendered tables after joining DST sections,
including saved edits, rules and the weekday morning panel. Keep each star count with
its Hebrew label in a separate bidi isolate and reserve its space before fitting pages.
Omit unused locations, including the standard downstairs line on a page without an
underlined minyan time. Use the full sentence `All underlined מנינים will be בבית מדרש למטה`
and the needed star keys on one unwrapped line, separated by dots. Read the location
entries from right to left, with the full English sentence isolated in left-to-right
order and each Hebrew phrase isolated inside it. Keep each star beside its Hebrew room name and
verify actual text coordinates rather than the DOM text order. Rebuild standard
location keys from older custom footers per page and preserve unrelated notes.
The early Friday Mincha columns name their rooms in the headings: `מנחה / (בעזר"נ) /
פלג מ"א 72` and `מנחה / (למטה) / פלג מ"א`. The בעזר"נ chart times have no stars;
למטה retains its underline. Set the parenthesized room labels in chart headings to 70%
of the heading size, smaller than the Plag line. Center the three lines together using each
line's own font size, a 1.12 line height and a 0.1em gap so the printed lines stay easy
to read. Keep the room metadata used by posters, messages and the weekly reader, whose
compact schedules still use their own location marks.
`syncHeaderRowHeight` reserves the largest required header/footer regions across the job,
without changing saved styles. Collapsed table borders and the gap between DST sections
are included in row-height calculations. Measurement temporarily removes screen scaling
and the print height cap so genuine overflow stays visible to the fit loop. Refit when
fonts arrive and before printing. Browser coverage checks chart bounds, different saved
styles, and identical footer positions in the physical desktop and phone PDFs.
When a saved print job overflows at its chosen size, try flexible body rows with
0.03in vertical cell padding before shrinking text. Keep the same weeks and page breaks;
one tall holiday row can use more space than the others. Keep a parsha name centered
when its molad note fits below it; otherwise center the compact name/note group together.
Measure the morning panel across its actual tbody
instead of multiplying one row's height. Recheck the full chosen size on every fitting
pass, including before printing, and keep all saved styles untouched. Recover the last
percentage point between fitting steps when it fits. The approved 5787 winter two-page
layout prints at 85% rather than about 66%, on four landscape Letter sheets including
its weekday companion. Ordinary full-size charts retain their equal rows.
`tests/dense-chart-print.cjs` verifies crowded winter/summer charts, both molad formats,
split DST headers and an entire season on one page at phone and desktop widths, including
native PDF page counts, every printed time, panel bounds and aligned footers.
The public and admin seasonal chart browsers use the same `chartPaperFitter` as saved
charts before fitting the preview to the window, after fonts load, and before printing.
Screen scaling alone can hide a footer that spills over the next printed header.
`tests/chart-browser-fit.cjs` checks crowded and roomy winter/summer pairs at phone and
desktop widths, retaining every time and exactly two physical sheets with aligned footers.
The congregation's `/chart/` has a small Molad switch beside Print. Default off,
remember its choice only in that browser under `zmanim-public-chart-molad`, independently
of admin settings. On shows only compact Hebrew Molad notes under the appropriate
Shabbos Mevarchim parsha and includes them in the same chart's printout. Off omits them
from both. Apply the choice to newly released and previous charts; keep the switch off
paper, preserve focus/scroll on toggling and retain all times and printed page counts.
Only charts whose entire season is assigned to one page use one-line time menus,
tighter spacing and a separate Friday שקיעה column between מנחה מעריב and מעריב,
following the Friday reading order in both languages and DST sections. Measure every
column's longest content at the current fitted font size, then divide spare width
equally among automatic columns on both Shabbos and Weekday charts. Include explicit
header lines, parsha notes and the morning panel in those intrinsic measurements;
remove the ordinary parsha width floor and percentage-based morning panel inset only
for these full-season pages. Retain explicitly saved column widths. Keep their
saved styles and times intact, and fit both text width and paper height. Full-season
cell spacing must never consume its padding to fit: keep at least 0.04in
at each side, 0.02in above/below body content and 0.03in above/below headers, including
flexible fitting. Reserve the morning panel's actual inner padding when checking fit.
Unrecognized candle-lighting edits retain their complete content in the original cell. Multi-page
seasonal charts retain their existing layout. `tests/full-season-chart-print.cjs`
checks both languages, Molad formats, DST sections, saved edits, real page-count controls,
reopening, calculation/date controls, and native two-sheet Letter PDFs on phone/desktop.

- A page is letter landscape: 11in x 8.5in, which is 1056 x 816 px on screen at 100%.
  All pages must measure 816px high. If they don't, something overflowed.
- Printing must clear `main:not(.is-sheet-view)`'s 62rem screen width limit as well as
  `.pages`' screen scrolling overflow. The more specific screen selector otherwise wins
  over bare `main`, leaving a 992px scrollport that clips the rightmost 16px of the chart
  inside its margin. PDF text extraction still reports the clipped letters, so check
  clipping ancestors and actual raster output as well as selectable text coordinates.
  `tests/chart-print-width.cjs` covers the seasonal admin and public browser at phone and
  desktop widths, visible right-edge PDF pixels, original type size and printer margins.
- **Roomy charts use equal rows, including the header row.** The header may
  be taller than the body rows when its text needs it, but never shorter. This is
  `syncHeaderRowHeight` in `js/ui/sheet-view.js` and it took several attempts to get
  right. Sub-pixel spread (under 1px) is rounding and is fine.
- Print order interleaves the two charts: שבת, its Weekday chart, שבת, its Weekday chart.
  Both are in one `#pages` container in that order, which is also what makes side-by-side
  line up pair per row.
- `Fit to screen` and `Side by side` both use CSS `zoom`, not `transform: scale`, which
  only paints smaller and leaves the original footprint. `print.css` forces
  `zoom: 1 !important` on `.pages` so neither can ever reach paper.
- Fit to screen turns itself on automatically when a page does not fit the viewport,
  which in practice means phones.
- **The שחרית panel's schedule is set in columns, one grid per row of times**
  (`js/ui/shacharis-grid.js`). Asked for: centred lines are each their own width, so no two times
  stood under each other and the slashes wandered. A paired row is five columns, time, asterisk,
  slash, time, asterisk, with **zero column gaps and the asterisk columns always there whether or
  not there is an asterisk**, which is what stops 8:20* pushing its slash past the slash above it.
  A row is its own grid, not a row of one big grid: the everyday block is set 1.3x the ר"ח one, a
  shared column is one width for both, and the smaller digits then stand off their own asterisk
  inside a column the larger block sized. Measured in the row's own em nothing has to stretch.
  `--sh-t` is one time, **measured rather than guessed**: 1.833em of ink in the boards' serif at
  both sizes, the figures being tabular (`tabular-nums`, asked for by name so it holds in a font
  where they are not the default). The column after the slash is one asterisk wider than the one
  before it and every time is set to the right of its column, which is what gives the slash the
  same air on both sides: measured 11.6 against 11.7 px in the big block and 8.9 against 9.0 in
  the small one, with every asterisk flush against its own time. Each row is padded on the left by
  one asterisk column so the slash sits at the middle of the row's box, which is what puts the two
  blocks' slashes on the same line (0.5px apart, the rest being the glyph's own ink).
  **The gap in front of a slash is the asterisk column**, whether or not that row has an asterisk
  in it, because an asterisk that takes no room is an asterisk that moves the slash on the row
  below. So the width of the mark is the width of the gap, and **the mark is set at 0.78em of the
  times**, which is the only lever there is: at the times' own size the gap measured 12.3px and the
  shul said it was too much, and at 0.78em it is 10.6px with the asterisk still clear of the digits
  (1.2px) and of the slash (2.6px). A reference mark set a little small is what a footnote does
  anyway. Tighter than that means giving up the reserved column, and then a starred row pushes its
  slash out of line with the row above, which is the thing this was built to fix.
  **An asterisk column is as wide as the widest mark in that position and no wider**, asked per
  position: two asterisks are twice the ink of one (1.0em against 0.5em, measured), so a column cut
  for one left 7:35** hanging out of its row, and cutting every column for two would push the pair
  apart to pay for a mark that is on one line of the board. Each mark carries a lead-in in front of
  it and room behind it, since an asterisk against the 0 of 8:20, or with the slash hard against
  it, is what the shul saw and said so.
  **Each row holds whatever number of times it holds**, two, three or four, so writing the schedule
  three to a line in Settings is all it takes to have it printed that way. Rows with the same count
  line up with each other; a row with more is wider and centred, the way the shul's own mock-up of
  it is.
  **The board draws the separator the schedule uses.** The shul writes "7:00 / 7:20*" on one
  version and "7:00 7:20* 7:35" on another, and a slash this code put in would be a mark on the
  paper nobody typed. A row with no slashes is also narrower on purpose: the column after a slash
  is one asterisk wider than a time needs, to give the slash equal air, and with no slash there is
  nothing to centre. Measured on the shul's own no-slash layout, that mirror was 184px a row
  against the 156px there is room for inside the panel, and 146px once it came off, so it fits with
  the panel at the width it already has. A slash at the end of a piece counts as much as one
  between two times in it: "8:20* / " then a separate `<u>8:40</u>` is how the shipped schedule
  holds its third line, and asking only about the middle left that one row slashless.
  **It reads what is in Settings rather than being told it**, since that is hand-typed rich text
  whose separators have been commas, spaces and slashes over the years. Markup it does not know and
  it hands the block back untouched to print exactly as it did before: a wall chart is not the
  place to be clever with somebody's typing. A line that is not a row of times (the ר"ח ובה"ב
  heading, the lone 8:40 that ends the block) is centred under the rows, which is where the
  hand-made boards put it.

## Hebrew and bidirectional text

This is where the sneaky bugs live.

The homepage's approved curved name is assets/shul-name.svg, fixed vector outlines
of בית מדרש דליקוואוד קאמענס using the shipped Frank Ruhl Libre at weight 800.
Safari reversed Hebrew letters in the old SVG textPath. Keep the logo free of SVG
text, browser bidi layout and external fonts. Preserve its 600 by 65 aspect ratio,
navy color, original curved baseline and exact accessible Hebrew name in both the
initial HTML and hydrated homepage. scripts/make-home-name.py regenerates the
committed asset using fontTools[woff] and uharfbuzz; these are development tools,
not build or browser dependencies. Retain the font's existing OFL license. Verify
phone/desktop, first paint without fonts/JavaScript and Home return with
tests/home-name.cjs.

- Display Hebrew double quotes with the straight mark used in `ס"ז קר"ש`, including
  headings, notes and Hebrew years. `useStraightHebrewQuotes` changes text nodes before
  layout measurements, preserving attributes and calculation keys.
- `.cell` and `.shacharis-merged` set `direction: ltr` deliberately. Changing that
  scrambles the time strings.
- Wrap Hebrew inside an otherwise-LTR string in `<bdi>`, or you get output like
  "28 · 5787 · שבת חורף weeks".
- **Stored character order is not display order.** The Weekday footer cost four rounds
  over where two asterisks appear. The single `*` is the last character in the stored
  string but displays at the right-hand end of the line, next to בעזרת נשים. If a
  question is "where will this character appear", render it and measure the x positions
  of the substrings. Do not reason it out and do not trust how it looks in a chat message
  or a text box.
- Fonts are self-hosted in `assets/fonts/`, because Android has none of Times New Roman,
  David, or Frank Ruehl and falls back to a sans-serif for Hebrew. `HEBREW_STAND_IN` in
  `js/ui/sheet-view.js` maps each font choice to the shipped stand-in that looks closest:
  Frank Ruhl Libre covers Times New Roman, David Libre covers David. Arial and Segoe UI
  deliberately get no webfont, since every device already has a Hebrew sans.

## Data model

Everything lives in one localStorage key, `zmanim-app-state-v1`:
`{ settings, sheets, rules, seeded }`. There is no backend and there will not be one.
Export/Import in Settings moves it between devices.

- **Per-cell overrides** are historical saved values tied to one generated sheet.
  Saved sheets and imported backups retain them, but chart cells cannot create new ones.
- **Rules** apply at generation time to every future sheet. Conditions: `always`,
  `specialParsha`, `parsha`, `dateISO`, `hebrewDate` (`"5-9"`, month-day counting Nisan
  as 1, recurs yearly). Column keys are sheet-qualified: `kayitz:C`, `choref:B`.
- One rule is **seeded** (ט באב), guarded by a flag in `state.seeded` so deleting it stays
  deleted. There were three. שבת שובה and שבת הגדול each appended the bare word דרשה, and
  both afternoons are now computed by the chart instead (`DRASHA_NAMES` and
  `shabbosMinchaMenu` in `js/sheets/common.js`): the דרשה an hour before the מנחה that is 45
  minutes before שקיעה, its מנחה למטה half an hour before that, and no 5:30 / 6:00 / 6:30.
  `isRetiredDrashaRule` in **`js/rules.js`** takes the old rules back off a browser that holds
  one, matching on what a rule does rather than the id it was seeded with, since both were
  hand-made on some browsers before they were ever seeded, and on **what it writes rather than
  which week it writes it on**: a condition can name שבת הגדול in more ways than a list can hold.
  **There are two doors, and for months only one of them was watched.** `applySeeds` in
  `js/storage.js` cleans localStorage, which is the admin; the congregation's site reads none of
  it. It reads `data/published.json`, **which carries a copy of the rules**, so the retired ones
  went on firing on the public board long after the admin was right, and the shul saw the second
  wordless דרשה on שבת הגדול on the site while the admin printed it correctly. `loadPublished` in
  `js/publish.js` now runs the same retirement off the same definition, so a file published before
  it cannot put a rule back, and the rules were taken out of the published file itself so the
  board on the site was right without anybody having to republish. Anything a published file
  carries is a snapshot of the day it was written: when a rule or a default is retired, ask
  whether that file is still saying the old thing.
- When a shipped default's wording changes, add the old value to a `LEGACY_*` list in
  `js/settings.js` and carry it forward in `normalizeSettings`. That upgrades installs
  that never edited it, while leaving anything hand-typed alone. See
  `LEGACY_FOOTER_ADDRESS` and `LEGACY_ACCENT_COLORS`.
- **The Weekday chart's two שחרית schedules and its footer note are not settings.** They are
  `WEEKDAY_SHACHARIS`, `WEEKDAY_SHACHARIS_SPECIAL` and `WEEKDAY_FOOTER_NOTE` in
  `js/settings.js`, read straight from there by the chart, the week card, the One sheet, the
  יו"כ / סוכות / פסח posters, "what is on next" and every message that names a מנין. They were
  three fields in a **Weekday chart defaults** panel in Settings and the shul asked for that
  panel gone, so **do not put it back**: the note at the top of `js/ui/settings-view.js` says
  why. Those seven times are on the wall, on the phone and in the messages that go out, and
  each of those readers has to be saying the same thing, which a field one browser can type
  over is a way to break.
  The published file proved it. `data/published.json` carried its own copy of
  `weekdayShacharis`, so **the congregation's `/chart/` page was printing the old two to a line
  slash schedule while the admin printed the three to a line one**, and nobody would have seen
  it without opening both. Same lesson as the retired rules above, and the same fix: read from
  one place, and take the stale copy out of the published file. `RETIRED_SETTINGS` in
  `js/storage.js` drops the three keys (and the two always-blank מנחה / מעריב ones) as settings
  load, so nothing carries a copy forward in a backup either. The `LEGACY_WEEKDAY_*` lists,
  `splitCombinedShacharis` and the `special840Back` seed went with them: there is no longer a
  saved value to carry forward.

## Screen layout

- The homepage's desktop layout starts at the existing 760px breakpoint. Use the
  approved centered Hebrew name without a label above it, a 640px content column,
  and side-by-side Zmanim and Donate links. Keep the desktop next-minyan card compact
  and centered: 480px for one card, 560px when paired with candle lighting, with 6px
  vertical padding and tight gaps between text rows. Keep the current text sizes.
  The combined desktop Zmanim/Donate row matches the next-minyan card's outer edges,
  using 480px normally and 560px while the candle-lighting pair is present. Keep the
  two links side by side, with room for their complete titles and descriptions.
  The four main cards form a two-by-two grid: Zmanim and Donate above Shul Updates
  and Shiurim. Do not span or center Shul Updates on its own row. My tools stays
  full-width below the four cards. Phone cards remain stacked below 760px.
  All four cards use matching heading and description sizes. Do not shrink Shul
  Updates separately. Keep its unread badge clear of the full-size title.
  Show the small 54px by 35px header photo
  at the top left on desktop, and omit the large homepage picture. Keep the existing
  phone layout below 760px, including its small header photo, Hebrew name, minyan type
  and stacked links.
  Keep both single and paired minyan/candle-lighting cards working at the breakpoint.
  After changing the next-minyan layout, run `node tests/home-next-layout.cjs` against
  a fresh build. It uses the actual renderer and fitter with distinct name/room/clock
  combinations and candle-lighting pairings from the automatic seven-year schedule
  window, plus countdown wording and clock boundaries. It checks visible text bounds,
  overlaps, retained text, paired row alignment, navigation bounds and the divider
  at responsive widths.
  Longer descriptions may wrap and increase card height; do not clip them to 88px.
- The congregation chart page puts the newest chart on top. When the
  next part or season is released one week early, keep the previous Shabbos/weekday
  pair below it, with New chart and Previous chart screen headings. Remove the old pair
  only when its final week finishes at the existing Motzaei Shabbos rollover.
  `chartDisplayForNow` separates the current part from the early release selected
  by `spreadIndexForNow`. Keep the release rule and homepage announcement window.
  Each pair has its own Print control and separately scoped PDF export when enabled. Native printing defaults to the newest
  pair and prints only the pair whose Print button was selected. PDF uses that
  pair's own pages and date filename. Headings, dividers and current-week markers
  stay off paper. Never change the sheet renderers or time calculations for this.
  Fit and observe both pairs independently; dispose listeners/timers on redraw
  and navigation. The current-week refresh also notices release/retirement, while
  ordinary weekly marker updates retain the existing chart DOM. Secret browsing
  and Today remain available, with the overlap restored on Today. Admin embeds
  retain their existing single-pair view unless they opt into `showUpcoming`.
- New-chart pop-ups use the approved navy-and-gold design: gold calendar badge,
  Winter Zmanim or Summer Zmanim label from the announced chart, cream serif
  "New chart is up" heading and a gold View Chart button on a cream footer.
  Retain the native dialog, close button, Escape/backdrop dismissal, existing
  announcement window and per-browser/per-part seen marker. Date previews do
  not mark announcements seen. Keep notices off paper and the chart link working.
- Donations start with all six campaign names and all payment choices collapsed.
  Use “Choose a campaign” in the existing subtitle line below Donate so the prompt
  does not add another row or extra scrolling.
  Opening a campaign closes the others. The first five offer Card · ACH and DAF.
  Neileich also offers Zelle. Chasunah Fund is sixth and offers Card, DAF and Zelle.
  Its own payment page is https://secure.cardknox.com/lakewoodcommonsweddingfund.
  Keep `cardOnly` set unless that form also offers a bank payment option.
  Its Zelle address is `lcsimchas@gmail.com`. Leave out More details until a description is provided.
  The first five have a small More details disclosure. Its plain text starts
  hidden and resets to collapsed when closing, reopening or switching campaigns. Only
  an explicit More details click reveals it. It shows the approved payment-page purposes: Bais Medrash has Aliyos,
  Hall, Ner tamid, Membership and Other; Ravs Fund has Tzorchei Yom Tov, Ravs Fund,
  Kimcha Dpischa, Matanos Le’evyonim and Other; Eiruv / Building Fund has Eiruv and
  Building Fund. Neileich says “Community programs for our youth”, linking those words
  to https://www.neileich.org/ in a new tab. Keren Zichron Zechariah
  says “Learning programs for our youth”. Do not add permanent campaign subtitles,
  repeated neighborhood wording, extra explanatory prose or purpose chips. Opening
  details loads no merchant page, keeps the clicked control in place and preserves
  entered payment fields. Keep native disclosure keyboard access and a 44px touch target.
  Give the expanded campaign heading and its payment choices one
  continuous light background with a 3px gold line along the left of the active group.
  Use an overlay for that line so grouping adds no height or changes to content width.
  Payment methods are visibly separate rounded white buttons with an outline and subtle
  shadow. The selected method is navy with white text and icons. Retain the 44px touch
  height and compact row so making the controls clearer adds no page height.
  Campaigns visibly unfold their payment choices in 200ms. Honor reduced motion and
  finish that opening effect before closing, switching campaigns, selecting a method
  or navigating away. Leave no fixed height or overflow clipping when it finishes.
  Selecting a method reveals its information below the choices;
  do not load merchant frames before that selection. Keep entered forms when switching
  methods, and load only one campaign's merchant form at a time.
  Campaign clicks reveal choices in place without scrolling. Only a payment-method
  selection scrolls that campaign to 8px below the fixed public header in 360ms. Honor reduced
  motion, stop on manual scrolling or navigation, and add only the bottom scroll room
  needed to align the last campaign. Cardknox can focus a billing field before its
  first load finishes. Keep the campaign aligned during that initial focus, including
  when reopening the form after closing it. Release the position on user input or
  when the loading cover comes off. `tests/donation-campaign-scroll.cjs` checks slow
  forms, reopening, animation duration, interruption and navigation cleanup.
  Chasunah Fund DAF offers only The Donors Fund. Instruct donors to select
  “Bais Medrash of Lakewood Commons-Wedding Fund” when making their donation.
  DAF for the first five campaigns shows four matching full-width provider rows in this
  order: The Donors Fund, Pledger, OJC Fund and Matbia. iMaaser is removed from
  every campaign at the user's request, including the donation page's search description.
  Use their local original logos in compact 56px rows with 34px logo boxes, a gold arrow
  and quiet dividers. DAF has the only Copy EIN button; clicking any
  provider also copies the shul's EIN once per visit. Keep the complete row clickable
  and open provider accounts in a separate tab. `tests/daf-copy.cjs` covers the layout,
  link order, clipboard, keyboard and fund form lifecycle on phones and desktop.
  Keep the condensed nonprofit information and plain EIN inside the contact footer
  at the bottom. The footer follows expanded forms and uses spare height above it
  when the page is short. Switching methods preserves entered payment forms.
  Zelle appears after Card · ACH and DAF inside Neileich. Both Zelle options use the
  real brand mark in `GIVE_ICONS`. Store the recipient email on each campaign:
  Neileich uses `donations@neileich.org`. Ravs Fund Zelle is temporarily removed
  at the user's request. Its paused address is `donations@baismedrashoflakewoodcommons.org`;
  restore it only when the user requests it. Keep Ravs Fund Card · ACH and DAF available.
  Show a recipient name only if supplied for that address. Keep the banking-app instructions,
  Copy email button and shared reminder: Please include the purpose in your Zelle note.
  Keep the email selectable and let its copy row wrap on phones.
- `main:not(.is-sheet-view)` is capped at 62rem and left aligned against the sidebar.
  This is deliberate and was asked for twice: the point is not dragging the mouse from
  one edge of the screen to the other. **Do not centre it.** Centring was tried and
  rejected.
- `main.is-wide` (Saved sheets) gets 78rem, because a six-column table wraps at 62rem.
- A sheet view is exempt from the cap entirely; a page is a fixed 11in.
- `.gen-column` holds the Generate flow to 42rem.
- On the congregation's `/week/`, minyan times are buttons opening room details in
  English and Hebrew. The room comes from the existing agenda event: underlined means
  downstairs, one star means Ezras Nashim, two mean Simcha hall, and an unmarked minyan
  means the main Bais Medrash. Auxiliary zmanim and unmarked Kiddush Levana get no
  indoor room. Keep the hint and dialog off paper, and defer the minute redraw while
  the dialog is open. `tests/weekly-room-details.cjs` checks phone taps, keyboard access,
  all four rooms, week navigation, and native printing.
- Public weekly Previous/Next follows the weeks covered by the charts displayed on
  `/chart/`, including the current and newly released charts during their overlap.
  Include the final visible row, normalize midweek holiday rows to their Shabbos,
  and retain holiday gaps and This week. Anchor the range on the shul's current clock,
  not the browsed week, so Next cannot unlock unpublished chart parts. Past weeks
  remain unavailable; admin and explicitly unlocked navigation retain their full range.
  `tests/weekly-chart-navigation.cjs` checks visible ranges, holiday gaps, complete
  forward/back navigation and automatic release rollover on phone and desktop.
- Weekly day headings also name Rosh Chodesh (including its month), BHB, and fast days
  beside the weekday. Read these labels from the existing calendar helpers in English;
  keep section keys, grouping, and minyan calculations independent of the labels. Use
  the same labels in notices for days whose full schedule has not been supplied.
- On the public weekly page, candle lighting starts the Shabbos or Yom Tov
  subheading rather than waiting for the first minyan. Apply this to every
  candle-lighting row, including later holiday nights and future years. Keep
  chronological time order, minyan calculations and room marks unchanged.
- Open donation forms get a 48rem page cap and reach the card edges on phones. Give the
  cross-origin form at least a 360px internal viewport and scale it to the available
  width, keeping the visible height and vertical scrolling. Resize the existing frame
  on rotation so entered fields survive, and disconnect its observer when it closes.
  Check actual pointer clicks inside scaled frames, every payment field and security
  checkbox, and all five card/ACH forms. Cardknox's Rav's Fund tab strip itself remains
  700px wide, but its tab labels and payment controls fit the narrower phone viewport.

## Admin community calendar

`/admin/#calendar` is the first, admin-only preview. Do not add it to congregation
navigation or public feeds until the user asks to publish it. Reuse the workbook
Hebrew calendar, published lookup tables and configured shul timezone. English months
run Sunday through Shabbos, with Hebrew dates, month transitions, holidays and parshas.
Use `js/calendar/model.js`; keep all manual events separate from minyan calculations.
The calendar uses its own navy, cream and gold CSS, with plain-text event types and
colours. Do not let global chart table stripes, fonts or borders alter its cells.
New event categories are Shalom Zachor, Kiddush, Vort, Aufruf, Chasuna, Bar mitzva
shabbos, Bar mitzva dessert and Custom. Retain the existing wedding ID for Chasuna.
Custom requires a plain-text category name of up to 60 characters, saved with the
event and shown in its labels, details and accessible day text. Escape it everywhere;
never use custom wording as a CSS class. Preserve older generic event types for
existing events and editing them without migration. Deploy the matching shared
event validator before its client. Category changes retain normal role checks,
revision conflicts, calendar dates and private activity tracking.
The event form has Admin information and Congregation information textareas.
Either field can be left blank. Calendar admins see both texts and can copy the
admin text exactly. The service sends only congregation information to signed-in
viewers and congregation previews, and omits events with only admin information.
Derive the calendar-cell title and other legacy summary fields from the text for
the congregation when present. Existing events put all their text in the box for
their stored audience and keep unchanged legacy fields. There is no All day checkbox.
Both times are optional independently;
blank times show no time label, and an end alone is labelled Until. Preserve old
allDay records. Deploy the optional-time validator before publishing its client.
Daily events sort by the category-picker order, keeping every matching category
together. Named custom categories have their own alphabetical groups. Within each
group, untimed events precede timed events in time order, with titles as tie-breakers.
Apply the same order to month markers and day details without changing stored data.
Remove Kahal Lev Menachem from the calendar header and sign-in cards.
The owner has a View as selector for Main admin, Calendar editor and Congregation.
Previews retain the real owner session and do not grant or change account roles.
They show role-specific controls but disable writes. Announcement previews use
GET, do not count opens or mark posts read, and cannot post, edit or delete.
Switching previews ignores pending responses from the previous announcement view.
Congregation announcement timestamps use the shul's timezone: today's messages show
the time to the minute, yesterday's show Yesterday, and older messages show only
the date. Compare local calendar days across daylight-saving changes and refresh
open message labels on the existing polling/focus cycle. Keep original timestamps
stored and keep full dates and times in the calendar manager's announcement view.
Owners and calendar editors can set an optional Added date and time when posting,
or change it in Edit. Use the shul timezone, preserve unchanged seconds, and reject
nonexistent or ambiguous local times rather than guessing. Added dates determine
the order. The API returns newest first. Congregation Messages and the manager's
announcement feed open at the newest message at the bottom. Load older messages
above the current view, preserve the reader's place, and follow new messages while
at the bottom. The manager's composer stays below the scrolling feed, with the
optional date and time collapsed. Show a sent message from the confirmed server
response and keep any loaded history. Backdated posts follow their chosen date.
Retain the original createdAt, sequence, source receipts and read markers.
Synchronize date changes into open lists and retain unsaved drafts.
The congregation can retrieve only the last 10 New York calendar days, including
today. Enforce the same cutoff in feed pagination, edits and unread counts on the
server; viewers cannot extend it using query parameters. Managers keep full history,
and their Congregation view applies the same limit. End the list at that cutoff.
Use timestamped status snapshots so aging or moving messages can reduce
unread counts without older responses restoring stale counts.
The standalone calendar uses the compact navy subpage header, with the same
left arrow and Home link as Donate, a quiet Community Calendar label and the
gold-outlined Donate pill with its giving-hand icon on the right, linking to /donate/.
Three quick taps or clicks on the navy header's title or empty space open /admin/
through the shared wireSecretDoor handler. Home and Donate keep their ordinary
link actions. Keep the header text unselectable and suppress double-tap zoom so
the gesture works on phones. Admin and calendar access checks remain in place.
It has no building photo or homepage navigation. Keep its 64px height at phone and desktop
widths, plus safe-area padding. The Refresh button reloads the page so it can fetch
published website changes, fresh events and unread message counts. After the saved
session is validated, restore the month, selected date and owner Congregation preview.
Use the dynamic viewport height
and safe-area insets; distribute the month into equal, compact rows without page
scrolling. Rows prefer 1.35 times their column width, between 72px and 128px, and
shrink further when needed to keep the whole month within the remaining screen.
Do not stretch the month to the bottom of a tall phone. Keep Back to the congregation homepage,
the Community Calendar title on its own row, followed by Messages with its
bell and unread badge, Refresh and More. Keep month arrows and Today below that row.
Put the color key, account and Sign out in More. Day details and notifications open dialogs,
not extra sections below the month. The owner preview uses the same congregation UI.
Readers browse only the previous, current and next month in the shul's timezone.
Enforce that UI limit on arrows, month input, padding-day clicks and keyboard moves,
and refresh it at month rollover. Admin/editor browsing remains unrestricted.
Readers can swipe left for next month and right for previous month on the grid,
or scroll a trackpad horizontally. Vertical gestures remain unaffected. One wheel
gesture advances once despite inertia; suppress the day click generated by a swipe.
Preload the other two allowed months with separate requests, each within the deployed
62-day API limit. Keep a memory-only 30-second cache, share pending requests, and
retain the visible month if a gesture beats prefetch. Show stale cached events while
refreshing them instead of clearing the grid. Sign-out, session expiry and role
changes clear the cache and ignore older responses. `tests/calendar-month-navigation.cjs`
checks actual CDP touch gestures, trackpad inertia, offline cache use, slow prefetch,
background updates, bounds and expired access without production records.
Show a total event count and every category's color on crowded days. The full list
always opens on a date click. Keep Hebrew parsha words whole, fitting the font when
necessary instead of splitting a word. Very short windows keep labels that cannot
fit without overlap in their day dialogs. Measure calendar controls separately from
row space so the heading never stretches or crowds the dates. `tests/calendar-congregation.cjs` checks fitting,
whole words, eight-event Shabbos dates, month limits, rollover and the homepage.
The homepage's official Community calendar card follows Donate and opens
`/calendar/` with one click or tap. It uses the same active card appearance and
geometry as its neighbors, with Simchos & shul events below its title.
The same address requires normal calendar sign-in and shows the actual account's
owner, editor or congregation controls. Saved `/admin/calendar/` links redirect
with replace to `/calendar/`, retaining all query parameters and account-token
hashes except the obsolete `view=congregation` override. Explicit
`?preview=congregation` remains available as a read-only congregation view.
The separate main admin View as preview remains inert for announcement reads.
The congregation homepage starts loading `/calendar/` in the background after its
first paint. Use native prerender where available, with public module, document and
stylesheet warming as a fallback. Respect Save Data and keep private events out of
persistent preload caches. Prerendered calendars validate normal sessions but defer
analytics and phone-worker updates until activation. Activation rechecks local
session expiry and fits the visible calendar. Preloading must not mark messages read.
`tests/calendar-preload.cjs` measures real Chrome activation, cold opening, roles,
expired sessions, invitation links, fallback loading and Save Data with isolated data.
Phone reminders retain their `/admin/calendar/` service-worker registration and
scope to preserve existing push subscriptions. New alerts open `/calendar/`;
the click handler also normalizes previously delivered old-address alerts.
Clear simcha events derived from the authenticated recent message feed appear by
default beside saved events, without a preview toggle or banner. Deduplicate against
saved events; do not auto-save from the browser or mark messages read while deriving
calendar entries. Ambiguous proposals remain owner-only. Message-derived entries
are labelled From message and do not get edit or reminder controls. They depend on
the current feed history until the existing backend import is deployed; saved events
remain durable independently. Do not claim derived entries were saved permanently.
Saved calendar information is literal escaped text for members and managers. Keep
names, abbreviations, capitalization, punctuation, spaces and paragraph breaks as
saved. Never call calendarMessageWording during display, add inferred bold/labels,
expand SCVK/R&M, or guess a clock period from free text. Both manually entered and
legacy imported entries retain their saved title, details and structured time;
simchaEventPresentation returns the original event for display and Google export.
The edit form opens the same unmodified information, with private admin details
remaining separate and restricted. Do not write events while rendering or attempt
to reconstruct older text already saved differently. Messages also remain literal.
The separate paused message-import/parser workflow can still generate new proposed
events from source messages; this display fix must not activate it, calendar
reminders or Google sync. Verify tests/simcha-messages.mjs,
tests/calendar-google.mjs and tests/simcha-preview-browser.cjs with synthetic data.
`tests/calendar-home-preview.cjs` checks the official homepage link, authentication,
role preservation, congregation controls and announcement behavior.
Phone day clicks open a details dialog; the event dialog follows the visual viewport
so a keyboard does not cover the focused field. Preserve month-arrow position/focus.
Calendar cells keep the English number at the top left and the unpunctuated Hebrew
day at the bottom right, with clear space around both. The Hebrew month/year range,
holiday wording and parshas always use Hebrew, independently of the schedule language.
Follow the supplied April 2028 and December 2027 references: compact ר״ח, numbered
פסח and חנוכה, חול המועד, שבת הגדול, מברכים, יזכור and בה״ב. Calendar-only wording
and observances must not change the shared engine's labels or minyan calculations.
The טל ומטר marker is the first daytime date whose preceding evening starts recitation,
including the diaspora's Shabbos deferral and Gregorian/Julian century drift.
`tests/calendar-hebrew-layout.cjs` measures both reference months on phone and desktop,
including crowded event cells, to keep text and event markers above the Hebrew date.

With `data/calendar.json` blank, only main admin gets device preview storage. Label
that limitation. Examples are optional and are never persisted. Keep backup/restore
and storage-error handling; never silently replace corrupt data or claim a failed
write succeeded. The restricted `/calendar/` page must not pretend that device
storage or the main admin PIN is server authentication.

`worker/calendar/` prepares a separate, authenticated service. Owner setup uses a
private bootstrap link. Only the server creates roles; owners control all events and
account access, editors can change only their own events. Invitations are one-use,
seven-day links; passwords use salted PBKDF2, sessions are hashed, and revocation or
reset invalidates them immediately. Do not expose private events or accounts in the
public schedule API. Keep the endpoint disabled until the service has been deployed
and verified with the user's Cloudflare account. `scripts/activate-calendar.mjs`
stores the private setup link outside Git and preserves an existing owner. The main
calendar admin must set their own server password; never derive owner authority from
the client-side admin PIN. Activation does not publish a congregation calendar.
After activation, the main admin sign-in and Calendar access screens retain
Previous device preview backup. It downloads the exact existing local data without
uploading it or replacing it with shared events. Calendar-only accounts do not see it.
After signing in on `/calendar/`, calendar accounts can open
Schedule messages at `/texts/` from the calendar toolbar. Open it in the same tab
so its Back to calendar button can return with the editor's session preserved.
The return link goes to `/calendar/` and retains server authentication and
the actual account role. It does not grant other admin access.

New readers can register immediately with their name, email address and their own
password. The server always assigns viewer access; submitted role fields cannot
grant editing. Viewers read calendar events and announcements but cannot add,
change or delete events, post or delete announcements, invite people or see account activity.
The owner can grant calendar editing or return an editor to viewing access; role
changes invalidate existing sessions and can never change the owner's role.
Existing owner/editor accounts and invitation flows are preserved. Removed emails
cannot reactivate themselves through registration. Schedule messages at `/texts/`
remains open by direct link, as explicitly requested; this access restriction covers
only the calendar and its private announcements.

Calendar account rows give the name and email their full width, with action buttons
on a separate wrapping row below. Never let the buttons compete with the identity
column on phones or stretch to match wrapped account text. Check pending invitations,
editors, viewers and long names/emails at 320px through 393px before publishing.

Show the Calendar access toolbar button only to the owner of the shared calendar.
Editors and viewers do not manage accounts, so omit this button for them. Keep it
in the main admin's device preview, where it provides backup and restore controls.

Calendar access offers an owner-only Sign-in history list with every account's
name, email, successful sign-in count, first/last sign-in and paginated timestamps.
It also shows Last active, the latest recorded signed-in visit, in the shul time zone.
Only the owner-only /api/access/activity report exposes lastActiveAt. Keep it out of
ordinary session/user responses and all member-facing pages. A missing timestamp says
Not recorded yet; never invent earlier visits from old sign-in times. Successful
new sign-ins count as visits. The separate authenticated POST /api/presence accepts
only an empty object and derives the account and timestamp from the verified session
and server clock. Store one timestamp per account, coalescing writes to once per minute.
Visible top-level pages report on entry/return and once per minute while visible.
Guests, expired sessions, hidden/prepared pages, tool iframes, website previews and file
mode do not report. Keep remembered logins passive and capture the chosen account token.
This timestamp is independent of site statistics, exclusions, message reads and sign-in
totals. No paths, locations, IP addresses or visit history are stored for this feature.
Deploy the service before the client. Verify with isolated account-presence service
and browser checks; never create production activity fixtures.
Account creation and invitation acceptance create the first recorded sign-in.
GET session checks, page refreshes and failed passwords must not increase counts.
Keep removed accounts' history and distinguish unrecorded earlier activity from
new history. No password material, session tokens or IP addresses belong in the
activity response. Show the recording notice on account forms. Deploy the updated
calendar service before the client; keep the existing Durable Object and migration.

The signed-in calendar toolbar also offers Announcements, a private plain-text
message feed. Owners and calendar editors can append posts and delete any admin's
post; every active calendar
account can read them. Keep author identity server-owned, preserve Hebrew and line
breaks, and escape all displayed text. Post IDs make retries idempotent. The existing
calendar Durable Object stores messages and individual per-account read markers;
reading in one session carries to that account's other devices. An author's own post
is read immediately, without clearing other posts. Never use a shared
read flag or a client-supplied user ID. Loading a page of messages does not mark it
read. The UI marks a message only when its end is visible in the open feed, and
updates the badge after server confirmation. Older paginated messages remain unread
until viewed. Late read requests cannot clear newer announcements. Refresh counts
on focus/visibility, every five seconds for an active visible Messages feed, and
every 30 seconds for other visible views. Coalesce overlapping status checks. New posts
automatically join an open active feed, even while reading older messages. Preserve
the visible message anchor and unsent drafts; follow the bottom only when already
there. Keep a Show new messages shortcut until the reader reaches Latest. Background
loads never prompt to discard edits, mark offscreen posts read, or erase this visit’s
Unread divider. Resume checking immediately when switching back from Calendar.
Stop timers and observers on logout or navigation. This feed does not publish
calendar information or activate the separate phone-notification feature.
Opening Shul Messages scrolls to the first unread message, with an Unread divider
and Unread labels retained for this visit even after receipts are saved. Keep this
visual set only in memory, separate from account read markers. Refreshing or leaving
and reopening starts a new set from the server's current read flags; unseen messages
remain unread. If needed, fetch older pages to include the first unread, but never
during prerender. With no unread messages, open at Latest. Keep Latest, older-page
anchors, new-message updates, edits, deletes and unsent drafts working without jumps.
Every announcement displays Shul as its author, including legacy records. Project
the label in API responses without rewriting old stored author identity. All owners
and calendar editors can edit any active announcement. Keep its ID, original creation
date, sequence and read markers. A separate addedAt controls its displayed date and
list position. Use optimistic revisions
and operation IDs so concurrent edits conflict and retries count once. Record edits
in private activity totals. Sync edited messages into open feeds without losing
older pages or drafts; skip deleted posts and keep a conflicting edit draft intact.
Viewers cannot edit. Never expose an author-name choice in the posting form.
Deleting requires confirmation and removes the post from every account's feed and
unread count. Keep a private tombstone and the existing record for recovery, remove
its ordering entry, and never restore a deleted post when an old submission retries.
Deletion retries are idempotent. Count deleted posts as seen for every account so
read markers remain valid, including late reads and old status responses. Bounded
congregation unread counts exclude expired messages without marking them read.
An open feed syncs deletion IDs after the status count changes, retaining older
loaded messages, scroll position and unsent drafts. Viewers cannot delete through
either the UI or API. Existing events, accounts and sign-in history stay unchanged.
Deploy the calendar service before the client. Keep CALENDAR, CommunityCalendar,
the lakewood-commons object name and v1 migration. Use only synthetic local records
for write tests; production verification must not create announcements or accounts.

The LC Text email connection is owner-only under Calendar access. Its client must
check `emailImport:true` before enabling setup. The Google script is a separate
project for ads@neileich.org, with only its own five-minute trigger. Keep the existing
Commons Comments script/trigger unchanged. Match the exact LC Text subject and
Google Voice originating phone 18483564187 in both Google and the receiver. Only
the keyed POST `/api/email-import/receive` can omit Origin; all calendar reads and
other writes keep their original authentication and origin restrictions. Store only
the integration key hash, never a real owner's session in the script or public data.
Keep original message wording/dates; remove known Google wrappers, and send uncertain
extraction to owner review. Stable Gmail-ID receipts prevent duplicates and replay
after edits, deletion or key rotation. Auto imports mark nobody as read. Keep source
email metadata private and do not add AI, outbound email or phone push. Google consent
and authenticated Cloudflare deployment are actual activation requirements; publishing
source or a setup screen alone must never be reported as an active mailbox connection.
`tests/calendar-email-import.mjs` and `.cjs` cover extraction, long historical scans,
lost responses, real server permissions/deduplication and phone/desktop setup.

The owner also has a Shul SMS connection under Calendar access. Only its keyed
POST `/api/sms-import/receive` may omit Origin, alongside the email receiver.
Preserve exact SMS text up to 16,000 characters and never expose source phone
numbers or integration keys in the feed. Stable receipts survive edits, deletion
and key rotation; imports mark nobody as read. Normal manual posts keep their
4,000-character limit. Deploy `smsImport:true` before the setup client and retain
all existing calendar bindings and accounts. See `tests/calendar-sms-import.cjs`
and `CODEX-DESKTOP-SHUL-SMS-CONNECTION.txt`; local browser/write tests use synthetic
records and production verification must not create announcements or accounts.

`tests/calendar-model.mjs`, `tests/calendar.cjs` and the calendar admin-shell tests
cover date grids across 51 years, actual phone/desktop layouts, event persistence,
safe text rendering, keyboard viewport, private accounts and server role boundaries.

The owner also has Share messages under Calendar access. `messageFeeds:true`
gates its setup UI. Owner-only `/api/message-feeds` creates separate revocable
read keys, stored only as hashes. Exact GET `/api/v1/messages` and
`/api/v1/messages.txt` routes accept a Bearer key or private `?key=` share link
without Origin, with read-only CORS. This is an explicitly requested exception
to the older calendar origin restrictions. Other routes keep their original
origin, account and role checks. Return only posted announcements for the current
Sunday-through-Shabbos week in America/New_York, selected by Added date, oldest
first. Never return events, source metadata, account identifiers, read markers
or admin credentials. Use explicit output fields, plain UTF-8 text and no-store,
no-referrer/noindex responses. Reads do not mark messages read, count opens or
write calendar activity. Revoking a key preserves all calendar content. Keep
keys out of source, logs and screenshots. Generated download instructions may
contain the owner's newly created key, shown only until the dialog closes.
`CALENDAR-MESSAGES-API.txt` documents the integration; the isolated local
`tests/calendar-message-feeds.cjs` covers authentication, exact wording, DST
week boundaries, full paging, edits, deletion and phone/desktop owner controls.
Deploy the matching Worker before enabling sharing on the website.

## Public schedule API

Shul Screen View is a separate private Worker on feature/tv-display. Its schedule
engine must not lag behind main: shul-view-sync.yml calls that branch's reusable
deployment workflow with the exact main commit whenever shared dependencies change.
The TV release copies canonical main js/data/css/fonts/scripts/vendor into its
temporary build checkout, preserving tv/, access and saved display content. The
browser/server engine revision changes with the release, so older open screens use
the current authenticated server projection rather than stale local calculations.
Keep the public ten-day API roomless; the protected TV computes rooms from the same
canonical schedule builder. Verify the deployed schedule-version.json source commit.

Admin **Website preview** (`/admin/#preview`) embeds the real congregation pages with
a date/time chosen in the published shul timezone. Use `websiteNow` only for the public
document's schedule clock; `luach.js` enables it from the validated `website-preview`
UTC URL parameter. Never replace global Date, change published settings, or save a
preview clock into shared storage. Carry the parameter through public navigation and
new-tab links. Render a clear nonprinted preview banner, preserve footer clearance,
omit preview visits from analytics and avoid marking chart announcements as seen.
Automatic charts must be generated around the chosen year. Real visitors and the
parent admin retain real time. The admin screen's own remembered form selection is
session-only; dispose its frame observer/message listener when leaving the tab.
Keep previous/next-day buttons directly above the embedded screen, with the chosen
date between them. Step calendar days while retaining the local time and current
public page, including its query/hash. Keep the parent scroll and button focus steady.
Reject nonexistent DST times and identify repeated times. `tests/website-clock.mjs`
checks date/time conversion; browser checks must compare preview pages to ordinary
pages running at the same date/time, including year boundaries and public route changes.

`/api/schedule.json` returns only ten calendar dates: today and the following nine
days in the shared settings' timezone (`America/New_York` for this shul). It is a
read-only public JSON feed with no date/range query parameters. Serialize an explicit
allowlist of date, service, time, parsha, and occasion fields. Never include rooms,
addresses, coordinates, stars, underlines, or raw settings. Merge identical services
at the same time after discarding rooms, while retaining different zman reckonings.

`scripts/schedule-feed.mjs` adapts the same weekly reader and agenda engine as `/week/`.
Use a clock before the ten-day window when collecting events so today's already-passed
times remain. Normalize overnight events to their actual calendar date, and include
the preceding week when collecting the window's first day's overnight services.
Keep `unconfirmed` and `unavailable` dates explicit, without inventing normal schedules.

`node scripts/build-schedule-api.mjs` writes `dist/api/schedule.json` after the ordinary
Python build; the Python build clears dist first. Do not commit generated JSON or put
the API adapter/build scripts into dist. The Pages workflow runs this generator on
every deployment and daily at 04:07 and 05:07 UTC, covering both New York DST offsets.
Consumers must check the published range and timestamp because scheduled deployment
can be delayed. `node --test tests/schedule-feed.mjs` checks the ten-day limit, omitted
location fields, full-day retention, midnight/DST transitions, and special schedules.
Verify the live JSON, response CORS, and a real fetch from another origin after deploy.

## Site statistics

The statistics page and analytics Worker share one exact America/New_York date
window and snapshot. Read [worker/README.md](worker/README.md) before changing
collection, archives, metric definitions, or deployment. Missing history must never
be presented as measured zero. Deploy the compatible Worker before its frontend.
Hold every successfully displayed website range, including partial or degraded
coverage, until explicit Refresh or a new New York day. Reopening Site statistics
in the same admin document keeps that report. Reject responses for another
snapshot, except the service's bounded phone-clock correction. Keep the report time
visible above the summaries, mark today's chart/table values So far, and explain
that page views include repeat opens and may be estimated or revised by Cloudflare.
Read repairs of category details must preserve completed archived hourly totals
and their collection time. Scheduled recent-day refreshes may still update late
data. Never scale category values to make them agree with a saved headline.
Tracking also covers Schedule messages, unlocked Seats and signed-in calendar page
opens, once per document, with the existing live-host, preview and device exclusions.
These pages were added November 5, 2026; do not imply older opens were recorded.
Documents opened through one-time calendar setup/invitation links never load analytics,
including after their hashes are cleared. Browser navigation timing retains the original
URL, so waiting for sign-in alone would not keep the secret out of the beacon.
The aggregate page-view endpoint remains separate from private calendar activity.
Only the calendar owner can read `/api/activity`, using the same New York dates and
snapshot as Site statistics. Activity records contain a timestamp and fixed operation
types, without account names, emails or message text. Record successful sign-ins,
viewer registrations, event changes, announcement posts/deletions and feed opens.
Count retries once. Keep activity entries with their successful mutation, and retain
the first tracking timestamp so older ranges show Not tracked or partial coverage.
Operational counts include successful operations from excluded browsers. The separate
audience counts exclude the owner and confirmed self-account hashes from
data/statistics-excluded-accounts.json, with Gmail dot/plus aliases normalized.
One signed-in account counts once across devices; repeated openings count separately.
Keep its tracking-start marker separate from historical anonymous activity. Older
opens cannot be reassigned to accounts or subtracted as though they were identified.
Sign-in history remains unchanged and owner-only. No new public feed or billing plan is added.
The activity panel uses Shul Messages and Message access wording. Restore the
existing saved messages session when the admin opens in a new tab; server ownership
still controls the private activity endpoint. The main panel shows Message visitors,
Message opens and Messages posted, with plain definitions and self-exclusion stated
for visitors and opens. Other operational totals are under More message statistics,
with paused calendar-event totals under Earlier calendar activity. Website activity
and custom dates start collapsed. Load the private message summary independently of
public website analytics so a failure there does not hide the message audience.
The browser's analytics loader recognizes saved owner/self-account sessions before
requesting the beacon and remembers the existing zmanim-nocount exclusion on that
browser, including phones. Never expose email addresses in the hashed policy or send
them to analytics. Unknown coverage is unavailable, never measured zero. Group
known page aliases, including index.html addresses, without changing their summed
views or visits. `/texts/` is Schedule messages; legacy calendar paths join Shul Messages.
The separate Printing panel shows recorded print requests, with its By page breakdown
collapsed. A request means the site's Print action or a browser print opening, including
cancelled dialogs; it never confirms paper output or a saved PDF. Keep one request per
print cycle, including repeated beforeprint events, and never await telemetry before
window.print. Native print titles, document layout and fonts must remain unchanged.
Track only fixed public page categories, never document names, wording or identities.
Admin, offline, previews, invitation/reset documents and excluded devices stay out.
The existing calendar service records anonymous requests and excludes authenticated
owner/self accounts. Its print report is owner-only, uses the same New York range and
snapshot, and distinguishes earlier untracked history from measured zero. Load it
independently of Cloudflare page views. Verify `tests/print-statistics*.mjs` and
`tests/print-statistics*-*.cjs`; use only local synthetic requests. Deploy the service
before publishing the tracker and panel.

An empty `/schedules/` replaces its current history entry with the congregation home
page and updates the title/canonical URL. Legacy `/#schedules` behaves the same way.
Keep an active schedule on its page, preserving printing and the current date rules.
Check expiry every minute and on returning to the tab. Date previews follow the same
fallback while retaining their preview date. Back/Forward must not loop on an empty page.
Each public poster expires after its last advertised date, using New York dates.
The regular Chanukah poster ends on its last covered weekday, excluding Shabbos.
When the eighth day is Shabbos, remove it at New York midnight after Friday;
keep it through an intermediate Shabbos if later covered days remain. Derive
the end from the generated schedule each year. Admin reprinting stays available.
The ותן טל ומטר notice advertises the starting evening only, so a מוצאי שבת notice
comes off at the start of Sunday, rather than remaining for Sunday's daytime.
Its first recitation date and printed wording are unchanged. Check the full set of
visible poster keys: remove an expired notice even while another occasion, such as
Chanukah, remains visible. Keep scroll/focus stable, defer expiry while a print
preview is open, and check again after printing. Admin posters and saved copies
remain available for reprinting. Verify `tests/public-poster-expiry.cjs`.

## הדלקת נרות on the congregation's home page

Next-minyan and candle-lighting countdowns use **2h 5m**, **23m** and **2h** at
an exact hour, with no introductory word or hourglass icon. The candle lookup
dialog uses the same compact wording. Preserve the final ten-minute seconds
display and the existing now/elapsed wording.
Round the total minutes up before splitting into units, omit zero minutes at an exact
hour, and keep the existing minute refresh and return-to-tab refresh behavior.
Keep each number together with its unit when the narrow Friday cards wrap.
When both home time cards are present, align their headings, clock times and countdown
areas in matching rows, with the Hebrew event and room above the large clock time,
followed by the countdown.
Omit decorative card icons in the pair so phone text has room. A single card retains
its minyan or candle icon and wider inline layout, with a plain countdown beneath it.

The candle-lighting half opens a ZIP-code lookup on tap or keyboard activation.
Keep its ordinary visible design without a hint or extra label. The main card always
retains the published shul location and time. ZIP results appear only in the dialog,
for the clicked card's date, and never mutate settings, charts or the schedule API.
Resolve five-digit U.S. ZIP locations from the site's own
`assets/location-data/v1/zips/` snapshot, including U.S. territories. Never call
Hebcal or an outside geocoding API. Load only the requested two-digit prefix.
The dialog also offers **Use my location**, which requests browser geolocation
only after that button is pressed. Use its actual coordinates and the locally
hosted exact time-zone boundaries, rather than the device's clock zone or a
nearest-ZIP guess. Keep coordinates in memory, out of URLs, analytics and storage.
Handle permission denial, unavailable coordinates, timeouts and stale callbacks.
The local time-zone index covers the world, with 256KiB boundary chunks loaded
only for points that need polygon checks. `vendor/location-decode-v1.js` decodes
those boundaries. All location data and scripts are served by the site itself.
Keep data credits out of the ZIP/GPS pop-up. Retain the bundled license notices
with the data and decoder.
Rebuild the snapshot with `scripts/build-location-data.mjs`, downloaded GeoNames
US/PR/GU/VI/AS/MP postal archives and pinned geo-tz 8.1.10, geobuf 4.0.0, pbf 4.0.1,
Turf 7.2.0 and esbuild 0.25.12 build tools. The manifest records input and chunk
hashes. A later data snapshot needs a new versioned path and decoder filename.
Calculate the result with the shared candle-lighting formula at zero elevation,
using the configured minutes-before-sunset setting and the location's actual IANA
offset at sunset. Show the city, date, local time zone and a live countdown. Keep the
minutes-before-sunset explanation removed. The countdown uses the selected ZIP's
absolute instant, refreshes each minute and on return to the tab, and clears its timer
and listeners when the ZIP changes, the dialog closes or the page changes.
Keep requests on demand, cancel them on input changes, close or navigation, and
prevent late responses from replacing a newer result. Pause home-card replacements
while the dialog is open so minute ticks preserve the input and focus return.
`tests/candle-lighting-lookup.mjs` and `tests/candle-lighting-lookup.cjs` cover
location validation, calendar/time-zone cases, failures, keyboard/touch interaction,
timer refreshes and preservation of the shul's displayed time and settings.
Anchor the dialog 16px below the top of `visualViewport`, centered horizontally,
so it opens in the top half of the screen and keeps the same top position when
showing a result. Track its height and offsets when the phone keyboard opens,
closes or pans the visible area. Keep the ZIP field and Show
time button inside that area, scrolling only the dialog on short screens. Blur the
ZIP field after a valid submission so the keyboard clears the result. Remove viewport
listeners on close/navigation. Test keyboard geometry with the layout viewport held
at full height; simply resizing the whole browser misses Android's keyboard behavior.

The "what is on next" card shows the next מנין and, beside it, that day's הדלקת נרות. It used to
read that off the chart's H column alone, which only ever has one on a **Friday with a שבת row
behind it**, so **every ערב יום טוב had no candle lighting at all**: ערב ר"ה, ערב יו"כ, ערב סוכות,
ערב שמיני עצרת, ערב פסח and ערב שביעי של פסח, plus the Friday before a שבת חול המועד. A שבת that
is yom tov has no chart row, so even the ones that fall on a Friday fell through. The shul reported
it on ערב ראש השנה, where the card named the מנין off the sheet and said nothing about candles.

- Each poster now registers its own הדלקת נרות through **`M.zman`** (`posters/minyanim.js`), a list
  kept **apart from `minyanim`**. Everything in `minyanim` is offered as "what is on next", and a
  card reading "next minyan: הדלקת נרות" would be wrong in exactly the way that file warns about.
  Registered in the builder beside the printed line, like every מנין, so the phone and the paper
  cannot come apart.
- **`specialCandleLighting` in `posters/day.js` is a separate walk from `specialMinyanim`**, and it
  reaches further: the **פסח sheet is in it**. `specialMinyanim` is deliberately only the תשרי
  stretch, because that is where a sheet takes a whole day over from the charts, and widening it
  would change what the home page calls the next מנין across all of פסח. Reading one number off the
  פסח sheet changes nothing else.
- `candleLightingForDay` asks the sheet **before** the chart, because the two overlap on the
  Shabbosos the סוכות and פסח sheets carry, and there the sheet is what is hanging on the wall.
- Measured over three years: all eighteen erev yom tov candle times match the printed sheet to the
  minute, and over a year of days 29 Fridays still come off the chart and 7 off a sheet.

## The messages page, `/texts/`

The full message audit is covered by `tests/text-message-sources.mjs` (51 calendar
years, all 13 holiday/full-fast formats, chart edits and room marks) and
`tests/text-message-audit.cjs` (real year views, Rosh Chodesh weekday portions,
partial Chanukah weeks, latest saved charts, Yizkor, editable text and copying).
Rosh Hashana and Yom Kippur messages read their built `erevLines`, including
Chatzos, rather than reparsing template constants. Every Friday room marker uses
the shared room key, including a star placed after a closing underline tag.
When several saved weekday charts cover a week, the newest `createdAt` wins.
Rosh Chodesh messages read `buildRoshChodeshShacharisPoster` rows and dates:
omit Shabbos-only months, keep only the weekday portion of mixed dates, and use
the Chanukah morning for Teves. Weekly messages name each applicable Chanukah
morning group through Friday, including ordinary mornings in partial weeks.
When all weekday mornings fall during Chanukah, write just Shacharis and its times;
retain day labels only when distinguishing ordinary mornings in a partial week.
Put the extra Sunday Mincha inline before the regular times: `Mincha: (Sunday: 12:20d, 12:35d) ...`,
using the shared calculated Sunday pair rather than fixed minutes.
Keep Rosh Chodesh mornings only in their separate message, including during Chanukah;
do not repeat that group in the weekly Chanukah message. The Chanukah chart panel and messages use the
complete posted schedule's agreed first minyan via `chanukahPostedShacharisRows`,
with its averaging/floor rule for ordinary Chanukah days. Both first rows use the
same full-period average when all weekday candidates are pushed by netz; otherwise
Rosh Chodesh uses its latest-weekday netz-minus-25 floor, with matching traces.
Do not return to independently rounding a day when quoting that combined row.

The chat messages the shul sends out, on a page of their own. **A third entry page beside
`index.html` and `admin/index.html`**, with its own entry module (`js/texts-app.js`) and its
own view (`js/ui/texts-view.js`), stamped by `build-offline.py` exactly the way the admin is
and listed in `DIST_TREES`.

The standalone Messages page uses the shared Shul photo/header, cream background,
navy Georgia headings, gold-edged cards and navy Copy buttons. `css/messages.css`
scopes this styling to `body.is-texts-page`. Its compact header shows only the
54px by 35px building photo and Back to calendar, with both contained on one row
and a 44px return target. Keep its header layout in messages.css, independent of
calendar.css; calendar header changes must not break Messages. Keep dates, editable message text,
local-only edits, copying and the heading's year-view gesture unchanged. Editing
help stays in How to edit and copy and remains open across filter redraws.

- **Its only navigation link is Back to calendar**, explicitly requested by the user,
  returning to `/calendar/`. Keep it in the Shul header with a 44px touch target.
  Messages itself remains open without a PIN or calendar account. The return destination
  requires the usual calendar sign-in and keeps the real owner/editor/viewer role.
  Do not add other admin, site-menu or congregation links. Browser checks assert this
  single return link and verify the editor can make the round trip without signing in again.
- The admin's sidebar gets a **Messages** entry, and it is an `<a href="/texts/">` rather than
  a tab, because it leaves the page. Beside it is **Congregation site**, `<a href="/">`, asked for:
  there was no door from the admin to the congregation's own page at all and the only way across
  was typing the address. The congregation's site does not get a matching link back and should not,
  being the page the whole neighbourhood opens. The browser's own back is the way home from either.
  `renderNav` binds its click handler on `button.nav-btn` rather than `.nav-btn`: the two links
  carry the class to be drawn the same, and on the class alone the handler set the current tab to
  nothing and redrew the page underneath a navigation that was already happening. It only ever
  looked fine because the browser won the race.
- **No PIN, and that is a decision rather than an oversight.** The admin asks for four digits
  because somebody wandering in there can change the shul's boards. This page changes nothing
  and prints messages that are about to be sent to the whole congregation anyway, so a gate
  would only mean handing the admin's PIN to the one person it was built for. Do not add one.
- **No message computes a time, and no message keeps its own copy of one.** Said by the shul as
  "none of the announcements should work based on new calculations, everything has to work with the
  charts", after two of these got through: a `(Mariv ...)` on ערב שביעי של פסח worked out as the
  printed פלג plus ten, and a hand-written ROSH CHODESH schedule carrying a מנין the chart has not
  got. Both are gone. Every figure on this page is read off a board or a sheet, and a line those
  have not got is **left out** rather than invented: a number this code makes up is one the paper
  cannot check and nobody would think to question. `erev-text.js` reads the chart row for ערב שבת,
  `erev-yomtov-text.js` reads the built poster for the yom tov ones, `rosh-chodesh-text.js` reads
  the chart's ר"ח schedule. Dates and weekdays are not times: working out which month ראש חודש is,
  or whether a day of yom tov is a Friday, is the calendar and is fine.
- **The room letter has one definition**, `erevWhereMark` in `erev-text.js`: underlined is `d`, one
  star `en`, two `sh`, unmarked `m`. The yom tov messages read poster times and the others read
  chart cells, and both carry the mark the same way, so the letter must not be worked out twice.
  The day the two disagreed would be the day a message sent somebody to the wrong room.
  `erevTimes` keeps the stars that follow a time for exactly this.
- **The weeks are computed, not looked up** (`txWeekNow`). This page must never need somebody to
  have generated a chart first: the chart is where these times are printed, not where they come
  from. Four candidate seasons are built and whichever contains this week wins, which is brute
  force and cannot be subtly wrong the way a branch on the date can. A saved chart still wins
  where one covers the week, so a hand-edited cell reaches the message.
- **`TX_AHEAD_DAYS` is 4**, asked for: whatever is applicable within four days is on the page and
  nothing else is. Without a window the yom tov cards sit there for eleven months.
- The message box is a **textarea and editable**, because whoever sends these wanted to add a
  line first. Copy takes what is in the box, not what was built into it. Edits do not persist:
  a reload rebuilds from the calendar, which is the way round that cannot leave a stale time in
  a fresh message.
- `d` and `m` mean בית מדרש למטה and the main בית מדרש, from whether the time is underlined on
  the board. `en` is the עזרת נשים column. Times that are not מנינים (חצות, הדלקת נרות) carry
  no letter.
- **A שבת that is yom tov gets no Erev Shabbos message and Shabbos is not mentioned.** Asked and
  answered: on a year where ערב ר"ה is a Friday, the shul sends the ערב ראש השנה message and says
  nothing about שבת. The window does this on its own, since such a Shabbos is not a chart row, but
  do not "fix" it by folding Shabbos times into the yom tov message.
- **Finished is finished in both views.** `txDaysInWindow` relaxes only its four day half for the
  year view, never the "still to come, or still running" half. Showing everything means everything
  ahead, not everything ever: letting a past occasion through opened the page on last פסח's שביעי
  message, sorted to the top because it was the earliest date on the screen. The shul saw it.
- **The תשרי year is held until שמחת תורה, not until ראש השנה** (`txTishreiYear`). Turning it over
  when the ראש השנה sheet finished meant that from the day after ראש השנה, ערב יום כיפור, ערב סוכות,
  ערב שמיני עצרת and the יום כיפור ותיקין announcement were all asked of next year and so **never
  appeared at all**. Found by walking a year of dates a day at a time and printing what each day's
  page held, which is the only way a hole like that shows: every day looked fine on its own, it just
  had nothing on it. Worth re-running that sweep after any change to a window here.
- **A yom tov card is windowed on its own days, not on its sheet's span**, wherever the two differ.
  The סוכות sheet speaks past שמחת תורה and the פסח sheet to the last day, so both would otherwise
  leave an "Erev" card up through חול המועד. ערב שביעי של פסח covers the far end of פסח.
- **Every card shows the day the message goes out**, weekday and full date, in the device's own
  locale (`txDateLabel`, UTC parts throughout, since a serial is a whole day and a local midnight
  lands on the day before west of Greenwich). Asked for after the stale-card bug above: a message
  is only times, so one carrying last year's looked exactly like one carrying this year's.
- **ROSH CHODESH** (`js/rosh-chodesh-text.js`) reads the shared morning handout
  rows. The first two minyanim obey the netz-minus-25 earliest start and all rooms
  come from the same marks (`erevWhereMark`). Do not keep a second copy of the
  times or add a T"T minyan that is absent from the charts.
  Omit Tishrei and Shabbos-only months. Keep the message spellings "Menachem Av"
  and "Mar Cheshvon" in `RC_TEXT.spelling`; chart month names stay unchanged.

- **The year view has six switches under "Include in messages", Erev Shabbos, Weekday, Yom Tov,
  Taanis, Rosh Chodesh and Behab**, and everything on it is in **date order**, which is the order these get
  sent in. All on to begin with, and turning them all off says so rather than looking broken.
  The weekly message is its own switch rather than part of Erev Shabbos, asked for: they are the
  week's schedule and Friday's, they are checked for different things, and fifty of each on one
  screen is a hundred cards. Same for the fast, which is not a yom tov.
  They are **`switchHtml` from `js/ui/switch.js`**, the same control This week and the Posters bar
  use, rather than a third kind of control invented for this page. Each kind is its own question
  with a yes and a no, which is what these are: five things that can each be on or off, not one
  choice between five. **Do not wrap each one in a row of its own**: `switchHtml` hands the
  question and the track back as siblings so that a stack of them shares one grid and every track
  lines up under the last, and a wrapper makes each its own cell and loses that. Measured: all
  five tracks start at the same x, at 900px and at 375px.
  The four day window has no switches: it is a handful of cards and filtering that would be five
  controls over almost nothing. Each message carries the serial of the day it goes out, the ערב
  rather than the day itself, which is what the sort runs on.
- **ערב שמיני עצרת reads the שמיני עצרת block, not the sheet's first**, since that evening is
  הושענא רבה's, five blocks in, and every block before it carries the same three calcs (`ytBlock`).
  On Shabbos, Yizkor is approximately 9:40 downstairs (weekday 9:10 plus 30 minutes)
  and 11:05 in the main Bais Medrash (weekday 10:25 plus 40 minutes).
  Yom Kippur Yizkor is approximately 11:50 in the main Bais Medrash.
  Its sent message carries **no sign-off**, where every other one ends on a fixed line, and that is
  written the way it was sent. Its afternoon is the sheet's and **the sheet disagrees with the
  message that was sent**: the shul asked for the whole run to be למטה (the main בית מדרש is being
  set up for the night), and the October 2025 message says 1:50m, 2:15m, 3:00m, which is the old
  arrangement. The sheet is what gets hung, so the sheet is what the message reads. If the shul says
  otherwise the fix belongs in `sukkosErevMincha` and both move together.
- **Triple click the heading** to drop the window and show every message the year holds, about
  fifty of them, and again to put it back. For checking, not for sending: nothing is stored and a
  reload is back to the four days. It listens on the heading rather than the page so that triple
  clicking a message to select it does not turn the year on.
- **The shul's SMS history is the spec.** Fourteen real erev yom tov messages, May 2025 to
  September 2026, and they are one skeleton: title, optional Selichos / Chatzos / סוף זמן lines,
  the Mincha menu, an optional `ERUV TAVSHILIN`, Hadlakas Neiros, an evening Mincha (כל נדרי on
  יו"כ), an optional Ravs Drasha, then a sign-off that is fixed words per yom tov. Build a new one
  off a real sent message, not off a guess.
- **`ERUV TAVSHILIN` is read off the sheet's own heading**, not worked out again. The סוכות, פסח
  and ראש השנה sheets print the note over the day it is made for, so the message asks the heading
  (`ytEruv(block, word)`). Asking the calendar a second time got the right answer from the wrong
  place: the paper and the message could have disagreed and neither would have known.
  **The rule is that any day of yom tov is a Friday**, first or last, said by the shul in those
  words after this was first written as "the last day", which is the same answer for a yom tov
  running Thursday into Friday and the wrong one for one running Friday into Shabbos.
  **Asking the sheets put two real holes in the printed paper right.** They tested the day after
  the last day, so **שביעי של פסח printed no note in תשפ"ט, תשצ"ב, תשצ"ו and תשצ"ט**, the years
  פסח opens on Shabbos and שביעי is therefore the Friday. And the **ראש השנה sheet had never
  printed one at all**, though its יום ב' is a Friday in תשפ"ה, תשפ"ט, תשצ"ב, תשצ"ה, תשצ"ו, תשצ"ח
  and תשצ"ט. Both are fixed in the builders (`eiruvOn` in each), which is where it belongs: the
  note is on the paper the shul hangs as well as in the message.
  1 תשרי, 15 ניסן and 15 תשרי can never be a Friday, so the first days always turn on the second
  day; the test is written the general way regardless, so the next reader is not left working out
  which of the two rules a given line is.
  In סוכות, `day2Friday` is a **different question** that used to be an alias of the עירוב one:
  whether יום ב' itself runs into Shabbos, which decides that its afternoon belongs to both days.
  The two agree only because 15 תשרי is never a Friday. Asked on its own now.
  Measured across תשפ"ה to תש"ף: sheet, message and the rule agree on every occasion of every year.
  The poster stays 816x1056 with nothing overflowing, checked with the longest heading the new rule
  can produce.
- **The room letters are the sheet's marks**: underlined is `d`, one star is `en`, two stars is
  `sh`, unmarked is `m`. Confirmed against the shul's ערב יום כיפור message, which is
  `YK_TEXT.erevShacharis` mark for mark. The sent ערב סוכות message leaves the letter off its
  evening מנחה where every other sent message carries one, and this writes the letter: one
  character, and it is the one that makes every message on the page say the room the same way.
- **ערב שביעי של פסח has the shape of an Erev Shabbos message**, not of the other yom tov ones,
  and its title says so: "Erev P' Shevii Shel Pesach". חול המועד is a weekday, so that evening
  carries the three early מנחה and פלג מנינים a Friday carries, and the sheet prints them for that
  reason. `ytEarlyLines` writes them with the same wording `erevShabbosText` uses, naming each פלג
  off the room its מנין is in: עזרת נשים is פלג מ"א 72 and takes a bare "Plag" with no comma,
  למטה is מ"א, the main בית מדרש is גר"א.
  **The three "(Mariv ...)" the sent message has are not built.** An ערב יום טוב has a מעריב after
  each early מנחה where an ערב שבת cannot, and the sent message puts all three exactly ten minutes
  after their פלג. This worked them out from the printed פלג for a while and should not have: they
  are on no board and no sheet, so there is nothing to read them off. If those מנינים are real they
  belong on the פסח sheet, and then the message reads them off it like everything else.
  **That sent message and the sheet disagree by a day**, measured: its 5:51/6:06, 6:27/6:42 and
  6:47/7:02 are 6 April 2026's פלג times exactly, while ערב שביעי was the 7th, whose are
  5:52/6:07, 6:28/6:43 and 6:48/7:03. Its own הדלקת נרות, 7:09, is the 7th's (the 6th is 7:08), so
  the message mixes two days and the candle line is the one that is right. The sheet is kept.
- Built so far: ערב ראש השנה, ערב יום כיפור, ערב סוכות, ערב שמיני עצרת, ערב פסח,
  ערב שביעי של פסח, and the two ותיקין announcements. Each is measured against the shul's own sent message before it is called done,
  line for line. A sheet that carries the same `calc` on several nights (פסח and סוכות both open
  every night of yom tov with a הדלקת נרות) is read with `ytFirst`, which takes the first, since
  the ערב block prints before the day blocks.
- **The weekly message** (`js/week-text.js`) is the one that goes out on a Sunday for the week
  ahead, "Week of P' Ki Seitzei", and it is **the Weekday chart's three columns**: שחרית off
  `WEEKDAY_SHACHARIS`, which is what the chart prints as its own merged cell, then the chart's
  מנחה column C and מעריב column B. Overrides from a saved Weekday chart are laid over where one covers the week,
  so a cell corrected by hand reaches the message; most weeks have none, since this page computes
  its weeks. `mergeRow` throws on a null sheet, so the merge is guarded rather than always run.
  **Its weeks are the Weekday chart's own list** (`computeWeekdayWeeks`), not the Shabbos charts'.
  That is the difference between a week having a message and not: a week whose Shabbos is yom tov
  has no parsha and so is no row on a Shabbos chart, while its Sunday through Thursday are ordinary
  days the shul davens and the Weekday chart prints. Read off the Shabbos list, **the week of
  סוכות, of פסח, of שבועות and of ראש השנה had no message at all**, which the shul reported. Those
  weeks are named for the yom tov in them, the way the chart's own row is: "Week of Sukkos", and
  the "P'" goes in front of a parsha only.
  A full Chanuka week keeps the parsha: "Week of P' Miketz - Chanuka". Erev Shabbos messages
  add " - Chanuka" when Shabbos itself is during Chanuka, including before its first night.
  Both the upcoming and full-year views use that calendar rule.
  **The morning is not always the everyday שחרית**, and the shul asked why the message still said
  it was. Through the סליחות season the shul opens earlier and on the סליחות sheet's own lists, so
  `wkMornings` asks `weekdayMornings` in `posters/day.js`, which is the same question the week card
  and the week's One sheet ask: one line per schedule naming its days, and the everyday line under
  them only where some morning is still running it. Three views, one answer.
  Its window is its own: it goes up on the **Friday before** and comes down after the **Thursday**,
  asked for, since from the Friday the Erev Shabbos message is the one being sent. The two ends
  meet, so there is exactly one weekly message on the page on any day: measured over 400 days, 391
  with exactly one, 9 with none (the weeks inside סוכות and פסח, which have no weekday row at all)
  and 2 with two, where the short run-up week before פסח starts before the week in front of it ends.
  Three things the sent messages have that no chart does, and which are therefore not built: a
  **7:10 and an 8:10 בעזרת נשים** in the שחרית, and a **T"T beside the 10:20 מעריב**. Same answer as
  the ROSH CHODESH line's own T"T and its 6:50 בעזרת נשים.
  Measured against the shul's own sent messages: the week of ראש השנה תשפ"ז is their Selichos line
  time for time, 6:35 on the two קריאת התורה mornings and 6:40 on the rest, which is what their
  "6:40(m&t6:35)" says; the week of שבועות is their שחרית time for time. Where a מנחה or מעריב
  differs from what they sent (6:55 against their 7:00 that week), the chart is what is kept.
- **The fast day messages** (`js/taanis-text.js`). צום גדליה and עשרה בטבת read their full
  schedules from their own posters. The remaining public fasts carry **the morning and nothing
  else**, which is the ר"ח / בה"ב / תענית list out of Settings, the second schedule the wall chart
  prints, and their sent messages carry it time for time. Their מנחה and מעריב are on no board: a
  fast afternoon is not the everyday one (the sent תענית אסתר runs 4:45, 5:10 and 5:15 after the
  chart's own list ends) and מעריב is at the end of the fast, so those two lines are left out rather
  than invented and whoever sends it adds them in the box. The page carried צום גדליה alone at
  first, for fear a message missing two lines is worse than none; **the shul asked for the rest**, a
  switch called Taanis over one message a year being a switch over nothing. When a fast gets a sheet
  of its own, its message reads the other two lines off it the way צום גדליה does.
  **יום כפור and תשעה באב are not there**: neither runs that schedule and the calendar leaves them
  out of the same list for the same reason (`specialDaysInWeek`).
  **The morning is called what the sheet calls it, סליחות**, asked for: the congregation's own
  "what is on next" card reads that same block and says סליחות, and the board, the phone and the
  message have to say one word. The label is read off the block's heading rather than typed into
  the message, and the two names that block can carry are spelled in English there. This is the one
  place the message does not follow the three sent ones, which say "Shacharis": those are for the
  three fasts with no sheet.
  **שקיעה is on it, asked for on every fast message**, between מנחה and מעריב where the sheet sets
  it, and it is the one line here that none of the three sent fast messages carries. Read off the
  sheet's own note rather than worked out again, and written without a room letter, for the reason
  חצות and הדלקת נרות carry none: a letter says which בית מדרש a מנין is in, and a זמן is not one.
  "Shkia" is the shul's own English for it, from their Shabbos message of 1 August 2025.
- **שבועות has no computed sheet**, so its message cannot be built yet. The shul is building that
  schedule, and the Rav's drasha will be on it, so the message reads it off there like every other
  line rather than carrying a time of its own.
- The shul is feeding these over time as they send them. Each new one is a builder plus an
  entry in `renderTexts`.

The BHB messages (`js/behab-text.js`) read the existing BHB Shacharis handout for
each of the three mornings after Sukkos and after Pesach. The first four chart
minyanim say Behab; list the remaining three below "The following will NOT be saying
Selichos". Keep the chart's times and
room marks, including `sh` for its 7:35 hall minyan, rather than the older message's
extra 6:50 minyan or different room wording. Carry the 6:40 Selichos-before-Shacharis
note only on that morning's qualifying date, using the handout's `selichosDays`
metadata. The message computes no zman. Use Tomorrow Behab for the message sent
the night before, and Today Behab on the actual date. Each morning has its own card
in the existing four-day window and a separate Behab filter in the year view.
Past mornings disappear from both views. Preserve editable text, copying the edited
content, rebuilding fresh text on refresh, and the standalone Messages page without
links or a PIN. `tests/behab-text.mjs` verifies both annual rounds across 51 years
and date-specific notes; `tests/behab-text-page.cjs` covers actual mobile/desktop
cards, date windows, filtering, editing and copying.

## The PIN on the admin

`/admin/` asks for four digits before it draws anything, remembered on that device for three
days in `zmanim-admin-unlock`. See `js/ui/lock.js`, which also says what it is worth: it
turns away somebody who guessed the address, and it is not security, because the check runs
in the reader's browser. The PIN itself is not in the source, only a salted SHA-256 of it.

**Any browser test of the admin has to set that key**, next to the app state and before the
reload, or the tab never renders and a check comes back empty rather than failing:

```js
localStorage.setItem('zmanim-admin-unlock', JSON.stringify({ at: Date.now() }));
```

It is off where `crypto.subtle` is not there to check an answer with, which is the offline
copy on `file://` and an admin served over plain http.

**The PIN is not a secret and the shul knows it.** The number is in the message of an
orphaned commit (`3da0493`), which GitHub keeps reachable by SHA forever, and in any case a
salted SHA-256 of four digits is ten thousand guesses: the whole space was searched against
the shipped hash in 0.004 seconds. This was put to the shul with both facts and the answer
was that it does not really have to be hidden. So do not raise it again, and do not quietly
"harden" it. Behind it is one browser's own localStorage and nothing else.

## Seats chart scrolling

Seats has a browser-specific home redirect in `js/seats/access.js`. Match only the
saved Seats sign-in/profile hashes listed there, including legacy or expired saved
profiles, or a matching successful new Seats sign-in. Remember the matching hash
in its own browser key so sign-out does not remove the redirect. Redirect with
`location.replace('/')` before opening the tool. Do not inspect chart names,
last-editor metadata, seat assignments, or yahrzeit identities for this decision.
Keep target names out of public source, and preserve local charts, backups and
existing sessions. Removing a hash from the policy restores those browsers.
This is a browser convenience restriction, not server authorization: clearing
browser data or using another identity/browser can bypass it. Seats still uses
the existing shared PIN. Do not describe this as reliable account revocation.
`tests/seats-access.mjs` and `tests/seats-access.cjs` use synthetic profile policies
to check matching, persistence, redirects before chart reads, other organizers,
failed/successful sign-ins and preserved files. Retain the regular session checks.

Seats home prioritizes updating existing charts. View saved charts comes first
and uses the prominent navy style; Create new chart is the secondary white action.
The Saved charts folder keeps compact list rows with matching navy and gold
styling. Its close button stays visible at the top while scrolling long folders.

Seat numbers are omitted from the chart and printouts. **Open seats** shows
**Open** only in unassigned, unblocked table seats; off leaves them blank. This
display choice is remembered separately for each chart on this device, outside
shared chart data, with new charts off. It works with Initials, Reserved and
Room design in both print styles. Keep accessible seat positions and editor
navigation labels. The Rav always displays **Rav** and has no seat editor,
assignment target or editable label. Its fixed place is excluded from the Room
layout seat total and seated count. The current room shows 171 usable table seats;
available seats already exclude the Rav. Skip it in Tab navigation and seat-picker
lists. Retain any legacy Rav name, assignment and object label in stored data;
do not clear them as a migration. The existing room footprint is retained.
`tests/seats-open-seats.cjs` verifies these controls, both print paths, phone and
desktop views, independent preferences and unchanged stored assignments.

**Table numbers** shows or hides table labels such as A1 and B2 on the chart,
native printouts and CMYK PDFs. Labels are shown by default. Remember this display
choice independently for each chart on this device, outside shared chart data.
Keep the Rav label, accessible seat/table names, editing controls and alphabetical
list table names available when chart labels are hidden. Never renumber tables or
change saved names, assignments or geometry for this preference.

The regular Color chart uses warm cream (#fbf5e8) tabletops and cool pale gray
(#f1f3f4) for the bookcases, bimah, amud and Aron Kodesh. The Rav station follows
the tables' color and their tabletop material in illustrated Room design. Custom
bookcase label backgrounds share their fixture fill. Black & white stays white.
These flat fills are independent of the illustrated Room design materials.

Regular chairs use the same rounded outline as Room design, with no illustrated
fill, piping or shadow. Keep table and Rav chair proportions on fixed and Auto fit
paper, including Legal, while tables still spread across the printable width.
Center the paper correction on each chair so it stays aligned with its seat.
Preserve saved geometry, assignments and pillar-blocked chair positions.

Room design is a display switch remembered separately for each chart on this
device, outside shared chart data. New charts start with it off. Resolve the
choice from the active chart on every render and print, including folder opens,
Back/Forward and reloads. Migrate the old device-wide flag only to the previously
active chart, once; never use it as a fallback for other charts. Keep independent
storage keys so another tab cannot overwrite other charts' choices.
With Color selected it uses light
tables with dark names and subtle wood edges. Keep wood and burgundy as small
accents drawn from the room photos, not a dark brown fill across the tables.
Tables have a pale ivory, realistic fine-grain surface from
assets/seats/light-tabletop-v1.png. Keep the texture subtle and the tables light,
with at least 4.5:1 contrast for names and Open labels. The grain spans
the entire tabletop with no separate name backgrounds. Retain the existing
table edges, outlines and shadows. The texture ships offline and printing waits
for it to load. Bookcases keep their previous light appearance.
Aron Kodesh uses a transparent photo-based illustration from the
user's room photos, clipped from assets/seats/room-fixtures-photo-v1.png. The bimah
uses assets/seats/bimah-two-panel-photo-v2.png, with two equal front sections,
a lower rectangular silhouette, and clean clear glass without reflected ceiling
lights or cloudy glare. Its picture is 25% narrower than the original wide
three-section illustration; preserve its natural
proportions and center. The amud uses assets/seats/amud-front-photo-v1.png,
a straight-on view with level front edges and no visible side panel, matching
the other fixtures. Keep
natural image proportions, with no people or invented inscriptions. The crown's
top is a plain round gold bead, using the small clipped correction from
assets/seats/aron-crown-round-v1.png; do not restore the cross-like finial.
Omit visible Aron Kodesh, bimah and amud captions in every chart and print style; retain
their saved object names and accessible labels. Fixture pictures stay clear of
seat names. The approved straight-on amud retains its current size and follows
the covered lectern visible in front of the Aron. Saved footprints stay unchanged.
Shelves have molded cornices and plinths around inward-facing dark books with
red, blue, green and off-white spine labels, grouped like the sets in the photos.
Keep the existing light bookcase frames and pale shelf interiors.
The open front and lower spine labels face the room; the cabinet back faces the
wall. The unrotated shelf elevation opens along local +y, not -y. Verify the
actual book bases and labels, not just the shelf's direction attribute.
Keep the floor a very pale neutral gray, using #fafafa with only .08 opacity of
the original stone texture in
assets/seats/light-marble-floor-v1.png. Do not restore drawn marble-vein curves.
Grayscale the floor texture in both print styles so it has no beige or green cast
and its neutral raster pixels use only black ink in the CMYK file.
The stone swatch spans a centered 3 by 3 group of 2:1 rectangular tiles. Keep the
original photographic texture without mirrored repeats; the user preferred the
earlier, more natural floor. Grout is subtle neutral #e8e8e8 with .5-unit lines.
Keep the joints as separate sharp SVG paths, drawn
between the marble and the room furnishings, rather than inside the image pattern. Center one tile on both axes of SEATS_BOUNDS
so the cuts at opposite walls match. The texture ships offline and printing
waits for it to load. Saved fixture footprints and hit areas stay unchanged;
the tall Aron picture uses the clear
front margin above the wall. Printing keeps the normal chart view and full room
scale. Let the tall Aron overflow upward into the existing empty center header,
clear of the top-left minyan logo; do not reserve extra room height or shrink it.
Keep the whole picture inside the printable page, clear of seat names, and
preserve its proportions on fixed-size and auto-fit printouts. The asset must
ship offline too.
Assigned seat names retain the approved Liberation Serif letter shapes with a
very slight weight increase. The Seats Serif face has weight 450 and strengthens
the original outlines by just 0.004em. `scripts/build-seats-name-font.py` generates
the renamed OFL derivative from the shipped regular font using FreeType, keeping
all advance widths, glyph order, Unicode mappings and hinting. Its WOFF2 serves
the screen/native print; its matching TTF embeds as SeatsNames in RGB/CMYK PDFs.
Render the stronger outlines directly from the font so native PDFs keep a single
selectable text layer. The original serif faces remain for other lettering.
Load the name face before starting the editor so canvas fitting and the first
visible names use the same metrics. Keep the existing size, spacing and fitting.
Fixed Legal printouts may fit names up to 16 diagram units instead of the normal
13, using the actual wider seat width and the same shared-size/long-name fitting.
Auto fit can grow assigned names uniformly on wider paper by up to 16/13, with
shared and per-name line-height limits to keep them inside their seats. Apply
this proportional growth only to the assigned-name lettering wrapper, preserving
the existing horizontal paper correction. Keep normal Letter sizes, editing text,
table labels, Open labels and fixture captions unchanged. Check actual native
Legal and Auto fit PDFs for larger names, uniform sizing and full character bounds.
Measure their wrapping and shared font size with the same name face so long
English and Hebrew names stay within their seats. Keep Open labels and fixture
captions at their existing weights. Preserve stored names, assignments and room
geometry when changing this display style.
Names and empty seats share one continuous table background in every chart style,
with Room design on or off. Keep seat fills transparent for assigned names,
hover, editing, drop targets and remote reservations; use outlines for those
interaction states so names never recolor the tabletop. Black & white uses the
same complete room design with marble, table grain and detailed bookcases.
The Aron Kodesh, bimah and amud use light outline sketches derived from their
original photos, with light gray interiors and defined pencil details instead of
solid dark fills. Use a paper tone around #e6e6e6 and slightly stronger gray lines
so the fixtures stand apart from the marble without looking like white cutouts.
Keep the existing detail, shapes and sizes. Preserve their
exact silhouettes, proportions and corrected
round crown tip. Apply the sketch filter to each combined picture; do not stack
another image grayscale filter inside it. Color keeps the original photographs,
with a shared sRGB tone lift (RGB slope .55, intercept .4, alpha unchanged) on
each combined photo and crown correction so the three fixtures print lighter.
Keep this same treatment in the screen preview, native print and CMYK PDF.
Convert vector paint to neutral grays and filter only raster artwork so printed
names and shelf details stay sharp. Both
styles wait for the artwork before printing. Turning the switch off restores
the original art.
Do not change chart geometry, names, assignments or saved-chart dates for this
display preference. Keep separate SVG paint IDs for screen and print.
`tests/seats-room-design-choice.mjs` checks isolation, migration and storage failure.
`tests/seats-room-design.cjs` checks both styles, phone/desktop, native PDFs,
contained books, uniform seat backgrounds and unchanged chart data.

The chart's **Header & footer** section below the print settings edits per-chart
`printHeader` (80 characters) and `printFooter` (240 characters). Starting wording
is **First Draft** at the top right and **Anyone who would like a seat should
speak to the Gabbaim.** below the room. Missing fields show that wording without
rewriting legacy chart data; empty strings hide the corresponding note. Custom
notes save, copy, restore and sync with the chart, independently of seats. Keep
the header clear of the center Aron and the left minyan wordmark. Wrap notes on
paper, reserving only the footer height actually needed; blank footers restore
the original room print area. Both native and CMYK chart printing use the same
note layout. Commit focused note inputs before printing or leaving. Shared field
patches use explicit nulls for missing notes so new wording can be undone back
to the legacy state. Deploy the updated shared service before the new client.
`tests/seats-print-notes.mjs` and `tests/seats-print-notes.cjs` cover storage,
concurrent merging, immediate printing, wrapping and unchanged assignments.

Seats **Print / PDF** offers **PDF colors: CMYK / Standard (RGB)** for both the
chart and alphabetical name list. Paper, Style, PDF colors, Header & footer,
Printer dialog and Convert saved PDF belong inside one collapsed **Print options**
dropdown. Keep the main Print / PDF action visible. The dropdown stays open and
retains focus/scroll when its settings change, but starts closed on a new page.
Keep CMYK as the default. Remember the choice
per chart on this device, outside shared chart data, so it cannot change another
organizer's printing preference or saved-chart dates. Both formats use the same
layout, embedded Hebrew/Latin fonts, vector text/rules and lossless 1200 dpi tiled
artwork. Name downloaded files with -CMYK.pdf or -RGB.pdf, and identify the selected
format in progress, ready and error messages. Standard RGB exports must work without
fetching Little CMS or the CMYK profile and must contain RGB artwork and transparency
groups, without a CMYK output intent. Keep both choices visible on phone and desktop.
`js/seats/cmyk-pdf.js` shares the PDF writer, fonts and tiling between both formats.
The CMYK option uses Little CMS with the embedded
FOGRA39L Coated output profile and a 300% total ink limit. Neutral grays and the
Black & white option use only K. Keep all page artwork in DeviceCMYK and all
vector colors in CMYK or gray, with no silent RGB fallback. Text stays selectable and
uses embedded Hebrew/Latin fonts. Keep logical Unicode input and visual PDF glyph
ordering so Hebrew words print in the correct direction. All chart print lettering
uses solid black, including Color, so small names do not require screened navy
toner. Flat-room structural outlines also use solid black in native, RGB and CMYK
printing. Keep each outline as one vector path and use only K for CMYK strokes,
preventing colored fringes on paper. Preserve cream and gray fixture fills and the
editing preview's colors. Keep the subtly strengthened serif seat names and fitting;
other lettering retains its current fonts and weights. The editing preview retains its existing
colors. Plain seating charts and alphabetical lists remain
fully vector, including their table outlines, fills, pillar hatching and rules.
Photos and surface textures are sampled at 1200 dpi in small tiles to bound
phone memory. Tile joints stay vector between the marble and furnishings. Use
CMYK transparency blending and grayscale soft masks for the furniture overlay
so grout stays hidden under tables, chairs and fixtures. Keep the existing room geometry and fixture
proportions. `js/seats/pdf-pages.js` captures the current SVG appearance, including
initials, Reserved and per-chart Room design, without changing saved names or
assignments. The name list keeps names unique and table labels grouped, wraps
long cells and paginates between rows.
Auto fit opens the native printer dialog from the main Print / PDF action and
fills the paper chosen there, including Legal. Its color control reads Printer
managed and is disabled; native printing cannot promise a CMYK file. Remember
the RGB/CMYK choice for when a fixed paper is selected again. Never silently
generate a Letter-sized PDF for Auto fit. Fixed-size
PDFs use Letter for Letter, 14 x 8.5 landscape for Legal, and 17 x 11
landscape for Tabloid. Legal is remembered per chart on this device outside chart
data, using the same display-choice storage as the PDF colors option. Older shared
services normalize unknown paper values to Letter, so never send a Legal paper
patch to them. The effective paper choice must drive the preview's print SVG,
native @page dimensions, footer/header fitting and both RGB/CMYK PDF page sizes.
Switching back to the chart's existing paper must also refresh that geometry.
Keep the usual shared paper behavior for Auto fit, Letter and Tabloid. Retain the original
browser printing under **Print options > Printer dialog**, and on the name-list page, for
custom printer paper. That legacy browser path cannot guarantee a CMYK file.
New tabs open directly from the click for phone compatibility, falling back to a
named download if blocked. Failures remain visible and retryable; never silently
substitute an RGB browser printout for a failed CMYK export.
The printing libraries in `vendor/cmyk/` and fonts/profile in `assets/print/` are
self-hosted and loaded only on export. Keep all license notices. No names or chart
data are uploaded for conversion. This is a CMYK PDF, not a claim of PDF/X
conformance or an exact match to an unspecified printer's paper and inks.
`tests/seats-cmyk-pdf.cjs` preflights the actual PDF image channels, vector operators,
embedded ICC profile, ink coverage, searchable Hebrew/Latin text, page dimensions,
roster pagination, phone/desktop output, failure/retry and blocked-popup downloads.


Seat edit selections expire after 30 minutes, without changing an assigned name
or saving unfinished typing. Connection heartbeats, repeated reservation messages
and reconnecting the same page must not extend its deadline. The editor closes
and keeps unfinished text on that page for reselecting the seat, retaining its
original saved-name snapshot so a newer assignment still requires conflict review.
The service independently ignores expired reservations, including legacy sockets
without a deadline. Old clients cannot automatically reclaim an expired selection
until they clear it or change seats. Keep anonymous seat protection and no viewer
list. `tests/seats-reservations.mjs` and `tests/seats-reservation-timeout.cjs` cover
the exact deadline, stale clients, two-device release and unfinished drafts.

The chart status box and Saved charts rows show the organizer who last assigned
a name to a seat. Later renames, room edits, name-list imports, restores and
opening a chart must not replace that attribution. Keep the normal creation and
last-edit dates in the saved list. Chart change history displays only added seat
assignments with their organizer and timestamp, including only seat lines within
mixed edits. Skip history pages containing only unrelated edits automatically.
Keep the complete underlying audit records intact for recovery and backups.
Use the existing paginated history API so this works with the deployed service.
Never substitute its generic updatedBy field when seat history is unknown.
`tests/seats-seat-activity.mjs`, `tests/seats-records.mjs` and the sharing browser
checks cover attribution, older pages of history and later edits by another actor.

The full-width Seats chart grows down the website page on desktop. Scroll the page
to reach its back rows at the same readable size. Do not restore a viewport-height
chart box with its own vertical scrollbar. The names sidebar stays sticky and
uses its natural content height, capped by the full viewport. Do not size it from
its initial page offset, which leaves a short scrolling box after page scrolling.
Short or empty lists show their controls without an inner scrollbar. Long name
lists may scroll independently. Horizontal chart panning still contains zoomed charts, and
Whole chart remains an optional small overview. Seat dragging near the viewport's
top or bottom scrolls the page. A diagram edge in the middle of the viewport must
not move the page during a seat drag. `tests/seats-desktop.cjs` checks page wheel scrolling,
back-row reachability, retained chart width, drag autoscroll and actual print PDFs.
The editor uses the same navy and gold style as Seats home and Saved charts, with
an editable chart name, inline saved status, grouped print and chart controls, and
a natural-height People panel. Keep Save available for linked charts as well as
drafts. Display switches retain their full accessible names; their shorter visible
labels do not change stored names, room geometry, assignments or printed content.
The bimah and every pillar draw square artwork centered within their saved
footprints, without migrating positions or changing assignments. Like the Rav's
shtender and amud, their print surfaces undo the chart's horizontal paper-fitting
stretch. Verify squares in actual native PDFs across the supported paper sizes.
Reserved instead of names is a device-only display switch beside Initials + last
name, remembered in `lakewood-commons-seats-print-reserved`. It replaces every
occupied chart seat, including the Rav, with Reserved on both the page and paper
so the organizer can see the print labels before printing. Empty-seat numbers,
the People list, seat editor, stored people, shared history, backups and seating-list
exports remain unchanged. Both display fitting and print fitting check the actual
Reserved text when this switch is on. Switching it off restores the chosen full-name
or initials display.

## Verify before you call it done

Generate a sheet and check: all pages 816px, rows equal within a page, interleaved order,
the דרשה afternoon built (מצורע/הגדול in a חורף sheet and האזינו/שובה in a קיץ one both
read as three lines: times, then a דרשה line, then times), no console errors,
no horizontal overflow at 375px on every screen, and the live hash matches after deploy.

If you touched the congregation site's routing, also check `/week/`, `/chart/` and
`/donate/` load directly, the old `/#week` style links still land, back and forward work,
and every page still reads with JavaScript off. And remember that the three-tap unlock is
in memory: it survives tapping the links, which stay in one document, and is meant to be
lost on a reload. A test that navigates with `page.goto` between pages reloads and will
see the lock back on.

## Two things to know about the user

They test on an Android phone as well as a desktop, so mobile is not an afterthought.
And they are direct: if they say a fix did not work, believe them and go measure, rather
than re-explaining why it should have.


Calendar refinements approved November 21, 2026: Lechaim notices are excluded from
calendar entries, including legacy custom Lechaim records; keep original messages.
Day details and grid events sort by known start time across categories, earliest
first. Untimed entries follow, with category/title used only to break ties.
The congregation month heading is plain text with no month chooser, since only the
three allowed months are available. Arrows, swipes and horizontal scrolling retain
the selected day number and clamp short months; keep the preferred day when moving
back to a longer month. An explicit date selection or Today resets that preference.

Calendar phone reminder buttons are removed from day details, individual events,
the admin toolbar and Calendar options. Keep the separate Messages alerts control
and the optional Google Calendar connection. Existing server registrations and
message alert delivery are not changed by this interface removal.

The Google Calendar connection has a public privacy notice at
`/privacy/google-calendar/`, linked from the Google Calendar connection dialog.
The owner removed its link from the public Info panel. Keep the notice itself
readable without JavaScript or sign-in. Its wording
must match the existing app-created-calendar scope, encrypted authorization,
Cloudflare processing, cleanup and retention behavior. Publishing or materially
changing this notice requires the owner's review. Do not substitute a placeholder
privacy URL in Google Auth Platform.

Google calendar-list styling is optional. A rejected color/default-reminder request
must not stop saved event sync or tell a member to reconnect. Back off that optional
request for an hour, while preserving normal event authorization failures and the
existing app-created calendar. Do not expand OAuth scopes to repair appearance.

Messages display their original incoming wording, spelling, capitalization and
paragraph breaks as escaped plain text. Never apply calendar wording or inferred
emphasis to the message feed. Saved calendar entries also display their original
information without automatic wording, emphasis or time changes. Google export
keeps the saved title, details and time for manual and legacy imported entries.

All signed-in calendar roles use the congregation calendar's grid, sizing and
navigation. Visual layout must stay separate from reader permissions: owners still
see private admin information and editors still edit only their own events.
Managers keep Messages and Scheduled messages together on the visible toolbar.
Adding events, choosing a month, account access, role previews, Google settings,
review controls and sign-out belong under Calendar options (the three dots).
Keep the original device-only preview and backup behavior when no service is set.


## Reliability and accessibility audit, December23,2026

Keep verified active tools and in-memory drafts through transient account-check failures and unrelated fresh grant/name/non-owner-label changes; no stale new-tool openings or background preparation. Clear on identity/owner-authority change, selected-scope loss,401/403, invalid identity or session expiry. Passive daily stale-page refresh defers throughout My tools. Explicit navigation keeps its existing draft guard.

Public in-document links focus the destination heading/main only after successful explicit navigation, with preventScroll. Logical Back/Home can carry one-shot approved focus intent; hydration, background updates and ordinary browser history do not steal focus. The Home next-minyan text ink is #946f1e on its measured white card only; preserve all fonts, room weights, geometry and urgent-red states. The filter-recovery textarea has an accessible name. Offline help must not describe retired browser publishing.

Use combineAbortSignals and awaitWithSignal from js/abort-signals.js for shared-request cancellation. Capture an API actor before waiting for settings and never apply an old response or401 to a different current account. Shared validated account settings have a10-second full-body deadline; read-only public tables/settings/catalog reads have20seconds. Failed shared promises clear for retry, and a canceled waiter never cancels another waiter's shared fetch. Table cache requires valid headers/rows. Published settings share raw input in flight only; do not cache per-date chart results or suppress later revalidation. Preserve HTML-filter diagnosis, caller-specific404 behavior and offline table inlining. Do not apply these short deadlines or automatic retries indiscriminately to streaming audio, exports or non-idempotent mutations.

Lecture catalog errors provide Try again for settings, failed/invalid catalog and deadline failures without duplicating player listeners or replacing the audio element. Moves never change destination publication or unrelated recordings, and retain individual flags, revision checks, IDs and Drive sync preservation. Destination choices show Published/Unpublished and exact final public/hidden counts from current draft flags plus missing state; use Move N recordings for mixed selections. Release the backend first. The Pages deployment workflow waits for the deployed service to advertise lectureMovePublication:1 before publishing the updated frontend. This is deployment ordering, not a client-side runtime capability check.

Regression tools are pinned under worker/calendar and tests; the PR-only review-checks workflow has no production credentials or deployment step. Browser test portability uses CHROME_BIN and TEST_ARTIFACT_ROOT, with BROWSER_ENGINE for cross-engine recovery checks. Keep the new abort/config/public-data, active-draft, navigation/accessibility and lecture-move regressions. The full home-tools.cjs integration suite requires SHUL_TV_SOURCE pointing to a built feature/tv-display checkout; review CI prepares that real source with the candidate canonical schedule, rather than testing against missing TV pages. The audit report explicitly distinguishes current reproduced defects, test-fixture drift, deferred architecture work and hardware/browser limitations.
