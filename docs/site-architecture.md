# Current site architecture and change boundaries

This is a current-state map for maintainers; the detailed schedule and product rules remain in CLAUDE.md.

## Delivery and entry points

The congregation website is a native-ES-module application served from generated static route documents. Source files are reviewed in Git. `build-offline.py` generates comment-stripped `dist/`, content-hashed module maps and the self-contained offline copy. `scripts/build-schedule-api.mjs` adds the short public schedule feed and the opening Home view. The public site is published from main through GitHub Pages. The TV is a separate Worker build from feature/tv-display that copies the exact approved canonical schedule source.

Public route families: Home, weekly times, seasonal charts, special schedules, Donate, and the published lecture library. Shared Info contains public contact information, sign-in/out and the writing-only suggestions form. The Phone book is a separate explicitly granted private read view. Redirects preserve old calendar/account/PWA identities. The privacy page describes the paused optional Google integration.

## Authoritative schedule data

The supplied workbook functions and saved shared tables determine astronomical calculation definitions. Existing user-approved minyan times, room markers, rounding rules and location settings remain authoritative. Public weekly views, printable charts, API projections, next-minyan cards, scheduled text and TV reuse the same shared builders. A UI performance or architecture change must not invent another schedule source, adjust times, or silently publish a new chart layout.

## Accounts and data ownership

CommunityCalendar is one named SQLite-backed Durable Object for shul accounts, sessions, manual calendar events, announcements/read markers, feedback, account activity and the private Phone book. The server verifies active sessions and current grants for each protected operation. Stored browser account information is only a hint, not authorization. Owner-only controls include people/access, private history, feedback inbox and lecture statistics.

The nine independent grants cover calendar, messages, schedule messages, seating, yahrzeits, screen viewing, screen controls, lectures and Phone book reading. Owner authority remains separate. A normal signed-in reader sees the same Messages/Calendar reading interfaces even when the account also has management grants. My tools opens only assigned management/viewing documents after validation. Prepared private documents are memory-only and may not record hidden feed reads or views.

SeatsWorkspace separately owns shared seating and Yahrzeit scopes, revisioned changes and account-checked live connections. The exact two legacy name/PIN exceptions remain intentional. LectureLibrary is a separate Durable Object for Drive-linked album/track metadata, small covers and SQL listening aggregates/details. Library/media reads expose only published content. Title/order/cover/trim/publication changes are website metadata, not changes to Drive audio files. The TV owns separate D1 display data and rechecks the main account service for viewing versus management.

## Intentional boundaries

- The public suggestions form writes; only the owner inbox reads.
- Phone book contacts, inboxes and private calendar fields stay out of public bundles and browser persistent caches.
- Published content-hashed lecture pictures may be cached on the device; catalog/private preview responses remain fresh/no-store.
- Registration email syntax/domain checks catch obvious mistakes but do not verify inbox ownership or membership.
- Calendar-to-message imports, calendar reminders and Google sync remain independently paused. Normal manual calendar management and the separate message-alert feature are not the same switch.
- Legacy local chart-admin PIN entry is not a substitute for server account authorization on shared data.

## Loading, cancellation and active work

Account connection settings use a shared 10-second full-read budget, strict endpoint validation and retryable failed state. Public table, settings and lecture-catalog reads have 20-second budgets. Table data is validated and cached after success. Published settings share only an in-flight raw download; later calls revalidate, and automatic chart computation still uses each caller's requested date. Audio streams and mutations do not inherit a blanket short retry policy.

The API captures the active tab account before asynchronous initialization and rejects account changes before dispatch or before applying a response. An old response cannot clear a newer account. Canceling one waiter does not abort another waiter's shared settings request. Abort-signal composition uses the native API where available and a tested local fallback otherwise.

A connected tool retains only its same-actor, still-authorized active editor during a temporary account-check failure. It stops preparation/opening of new private tools until validation succeeds. Fresh unrelated grants, display-name changes and derived non-owner role changes do not discard that editor. Identity/owner-authority changes, selected-scope revocation, definitive denial and expiry still clear it. Passive daily refresh defers on the tools route; explicit navigation retains the normal unsaved-change guard. Private drafts stay in memory.

Moving recordings preserves the destination album's publication state, individual track flags and unrelated recordings. The editor labels destination status and shows precise final public/hidden counts, including mixed selections and missing Drive tracks. Moving is not an implicit Publish all command. Release the service first: the Pages deployment workflow checks lectureMovePublication:1 before publishing the new interface. There is no new per-move runtime capability request.

## Verification and releases

The PR-only review-checks workflow installs pinned service/browser tools, runs source and isolated service tests, builds public/offline output and exercises critical browser regressions without deployment credentials. Browser tests accept CHROME_BIN, BROWSER_ENGINE where applicable, and TEST_ARTIFACT_ROOT for reproducible disposable runners.

Use isolated synthetic records for private APIs, authoring, notifications, feedback, payments and listening tests. Browser viewport emulation is not a physical phone or car test. Numerical correctness, print geometry and preserved clocks require their existing dedicated tests, not screenshots alone. Keep build outputs, tested code and reviewed release hashes aligned.

For this audit, backup/site-audit-9188a26d preserves the baseline and audit/site-wide-review holds reviewable work. No audit branch is merged to main or deployed until the user's explicit production approval. A future staged concurrency/data-model change needs dedicated transaction, revision, revocation and rollback tests rather than bypassing the current serialization safeguards.
