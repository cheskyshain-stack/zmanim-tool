# Independent UX and design audit

Agent: `/root/audit_public` (UX and Design). Repository: `/workspace/lectures-work`, branch `audit/site-wide-review`. This report was completed independently before the formal peer-debate phase. No product files, private production data, deployment settings or production records were changed.

## Confirmed findings and alternatives

### UX-01: Public in-document navigation drops keyboard focus

Priority: medium accessibility/usability. Confidence: high for DOM behavior; an actual screen reader was not available.

Reproduction: on Home, focus the Zmanim card and press Enter. The URL and main content change to `/week/`, but `document.activeElement` becomes `BODY`. Home -> Donate behaves the same at 375px; the independent tablet sweep reproduced it as well. The activated node is removed and no destination heading is focused. Evidence is in `public-sweep.json` and `public-tablet.json` under `focus`.

Underlying implementation: `js/luach.js:1301` handles internal clicks; `js/luach.js:1328` replaces the view and `:1331` scrolls to the top, with no destination focus step. By comparison, `js/lectures-app.js` has explicit heading focus for library navigation.

Preferred solution: focus a stable destination heading or labelled main region with `preventScroll` after an explicitly initiated in-document page change, using `tabindex=-1` where needed. Preserve existing scroll animation, dirty-form guards and native modifier/new-tab behavior. Do not refocus on minute refreshes, revalidation, calendar polling or other background updates.

Alternative: use a polite route-announcement region and preserve focus at a persistent navigation control. This is less direct and would need real screen-reader verification. A broad visual navigation redesign is unnecessary.

### UX-02: Recovery message textarea has no accessible name

Priority: low-to-medium accessibility. Confidence: high, confirmed in a native simulated error flow at 375/768/1440px.

Reproduction: answer `/data/published.json` with a synthetic HTML filter-block page. The intended recovery view displays its readable message and Copy button, but its read-only textarea has no label, `aria-label`, `aria-labelledby` or title. The healthy-page control census found no other visible unnamed controls in the exercised routes; the error-path census isolates this one. Evidence: `blocked-sweep.json`.

Underlying implementation: `js/ui/blocked.js:64-68` creates the textbox with class, readOnly, rows and value only. This component is shared by congregation and admin data-loading failures.

Preferred solution: give it a concise accessible name such as "Message to send to your filter company", optionally connecting the explanatory paragraph with `aria-describedby`. Keep the visible copy, actual message, auto-height and clipboard fallback unchanged. An extra visible heading is not needed.

### UX-03: Small next-minyan gold text narrowly misses normal-text contrast

Priority: low accessibility. Confidence: high for the measured white-card state.

Native computed styles at 768px: `.luach-next-where` is 15.2px, weight400; `.luach-next-countdown` is 13px, weight400. Both use RGB(151,114,31), `#97721f`, over opaque white. WCAG relative-luminance calculation gives 4.428:1, below the 4.5:1 normal-text threshold. Evidence: `public-tablet.json` and `contrast-candidates.json`.

Underlying implementation: `css/app.css:2272` defines `--tone-ink: #97721f` for `.luach-next-box`; the room and countdown use this token.

Preferred solution: darken only this text token slightly, for example `#946f1e` (4.614:1 on white). Preserve the approved gold style, normal font weight, current font sizes and compact card geometry. Increasing font size or restoring bold room text would conflict with the user's existing preferences and is unnecessary. Recheck any translucent card variants before choosing the final color.

### UX-04: Offline-program help still describes the retired publishing workflow

Priority: low wording consistency. Confidence: high from current UI/source, not a broken link claim.

`js/ui/program-view.js:109` says "Publishing to the congregation's page needs the internet, so it does not work with none." Current Help explicitly says there is no seasonal sending or publishing step (`js/ui/guide-view.js:9`). The current settings also describe automatic charts and no publishing key. A reader looking for the publishing action can be misled.

Preferred solution: remove that obsolete clause or replace it with a short statement that the offline copy is for local use and the shared website is managed separately. Keep the accurate backup/local-device explanation. Do not add new publishing controls. The download's displayed size was not independently checked against a current release asset and is not asserted as a confirmed defect.

## Native coverage and evidence

- `public-sweep.json`: 15 routes at 320,375,760,1440px, 60 route-width checks.
- `public-tablet.json`: the same 15 routes at explicit 768px, 15 additional checks. All 75 healthy entry-view checks had no document horizontal overflow, no page JavaScript exception, and no visible controls lacking a basic name/label in the DOM census. This is a targeted check, not a claim of full WCAG conformance.
- The routes were `/`, `/week/`, `/chart/`, `/schedules/`, `/donate/`, `/messages/`, `/calendar/`, `/lectures/`, `/tools/`, `/lectures/manage/`, `/lectures/statistics/`, `/admin/calendar/`, `/seats/`, `/yahrzeits/`, `/texts/`. Account-only entry routes were exercised as guest gates in this sweep; authenticated subflows are listed separately below.
- `admin-ux-sweep.json`: all 14 local admin tab routes at 375/768/1440px, 42 native content-view checks, with the documented saved-unlock fixture and a matching fixed test clock. No document overflow, JavaScript exception or unnamed visible controls. The initial mismatched-clock run reached only the expected PIN gate and is preserved separately as `admin-gate-sweep.json`; it is not counted as admin-content coverage.
- Admin tabs: home, week, charts, generate, saved, posters, preview, donations, calendar, status, settings, traffic, program, guide. The JSON includes a census of the visible buttons, inputs, selects, summaries, names and disabled states per tab. Collapsed settings and deeper editor states were source-reviewed rather than every possible combination being clicked.
- `blocked-sweep.json`: synthetic content-filter error view at 375/768/1440px; no overflow or script exception, one unnamed textarea as UX-02.
- `tests/phone-book-browser.cjs` passed at 320/375/1440px: passive Info eligibility, continuous compact rows, Name/Address sorting, Home/Husband/Wife selection, partial/closest search, all17 ח ranges, combined filters, full details/all numbers, call/email links, texting icons, return/close state, owner replacement preview, grants/revocation, expiry and guest isolation. Only synthetic contacts were used.
- `tests/site-feedback-browser.cjs` passed: anonymous forms at 320/375/1440, current/saved-account cases, Donate Info, owner inbox and deletion at375/1440, reading versus writing placement, retry after lost receipt, keyboard/escaping and no horizontal overflow. Only isolated notes were submitted.
- `tests/donation-campaign-scroll.cjs` passed at375/1440: opening motion, fixed-header alignment, manual-scroll interruption, campaign replacement, navigation cleanup and no console errors.
- `tests/daf-copy.cjs` passed at320/375/412/1440 using the installed native Chromium in place of an unavailable Google Chrome distribution: all five campaigns, payment choices, collapsed optional details, Neileich description link, all DAF rows and clipboard behavior, Neileich-only Zelle, merchant-frame lazy opening, and preservation of entered fields while switching methods. Merchant requests were synthetic fixtures, not real payments.
- `tests/navigation-opening.cjs` passed on phone/desktop and reduced motion after the harness correctly dismissed the intentional New Chart announcement before clicking cards. The unmodified older test initially stopped because that real modal intercepted the click; that is an outdated test precondition, not a product bug.
- `tests/shul-updates.cjs` passed at320/375/655/1280, including authenticated shared tabs/account options/refresh, touch pull refresh, calendar month/day preservation, message unread/scroll behavior, manual/private calendar data, logout/expired-session cleanup, small-height states and Home. All requests were restricted to local synthetic services.

Representative visual captures are under `ux-screens/`. I inspected Home at768px, collapsed Donate at375px and Info at768px directly. They preserve the approved layout, spacing and brand. The first375px Home capture contains the intentional New Chart modal, which blocked an attempted Info click until dismissal; this was a harness precondition and was not counted as a product defect.

## Route, component and interaction inventory

| Area | UX surfaces and controls inventoried | Exercised vs reviewed |
| --- | --- | --- |
| Home | Hebrew identity, date, next-minyan clock/room/countdown, four cards, optional My tools, Info, chart announcement, responsive two-column breakpoint | Native75-sweep subset, keyboard card activation, current modal dismissal; names/card text/color and layout source-reviewed |
| Week | Previous/This week/Next, per-day disclosures, room buttons, chart/special links, Donate and back context | Native entry/layout and navigation; detailed scheduling/printing delegated to root's canonical-sheet checks |
| Seasonal chart | New/Previous chart pair, print controls, current-week markers, fit/scaled sheet, previous/week context | Native entry/layout at all five widths; source review of route/title/ARIA; root owns paper geometry |
| Special schedules | Schedule headings, available current sheets, print actions, back-to-Zmanim context | Native entry/layout, source component read; root owns each special print/export variant |
| Donate | Five campaigns, Card/ACH, DAF provider rows, Neileich Zelle, optional More details, copy actions, merchant-frame lifecycle, Info | All campaign/method flows natively tested with fake merchant frames; no actual transaction/provider account verification |
| Info | Search contacts, four single-open groups, About/privacy, account login/logout, suggestions form, private phone-book entry, Escape/close and focus return | Native feedback and phone-book suites across mobile/desktop; source event/lazy-import review |
| Phone book | Name/Address, three phone choices, query relevance,17 ח filters, compact rows, texting icons, full details, optional owner import preview | Native complete synthetic-record flow; no real directory accessed |
| Shul Updates | Messages/Calendar tabs, shared refresh and Account, latest/unread/older messages, phone-alert guide, calendar arrows/swipes/day details | Native authenticated suite with synthetic messages/events; alert instructions source-reviewed, actual OS notification permission not exercised |
| Shiurim | Album/search cards, album hero, recording rows, compact/full player, ±15/previous/next, speed/volume/cleanup, optional trim entry | Native guest/public entry/layout; current audio/artwork/trim implementation source-reviewed. Audio end-to-end was not rerun by this UX agent in this pass, and car hardware is unavailable |
| My tools |11 named tasks, permission-based placement, page header/back/Home, selected-tool frame and guarded transitions | Native guest gate and source read of every task/route mapping; authenticated management/draft resilience belongs to the independent engineering/QA agents |
| People/access | People list, per-person switches, invitations/reset/removal, owner-only history/activity | Source inventory via task/permission components; authenticated correctness owned by other agents, no live account data accessed |
| Calendar/messages management | Focused editors, category/date/time/details, save/delete/cancel, compose/edit/delete, separate reading view | Native admin entry and authenticated reading-view suite; focused authoring implementation source-reviewed, independent management agent owns mutation flow checks |
| Lectures management/statistics | Source refresh, upload/remove cover, rename/reorder, publication, selected-track move/preview, report range/refresh/details | Native guest gates, permission/source inventory; no real Drive scans, album edits or listening statistics written |
| Seating | Existing shul-account gate, legacy name/PIN option, shared/local plans and return route | Native guest entry/layout only; actual chart editing/printing is a separate specialized state space reviewed by engineering/root |
| Yahrzeits | Account gate, member/date management, date modes/calendar and printing | Native guest gate/layout; underlying source entry and navigation review, data correctness owned by other agents |
| Scheduled messages | Account gate, date/period selection, generated copy, copy/format workflow | Native guest gate; admin current schedule-message source inventory, source-of-truth schedule testing owned by root |
| Legacy admin |14 tab destinations; Menu/sidebar; Explain times and Show zmanim; charts/layout/saved tabs; print layout/margins/ink; poster/page choices; website preview date/time; donation preview form; status; settings/rules/photo/location/display/zmanim/backup; report range/refresh; program/help | All14 tabs natively opened at375/768/1440 and their visible control census recorded. Source read for rendering, guide/program, settings/backup and menu behavior. Did not click every destructive/save/backup action or every date/sheet combination |
| TV and screen controls | Main links, frame access, separate view/manage grants and visual shell | Local congregation integration/source entry reviewed; root recovered the exact TV checkout and is doing the two-service native test. Physical shared screen/car devices not available |

## What not to redesign based on this pass

The navy/gold/cream congregation shell and the darker green listening area are internally coherent and reflect explicit earlier user approvals. The public cards, small Info placement, private My tools page, compact Updates bar, optional donation details, and image-left album hero all behave consistently in measured views. A wholesale typography, spacing, menu, album or payment-layout rewrite would introduce risk without a confirmed need.

Multiple Donate H1 nodes and the lack of a visible Home H1 are possible semantic tidy-ups, but no user-visible failure was established, so they are not promoted as confirmed functional defects. Small inline utility links under44px are not automatically defects: the relevant WCAG target-size exceptions and24px minimum need context.

## Limits

This pass used Linux Chromium with mobile/tablet/desktop viewport emulation, not physical iPhone Safari, VoiceOver/NVDA, actual Android Auto/CarPlay/Bluetooth, merchant payment processing, OS installation/notifications, a physical printer, or an external user's production account. No such behavior is claimed tested. It reviewed current components and representative states, not every saved document, year, combination of roles, third-party screen or hidden setting permutation. No production writes, messages, donations or lecture plays were generated. Final shipping requires the user's separate deployment approval for this audit.
