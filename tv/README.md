## Private Shul Screen View

The owner's current rule supersedes earlier public/offline-screen notes below.
`/tv/` requires a shared shul login with the `tv` permission. All screen data routes,
including the former `/api/display/public` and `/api/display/offline`, check that
permission on the server. `/tv/api/public` and `/tv/api/offline` use the same check.
The HTML shell offers sign-in and contains no screen content before verification.

The old public IndexedDB snapshot and shell service worker are retired and cleared.
The retirement worker updates already open public screens. New screen content stays
in memory, bound to its validated account token and server-issued session expiry.
Sign-out, account changes and revoked access clear the displayed content. A running,
authorized screen can continue through a brief outage, but a fresh offline visit
cannot reopen a stored public snapshot. Existing screen records and layouts stay intact.

## Shared shul login

`/tv/controls/` opens the editor with the same account used for Shul Updates.
The owner grants its `tv` permission under People & access. Every protected request
under `/tv/controls/api/admin/` checks the opaque account token with the existing
calendar service over HTTPS. Tokens, expiry and permission flags are never trusted
from browser storage alone. Revoking the switch blocks the same active token.

The TV and account services are hosted in separate Cloudflare accounts, so no
cross-account service binding is used. Existing Cloudflare Access admin routes and
the established admin routes retain their current behavior. Shared-login users change
account grants in Shul Updates; this entry cannot edit the legacy TV permission table.
The public screen's offline cache must never store this editor or its private APIs.
`tests/shul-account.test.mjs` covers server checks and revocation. The main checkout's
`tests/account-tv-browser.cjs`, with SHUL_TV_SOURCE pointing here, exercises the real
account service and TV database together.

# TV display

Implemented on `feature/tv-display` and deployed. The public screen is `/tv/`; the old `/display/` page is removed (HTTP 410, no redirect). A retirement service worker clears only the old screen's offline cache on its next update. Admin and API paths remain unchanged. The original setup instructions below describe initial provisioning; do not recreate existing production resources.

## Routes and workflow

| Route | Purpose |
| --- | --- |
| `/tv/` | Public 16:9 TV screen |
| `/tv3/` | Daily schedule design with explicit rooms and rotating notices |
| `/admin/display/` | Server-protected dashboard, editors, future and unsaved previews, permissions |
| `/api/display/public` | Public projection of currently published content and applicable schedules |
| `/api/display/admin/*` | Authenticated administration APIs |
| `/display-assets/*` | Display/admin scripts, styles and the existing Hebrew font |

The existing main admin has a **Manage TV Display** navigation link. Its existing browser PIN is not sufficient authorization for the new APIs. The new server uses the Cloudflare Access JWT verification pattern already used by the private community calendar. The existing static website has no server-side capability table to reuse, so display capabilities are stored in its own D1 table.

### TV3 daily layout

`/tv3/` is a separate 1920 x 1080 design. The large next-minyan banner follows the
existing dated events and five-minute retention. Three prayer columns show today's
complete minyan lists, with explicit Hebrew room names, softened past times and a
highlight for the current or next minyan. Daily zmanim retain seconds in smaller type.
Dense services use numbered 25-second pages so the font size stays readable.

The bottom band rotates one active announcement or dedication at a time. Long text
continues on numbered parts, preserving the full message and contact information.
Refreshes retain the current card, and expiry is evaluated on each clock tick. The
same saved light/dark appearance applies. The client reads the existing public seed,
shared calendar and offline cache; it adds no calculations or private API calls.
The original `/tv/` screen and its editor stay on their existing renderer.

Build with `npm run build`. Run `node tests/tv3-browser.mjs` with Playwright available
and Chrome installed, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to another installed
Chromium. The test covers real daily schedules, special days, both themes, text bounds,
complete pagination, current-minyan retention, expiration, escaped input, scaling and
calendar advancement while the network is unavailable. It writes no production data.

The existing production `/tv*` route covers `/tv3/`; no new route, database migration,
permission or environment variable is required. Publish using the existing production
Worker configuration and bindings, never the placeholder `wrangler.jsonc`. This layout
has been verified locally; production deployment requires that account's connection.

1. Add an announcement or פרנס היום, or choose **Manage display schedules**.
2. Enter content and exact New York start/end times. Templates and timing shortcuts reduce typing.
3. Save a draft, inspect the actual screen in **Preview**, or **Publish**.
4. Find saved items in Showing now, Scheduled, Drafts, Expired, Hidden or Archive. Search title, internal name or sponsor.
5. Edit, duplicate, hide immediately or archive. A duplicate is an unpublished draft with its display dates cleared. Sponsorship dates are also cleared. Schedule applicable dates remain as a starting point, but activation dates must be reviewed and set again.

Publishing a text announcement never changes a schedule. Expiration does not delete anything. Archive requires confirmation and keeps the record.

## Local setup

Requires Node 24 (JSON import attributes), npm and a modern browser.

```powershell
cd tv
npm ci
npm run db:local
npm run dev
```

Open `http://127.0.0.1:8795/admin/display/` and `http://127.0.0.1:8795/tv/`.

The local config binds only to loopback and enables `local-admin`. It is deliberately separate from production. Do not deploy `wrangler.local.jsonc`, expose the local server to the internet, or set `LOCAL_DEVELOPMENT=true` online. Local D1 persists in `tv/.wrangler/state`, independent of cookies and browser storage.

```powershell
npm test
npm run build
npx wrangler deploy --dry-run --config wrangler.jsonc --outdir test-results/worker-bundle
```

The last command only bundles locally. It does not deploy.

Browser verification uses Playwright with installed Chrome. If Playwright is not already available in the development environment, install it separately with `npm install --no-save --package-lock=false playwright`, then run `npm run test:browser`. Tests are local-only, create clearly labeled development fixtures, and archive them afterward. `DISPLAY_TEST_URL` can select another loopback port. Do not point these mutation tests at a live site.

## Production configuration, for the later deployment review

No production database, routes, Access application, or Worker deployment was made in this task. The checked-in `wrangler.jsonc` intentionally contains a placeholder database ID and empty sign-in settings. Administration fails closed until configured.

1. Review the site changes and TV screenshots first.
2. Create a D1 database and set its ID in a private copy named `wrangler.production.jsonc`. Keep the binding name `DB` and migrations directory `migrations`.
3. Set the following variables in that config or the Worker environment:

| Variable | Value |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | Existing team's hostname such as `your-team.cloudflareaccess.com`, without `https://` |
| `ACCESS_AUD` | Audience from the Access application protecting this admin |
| `DISPLAY_ADMINS` | Comma-separated bootstrap full-admin emails. Initial authorized administrator: `cheskyshain@gmail.com` |
| `LOCAL_DEVELOPMENT` | Must be absent in production |

4. Protect both `/admin/display*` and `/api/display/admin/*` with Cloudflare Access under the same application's audience, using the existing organization's sign-in. Add only authorized admin emails to its policy. Additional display capabilities are granted inside the TV dashboard. Access admission alone does not grant management permissions.
5. Keep `/tv*`, `/display*`, `/display-assets/*`, and `/api/display/public` public. In particular, do not protect the entire `/api/display/*` tree with Access, because that would block the TV's read-only endpoint.
6. Route only these new paths to this Worker on the existing hostname:

```json
"routes": [
  { "pattern": "baismedrashoflakewoodcommons.org/tv*", "zone_name": "baismedrashoflakewoodcommons.org" },
  { "pattern": "baismedrashoflakewoodcommons.org/display*", "zone_name": "baismedrashoflakewoodcommons.org" },
  { "pattern": "baismedrashoflakewoodcommons.org/admin/display*", "zone_name": "baismedrashoflakewoodcommons.org" },
  { "pattern": "baismedrashoflakewoodcommons.org/api/display/*", "zone_name": "baismedrashoflakewoodcommons.org" }
]
```

`/display*` includes the display assets. Leave the existing Pages origin and every other route in place. Do not assign a catch-all custom domain to this Worker. The main website's navigation update and the TV Worker should be released together after review.

7. After explicit deployment approval, run the two migrations against the production D1 binding, build assets, then deploy the reviewed config. These are the commands for that later step, **not commands already executed**:

```powershell
npx wrangler d1 migrations apply shul-display --remote --config wrangler.production.jsonc
npm run build
npx wrangler deploy --config wrangler.production.jsonc
```

Ensure that this hostname's Cloudflare zone is accessible to the deployment account before adding the routes. Zone/account access is a deployment prerequisite, not something this implementation changes. Review Worker CPU limits against the shared schedule calculations as part of staging; the local functional checks are not a Cloudflare production load test.

## Automatic deployments for the existing TV Worker

GitHub Actions runs `Deploy Shul View` on pushes to `feature/tv-display`. The workflow uses the `SHUL_VIEW_DEPLOY_TOKEN` repository secret. To set up or rotate that secret, open Cloudflare Workers & Pages > `shul-tv-display` > Settings > Builds and create an external CI/CD token scoped to this Worker. Save the value in GitHub under Settings > Secrets and variables > Actions.

The deploy uses the existing Worker routes, Access settings, and D1 database. Database migrations are a separate operation. After each deploy, the workflow checks that `/tv/` loads and the TV receives the congregation's published schedule.

Schedule code is also synchronized from the main website. The reusable shul-view
workflow checks out the exact main revision requested by the main-branch release
and copies its shared js/data/css/font/script dependencies into the temporary TV
build checkout. It does not overwrite tv/, database bindings, grants or saved screen
content. TV-branch pushes use the current main revision too. The main branch calls
this workflow whenever shared website dependencies change.

The browser and server embed the same source revision in their local-calculation
engine identifier. An already-open screen with an older engine rejects the newer
seed and uses the authenticated server projection instead of recalculating stale
times and rooms. Thus updates reach open screens on their normal 15-second refresh.
Fresh page loads use the updated local engine as well. Public settings continue to
refresh every minute independently. The source revision is published as nonprivate
build metadata at /display-assets/schedule-version.json and checked after deployment.

tests/congregation-source.test.mjs compares Asara's times and rooms with the current
website builder, including the approved downstairs 10:30 Maariv, both runtimes and
the actual board underline. tests/schedule-source-sync.test.mjs checks source
replacement, exact revisions and preservation of the separate TV application.

## Data and permissions

D1 migrations:

- `0001_display.sql`: content, capabilities, audit trail and visibility indexes.
- `0002_schedule_conflicts.sql`: transaction-level overlap protection, including concurrent saves. Distinct priorities can be reused when schedules do not overlap.

`display_items` holds a typed, validated payload plus structured UTC ISO timestamps, status, version, creator/editor identity and dates. Date-only sponsorship/applicable dates use `YYYY-MM-DD`. The API does not accept arbitrary saved JSON fields. The D1 JSON payload keeps the three editor shapes modular without three nearly identical lifecycle tables.

Capabilities can be combined:

- `full`: all display management plus permissions.
- `announcements`: announcement records only.
- `dedications`: פרנס היום records only.
- `schedules`: display schedule controls only.

Every mutation checks a verified Access JWT, server-stored permissions, same-origin submission, bounded JSON, allowed fields and record version. Concurrent edits return a conflict instead of overwriting another admin. Mutations and capability changes are audited. Hidden, archived and draft records are excluded from the public projection. Anonymous sponsor names, internal names, editor emails and audit details never appear in the public response. Entered text is escaped, not rendered as HTML.

## Schedule source of truth

`src/schedules.js` imports the site's actual calculation modules and `data/published.json`. It calls the same automatic chart builder, existing special-day posters, location conventions, candle-lighting and Hebrew calendar/solar functions. It contains no copied minyan-time lists.

The initial configurable special sources are the existing Rosh Hashana, Yom Kippur, Sukkos, Pesach and Tzom Gedalia builders. Their Hebrew-year date ranges are generated from the source. Normal holiday precedence is automatic, even with no display control records.

A display schedule control stores its name, source, applicable civil dates, optional advertising start, main activation/resume timestamps, affected portion, priority, and overlap acknowledgement. Higher priority wins for overlapping portions. **All portions provided by this source** preserves normal portions missing from a partial poster, such as the afternoon after Yom Kippur. Changing an advertisement's start does not change its applicable dates.

The existing code does not provide complete Tisha B'Av-day or Shavuos schedules. Those days show an explicit confirmation notice rather than inferred weekday times. Add accurate information to the shared source before extending those schedules; the display does not invent it.

The Worker reads the congregation site's published settings and saves them with the TV's offline schedule. The code bundles the shared calculations, so deploy a fresh TV build for formula changes.
The TV branch retains its `chartMinyanimForDay` export and source-column filters
in `js/upcoming.js`; preserve those TV adapters when syncing shared calculations.
The confirmed Chanukah early Mincha pair and Asara 1:00 opening are included. Published schedule settings and new TV announcements and dedications reach the display without a deployment.

## Center sections and candle lighting

The live screen, offline screen and admin preview share the center layout. The shul
header and clock stay at the top. Next Minyan takes its natural content height,
with the room on the left, time in the center and prayer name on the right, and
its countdown below. Keep the large prayer, room and time font sizes.
Parnas Hayom stays visible in its own section while announcements rotate separately
in the bottom section. Multiple dedications rotate within the middle section every
15 seconds. The availability card appears when there is no active dedication.
If there are no active announcements, hide the bottom section and give its space
to Parnas Hayom. On a date with a source candle-lighting time, put a separate
full-width Candle Lighting box immediately below Next Minyan,
with the incoming Shabbos/Yom Tov title above הדלקת נרות. Use the source time and
New York AM/PM, plus the congregation-style countdown. Keep it through 25 minutes
after lighting, then hide that box. Do not borrow a
future day's candle time. Show only the room name, without a Location label.
The Zmanei Tefillah panel omits the duplicate candle-lighting information row;
its source event, prayer times, date ownership and expiration rules remain intact.

## Timing and display behavior

- Announcements can use **When it appears > Every year before Yom Tov**. Select
  Pesach, Sukkos and/or Shavuos. Each window starts at sunset fourteen calendar
  days before the opening sunset of that Yom Tov, and stops at its opening sunset.
  Dates use the shared Hebrew calendar and published shul location, including
  leap years and New York daylight saving. The editor lists the next dates and
  opens Preview in the next active window. Publishing enables the recurring rule;
  Hide now or Archive stops it. Existing notices keep their one-time dates until
  edited and published with this option. The saved rule also works in later years
  offline, without yearly copies, a cron job or a database migration.
- All entry and screen date logic uses `America/New_York`. Stored instants are UTC. Date labels include EDT/EST where times are being reviewed.
- Visibility is start-inclusive and end-exclusive. Public requests evaluate it on the server; the browser removes expired cards at the boundary and fetches at the next known start/end. The displayed clock advances from server time, so a mis-set device clock does not control visibility. Sunset and midnight also trigger refreshes. It also polls every 15 seconds to discover edits/new records without an admin visit.
- DST gaps are rejected. Repeated November times require selecting the first or second occurrence; the extra choice appears only when relevant.
- The sponsorship editor uses a Hebrew month calendar and one multiline dedication field. A selected Hebrew day runs from the preceding shkia through that day's shkia, using the published shul location and existing solar calculation. The editor shows both calculated times; manual civil-day/custom timing controls are absent. Existing published civil-day/custom records retain their timing until edited and saved with the simplified form.
- The 1920 x 1080 composition scales uniformly to 4K. Parnas Hayom and announcements keep independent cards and timers across refreshes and theme changes.
- Each dedication displays for 15 seconds in the middle section. Each announcement keeps its saved display duration in the bottom section, defaulting to 25 seconds.
- Each announcement is shown as one complete card, with saved line breaks and contact details. Preview flags content that exceeds the panel's capacity.
- Temporary connection loss retains the last successful schedule, prominently marks it stale and suppresses the next-minyan claim. On a cold offline load it shows an unavailable/reconnecting message rather than unverified cached times.
- Preview uses `DisplayView`, the same component as the public screen, with a server-calculated future snapshot. Unsaved content is sent only to the authenticated preview endpoint. It is not written or publicly exposed.

## Structure

- `src/worker.js`: routing, public projection, admin API, D1 operations and audit.
- `src/auth.js`: Access identity and capability enforcement.
- `src/model.js`: field validation, lifecycle, public redaction and conflicts.
- `src/schedules.js`: shared-site schedule adapter and Hebrew/civil/sunset conversion.
- `public/display-assets/renderer.js`: actual TV components and independent rotations.
- `public/display-assets/display.js`: public refresh/reconnection lifecycle.
- `public/display-assets/admin.js`: dashboard, editors, previews and permissions.
- `public/display-assets/time.js`: NY conversion, DST and lifecycle rules shared with the server.
- `scripts/build.mjs`: minified browser assets in `tv/dist`, separate from the existing Pages build.
- `tests/`: server, API, browser and seasonal layout checks.

The existing public website/donation source is unchanged. Outside `tv/`, the only behavior change is the admin navigation link; the existing schedule-cleanup function is exported for reuse, and the site's generated asset hashes/offline bundle are rebuilt.

## TV appearance

Manage TV Display → Appearance (full display managers only) offers Light, Dark,
and Scheduled. Light remains the default. Save appearance updates open screens
on the existing 15-second refresh cycle. The display evaluates the saved theme
every second, including while temporarily offline, using its last successful
server snapshot and elapsed time. No operating-system theme preference is used.

Scheduled start times are recurring America/New_York wall times. Dark applies
until the next Light transition, including across midnight. Identical times are
rejected. A nonexistent spring time runs at the first valid minute after the gap;
a repeated fall time runs on its first occurrence without switching back.

Preview Light / Preview Dark do not save. Use selected setting previews the
unsaved configuration. The existing future-time preview follows the saved setting.
Appearance saves use optimistic version checks and record actor/time in the audit.
The public response includes only the three appearance values, without audit data.

Before release apply `migrations/0003_appearance.sql` through the existing migration
workflow. No additional environment variables are required. This feature has only
been built and migrated locally; production deployment remains pending review.

Theme browser checks: `node tests/themes.cjs` with Playwright available and
`DISPLAY_TEST_URL` pointing at the local Worker. Screenshots contain explicitly
labeled preview-only content. No sample content is published by this test.

## Complete schedule presentation

The TV's `src/presentation.js` separates visual grouping from `scheduleSnapshot`
actual daily events. `next` still uses the dated, located event engine and active
special overrides; it never reads exception captions.

- The weekly reference is anchored Sunday through Shabbos for the entire week.
  Each service groups complete matching event signatures, including locations and
  notes. Small differences show exact replacement times, never inferred offsets.
  Holy days and relevant Erev portions refer to their special schedules.
- Shabbos reads all published chart columns through `rowFor`, including manual
  overrides. Special days read complete poster rows (times, named reckonings,
  extra rows, untimed labels and notes), not just the minyan collector.
- Consecutive sacred dates use the existing calendar classification. Their group
  crosses civil week boundaries and stays selected through its final closing
  events. A following sacred evening supersedes normal Motzai entries. On Erev
  Pesach that falls on Shabbos, the Pesach poster owns its morning and deadlines;
  the Shabbos chart supplies the remaining Shabbos sections.
- Pesach poster blocks now retain their existing serial date as additive metadata.
  No formula or public website styling changed. Root offline assets were rebuilt.
- `schedule-renderer.js` measures the full rows, adjusts schedule widths as needed,
  and paginates the special panel at 35 seconds per page. Heading/date/page count
  remain visible; the weekly panel stays steady. Every row keeps a source ID for
  coverage tests. Theme changes do not restart the page or announcement clocks.
- Current civil day and Hebrew date are separate from the weekly parsha and the
  upcoming special group.

No database migration or new permissions are required for this correction.
Both admin previews use the same presentation and renderer as `/tv/`.

Source limitations: the existing catalog has no complete Shavuos schedule or
complete Tisha B'Av day schedule. Missing schedules are explicitly marked for
confirmation rather than populated with invented times. Display retention uses
the later of the source's last timed closing event and the existing 72-minute
sunset boundary, with the existing five-minute grace period; it does not claim to
know when an untimed event or service has actually finished.

Validation: `npm test`, `node tests/presentation-browser.cjs`,
`node tests/layout.cjs`, `node tests/themes.cjs`, and `node tests/lifecycle.cjs`.
Screenshots are in the shared workspace's `outputs/tv-schedules/`.
Production deployment remains pending review.

## Required follow-up after production deployment

User request: once the TV feature is deployed, add two links to the existing main
website's protected admin page:

- **View TV Display**: the deployed public `/tv/` screen.
- **Manage TV Display**: the deployed protected `/admin/display/` management area.

Use the actual deployed URLs and existing admin navigation styling. Preserve
server-enforced permissions on the management destination. Verify both links
after deployment. Do not add live navigation links before deployment, and do not
treat this follow-up as authorization to deploy; production remains for review.


### TV schedule refinement

Yom Tov and Chol Hamoed use the full saved poster information with spaced times
instead of slash separators. Underlines and location marks remain intact.
The weekly panel includes the Chol Hamoed source rows and a distinct Hoshana
Rabbah section with its untimed instructions. Regular weekday patterns show full
lists on scoped lines, with calendar-derived Rosh Chodesh month, BeHaB and fast
names. These are presentation changes only; next-minyan calculation is unchanged.
Validated locally in both themes, including Chol Hamoed. Not deployed.

### Distance-readable TV redesign

The display now uses a slimmer header, larger 31px schedule times, stronger day
heading bands, highlighted weekly exception rows, clearer phone numbers and a
larger next-minyan strip. Dense weeks tighten spacing while keeping the same time
size. Complete special schedules retain numbered 35-second pages. Both themes
share the same geometry. Validated at 1920x1080 across 14 dates with side cards;
production deployment remains pending review.


TV layout refinement: regular prayer rows omit routine weekday names. Differing
patterns retain explicit day/occasion labels at the same size as prayer labels.
Times use aligned columns, preserving underlines and location marks. Panel titles
use חול פרשת, שבת פרשת, סוכות, שמיני עצרת / שמחת תורה, and חול המועד as applicable.
The modern Hebrew sans-serif style is now applied to the local display itself.

## Agreed TV heading hierarchy

- One שבת פרשת… heading covers Erev Shabbos, Shabbos and Motzai Shabbos.
- One overall Yom Tov heading covers the connected holiday schedule.
- Within that heading, use יום א׳ and יום ב׳ for unnamed numbered days.
- Where a day has its own established name, use that name instead of its day
  number, e.g. שמיני עצרת, שמחת תורה, שביעי של פסח, אחרון של פסח.
- Preserve the actual dates and all source entries; heading simplification must
  not change the schedule data or next-minyan calculation.
- Apply this hierarchy when integrating the fresh TV concept. Production remains
  undeployed and the HTML concept files are previews only.


## Admin preview calendar

Manage TV Display > Preview screen now opens a clickable month calendar. It shows
civil dates, Hebrew daytime dates, and holidays from the existing calendar rules.
Select a date to automatically request the protected future preview at the chosen
New York time. Month navigation, jump-to-month and Today are supported. Existing
DST occurrence controls and unsaved editor previews are preserved. No migration
is required. The newest HTML design concepts remain separate from the integrated
DisplayView; this calendar uses the actual integrated renderer, not the static
photo-based mockups. Future previews reflect currently saved data and may change
when administrators publish new content or schedules.

## Current Shul View: stable sheets, complete notices, offline use

This section supersedes the earlier rotating/paged screen layout notes above.

- `/tv/` keeps the original two-column special page mounted. It fits once
  after its fonts/styles load, then refits only when its actual box changes size.
  Light and Dark use the same rows and geometry, with themed backgrounds, times,
  headings and location marks. The existing Shabbos-box / both-box timing remains.
- Automatic special charts end after the closing events of the final holy day
  covered by the source, including its attached Shabbos. Printed following-week
  schedules no longer keep the large chart on screen. Those times and Tzom
  Gedalya remain in the weekday panel; Gedalya never starts a large chart.
  `specialSheet.to` retains the printed source span, while `displayThrough` and
  `endsAt` describe the screen cutoff. Live and offline engines share this rule.
- Ten uploaded notices are grouped into four complete areas: Simcha Hall, the Rav,
  Community, and Support & services. Titles, messages, contacts and phone numbers
  are preserved. Stored records remain separate and editable. The announcement
  editor's **Announcement area** field overrides the automatic grouping. There
  are no announcement continuation pages. Longer areas receive more space; the
  shared preview warns if content exceeds the physical screen capacity.
- `/api/display/offline` supplies an explicit public-field allowlist of published
  current/future items and saved appearance. Drafts, hidden/archived items,
  internal names, audit details and anonymous sponsor names are excluded.
- After one successful connection, IndexedDB stores that public data, and a
  service worker scoped to `/tv/` saves the public screen assets. No admin
  pages, private previews, credentials or API responses enter the asset cache.
- The browser bundles the same calendar and saved schedule calculations as the
  Worker. Offline, the clock, New York day/date, next minyan, daily zmanim, special
  schedule placement, published content windows and theme schedule keep running.
  This is a calculated display rather than a frozen saved screenshot. Browser
  storage must remain available. Clearing site storage requires reconnecting.
- Brief failures do not interrupt the screen. After five minutes without a sync,
  a quiet footer says **Using saved information**; it does not suppress minyanim.
  Saved data is replaced automatically on reconnection. Backend edits cannot be
  received offline. Revised calendar-engine deployments can require reopening
  the screen; the version check prevents applying incompatible calendar settings.
- No database migration is required. Existing display permissions remain in force.

## Right-hand Shabbos column

Weekday schedules now occupy the center, with Shabbos on the right. Shabbos is
always one continuous column: no duplicated headings, split columns or changing
pages. Ordinary weeks keep all complete announcements together in a full-width
bottom band. Exception headings have their own centered line above their times.
Shabbos rows share the available height, using compact spacing only when the
normal size does not fit. Special sheets use the taller right-hand area down to the footer;
the original page remains complete and keeps its own two source columns. The
existing timed expansion across both schedule areas still applies.

All published announcement groups remain visible together on every schedule.
While the weekday reference is relevant, four complete areas fit beneath it and
daily zmanim, beside the tall special chart. After the weekday reference ends,
the chart expands and a wider left rail holds daily zmanim above a two-by-two
announcement grid. Messages never rotate, split into fragments, or disappear to
make room for the chart. Empty notice areas are reclaimed. All sizes are measured
before display and remain steady while the clock, connection state or theme changes.
Archived/hidden/draft items remain private; layout changes do not republish them.

Browser regression: `node tests/right-column-browser.mjs`; set
`DISPLAY_TEST_SCALE=2` for 4K. This supersedes earlier assertions that Shabbos can
be split into two columns or that the upcoming special page is on the left.

## Schedule spacing audit

Daily zmanim keep hours and minutes bold while seconds use regular weight.
The panel follows the shul's requested order: עלות, טלית ותפילין, נץ, the מ"א
and גר"א Shema deadlines, the מ"א and גר"א tefila deadlines, חצות, שקיעה,
צאת ג' כוכבים and צאת 72. עלות uses the site's 72-minute reckoning; the added
מ"א tefila deadline uses the same MGA day and astronomical-chatzos setting as
its Shema deadline. The list is shared by live, future-preview and offline views.
Prayer labels stay on the right. Each chart column has one shared, left-aligned
time column, measured from its widest balanced time run and anchored close to
the labels. Long labels wrap within a bounded shared label column instead of
pushing every time farther left. Shabbos keeps a 16px gap between the columns.
Multiple times use balanced lines, such as 3+2 or 4+3. More values fit on each
line only when the complete schedule needs the height. Weekday headings remain
centered above their balanced time blocks. Daily zmanim use the same left edge
for one- and two-digit hours, retaining smaller seconds and adjacent labels.
The special page retains its original row padding, heading spacing and column
gutter. Its screen-only adapter balances structured public time values and
measures the same compact shared columns; the printable source is unchanged.
Notes about a particular minyan remain attached above that time, so balancing
does not make the note appear to apply to the other minyanim in its row.
Outer paper margins, branding and colors are adapted to the screen. No schedule
data is changed.
Its full palette inherits from the selected display theme across the shadow
root, without relying on `:host-context`, so Safari receives the same schedule
ink, heading bands, gold labels and borders. Theme changes keep the fitted page.
`node tests/sheet-theme-browser.mjs` checks the actual colors and stable page
through theme changes on desktop and iPhone-sized viewports, with the opposite
OS color preference. It uses installed Playwright WebKit when available and
explicitly reports its Chrome compatibility fallback otherwise.

`node tests/year-layout-browser.mjs` checks every date from September 24, 2026
through September 23, 2027 using the real calendar and saved public-announcement
fixture, then checks each distinct layout in Light. It verifies all source rows,
the complete original special chart, all ten notices, actual text bounds,
centered exception times, seconds weight and use of Shabbos panel height.
Optional `YEAR_LAYOUT_REPORT` and `YEAR_LAYOUT_SCREENSHOT_DIR` save the audit
report and representative screenshots.

`node tests/twenty-year-layout.mjs` checks all 7,305 dates from September 24, 2026
through September 23, 2046. Each date is calculated and mapped to its exact
rendered chart variant; every distinct variant is measured in both themes.
The audit checks shared time-column alignment, balanced rows, compact label/time
gaps, aligned daily zmanim, source coverage,
underlines and notes, all ten saved notices, clipping, and stable geometry.
`AUDIT_START`, `AUDIT_END`, and `AUDIT_OUT` can change the inclusive range and
report directory. Dates without a saved holiday chart are reported separately
as source gaps; the audit does not fabricate missing times.

For unusually dense Selichos or Chol Hamoed weeks, the weekday panel can use
the full screen height alongside the right schedule. All announcements remain
visible in four complete boxes beneath a two-column daily-zmanim rail. The
layout measures available width and height while retaining the existing text
sizes. This fallback is removed as soon as the ordinary layout fits.

Future changes to announcement text or schedule overrides
can change screen capacity; the shared admin preview continues to flag overflow.

## Edit announcements on the screen

`/admin/display/` opens in **Screen layout**. It renders the actual DisplayView
using a protected current-time preview. Click a notice to open its exact saved
record, or click an area heading and choose **Add announcement here**. The new
draft receives that area's explicit `displayGroup`. Full-size area and notice
controls below the screen provide the same workflow on phones and keyboards.
The selected area is remembered when returning from the editor. The top
dedication area also links to permitted dedication edits.

**Saved items** retains the existing status filters, search, duplicate, hide and
archive actions. The existing editor still controls dates, drafts and publication.
Each active announcement card in a selected group also has **Edit announcement**,
**Duplicate**, **Hide now** and **Archive** controls. Duplicate opens an unpublished
copy with its dates cleared. Archive confirms the selected title and keeps a copy
under Archive. Hide and Archive update the screen and counts in place, retaining
the selected group, current scroll and a nearby keyboard focus target. A version
conflict stays beside the card as an error; it never forces an overwrite. These
controls use the existing protected action endpoints and are not shown on the
public screen. `tests/inline-announcement-actions-browser.mjs` verifies the built
admin at phone and desktop sizes against an in-memory API, including cancellation,
version conflicts, duplicate-click protection and scrolling during a request.
Nothing is published by selecting an area. Edits use capability-filtered records
with their original version/timing; server permissions and validation are unchanged.
The admin interaction module is excluded from the public offline asset cache.
No configuration or database migration is required.

Run `node tests/admin-screen-browser.mjs` after building. It checks the built
admin against an in-memory API with the real data validator and calendar, covering
exact notice selection, area preselection, draft saves, version/timing retention,
restricted capabilities, empty areas, mobile controls and stale preview responses.
It makes no database writes. `ADMIN_SCREEN_SCREENSHOT_DIR` saves private previews.

## Complete weekday exceptions

When all saved morning services, Mincha and Maariv differ for a date, the weekday
reference places that complete date in a separate block beneath the regular
services. Each prayer retains its centered times, location marks and notes. A
single-prayer change stays directly below its prayer with at least 10px of clear
space above it, including in compact layouts. Whole-day blocks have at least
16px separation. This is presentation only; actual daily events and next-minyan
calculations are unchanged.

The regular pattern stays first. Date-specific changes are ordered by their
earliest applicable date, with the days inside each shared change also in date
order. This applies in live, future-preview and offline views.

Saved drasha lines in a Shabbos chart get their own labeled screen rows, with
earlier and later Mincha runs kept in source order. This includes Shabbos Shuva,
Shabbos Hagadol and the drasha before Tisha B'Av Maariv. Source times, underlines,
stars and untimed announcements remain intact; special posters keep their
existing separate drasha rows. No daily minyan calculation changes.

The calendar supplies a public `fastDay` boolean on grouped dates so short weeks
can choose an ordinary baseline without interpreting holiday names. No stored
schedule or database migration is needed. Shared exceptions retain their complete
date membership; no times or source notes are discarded. Existing original
special-page timing is unchanged. `tests/weekday-groups.test.mjs` checks grouping
and preservation, and the annual browser audit additionally checks Gedalya weeks
in 2026, 2029 and 2032 plus Rosh Chodesh in 2028.

## Combined Yamim Noraim chart and compact schedule layout

Rosh Hashanah and Yom Kippur share the original complete ימים נוראים page,
including its Selichos, Shabbos Shuva and following-week information. The two
equal-width columns use the original public poster rows and order. The chart
narrows only when its full-width fitted text size can be preserved.

The existing RH and YK display windows remain separate. Printed Gedalya and
following-week rows do not extend a full chart's visibility into those ordinary
days. An attached Shabbos remains through its actual closing events and the
existing five-minute retention. Publication controls and actual daily/next-minyan
calculations keep their original dated sources. The offline engine revision is
v6 so newly loaded offline and server views use the same combined page.

The weekday heading is one line, such as חול פרשת ויצא, with its date range below.
Seasonal names remain שבוע של ראש השנה, שבוע של סוכות, or חול המועד as applicable.
Weekday prayer headings stay above centered times. Equally common Selichos
patterns and partial-week Shacharis explicitly name their applicable days;
the first Selichos night uses the saved source heading. Shabbos rows share
compact time/name tracks, centered within their panel. Daily zmanim remain one
column, with the time values on the left and their right edges aligned; seconds
remain slightly smaller and lighter.

## Permanent Parnas Hayom area

The editor has one free-text box for the complete dedication, including names,
purpose and sponsor wording, with intentional line breaks preserved. Publishing
requires text and a selected Hebrew day. `contentMode: plain` uses the existing
dedication-text field with `dedicationType: Custom`, so existing screen versions
can still render it. No type/name/message/sponsor/anonymous fields are added to
the simplified form. When editing a legacy record, its visible wording is combined
in the box. An anonymous sponsor's private name remains private bookkeeping and
never enters that text or either public/offline response.

The shul name and clock remain in the center header. Parnas Hayom has its own
permanent area below Next Minyan and any candle-lighting card. Multiple active
dedications rotate there every 15 seconds; a sponsorship-availability message
appears when none is active. Announcements cycle independently below that area,
and their section is hidden when the queue is empty. Optional fields render only
when filled; Hebrew/English text and intentional line breaks are preserved.
Rotation and theme changes retain the panels' dimensions.
The on-screen admin can click the existing dedication to edit it, or the
availability message to add a new draft, including using Enter or Space.
Long copy remains complete and the shared admin preview flags capacity problems.

Validation: `tests/hebrew-sponsorship.test.mjs`, `tests/dedication-model.test.mjs`,
`tests/hebrew-sponsorship-browser.mjs` and `tests/center-sections-browser.mjs`.
The sponsorship browser workflow writes and archives local development fixtures
only. No production records, migration or configuration change is needed.

The dedication editor opens a Hebrew month with Hebrew day numbers and holiday
labels. Month arrows, month/year fields and Today use the shared Hebrew calendar,
including both Adars and the variable lengths of Cheshvan and Kislev. Today changes
at shkia. New drafts have no preselected day; editing opens the saved Hebrew month.
Selecting a day supplies its Hebrew label and shkia-to-shkia New York timestamps.
Preview opens at the selected day's beginning and initially shows the edited card.
The screen dashboard lists current and scheduled dedications with an immediate
Remove from screen action, also available at the top of a published dedication's
editor. It uses the existing protected, version-checked hide endpoint and keeps
the record under Hidden for reuse. Unsaved editor changes require a discard
confirmation; no dedication is permanently deleted by this action.
