# Independent QA and critical analysis

Agent: /root/audit_reliability (third of the three requested agents)
Checkout: /workspace/lectures-work, audit/site-wide-review, baseline origin/main 9188a26dc40ccc67d0e7b11c147252f9ec670d7d.
This report covers a separate skeptical pass before Phase 2. Earlier preliminary peer comments are identified separately; new Phase 1 conclusions were sent only to root. No production changes, code edits, commits, deployment, real accounts, messages, audio statistics or integration activations occurred.

## Architecture and scope

The congregation's Home, week, chart, special-schedule, Donate and My tools routes share the static luach.js shell and generated import maps. Messages/Calendar share the account/calendar Worker, with private APIs enforcing accounts and switches. My tools presents permitted standalone documents in prepared, same-origin iframes. Lectures use a separate catalog Durable Object and public published-only library/media routes, with the shared account for management. Seats and Yahrzeits use their established separate service and delegated shared accounts. The screen is deployed from a separate TV branch and receives canonical schedule code through the existing reusable workflow. Core schedule computations, paper layout and published data must remain canonical.

| Area | Independently exercised in this pass | Source reviewed / limits |
| --- | --- | --- |
| Home and public loading | Native Chromium temporary and persistent published-data failures; Hebrew-data failure; recovery and honest error wording | Opening view/hydration, daily refresh, clock wakeup, no private feed preload writes |
| Week, Chart, Special schedules | Shared routing and destination source reviewed; no new print/PDF generation by this agent | Root independently owns canonical numerical and print verification; do not infer that every chart/year was visually checked here |
| Donate | Embedded and external payment fallback implementation reviewed, source only | No real payment, card, ACH or DAF submission; active-payment reload protection present |
| Info, comments, phone book | Shared settings blockage and unsupported abort feature assessed; phone-book/search/import/session clear code reviewed | No real contacts read or imported; no real feedback posted |
| Messages / Calendar | Held settings response on /messages/; existing native month navigation up through touch, trackpad, cached/offline months, background refresh; tools history and message draft cancellation | Test's later Refresh calendar selector is retired in the current shared toolbar, so its final reload assertions were not completed |
| My tools and accounts | Native owner history/back/forward/direct links; unsaved draft cancellation; installed Home return; unsupported feature; actual overnight Schedule messages draft loss | Normal gate remains server validated. Recheck destruction candidate corroborated in source; admin agent owns its separate native repro |
| Schedule messages | Native embedded editor, edit, 25-hour stale page/focus case | No generated message sent externally. No schedule facts changed |
| Seats, Yahrzeits | Authentication, expiry, error and storage paths reviewed; Yahrzeit request deadline gap noted | No complete native seating or Yahrzeit edit/import run by this agent; other agents/root cover them |
| Shiurim | Native cached cover reuse, changed/unpublished cover, Media Session PNG artwork, late-image race and no-Media-Session playback; native audio automatic-next suite passed | Also source-reviewed trim, playback resume, cleanup fallback, stats flow, publication and manage errors. No real Drive writes or real listening counts |
| Screen view / controls | Deployment and account separation reviewed from documented integration contract and workflow | No private live TV read, physical display, HDMI, car, Bluetooth or native Android Auto/CarPlay hardware test |
| Privacy / legacy addresses / PWA | Route/manifest tests and existing redirect contract reviewed; generated dist had no CLAUDE.md, seed file or workbook match | No OAuth connection, outbound reminders or integrations activated |

## Confirmed independent findings

### QA-1: An overnight tools page can erase a Schedule messages draft without confirmation

Priority: P1 for data loss; occurrence requires a page left open at least 24 hours.

Evidence: js/luach.js:135, 141, 147, 150 trigger reloadInPlace after a stale page returns to focus/visibility or idles. The guards include active donation frames and selected public dialogs, but no active My tools frame. The explicit navigation path has homeTools.canLeave() at js/luach.js:1317 and js/home-tool-screen.js:70. Schedule messages has no beforeunload listener of its own, so automatic reload bypasses its normal parent draft protection.

Native reproduction: isolated synthetic owner at /tools/?tool=schedule-messages; fill the first editor with `Synthetic unsaved QA draft`; advance browser Date by 25 hours; dispatch window focus. The top document marker disappears, no browser/confirm dialog occurs, and the editor returns to the generated weekly schedule instead of the draft. Actual session remains within its normal seven-day lifetime. Artifact: qa-stale-tools-repro.json and check-stale-tools.cjs.

Preferred minimal solution: suppress passive stale-tab reload while My tools has an active or opening editor, then use the existing explicitly approved navigation path to refresh at a safe transition. Deferring the whole tools route is simpler and safer than prompting from a timer. Retain ordinary freshness behavior on Home/week/chart/Donate, and retain explicit sign-out/expiry/revocation clearing.

Rejected alternatives: calling canLeave() periodically would show unexpected discard prompts; saving all private drafts to persistent browser storage violates existing privacy requirements; disabling all daily refresh would weaken Home/schedule freshness.

Required regression cases: old tools page plus unsaved Schedule messages, Messages, Calendar and Yahrzeit form; both focus and idle timer; explicit back/navigation still warns once; no unwanted persistent draft storage; Home stale refresh still occurs safely.

### QA-2: Shared settings requests are unbounded and duplicated

Priority: P2, cross-site loading/recovery.

Evidence: js/calendar/api.js:4-17 fetches /data/calendar.json without an abort signal or a shared pending promise. calendarRequest() awaits this before applying its own service deadline. Multiple consumers start it concurrently before a successful endpoint is cached.

Native reproduction: hold only /data/calendar.json, with every external address blocked and a synthetic saved session where needed. Each of /lectures/, /tools/ and /messages/ starts two simultaneous settings requests. Both fetch options have signal=false. Their screens remain Loading lectures, Checking your access or Opening Shul Updates. Artifact: reliability-config-repro.json and check-reliability.cjs. The indefinite portion is additionally established by the absent deadline in source; the browser sampling window itself was 1.6 seconds, not an invented long-duration measurement.

Preferred solution: one bounded shared configuration promise, with a finite deadline such as 10 seconds, successful validated endpoint caching as before, and clearing of the pending promise after success or failure. A canceled consumer must not cancel other consumers' shared configuration request. Preserve existing strict URL validation and fail locally with useful error text; never invent a backup endpoint or cache invalid settings.

Required cases: simultaneous callers share one request; timeout and malformed settings reject all waiters; a later healthy attempt recovers; positive cache works; local file mode remains unchanged; token/account changes during the wait cannot switch a captured actor.

### QA-3: Missing AbortSignal.any is misreported as a connection or access problem

Priority: P2 compatibility, exact affected browser baseline should be documented.

Evidence: eight modules call AbortSignal.any unconditionally, including js/home-tools.js:86, site-feedback.js:170, site-phone-book.js:114, lecture-manage-app.js:35 and passive badge/presence code. Their error handlers treat the resulting TypeError as network failure.

Reproduction: native Chromium with only AbortSignal.any removed via an init script, keeping timeout and all other APIs intact. A valid synthetic owner receives `Could not check access`, zero tool links and zero opened tool frames; the same actual isolated backend session returns 200. Artifact: qa-compat-errors.json and check-compat-errors.cjs. This is feature-absence emulation, not a claim that physical Safari was tested.

Preferred solution: a small shared abort-signal composition helper that uses the native method when available and otherwise composes AbortControllers safely, preserving timeout, user cancellation and cleanup. Test the fallback explicitly, rather than replacing signal composition with no timeout or no cancellation. Do not attempt a broad browser-version rewrite before deciding the supported baseline.

Required cases: native and fallback composition; already-aborted input; timeout plus explicit abort; listeners do not accumulate; My tools, feedback and phone book work with the missing API; late responses still honor existing token/disposal guards.

### QA-4: A temporary public lecture-library failure has no page-level recovery action

Priority: P2 usability/reliability, lower than unsaved-work loss.

Evidence: js/lectures-app.js:499-509 fetches the catalog without a deadline and only writes the error string into #message. The separate configuration-entry catch at 514 also has no retry action.

Native reproduction: healthy synthetic configuration, return an isolated HTTP 503 only for /api/lectures/library. The page says `Lectures could not be loaded.` and has zero Retry, Try again or Refresh buttons. Artifact: qa-compat-errors.json. Browser reload works, so this is not a claim that the page cannot recover at all.

Preferred solution: bounded public JSON loading and a visible Try again action that reruns the catalog request without duplicating initialization/event listeners. Keep the actual audio element and player lifecycle unchanged. Validate the expected catalog shape sufficiently to avoid exposing internal TypeErrors on malformed responses. Do not add automatic polling that might unexpectedly interrupt listening or replace the user's selected album.

## Additional issues to examine, not confirmed product defects

- Yahrzeit JSON operations have no explicit request deadline (js/yahrzeits-app.js:39). The outer My tools frame supplies a long-opening retry after 25 seconds, but that does not settle a submitted request inside the loaded tool. Source-only recommendation: bound metadata/mutation requests and preserve the edited fields on error. Do not apply short metadata deadlines to streaming audio or large exports.
- Shared public data loaders/published settings also have no explicit network deadline. Native HTTP 503 and malformed-data errors already have tested recovery. A separate slow-network policy should handle JSON/settings without disrupting existing content-filter diagnosis or offline exports.
- Preliminary pre-phase admin finding: home-tools.refresh() clears a verified actor on every transient failure and draw() then destroys the frame. I independently corroborated the source path and proposed same-token/unexpired retention, but the native reproduction and detailed remediation ownership belong to the admin agent. New peer debate was paused per Phase 1 instructions.

## Browser and test limitations

- Native current Chromium used /usr/bin/chromium, not merely source reasoning. Mobile widths exercised were 375px in custom fault reproductions, 375/1440 in tools history, and 393px with actual CDP touch in month navigation.
- Native Playwright WebKit launch was attempted. Its executable exists at /home/agent/.cache/ms-playwright/webkit-2336/pw_run.sh, but launch failed before opening a browser due to missing libgtk-4.so.1, libgraphene-1.0.so.0, libharfbuzz-icu.so.0, libmanette-0.2.so.0, libhyphen.so.0 and libGLESv2.so.2. No installation or dependency bypass was performed by this agent. Firefox was not exercised.
- public-loading.cjs passed temporary, persistent and Hebrew-data failures/recovery.
- tools-back-navigation.cjs passed history/draft/forward/Home/refresh on 375/1440, direct-entry fallback, and early-installed Home behavior, with no JavaScript errors.
- lecture-artwork-browser.cjs passed its native cache, update/unpublish, artwork, late-image and unsupported-Media-Session checks. lecture-autoplay-browser.cjs passed natural/trimmed ends, same-album boundaries, bookmark/trim handling, separate listening records, paused seek, preview and blocked-autoplay recovery.
- calendar-month-navigation.cjs did not finish. The initial run failed the inertia assertion. An instrumented repeat produced two real wheel events only 67ms apart and passed inertia, touch, vertical/bounds, cold-prefetch, cached/offline and background-refresh checks. It later stopped on a retired `Refresh calendar` label; the shared toolbar now uses its other refresh name. Do not convert the first timing-sensitive failure into a confirmed production defect or weaken the actual gesture logic to make an old test pass. Update the fixture selector and make burst timing deterministic as a QA maintenance task.
- Root separately reports 456 passing assertions across all 70 current .mjs suites. That is root's numerical/unit evidence, not this agent's native test count.
- No physical phone, WebKit execution, car/Bluetooth, real payment, delivered push/email, live private user data, existing contacts or production account changes were tested here. These remain explicit limitations, not implied passes.

## Changes and release boundary

This pass produced only audit scripts/evidence under /workspace/artifacts/site-audit. Product code and deployment remain untouched. Proposed fixes should be debated in Phase 2, implemented in an isolated local change after selection, then reviewed with regression evidence. Production publishing requires the user's explicit audit approval as directed by root's updated task instructions.
