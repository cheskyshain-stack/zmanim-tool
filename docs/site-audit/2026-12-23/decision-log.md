# Website audit: shared findings and decision log

Baseline: `9188a26dc40ccc67d0e7b11c147252f9ec670d7d` on `audit/site-wide-review`. Existing baseline remains recoverable through Git.

## Process and authorization

- Exactly three independent reviewers: engineering (`audit_admin`), UX/design (`audit_public`), QA/skeptic (`audit_reliability`).
- Preliminary findings from the earlier broad request were exchanged before the detailed phase requirements arrived. They are preliminary evidence, not final consensus. Each reviewer is now finishing and recording a separate broader investigation before formal debate.
- Phase 1: independent page, feature and source coverage with explicit tested/reviewed/blocked distinctions.
- Phase 2: at least two critique rounds, recording alternatives, counterarguments and unresolved disagreements.
- Phase 3: supervising review and accepted scope.
- Phase 4: minimal reversible implementation; no destructive data changes, no new dependencies unless justified, no schedule invention, paused integrations remain paused.
- Phase 5: all three independently verify implemented changes, plus appropriate regression tests.
- Phase 6: consolidated report, reviewable code and explicit approval before this audit is deployed to production.
- Synthetic accounts/data and local services only. No real submissions, account changes, email, payments, public listening records or private-data imports.

## Baseline checks

- Fresh public/offline build and ten-day schedule API completed.
- 70 non-browser unit files: 456 assertions passed, 0 failed, 0 skipped, roughly 14.8 seconds. Log: `unit-suite.log`.
- Excluded `traffic-fixture-from-legacy.mjs` because it is a saved-data conversion utility, not a test suite.

## Preliminary candidates (not accepted decisions)

| ID | Candidate | Initial evidence | Decision |
|---|---|---|---|
| A01 | A transient parent account check removes an active admin editor and unsaved message | Engineering native 503 reproduction | Pending independent review/debate |
| A02 | Shared calendar settings can hang indefinitely and duplicate initial requests | QA native held-response reproduction | Pending independent review/debate |
| A03 | Public in-document navigation may lose keyboard focus | UX investigation | Not yet confirmed |

## Additional supervising evidence

- Current admin View charts native printing passed at 320/375/1440px, preserving selected clocks, Letter sizing, saved choices and public/private control separation.
- Defensive imported-data/rendering checks passed, including seven-year chart navigation and four printed pages.
- The older contextual-special-printing fixture stopped at its retired admin `#chart-print-layout` selector. Current native chart printing passes; this is being tracked as test drift, not assumed to be a product failure.
- Runtime dependency advisory scan: zero known advisories. Development/tooling graph: four affected package entries (wrangler, miniflare, undici, ws), three high and one moderate package-level severities. No browser/runtime exposure was established by this metadata scan. A pinned compatible tooling candidate is being evaluated separately from the application checkout.
- Root recovered the exact TV branch110fc48f, copied the baseline canonical source into a disposable worktree, and built it locally. Native two-service shared TV login, D1 draft/audit, guest/view/manage controls, revocation, retired public-cache removal and four legacy D1/privacy/concurrent-save tests passed. This closes the earlier missing-built-TV coverage gap.
- WebKit binary is present but fails for missing operating-system libraries. This guest is UID1000 and has neither sudo nor the legacy package helper, so required system libraries cannot be installed by the permitted package-management path. Native Safari/WebKit remains explicitly unverified; Chromium feature-absence emulation is labeled separately.
- Root static inventory:17 main entry documents, no missing referenced local assets in those documents. Static-import graph estimate: public luach103modules/882038uncompressed bytes, admin129/1329910, listening10/59882. These are source graph measurements, not real-user loading timings.

## Debate rounds

Phase1 independent reports are complete for allthree agents. Phase2 round1 opened after all reports were recorded. Each agent is reading both other reports and challenging risk/alternatives before any product edits.

Pending decisions include: retaining already verified editors without opening stale private tools; destination-album publication semantics; passive versus explicit stale reloads; capture of account identity across async settings; cancellation/deadline composition compatibility; usefulness versus cost of broad JSON deadlines; compatible development-tooling upgrade; and which legacy test failures represent retired controls rather than product bugs.

## Implementation and verification

The entries below preserve the sequence of evidence and decisions. Phase4 implementation and Phase5 results supersede the preliminary pending labels above.

### Tooling candidate evidence

The isolated wrangler4.177.0 candidate resolves miniflare5.20261217.1, undici8.13.1 and ws8.23.1. Its full audit reports0knownadvisories. Baseline message, independent-account/Seats WebSocket, lecture service tests and a non-deploying Wrangler bundle dry-run passed against that candidate in a separate disposable worktree. No product checkout dependency or production version has been changed. Broader final regression validation remains required if selected.

## Formal round1 outcome and round2 questions

Allthree round1 critiques are recorded in their respective `*-debate-round1.md` files. The discussion changed recommendations, rather than merely endorsing them:

1. Moves: preserving destination publication fixes the leak of unrelated hidden tracks, but reverse movement can expose selected tracks whose individual flag was retained in an unpublished source. Peers rejected unqualified `Move and publish` wording because mixed selections can retain hidden tracks. The proposed solution is destination-state labels plus exact final public/hidden counts from current draft flags and missing state, with `Move N recordings`. A server acknowledgement bit was considered and rejected for the minimal invariant because it adds protocol migration without adding an authorization boundary; stricter per-transition publication approval remains a separate policy choice.
2. Auth outages: simply retaining the last user would allow stale new-tool openings/prewarming. The proposed retention is only an existing verified same-token/unexpired editor, with blocked new/prepared frames and a retry notice. First load and definitive401/403/revocation stay failclosed.
3. Public focus: avoid keyboard-only or blanket rerender focus. Use explicit successful SPA navigation, including one-shot approved logical Back/Home intent, with preventScroll. Do not refocus hydration, polling, settings revalidation or ordinary browser history.
4. Contrast: scope the correction to measured Home white-card variants, not unmeasured legacy gold fills. UX measured24variants; #946f1e gives at least4.614:1 with no geometry/weight/urgent-red changes.
5. Actor race: QA natively demonstrated a held-settings write started as ownerA being dispatched as viewerB after this tab changed account; server correctly rejected it403. Proposed shared helper captures the actor before awaiting settings, cancels a changed actor before dispatch and rejects stale responses without clearing the new account as401.
6. Concurrency: no naive removal of the Durable Object's shared critical section. A future staged external-I/O design needs commit-time auth/uniqueness/limits/bootstrap/revision rechecks and concurrency tests.
7. Timeout scope: bounded shared public configuration and lecture catalog are confirmed candidates. A blanket timeout/retry on mutations was rejected because commit acknowledgement/idempotency requires separate design. Root asks round2 to evaluate bounded/deduplicated read-only public table/settings loads with explicit offline/filter/error tests.
8. Old test failures: distinguish stale permission counts/retired selectors and timing-sensitive gesture test input from real defects. Repair fixtures without weakening product assertions or modifying correct gesture behavior just to get green tests.

Formal round2 is open to allthree agents, requesting explicit accept/reject/defer, counterevidence and residual risks before implementation ownership is assigned.

## Additional browser readiness

The project Playwright runner downloaded a local Firefox153 engine. Actual native headless launch and a local document rendered successfully. This enables a second engine for Phase5. It does not make WebKit/Safari or physical-device testing available.

## Phase3: supervising selection / Phase4 ownership

Allthree independent reports and both critique rounds are complete. The supervisor reviewed concrete reproductions, source and test evidence and selected these reversible changes:

| ID | Selected change | Owner |
|---|---|---|
| A01 | Preserve still-authorized active tools drafts during transient failures AND unrelated successful permission/name/nonowner-role changes; failclosed on real loss and prevent stale new-tool opens | Engineering |
| A02 | Bounded single-flight shared account configuration, captured actor and cancellation/stale-response protections | QA |
| A03 | Focus destination only for explicit successful SPA link navigation and keyed approved logical Back/Home, preserving normal hydration/history/scroll | UX |
| A04 | Defer passive daily reload on the tools route so it cannot erase drafts; keep explicit navigation guards and ordinary public freshness | UX |
| A05 | Moves preserve destination publication/track flags/unrelated records; show destination status and precise final public/hidden counts | Engineering |
| A06 | Shared tested native/fallback abort-signal composition without dropping cancellation/deadlines | QA, Engineering imports its reserved files |
| A07 | Bounded, retryable lecture catalog/settings load with schema validation and single controller/audio lifecycle | QA |
| A08 | Accessible recovery-message textarea name | UX |
| A09 | Measured Home-only contrast ink adjustment without geometry/font/urgent-state changes | UX |
| A10 | Remove contradicted retired publishing wording in offline help | UX |
| A11 | Separately pinned/tested Wrangler4.177.0 development toolchain and lockfile, no new runtime dependency | Supervisor |
| A12 | Repair verified obsolete permission-count, print/refresh/modal fixture expectations and deterministic gesture inputs; keep functional assertions | Owners by affected test file |
| A13 |20s bounded read-only raw public tables/settings downloads with in-flight sharing, retry reset, fresh later settings and per-date calculations | Supervisor |
| A14 | Concise current-state architecture and full evidence/decision/coverage report | Supervisor |

Owner-class refinement: token+user.id+owner/nonowner authority plus current-task permission determine retention. Literal editor/viewer equality was rejected after source inspection, because unrelated Calendar/Messages grants derive those labels. Owner transitions and owner-only task removal still invalidate.

Move acknowledgement: no new acknowledgement protocol/modal. The server invariant prevents silent changes to the destination and unrelated tracks. Accurate before-Move final-state disclosure covers selected-track visibility in either direction, including mixed/missing tracks. Stricter publication-approval policy would be a separate product decision.

Deferred with reasons: global Durable Object concurrency changes need staged auth/rate-limit/external-I/O/atomic-commit rechecks and dedicated races; mutating Yahrzeit deadlines/retries need idempotency/ambiguous-commit design; feedback/listening retention and aggregates need scale measurement and explicit history-preservation rules; new private diagnostics need a redaction/retention policy; public route code splitting needs real cold/cached performance budgets and offline/navigation regression design. No speculative framework or broad visual rewrite.

Implementation is on the review branch only. Only the supervisor builds shared dist and edits documentation/dependency/CI files. Allthree reviewers will separately re-review the final changes in Phase5. Production deployment remains approval-gated.

## Phase5: contrary evidence and refinements

All three reviewers independently inspected the combined implementation. The first verification pass found real edge cases, which were corrected and retested rather than treated as acceptable regressions:

1. A visible Home heading used display:contents and could not receive focus. Navigation now selects a rendered heading or labelled main landmark.
2. A healthy pending account check rerendered the tools menu and lost focus. Pending status no longer changes the healthy render signature.
3. Hidden prepared People/Feedback dialogs could take native focus despite the containing iframe being inert. Preparation now builds data/markup while keeping the modal closed until activation.
4. A timed-out/interrupted HTTP200 body was classified with completed malformed JSON. Transport/body I/O now stays retryable; completed invalid identity/JSON still fails closed.
5. Explicit lecture Retry removed the focused button. Explicit retry intent now follows success to the heading or failure to the renewed Retry, without background focus theft.
6. An approved stale Home transition could show a second native unload warning. The approved child is disposed before the explicit reload.
7. Callers of the captured-actor API helper could retain A's private DOM after a late cancellation while B was current. Directory, inbox, reports, management and the shared watcher now clear old content immediately without clearing B. An explicitly authorized recovery link uses target=_self so the embedded SPA cannot swallow the reload.

A suspected Firefox draft-loss defect is being distinguished from test automation behavior: the original fill operation returned with an empty textarea and no input event. Engineering's actual pointer/keyboard input independently retained the draft and logical Back raised one warning, with Cancel retaining the editor. UX is completing the full owner/history chain before final sign-off. No product guard was weakened or changed based on an unproven reproduction.

Current verified evidence: central Build4b focused resilience/move/account browser tests pass; QA's expanded nine-group recovery suite passes in native Chromium154 and Firefox153; both native stale suites pass fourteen cases; Phone book immediate account-change clearing passes. Remaining checks at this entry are the full Firefox focus/history run, a truly isolated tools/TV timing run, the long contextual print suite, final source aggregate and review-only CI WebKit. They are not counted as passed yet.

Seating's deployment workflow/manual references also used the older advisory-affected Wrangler version. They now reference the same4.177.0 tested calendar toolchain. Exact seating config dry-run compiled without deployment, preserving bindings/date/configuration. Its86 relevant model tests passed. TV tooling remains a separate review branch because that application is owned by feature/tv-display; its full dependency audit changed six affected package entries to zero, with runtime scan zero before/after. No branch is merged or deployed.

## Later verification closeout

- Complete source aggregate:74 files,472 tests passed, zero failures/skips, about18.2seconds.
- Truly exclusive full tools+real-TV regression passed the unchanged350ms bound. Nine prepared activations measured45–140ms automation wall time and2.0–14.8ms native capture-click to ready. These are synthetic prepared-tool timings, not cold-phone guarantees.
- Clean contextual print run passed168 native fixtures plus six retired-preference public chart PDF cases at320/375/1440px. Native PDFs retained Letter geometry, exact schedule clocks, margins, paired pages, selectable text and future-year layouts. Earlier incomplete runs remain recorded.
- Hosted TV review workflow passed locked installation, eleven schedule/account model suites, build and exact-config non-deploying dry-run. Local TV source was then synchronized to the reviewed canonical code59d3cc87 with TV toolingca2c4383. The35-file TV model run passed191 pure cases; four network-backed cases correctly failed for absent localhost services and were then rerun successfully against the real isolated TV/D1/account fixture. The native integrated account/TV test also passed. No production data was used.
- Hosted main review run1 passed models/build/services and earlier Chromium tests, then stopped because the new runner omitted the separate TV source fixture. Two404 TV frames occupied preparation slots until25seconds while the integration test had its existing15second readiness budget. The workflow now checks out/builds the real TV source with the candidate canonical source. The full test requires this prerequisite explicitly; no production queue or timing assertion was weakened. Independent audio/engine steps can still run after a browser-step failure, provided the build succeeded, so useful contrary evidence is not suppressed. Run2 is in progress.
- Publication capability is a release-order guarantee enforced by Pages/calendar deployment waits, not a new manager runtime capability fetch. Wording was corrected after an independent UX cross-check.
- Firefox first-pointer behavior was reproduced identically on isolated baseline9188 and candidate4b, then in a static page with no app/service/account code. Initially visible frames accept the first click; hidden/inert revealed frames can need a second click in Firefox153. Chromium's same control accepts the first click. This disproves the audit-regression/dirty-guard hypotheses. A final inert-isolation control is examining whether a minimal standards-compatible guard arrangement can avoid it safely. No speculative focus handler was added.

The final static isolation matrix reproduced the same Firefox first-click limitation with no inert anywhere, iframe-only inert, host-only inert and both guards. The initial visible-frame control and Chromium control accept the first click. Thus nested inert and application handlers are not necessary causes, and removing an accessibility guard would not solve it. The selected decision is to preserve guards, document the browser/platform limitation and require physical Firefox/vendor follow-up, not add a speculative focus monkeypatch. Engineering and QA independently rejected their earlier hypotheses based on these controls.

Local candidate TV build and exact wrangler.builds.jsonc dry-run passed under4.177.0 with canonical59d3cc87/TVca2c4383. The actual two-service TV/D1/account regression then passed all four formerly missing-server cases, publication/privacy, concurrent writes, revocation and native view/manage separation.

## Phase6: completed review and release boundary

Hosted main workflow51224085113 passed on runtime/test revision97cb131b:472 source tests, isolated services, full Chromium tools/TV/navigation/privacy, native audio/artwork/automatic continuation/trims, actual Firefox153 focus/recovery and actual WebKit26.5 recovery. It used normal browser/OS dependency installation in a disposable Ubuntu runner and no deployment credentials. Hosted TV workflow51223052904 passed43 tests in eleven release suites plus build and exact config dry-run. Their logs confirm the actual engines; native WebKit verification is now available without bypassing the local system-library or file-navigation restrictions.

The supervising report distinguishes all executed checks, fixture drift, failures and corrections, deferred architecture work, the reproduced pre-existing Firefox hidden-frame first-click limitation, physical-device gaps and the explicitly blocked offline file test. Allthree independent verification records are complete. The baseline Git reference and code/tooling commits remain recoverable. Final report changes are documentation only.

Review deliverables: main draft PR561 and TV tooling draft PR562. No main/feature deployment branch was changed, no merge or production deployment occurred, and no production data/configuration was altered. User approval remains required before this audit is released.
