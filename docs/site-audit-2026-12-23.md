# Website engineering audit and improvements

Date: December 23, 2026. Baseline: `9188a26dc40ccc67d0e7b11c147252f9ec670d7d`.

**Status: implementation and independent verification complete. Production deployment has not been approved or performed for this audit.**

The baseline is preserved at `backup/site-audit-9188a26d`. Reviewed work is on `audit/site-wide-review`, [draft PR561](https://github.com/cheskyshain-stack/zmanim-tool/pull/561). The separate TV tooling change is [draft PR562](https://github.com/cheskyshain-stack/zmanim-tool/pull/562), targeting its owning feature/tv-display branch. The [current architecture map](site-architecture.md) and [independent investigations and debate records](site-audit/2026-12-23/README.md) accompany this report.

## 1. Scope and what was reviewed

Exactly three independent reviewers participated: Architecture/Engineering, UX/Design, and QA/Critical Analysis. Each completed a separate broader investigation before two formal critique rounds. Preliminary observations exchanged before the detailed phased request are identified in the shared record rather than presented as independent consensus.

| Area | Review and exercised coverage |
|---|---|
| Home, Info and navigation | Opening HTML/hydration, four cards, next minyan, Info/contact groups, history, direct links, reduced motion, keyboard focus, installed-app return and loading/error states |
| Zmanim and charts | Weekly/seasonal/special route families, canonical shared schedule builders, workbook-calculation comparisons, room markers, chart navigation, current chart print controls and native PDF geometry |
| Donations | All five campaigns, optional collapsed details, Card/ACH, DAF and Neileich Zelle, clipboard behavior, synthetic merchant panels and entered-field preservation |
| Messages and calendar | Guest/signup/account entry, authenticated reading tabs, latest/unread positioning, refresh/pull-refresh, touch/wheel/month navigation, private-field separation, management permissions and session cleanup |
| My tools and accounts | All 11 task mappings, verified grants, People/access, nine permission switches, pending invites, role changes, history/activity, prepared frames, direct/back/forward/Home navigation and dirty editors |
| Private phone book and suggestions | Synthetic A:M contacts, sort/search/phone selection,17 ח ranges, full details, texting icons, owner import/revision/privacy; writing-only Info form, private owner inbox, attribution, unread state, retries and deletion |
| Lectures | Public/draft catalog boundaries, management, publication, moves, cover caching, local trim/playback, same-album continuation, streaming ranges, estimated listening reports, metadata artwork and errors/recovery |
| Seating and Yahrzeits | Scoped shared-account/PIN service boundaries, WebSocket revocation, model/date rules, imports and revision behavior; relevant editor/gate/print paths and unsaved Yahrzeit form |
| Shul screen | Exact separate TV source, canonical source synchronization, real isolated D1 draft/audit, view/manage separation, guest denial, revocation, retired public-cache cleanup and concurrent-save/privacy regressions |
| Legacy administration and distribution | All14 admin tabs and visible-control census, PIN-gate assumptions, settings/backups/import safety, program/help, public/offline build, static references and deployment workflows |
| Backend and codebase | Native module architecture, Worker/DO/D1/KV ownership, API authorization, origins, validation/escaping, revision/idempotency boundaries, loading/cancellation, growth/retention, dependency advisories and release sequencing |

The UX census opened15 entry routes at 320/375/760/768/1440px:75 healthy viewport checks. It opened all 14 actual admin content tabs at 375/768/1440px:42 additional checks. These reported no horizontal overflow, script exceptions or basic visible unnamed controls. Deeper workflows were covered by the separate suites listed below. Root also inventoried17 main static entry documents with no missing referenced local assets.

This was a comprehensive route/feature/code-boundary review and representative edge-case test project. It was not an execution of every saved document, every possible input/role/year combination, every third-party provider action, or every physical device.

## 2. Confirmed problems

| ID | Priority | Verified problem |
|---|---|---|
| A01 | High | A temporary account-check failure removed the active tools iframe and lost an unsent draft. A successful unrelated permission update could do the same. |
| A04 | High | A tools page left open overnight automatically reloaded and replaced an edited Schedule messages draft without a warning. |
| A05 | High | Moving a published lecture into a populated unpublished album silently published that album and exposed its other recordings. |
| A02 | Medium | Shared account settings started duplicate requests with no deadline. An API call waiting on those settings could switch to a different account before dispatch. The reproduced wrong-account call was correctly denied 403 by the server. |
| A06 | Medium | Missing `AbortSignal.any` produced false connection/access failures. This was verified with feature-absence emulation, not claimed as a physical old-phone test. |
| A07 | Medium | A failed public lecture catalog had no page-level Retry; its request could wait indefinitely. |
| A03 | Medium | Explicit public in-document navigation removed the activated link and left keyboard focus on BODY. |
| A08 | Accessibility | The filter-recovery message textbox lacked an accessible name. |
| A09 | Accessibility | Small Home next-minyan gold text measured4.428:1 on white, below the4.5:1 normal-text threshold. |
| A10 | Low | Offline-program help described a retired publishing operation. |
| A11 | Tooling maintenance | The development/deployment dependency graph had four affected package entries, three high and one moderate. The runtime-dependency advisory scan reported zero known advisories. |
| A12 | Test maintenance | Several old browser fixtures expected eight switches, removed controls or old labels. One wheel test mixed a real gesture burst with automation/renderer waiting, creating timing-sensitive expectations. |
| A13 | Medium | Read-only public tables/settings downloads lacked finite read budgets and in-flight sharing; failed or malformed inputs needed reliable retry behavior. |
| A15 | High | After the actor guard rejected an old request, some callers could retain the old account's private directory, inbox, report or management content until another refresh. |
| A16 | Accessibility | Hidden prepared owner dialogs could steal focus; healthy background validation could redraw the focused menu; explicit Retry could leave focus on BODY. |
| A17 | Reliability | An interrupted HTTP200 response body was initially treated like completed invalid identity data; explicit stale Home navigation could issue a second draft warning. Both were found and corrected during verification. |

## 3. Solutions proposed by each reviewer

- **Engineering:** retain existing still-authorized work without trusting stale permissions for new access; preserve destination publication during moves; add precise visibility disclosure; repair stale permission fixtures; separate external I/O from critical database sections only with atomic final rechecks; measure historical-data growth before changing retention.
- **UX/design:** focus the actual destination after deliberate navigation; avoid focus theft during background work; add a textbox name; darken only the measured Home text token; remove contradicted help text; preserve the existing navy/gold/cream and green listening designs.
- **QA/skeptic:** defer passive overnight refresh in tools; bound/share configuration reads; capture account identity across asynchronous work; retain cancellation with a tested fallback; provide catalog Retry without duplicating the audio/controller; challenge fixture failures and require actual cross-engine/error-state tests.

The supervisor additionally evaluated a pinned tooling candidate, static dependency/load measurements, public read-only loader changes, native printing, TV integration, offline generation, and a PR-only regression workflow.

## 4. Significant disagreements and their resolution

| Question | Challenge | Final decision |
|---|---|---|
| Keep an editor when validation fails? | Keeping all last-known permissions could open unseen private tools under stale authority. | Retain only an existing same-token/identity/unexpired active editor, block new/prepared tools, and clear on definitive denial or loss. |
| Do all role changes require discarding work? | Editor/viewer labels derive from Calendar/Messages grants, so an unrelated scope change can flip the label without removing the selected grant. | Use owner-versus-nonowner authority and actual selected permission, not literal nonowner role equality. Identity/owner-class changes still invalidate. |
| Automatically publish the move destination? | A different recording's move exposed unrelated hidden destination recordings. Reverse moves can also change selected-track visibility. | Preserve destination and individual flags server-side; show final public/hidden counts from current draft flags and missing status in both directions. |
| Use “Move and publish” or a confirmation protocol? | Mixed selections may keep some tracks hidden; an acknowledgement bit adds client/protocol migration without adding an authorization boundary. | Use “Move N recordings” with exact adjacent outcome information. No new modal or acknowledgement API. Stricter publication-approval policy is a separate decision. |
| Focus every rerender or only keyboard navigation? | Either can steal focus during background activity or produce inconsistent pointer/assistive navigation. | Successful explicit SPA links and keyed logical Back/Home intent get preventScroll focus; hydration, polling and ordinary history do not get blanket focus changes. |
| Add timeouts everywhere? | Mutation acknowledgement can be ambiguous; automatic retry can duplicate data. Audio/export streams are different from small JSON reads. | Bound shared config/catalog/read-only data. Defer mutation/streaming policy until idempotency and acknowledgement are designed. |
| Unlock all backend requests for speed? | Existing serialization protects uniqueness, capacity, owner setup and revisions. | Do not remove the lock blindly. Record the measured queueing problem and require a staged transaction/race design. |
| Redesign the public site or switch frameworks? | Healthy native layouts were consistent; static graph size alone is not a user-experience benchmark. | Preserve the design identity and working architecture; apply only measured fixes and document future profiling work. |

## 5. Supervising decisions and rationale

Selected changes address reproduced data loss, publication intent, actor identity, reliable recovery, accessible interaction and maintainable verification. They preserve existing storage identities, user configurations, schedule authority, approved navigation and private/public boundaries.

A recoverable baseline and a separate pinned-tooling commit were kept. There is no database migration or cleanup of user records in this audit. Paused calendar imports/reminders/Google integrations remain paused. No real feedback, account creation, message, donation, notification or listening record was generated in production.

The concurrency, diagnostics and historical-storage recommendations remain separate because their safe designs require additional transaction, privacy or retention decisions. They are not represented as fixed.

## 6. Changes implemented

- Tools preserve the actual editor/draft across transient checks and unrelated fresh access changes. Hidden preparation is reconciled separately; new access waits for fresh validation. Explicit expiry/revocation remains enforced.
- Passive daily refresh defers on My tools. Approved explicit navigation keeps normal draft handling.
- Lecture moves preserve destination state and unrelated recordings. The UI labels published/unpublished destinations and explains exact final visibility, including mixed and missing tracks. Release ordering is backend-first: Pages waits for the deployed lectureMovePublication:1 capability; the client does not add a runtime capability request.
- Shared signal helpers preserve native behavior or compose a fallback, clean listeners and allow one waiter to cancel without aborting another's shared request.
- Account requests capture their actor before configuration waits, cancel changed actors before dispatch and reject old responses without clearing a newer account.
- Configuration has a 10-second full-read budget. Public tables/settings/catalog have 20-second budgets. Read-only settings share raw in-flight data only; later reads revalidate and date-specific chart computation stays independent. Table inputs are validated before caching.
- Lecture errors expose Retry while preserving one audio element, event handlers, playback settings, trim behavior and metadata.
- Public navigation has deliberate destination focus; recovery text has a name; the measured Home gold token is corrected; obsolete offline publishing wording is removed.
- The calendar deployment toolchain is pinned to 4.177.0, and the seating deployment references use the same tested version. The separate TV tooling branch also pins 4.177.0. Runtime dependencies, compatibility dates, bindings and user data are unchanged. Exact-config bundle dry-runs and isolated services are used to check compatibility.
- The already-used Playwright browser tool is declared/pinned for reproducible tests. A read-only PR/workflow-dispatch check builds and runs source, isolated-service and browser regressions without deployment credentials.
- Verification refinements immediately clear old-account private views without clearing a replacement account; defer hidden modal activation; preserve healthy menu focus; distinguish interrupted body I/O from completed invalid JSON; and avoid a second warning after an approved stale navigation.
- Current architecture, independent findings, both debate rounds and final verification are documented. Verified old fixtures are corrected without restoring obsolete product controls.

## 7. Verification results

Baseline: 70 source test files, 456 tests passed, zero failures/skips. After implementation: 74 source files, 472 tests passed, zero failures/skips. The final aggregate used two concurrent source-test processes and completed in approximately 18.2 seconds; this is not a comparable application-performance benchmark.

The complete 18 pre-deployment private-service test groups passed locally under the updated pinned toolchain. These include accounts/grants, manual calendar/privacy, announcement dates/history, paused imports/integrations, feedback, message/print audience, Phone book, lecture publication/streaming/trims/statistics, account presence and the exact seating PIN exceptions.

Native Chromium and Firefox 153 recovery suites passed configuration header/body deadlines, failure/retry, invalid catalog, single audio/15-second controls, missing-any fallback, public routes, authenticated reader tabs and retained draft recovery. All three reviewers independently rechecked the combined implementation. Native Chromium and Firefox focus/history/dirty-Cancel checks passed at 375/768/1440px, and both stale-page suites passed fourteen cases. Expanded nine-group recovery checks passed in both engines. Focused resilience tests exercised real interrupted HTTP200 bodies and hidden modal activation. Final Phone book tests verified immediate old-content clearing while preserving a replacement account. The independent verification files preserve earlier failures and the corrections that followed.

The separate [TV hosted review workflow](https://github.com/cheskyshain-stack/zmanim-tool/actions/runs/51223052904) passed 43 tests in its eleven release suites, build and exact config dry-run. Local candidate TV tooling with reviewed canonical source passed 191 pure cases across 35 model files; its four service-backed cases initially lacked localhost servers, then all four passed against the actual isolated TV/D1/account fixture. Those prerequisite failures are not hidden or counted as a single green full-suite run.

Other completed checks include synthetic donation/Info/Phone book workflows, actual isolated TV/D1 integration and four TV privacy/concurrency tests, imported-data rendering safety, current admin chart-print controls at 320/375/1440px, public failure/retry states, YAML parsing and all embedded workflow JavaScript syntax checks.

The [complete main hosted workflow](https://github.com/cheskyshain-stack/zmanim-tool/actions/runs/51224085113) passed source models, isolated services, Chromium tools/navigation/privacy, native audio/artwork/autoplay/trim, Firefox focus/recovery and WebKit 26.5 recovery. Its prior failure was a missing TV fixture and is retained in the decision record, with no weakened timing assertions.

**Final verification status:** source aggregate, isolated full tools/TV benchmark and complete contextual print suite pass. The print suite verified 168 native fixtures covering 225 schedule sheets plus six legacy chart PDF cases at 320/375/1440px, with zero script errors. The earlier interrupted run is retained as incomplete evidence. The pointer-focus diagnostic is complete and recorded as a pre-existing Firefox platform limitation below. Hosted main review run 51224085113 passed the complete workflow on code/test revision 97cb131b, including Chromium 154, Firefox 153 and WebKit 26.5; hosted TV run 51223052904 passed 43 tests, build and exact config dry-run. The final report commit changes documentation only. Native local file:// execution was explicitly blocked by browser policy; no bypass was attempted. The generated offline bundle parses and table inlining is reviewed, but that is not a native offline pass.

## 8. Measured before and after

| Measure | Before | Reviewed result |
|---|---|---|
| Transient account 503 with unsent message | Active iframe 1→0; draft lost | Same active iframe/draft retained; definitive loss still removes it |
| Unrelated grant update | Still-authorized editor remounted and draft lost | Existing frame retained; other prepared documents updated separately |
| Passive 25-hour tools return | Edited text replaced by regenerated content | Existing draft retained; deliberate navigation uses its guard |
| Move into populated hidden album | Destination became public and unrelated recording appeared | Destination remains hidden; selected flags/other recordings preserved |
| Shared connection initialization | Two simultaneous settings downloads in the reproduced entry paths | One shared bounded request per document |
| Concurrent Hebrew-table readers | Potential duplicate four-file batches | Four downloads total for two concurrent callers; successful tables reused |
| Concurrent published-settings readers | Independent downloads | One shared in-flight input; a later call fetches afresh |
| Account changed during cold settings | Request dispatched as the second account; server denied 403 in the test | Canceled before dispatch; old responses cannot replace/clear the new actor |
| Home small gold text | 4.428:1 on white | At least 4.614:1 across 24 measured Home variants, preserving geometry/weights/urgent red |
| Known affected calendar tooling package entries | 4 | 0 in the selected audit; runtime scan remained 0 |
| Known affected TV tooling package entries | 6 | 0 in the separately reviewed TV candidate; runtime scan remained 0 |

The isolated prepared-tools benchmark passed its unchanged 350ms wall-clock budget for all nine tested tools. Native click-to-ready ranged from 2.0 to 14.8ms; automation wall time ranged from 45 to 140ms. These are synthetic prepared-tool measurements in this environment, not cold-network or real-phone guarantees. The early saved-account tools link appeared before application modules/account responses in all six tested hinted cases.

The timeout harnesses shorten native timers for reproducible fault injection and separately assert the configured 10/20-second production budgets. They do not claim every real 20-second wait was measured. Mobile/tablet widths are viewport tests, not physical devices. Static import estimates (public 103 modules / 882038 uncompressed bytes; admin 129 / 1329910) are not compressed-transfer or real-user latency measurements.

## 9. Remaining limitations and unresolved issues

- CommunityCalendar serializes a slow external domain check with unrelated work. A held 300ms DNS reply delayed a synthetic existing session about 308ms; no production capacity incident was measured. The current lookup is bounded, but the staged concurrency redesign remains open.
- Cumulative listening/activity history and repeated feedback-summary scans need realistic growth benchmarks, monitoring and an explicit export/retention strategy. Existing history was not truncated.
- Optional private diagnostics need redaction/retention decisions; observability was not switched on as a side effect.
- Firefox 153 has a reproduced first-click focus limitation when a previously hidden iframe becomes visible: the first trusted textarea click can leave focus on BODY; the second identical click focuses normally. It is identical on the baseline and candidate, and a static page with no app code reproduces it, including with no inert attributes. Removing accessibility guards therefore does not fix it. DOM identity remains stable, no event is canceled, and no existing text loss was observed. Verified keyboard input retains the exact draft and receives the correct Back warning. A physical Firefox check and browser-vendor follow-up remain; no speculative focus handler was added.
- Real Safari/iPhone/VoiceOver, car/Bluetooth/Android Auto/CarPlay, merchant payment processing, delivered notifications, OAuth activation, physical printing and packaged desktop installation were not certified. Local WebKit launch was blocked by missing OS libraries. Native WebKit 26.5 recovery checks passed on the disposable hosted runner after its normal browser dependency installation; this is not physical Safari/iPhone certification.
- Native offline file execution is blocked in this local browser environment. Syntax, generation and canonical table tests are available, but are not a substitute for an offline device smoke test.
- Email syntax/DNS checks still do not verify mailbox ownership or shul membership. Invite-only/verified-email/owner-approved admission is an intentional policy choice, not silently imposed by this audit.
- This is not a complete penetration test, WCAG certification, production load test or guarantee that no undiscovered issue exists. Source-reviewed and natively exercised states are distinguished in the individual records.

## 10. Recommended next steps and release

1. Review [main PR561](https://github.com/cheskyshain-stack/zmanim-tool/pull/561) and [TV tooling PR562](https://github.com/cheskyshain-stack/zmanim-tool/pull/562), the final test evidence and publication/access behavior. Production deployment requires the user's explicit approval for this audit.
2. Design a separate bounded external-I/O/atomic-commit concurrency change with duplicate-account, capacity, first-owner, revocation and revision races covered.
3. Measure cold/cached performance on real low-end phones before route-level code splitting. Preserve early Home/Info/tools behavior and offline output.
4. Benchmark accumulated history and summaries, then choose counters/aggregates/export/retention without inventing older data or deleting required reports.
5. Run physical iPhone/Android, assistive-technology, notification, car and offline-copy checks with representative users. Define the supported browser/device baseline from that evidence.

The audit branch is reviewable and recoverable. Nothing in this report authorizes production deployment by itself.
