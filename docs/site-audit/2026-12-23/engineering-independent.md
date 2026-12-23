# Engineering independent audit

Auditor: audit_admin, assigned Architecture and Engineering after the formal audit scope update.
Baseline: `/workspace/lectures-work`, `audit/site-wide-review`, based on main `9188a26dc40ccc67d0e7b11c147252f9ec670d7d`.
This pass uses source inspection and isolated native Chromium/Workerd tests. It did not change source, build output, production data, deployment configuration, grants or integrations. The earlier tools draft-loss discussion was preliminary; the broader findings below were recorded independently before Phase 2.

## Architecture and complete route/feature inventory

| Route or surface | Implementation and data flow | Engineering coverage in this pass |
| --- | --- | --- |
| `/` Home | Static opening HTML plus public schedule snapshot, then ES-module `luach.js` hydration; next minyan, four congregation cards, Info and passive My tools hint | Source reviewed: public opening remains separate from private account validation, history and SPA routing reviewed. Native tools reproduction enters the same app shell. Public visual sweeps delegated to the user-requested separate UX pass. |
| `/week/` | In-document route; public schedule tables and shared canonical minyan builders; previous/this/next week | Source inventory and router review. Schedule authority/calculation rules reviewed in CLAUDE, no times changed. Root is independently running model and print regressions. |
| `/chart/` | Current seasonal charts, public published copies and contextual print flow | Source inventory. Printing/calculation browser verification is root's separate task, not claimed as executed here. |
| `/schedules/` | Special schedule selection and rendered public posters, backed by shared builders | Source inventory and route/deep-link model tests included in the admin-home suite. Individual holiday posters not all exercised by this agent. |
| `/donate/` | Cardknox giving forms in iframe/panel, DAF and Zelle choices, collapsed descriptions, Info | Source/data-flow inventory. Actual payments, DAF transactions and financial-provider actions not performed. |
| Shared Info | Public contact directory, sign-in/out actions, writing-only suggestions, granted private Phone book | Source reviewed. Private phone book and suggestion-account attribution service suites passed. |
| `/tools/` and `?tool=...` | `home-tools.js` validates a bearer session; `home-tool-screen.js` prepares at most two permitted same-origin iframe documents; browser history and dirty-editor leave handling coordinated with the parent | Source reviewed and native Chromium 375px reproduction performed. Confirmed transient revalidation failure destroys an active editor draft, E1 below. |
| `/messages/` | Shared account registration/sign-in, reading Messages/Calendar tabs, unread markers, refresh, alerts, account options | Account/session and permission service coverage passed; reader and management split reviewed. This agent did not send real messages or subscribe a phone. |
| `/calendar/` | Legacy redirect into the shared Shul Updates reader, retaining permitted parameters/fragments | Address-routing tests passed. Redirect markup source reviewed. |
| `/admin/calendar/` | Legacy calendar/account address and retained message-alert service-worker identity/scope | Address and PWA identity tests passed. Existing push scope must remain unchanged. |
| My tools: Manage calendar / Manage messages | Separate management contexts using the real verified server grants; server-side private calendar fields and own-event rules | Permission API suite passed all independent combinations, direct write denials, private field filtering and revocation; source reviewed. Native Manage messages draft used for E1. |
| My tools: People & access | Owner-only compact people list, per-person independent switches, manual invites/resets, accessRevision conflicts, sign-in and last-active reports | Permission and presence API suites passed. Source reviewed including stale write handling and owner protection. Two existing browser tests have a stale eight-switch assertion although there are now nine permission keys, E3. |
| `/texts/` Schedule messages | Separate granted scheduleMessages tool; generated text and local editing/copy controls | Entry gating and source reviewed, scope isolation covered by permission suite. Every seasonal editable text flow not exercised here. |
| `/seats/` | Shared-account seating grant or the exact two approved PIN identities; local editor/save/print state; SeatsWorkspace DO plus live WebSockets | Isolated service suite passed scoped HTTP and WebSocket access, PIN bypass denial and revocation. Entry and locking source reviewed. Root is exercising relevant print routines separately. |
| `/yahrzeits/` | Separate yahrzeits permission and service scope; members/observances, calendar/list, spreadsheet imports and reports | Model suite passed, separate seating/yahrzeit service scopes and direct denials passed; source reviewed. Native full editing/import/print flows not all exercised here. |
| `/lectures/` Shiurim | Public published-only library; range-streamed Drive audio, same audio element, trims, automatic same-album continuation, local preferences, privacy-preserving listening events and Media Session artwork | Published/draft separation, streaming, range/HEAD, grants, publication and sync preservation service tests passed. Current player and artwork architecture reviewed. Actual physical Bluetooth/CarPlay/Android Auto not tested. |
| `/lectures/manage/` | Delegated lectures permission; album/track titles, order, publication, cover upload, move, Drive refresh, draft preview tickets | Source and isolated lecture service suite passed including access revocation, draft tickets, current revisions and cover privacy. A further isolated move scenario exposed E7 below. No source Drive file modified. |
| `/lectures/statistics/` | Owner-only cumulative play ranges and estimated listeners, indexed SQL records, snapshot date windows and paged details | Owner exclusion, draft rejection, reporting validation and owner-only report service tests passed. Query and storage growth reviewed, E5. |
| My tools: Comments & suggestions | Owner-only inbox; public writing form is separate; read/delete, unread badges and verified account attribution | Suggestion account suite passed attribution, stale/revoked guest fallback, forged metadata rejection, immutable retry, owner-only reads and deletion. Source reviewed. |
| `/tv/`, `/tv/controls/`, legacy `/admin/display/` | Separate `feature/tv-display` service/checkout, current shared account verifier, tvView/tv scopes, D1 display data and legacy Cloudflare Access management | Source/API boundary inventory and shared-account verification reviewed. Main permission suite exercised tvView/tv grants. No matching built TV dist was available in the selected TV checkout, so a full native two-service TV test is explicitly not claimed here. |
| `/admin/` | Existing local PIN entry for chart generation, layouts, saved copies, posters, schedule settings/backups, status/preview, statistics and legacy management entry | Admin-home/routing and analytics unit/model tests passed. Source inventory includes local settings and saved copies. No PIN or schedule configuration changed. |
| `/privacy/google-calendar/` | Existing integration disclosure page | Static source inventory only. Google integration is paused and was not activated. |
| Offline/desktop distribution | Build creates comment-stripped public dist and self-contained offline output, with content-hashed imports; desktop wrapper/build workflow is separate | Build process/source reviewed. Root provided a shared successful build. Native packaged desktop installation and offline file opening were not exercised by this agent. |

## Backend, database and defensive-security review

- Frontend is native ES modules, shared pure schedule/model helpers and route-specific controllers rather than a framework SPA. Static route entry documents retain direct links and no-JavaScript navigation where applicable. The build produces the public artifact and stamps shared module hashes.
- CommunityCalendar is one named SQLite-backed Durable Object for accounts, sessions, invitations, manual events, announcements, feedback, owner activity and the private directory. All fetch routes run inside `blockConcurrencyWhile`, relevant to E2. Session cleanup exists for expired sessions, rate-limit records, invitations and Google state.
- LectureLibrary is a separate Durable Object with catalog/cover records and SQL `lecture_plays`, `lecture_samples`, `lecture_listeners`. The initial-play time index and per-play primary keys support reporting; per-play section ranges and sequence checks preserve idempotency. Published media is streamed rather than fully buffered.
- SeatsWorkspace is separate. Its server validates the shared account grant for HTTP, incoming socket messages and outgoing broadcasts; PIN exceptions are exact approved identities, not substring matching. Yahrzeits uses its own scope. Revision transactions protect shared changes.
- TV has a separate service and D1 store. The shared login is checked by a service request; a viewing grant is different from managing the screen. Public persisted TV caches were intentionally retired.
- Site statistics uses an independent Worker/KV archive and aggregate Cloudflare queries with bounded request budgets, snapshots, timeout handling and API-token redaction. It is intentionally a public aggregate report, not a private account database.
- Confirmed defenses from source and passing synthetic suites: server-authorized grants and owner-only operations; fresh account verification instead of trusting saved switches; strict origins on private APIs; no-store private responses; bounded JSON uploads; field allowlists; literal escaped calendar/feedback content; raster-only validated album uploads; fixed/approved external endpoints; manual Drive redirect host validation; original session/PWA identity retained.
- No authentication bypass, cross-grant access or private Phone book/inbox disclosure was reproduced. This is not a claim of a complete penetration test or proof of security. No cryptanalysis was performed.
- `CALENDAR_MESSAGE_IMPORT_ENABLED`, `CALENDAR_REMINDERS_ENABLED` and `GOOGLE_CALENDAR_ENABLED` remain false. Manual calendar and existing message phone alerts remain separate. No paused path was enabled.

## Findings and alternatives

### E1. High: transient tools access-check failure loses an unsaved draft

Status: confirmed native reproduction, not merely inferred from source.

Evidence: `js/home-tools.js:94` clears `user` for every error, including HTTP 503 and connection failures. `draw()` at line 59 calls `screen.clear()` when there is no user; removal never goes through the normal dirty-editor leave confirmation.

Reproduction: enter `/tools/?tool=messages` using a valid synthetic manager; type an unsent message; respond 503 only to the parent document's `/api/session` request and dispatch focus. The active iframe count changes from 1 to 0 and the draft disappears. The same manager's real isolated backend session still returns 200. No JavaScript error was needed.

Artifacts: `admin-repro.cjs`, `admin-repro-result.json`, `admin-transient-draft-loss.png` in this audit directory.

Preferred solution: distinguish confirmed authentication/grant loss from transport/retryable failure. Preserve only the existing same-token verified active editor while that session remains unexpired, show a quiet retry status, and block opening/preparing additional tools until revalidation succeeds. Clear immediately on 401/403, token replacement, expiry or a verified grant removal. All writes remain server-authorized. Add a native failure/recovery regression plus separate confirmed-revocation and expiry cases.

Alternative: retain an in-memory draft while covering/removing the frame and offer Restore after verification. This is more disruptive and requires each tool to export/restore drafts safely. Never persist private drafts just to hide the problem, and never treat stored switches as fresh authorization.

### E2. Medium: one slow external email-domain check queues unrelated account/calendar work

Status: confirmed isolated Workerd behavior; production load/latency was not measured.

Evidence: `worker/calendar/worker.js:458` wraps every CommunityCalendar request in `blockConcurrencyWhile`; account creation at lines 649 onward awaits `requireMailDomain` within that block. `worker/calendar/account-email.js:41` permits a five-second DNS timeout. The same architecture also contains other optional network operations.

Reproduction: hold one synthetic signup's DNS reply, then send an unrelated existing owner's GET `/api/session`. The existing session remains unresolved while DNS is held; after releasing it, signup returns 201 and the existing session 200. A 300ms held reply caused about 308ms of unrelated session delay. There was no actual DNS or production request.

Artifacts: `engineering-dns-queue-repro.cjs`, `engineering-dns-queue-result.json`.

Preferred solution: move slow external validation outside the global mutation critical section, then atomically recheck duplicate addresses, counts, grant permissions and relevant revisions before writing. Preserve server-side rate limits and never accept a client-provided 'domain checked' flag. This is a scoped engineering change requiring concurrency tests, not a one-line removal of all serialization.

Alternative: a small separate validation service/DO or explicit bounded validation stage. Splitting every calendar feature across services is unnecessary at current scale. Keep the current bounded DNS timeout/caching even after the scheduling improvement.

### E3. Medium maintenance gap: two broad native access suites contain stale permission-count assertions

Status: confirmed source mismatch; not a product access-control failure.

Evidence: `js/account-permissions.js` now declares nine switches including `phoneBook`; `tests/home-tools.cjs:90` and `tests/account-permissions-browser.cjs:28` still expect eight visible person switches. `CLAUDE.md:210` also says eight. A correct current People & access UI can therefore fail these old broad browser assertions before later checks run.

Preferred solution: update the explicit expected switch labels to include View phone book, check the actual delegated behavior and owner protection, and remove the fixed historical count from prose. The user-visible ninth switch is intentional and must not be deleted to make an old test pass. Review other retired selector checks as test maintenance, not a reason to restore removed product navigation.

### E4. Medium operations recommendation: private Worker error diagnostics are disabled

Status: configuration observation, not a reproduced outage.

Evidence: `worker/calendar/wrangler.jsonc:43` has observability disabled; Worker catch handlers intentionally return generic errors. That protects details but gives little direct production evidence for unexpected failures.

Preferred solution: propose sampled, short-retention structured diagnostics containing request ID, route family, status and duration, excluding tokens, email addresses, names, messages, contact rows and audio/listening identifiers. Correlate the request ID in the safe user error. Configure budget/retention and access deliberately. Do not automatically enable paid logging or send private contents to a third party.

Alternative: owner-visible aggregate health checks and deployment smoke tests only. Those are useful but cannot explain intermittent live failures as well as privacy-safe diagnostics.

### E5. Medium scale recommendation: cumulative activity/statistics storage and badge reads need a growth plan

Status: source-based growth concern; no present capacity failure or inaccurate count was reproduced.

Evidence: `worker/calendar/lecture-statistics.js:18` retains a sample for each reported sequence; `feedbackSummary` at `worker/calendar/site-feedback.js:32` scans all feedback entries for each unread summary. Main calendar activity/read markers are retained historically. The current account and Phone book limits bound those datasets, but cumulative listening/feedback history has no equivalent small bound.

Preferred solution: retain required history, introduce transactional summary counters for feedback with an idempotent rebuild/check path, benchmark reporting with a realistic synthetic history, and add an owner export/backup and storage monitoring plan. Consider daily aggregates or compacting superseded listening samples only after defining how historical snapshots and per-play details remain correct.

Alternative: keep current design while traffic is modest and measure before changing. Blind retention deletion would violate the user's historical-report expectations and is not recommended.

### E6. Low architecture recommendation: concentrated controllers and historical instruction drift make safe changes harder

Status: source maintainability observation, not a recommendation for a rewrite.

Evidence: calendar-view is 1,086 lines, Seats app 960, CommunityCalendar worker 907; CLAUDE.md is 2,964 lines and contains later superseded calendar workflows alongside the current rules.

Preferred solution: establish a short current architecture/route/access contract, mark historical rules explicitly, and extract one well-tested feature at a time behind stable interfaces. Keep shared schedule builders and the supplied calculation authority. Do not change frameworks or split every module just for consistency.

### E7. High: moving a published recording can publish other recordings in an unpublished destination album

Status: confirmed isolated current service reproduction. This affects publication intent, not account permission bypass.

Evidence: `worker/calendar/lectures.js:203` sets `nextTo.published` to true when a published recording comes from a published source. Destination recordings retain their individual published flags, so an album that was explicitly unpublished can expose its existing recordings too.

Reproduction: publish each of two synthetic albums, then explicitly unpublish the destination. Its existing recording retains its individual flag but is correctly omitted from the public catalog because the album is unpublished. Move a different published recording from the other album into it using only `/manage/move`. The move returns 200, silently republishes the destination album, and the previously hidden existing destination recording appears in `/api/lectures/library`. There is no explicit Publish album/Publish all request during the move.

Artifacts: `engineering-move-publication-repro.cjs`, `engineering-move-publication-result.json`.

Preferred solution: moving should preserve the destination album's published state. Preserve each track's individual flag without exposing it through an unpublished album; the owner can separately publish the destination deliberately. Warn when a previously public moved recording will become unavailable because its destination is unpublished. Add a service regression for a populated explicitly unpublished destination, not only an empty newly created album.

Alternative: an explicit confirmation that the move will publish the destination, followed by a clearly scoped publication action. Publishing the whole destination as an unmentioned side effect is not suitable. This behavior needs owner review because keeping an already-public recording public during a move may be an intentional product preference; either solution must preserve the user's publishing control and state exactly what happens to the destination's existing recordings.

## Executed checks

- Native 375px Chromium tools draft-loss reproduction with isolated current account and calendar services: confirmed E1, no console errors.
- Isolated Workerd external-DNS queue reproduction: confirmed E2 without contacting a resolver.
- Isolated lecture move/publication reproduction: confirmed E7; moving a different published track made a previously hidden destination recording public without an explicit publish action.
- `node tests/account-permissions-service.cjs`: passed independent switches, invitations, pending grants, owner-only controls, private calendar fields, same-token grants/revocations, PIN bypass denials and WebSocket revocation.
- `node tests/phone-book-service.cjs`: passed owner-only replacement, columns A:M, independent grants, search/paging, revision conflicts, no-store, revocation and sign-out.
- `node tests/site-feedback-accounts-service.cjs`: passed verified attribution, guest/stale/revoked fallback, forged metadata rejection, immutable retries, private acknowledgment, owner-only reads and deletion.
- `node tests/account-presence-service.cjs`: passed owner-only activity, server identity/time, coalescing, unknown history and revoked sessions.
- `node --test tests/admin-home.mjs tests/calendar-address.mjs tests/admin-analytics.mjs tests/yahrzeits.mjs`: 30 passed, no failures/skips.
- `node tests/lecture-service.cjs`: passed catalog, draft/publication, range streaming, covers, delegates, moves and Drive resync preservation.
- `node tests/lecture-statistics-service.cjs`: passed private reporting, public listening validation, owner exclusions, cumulative/idempotent ranges and unchanged account/message records.

## Limits and next phase

No production writes, accounts, messages, invitations, payments, alerts, imports or permission changes were performed. No actual car/mobile hardware, packaged desktop installer, real Push delivery, paused Google integration or production backup restore was exercised. Root and the two other requested agents have separate public UX, native print, performance and browser passes; their results must be labeled separately rather than attributed to this agent.

No source fix has been applied in this phase. E1 and E7 are strong first fix candidates; E7 needs an explicit choice of publication semantics. E2 needs a concurrency design; E3 is targeted test/document maintenance; E4 through E6 are measured follow-up recommendations. Deployment remains gated on the user's explicit approval for this formal audit.
