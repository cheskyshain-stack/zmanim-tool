# Phase 5 independent QA verification

Baseline: main9188a26dc40ccc67d0e7b11c147252f9ec670d7d. Review branch: audit/site-wide-review. This records local verification only. No commit, push, merge, production record change or deployment by this agent.

## Executed checks

- tests/abort-signals.mjs and tests/calendar-api.mjs:14 tests passed. These cover native and fallback composition, already-canceled signals, reasons/listener cleanup, late rejected shared inputs, independent consumer cancellation, one settings request, strict endpoint/schema errors and healthy retry, full held-header/body deadline, captured actor before settings, signed-out/replaced actors, late401 and response-body races, and unchanged valid-session401 behavior.
- tests/async-recovery-browser.cjs passed in actual native Chromium and actual native Firefox153. Both engines exercised held configuration headers and bodies, deadline and Retry recovery, catalog503 -> malformed JSON shape -> healthy retry, unchanged single audio element and exactly15-second transport handling, missing AbortSignal.any fallback, honest empty catalog, Home/Week/Donate, private Messages/Calendar and the exact Tools iframe/draft surviving a transient parent503 then successful revalidation. Per-engine JSON/user agent and screenshots: /workspace/artifacts/async-recovery/chromium/ and firefox/.
- tests/calendar-month-navigation.cjs now passes completely with no browser JavaScript errors. It exercises cold prefetched months, real CDP touch and queued wheel burst, inertia/vertical/bounds behavior, cached offline navigation, populated background refresh, failed background fetch, document refresh preserving URL/month/day/focus and checking unread, retry recovery, actual401 clearing cached private events/session, and an owner remaining an ordinary read-only public Calendar user after reload.
- tests/lecture-move-service.cjs passed independently: populated/empty unpublished destination preservation, unchanged selected/unrelated flags, reverse/published moves, hidden/missing mix, revision conflicts, revocation and Drive resync.
- tests/lecture-move-browser.cjs passed independently at375px: Published/Unpublished destination labels, mixed/missing/current-draft final visibility, Move count, protected pending input, conflict preservation and accurate unpublished result.
- tests/public-data-loading.mjs passed independently against actual local HTTP: held headers and incomplete body deadlines, retry, filter diagnosis,404 split behavior, invalid table shape, raw in-flight sharing, completed-settings freshness and independent automatic chart dates.
- Syntax checks and git diff --check passed for the owned source and fixtures.

## Contrary evidence found during Phase 5

An additional native assertion exposed an accessibility defect in my newly added lecture Retry flow: after an explicit successful Retry the removed button left document.activeElement at BODY. This was not present in the old page-level design because it had no Retry action. I reported it before calling the release verified.

Correction is narrowly scoped in lectures-app.js: an explicit retry passes a focus intent through configuration/catalog loading; success focuses the loaded album/library heading with preventScroll, and another failed retry focuses the renewed usable Retry action. Initial loading and hidden/background results do not steal focus. It reuses the same audio/controller and does not add polling. The native fixture now asserts both successful and failed-retry focus.

Status: root shared rebuild3 completed. The complete async recovery fixture then passed again in both actual native Chromium and Firefox153, including successful-retry heading focus and renewed failed-retry action focus, while retaining the single audio/controller and the rest of the loading/account assertions. No further source edits after these final engine runs.

## Independent review of changes owned by other agents

### Verified-account UI and prepared frames

Reviewed home-tools.js and home-tool-screen.js. The accepted model is correctly separate from authorization: an existing verified same-token unexpired active frame can survive retryable errors; first verification remains blocked; stale preparation is paused and unused frames removed; new openings are intercepted while stale; a definitive denial, malformed actor, changed identity/owner authority, actual expiry or selected-grant removal clears. Grant reconciliation uses effective ordered tasks rather than permission-object key order. Unrelated Phone book/name/nonowner-derived role changes can retain an otherwise authorized current draft. Expiry has a local timer and does not rely solely on the next successful network call.

Reviewed the banner/flex CSS: the notice is outside the child editor, has a44px Retry action, and the current tool's remaining height accommodates the notice. Root/UX own actual small-height geometry checks. Engineering is also checking root's separate periodic pending-menu redraw/focus hypothesis; do not treat that as resolved merely because source review and active-draft recovery passed.

### Move publication and preview

The server change removes only the implicit destination published=true promotion. Existing from/to revision checks, source selection validation, destination size checks, IDs, per-track publication/missing metadata and source movedIds remain intact. Unrelated destination recordings are untouched. Native/API checks above independently pass.

The client computes selected final visibility from current draft track flags, destination publication and original missing status; it labels destination publication, uses Move N recordings, disables input while moving, saves the dirty source before mutation, captures selected IDs and preserves conflict errors. It does not recommend Publish all or add a blanket modal/acknowledgment protocol.

### Explicit navigation, passive reload, labels, contrast and copy

Reviewed the bounded Tools stale-refresh predicate in luach.js: passive checks exclude the whole tools route and live Tools state, while existing explicit-navigation guards and public stale refresh remain. The fix does not persist private drafts or call a timer-triggered discard confirmation.

Reviewed explicit navigation focus: the destination gets a programmatically focusable H1/main fallback with preventScroll, and a one-shot intent handles approved logical history transitions. The code does not unconditionally focus on every render, initial hydration or ordinary native history. Existing leave guards precede focus/history intent. Root/UX native tests provide the width/gesture/focus proof; this agent's cross-engine smoke independently exercises the public and Tools transitions but does not claim their entire accessibility matrix as its own.

The Home contrast token is scoped to the current Home card, preserving legacy beige, paired brown, urgent red, font size/weight and geometry. The blocked-recovery box has an accessible name without changing its text/copy/height path. Program help removes the retired publishing clause without reintroducing controls or asserting an unverified download size.

### Public read-only loaders, offline and build

Reviewed root's public source and tests. Published settings share only raw pending text, are separately parsed/built for caller-specific dates, and completed explicit reads remain fresh. loadPublished and fetchPublished retain distinct404 behavior. Hebrew tables keep only validated positive cache state; failed pending requests clear for later retry. Real full-body HTTP tests pass above. The20s signal does not affect audio/Drive streaming, payment forms, exports or Yahrzeit mutations.

Root reports the shared public/offline/API build and offline script parse pass. Local Chromium file:// opening is explicitly blocked with ERR_BLOCKED_BY_ADMINISTRATOR. This agent has not retried via flags, another browser, another route or another identity. Native offline file execution is therefore an outstanding environment limitation, not a passed check. Source/build review verifies the documented inline table replacement, but that is not equivalent to running the file.

### Tooling and review-only CI

Reviewed wrangler's pinned4.177.0 package change and the test-only Playwright1.62.1 manifest. Root separately installed the candidate, checked zero known advisory entries, ran current service fixtures and a deploy CLI dry-run. Those results are root's evidence, not a claim that production was upgraded.

Reviewed review-checks.yml: pull_request/workflow_dispatch only, contents:read, disposable Ubuntu browser dependency installation, model/build/service/browser steps and synthetic evidence upload. No production credentials, deployment job or push-to-main trigger is present. It includes Chromium plus actual Firefox and WebKit recovery checks after installing their dependencies on the disposable runner, and uses CHROME_BIN/TEST_ARTIFACT_ROOT. The local WebKit engine remains blocked by missing system libraries; a future GitHub result must be obtained before calling native WebKit verified.

## Fixture maintenance distinguished from product fixes

The original calendar-month fixture expected the retired Refresh calendar button name, Calendar sign in heading and an owner View as chooser in the ordinary congregation Calendar. It now invokes the actual shared refresh control, expects Shul Updates sign in, and asserts the current approved owner read-only reader before and after reload, including no add/access/view controls. No product feature was restored to satisfy old selectors. The real wheel burst is dispatched without a renderer-poll gap that could exceed the application's200ms quiet boundary; the same inertia and navigation assertions remain.

The new native recovery test supports BROWSER_ENGINE=chromium/firefox/webkit, CHROME_BIN and TEST_ARTIFACT_ROOT. Browser APIs missing AbortSignal.any are explicitly feature emulation. Actual Firefox evidence is recorded separately and is not relabelled as Safari/iPhone or car hardware proof.

## Remaining boundaries

- No physical iPhone/Android, native WebKit locally, screen reader, car/Bluetooth/Android Auto/CarPlay, actual payment, delivered push, production backup restore or actual shared hardware display was tested by this agent.
- DNS work inside global CommunityCalendar serialization, cumulative analytics/history growth and sampled diagnostics remain deferred findings. Do not claim them fixed or delete historical data/enable paid logs as a side effect.
- Paused Google/reminder/message-import integration flags, account/PWA/storage identity, canonical schedule facts and server authorization are preserved.
- Production publication requires the user's final audit approval. Review-only tests or a future draft PR do not authorize production deployment.

The initial Chromium/Firefox retry-focus reruns passed. Later independent UX testing exposed the additional actor-cancellation regression below; its combined Build4b native recovery retest now passes in both engines. Whole-audit release readiness still depends on root's isolated performance/print runs, the other reviewers' final results and the user's explicit production approval. This is not permission to deploy.

## Additional Phase5 contrary evidence: private-view cleanup after actor cancellation

UX ran the original full Phone book fixture and found45 synthetic private rows still mounted750ms after a revoked session and focus, clearing only at the next30s check. A parallel badge/request had already removed the shared token. The strengthened API actor guard correctly converted this old request into AbortError, but the Phone book session-check catch handled only401/403. This is a new caller cleanup regression, not an API authorization bypass or a reason to let an old401 clear replacement B.

The narrow correction checks actor identity at the private callers' completion/error boundaries. Phone book clears its in-memory records, full details, admin preview and controls immediately on mismatch; late imports/saves cannot revive old UI. watchAccountAccess treats changed actor as lost even after AbortError, removes a default private root synchronously before awaiting replacement authorization, and still retains an unchanged actor during transport failure. Lecture statistics closes old report/history/cache on identity mismatch or a definitive current403. Private Feedback refresh/read/delete catches check the inbox actor before reporting an error. None clears the replacement session or emits synthetic global storage events. Engineering independently found and fixed the analogous lecture-manager request boundary in its owned file.

Source/model verification: new tests/account-access.mjs exercises the real shared API helper and confirms same-actor network/503 retention, immediate changed-actor cleanup, selected-grant loss, replacement B preservation, synchronous default-root clearing before reauthorization and stopped-watcher suppression. It passes with the14 prior abort/config models,15total. Both expanded native fixtures parse and git diff --check passes. The Phone book fixture now accepts either accurate signed-out sentence while requiring zero private rows/details, and adds held-response sign-out/B replacement cases with a2s clearing bound; UX owns its final full native rerun. The cross-engine recovery fixture adds private statistics and inbox refresh/read cancellation races, also with a2s clearing bound and explicit B-token preservation. Those expanded recovery cases now pass on final shared Build4b in native Chromium154 and actual Firefox153, with zero page errors; evidence is /workspace/artifacts/async-recovery/{chromium,firefox}/checks.json.

Peer critique refined recovery: immediately emptying a default tool root could leave a blank page when replacement B was authorized, because requireAccountAccess returns a session without remounting the old application. The shared resetAccountAccess first replaces all old private content with a neutral Reopen this tool/Reload this page gate and then validates current access. An authorized replacement keeps that explicit action; denied or signed-out accounts receive the established gate. The model now also verifies authorized B. This matches Engineering's independent manager fallback and does not automatically transfer old drafts or caches to the new actor.

Further peer source review caught same-tool SPA interception of a plain Reload href in an embedded frame. The shared recovery link now explicitly targets _self, which both existing SPA interceptors defer to browser navigation. Actual embedded A-to-B replacement correctly makes the parent remove the old frame immediately, so the test does not disable that enforcement merely to reach a child action. Instead, native embedded statistics recovery forces a definitive report403 and then receives fresh owner authorization, clicks the resulting real recovery action and requires an actual child navigation and new report. That actual embedded navigation passes in Chromium154 and Firefox153; authorized replacement B recovery is separately proven by the model, while direct report/inbox B cleanup is proven by native tests. The early run's missing synthetic-password fixture property and detached-frame expectation were fixture issues corrected without any product change or rebuilt source. A manager-specific authorized-B native reload is not claimed.

All owned source and test files are now frozen after final Build4b verification, and no native browser/service process remains running. Engineering's isolated performance benchmark and root's final print/offline checks may proceed without browser overlap. Production deployment remains gated on explicit user approval.

## Reconnected independent review and Firefox history/input investigation

The reconnected filesystem and command environment are usable. The prior Chromium154/Firefox153 nine-group recovery artifacts remain present. No live browser, Workerd or test process was left by this agent; historical defunct children in the process list are not active tests.

Independent review of the current root changes found no blocking source defect in the raw read-only loaders, lectureMovePublication readiness ordering, pinned review-only workflow or the corrected public-chart print fixture. Seating's matching4.177.0 deployment reference is acceptable subject to root's exact-config bundle dry-run and existing model checks, preserving compatibility dates/bindings/secrets. The report's old73-file/471-test count and later verification refinements need final reconciliation by root; no unrun validation is inferred from the documentation.

An additional Firefox navigation test initially looked like a dirty-Back regression. After ordinary Forward into Manage messages, automation fill or the first pointer click plus page keyboard typing leaves the textarea empty before Back. The recovered evidence therefore does not show a dirty guard ignoring an actual draft. Engineering's direct explicitly focused typing preserves the same textarea, emits input and gets one canceled-Back confirmation. Keyboard-only success was not accepted as proof of pointer correctness.

This agent independently ran targeted native Firefox153 event traces after the supervisor's isolated print slot ended. First and second pointerdown/mousedown/click events are trusted, target the same textarea at the same correct child coordinates, and are not prevented. The first click leaves child BODY active and enters nothing; a second identical pointer focuses TEXTAREA and produces trusted input. Parent iframe.contentDocument and remote Frame.evaluate IDs/values match, and the exact textarea remains unchanged. Computed visibility/pointer-events are valid and no ancestor is inert. A raw parent-coordinate-FIRST control also fails first and works second, ruling out the initial hypothesis that a coordinate helper itself fixed the problem.

The supervisor built an isolated9188a26d baseline. Paired runs using the same synthetic backend and fixture with only its static root changed reproduce the identical first-click failure on both baseline and current4b, with zero page errors. Evidence is qa-firefox-pointer-trace-{baseline,current}.json and qa-firefox-parent-first-trace.json under this artifact directory; source is qa-firefox-pointer-trace.cjs. This establishes a pre-existing local Firefox/automation/history activation boundary, not a regression introduced by A03 or this audit. It does not establish whether physical Firefox users see it or whether a minimal static iframe can reproduce it. No application focus hack, delay, changed dirty guard or claimed pointer fix was added. A guard-focused regression may explicitly focus/type and assert the exact entered text before exercising Back, retaining all history/frame/focus/cancel checks; that is not a pointer-certification claim. Root/UX own the final full navigation rerun and final documentation of this remaining browser boundary.

The original expanded Phone book fixture's final UX log now reports a full pass, including its immediate cleanup cases; this is peer verification read by this agent, not relabelled as an additional own native run. Root also reports the clean isolated contextual print rerun passed168 fixtures plus6 legacy public-chart PDFs at320/375/1440; that is root's evidence. After the targeted Firefox A/B probes, this agent has no browser/service process running and no new product/test source edits requiring a build. The earlier shared recovery Chromium/Firefox nine-group passes remain valid.


## Supervising hosted-verification addendum

After this reviewer's independent local closeout, the supervisor verified successful hosted main run51224085113 on runtime/test revision97cb131b. It passed472 source tests, isolated services, the full Chromium tools/TV and audio regressions, Firefox153 focus/recovery and native WebKit26.5 recovery. Separate TV run51223052904 passed43 tests plus build and exact-config dry-run. These are the supervisor's hosted results, not additional local engine executions by this reviewer. Earlier pending entries above are historical; physical-device and blocked local offline-file limitations remain. No audit deployment is authorized by these results.
