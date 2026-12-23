# Phase 2, round 2: QA acceptance boundaries and regression matrix

Reviewed all three independent reports and all round1 notes. Exchanged further counterarguments with Engineering and UX. This is a recommendation to the supervising agent for local implementation, not approval for deployment. No source changes were made during debate.

## Explicit decisions

| Item | Decision | Required invariant / reason |
| --- | --- | --- |
| Retain existing work during a transient verification failure | ACCEPT | Exact previously verified active iframe, same current token, unexpired envelope; fresh pages and unseen/prepared tool openings remain blocked until current validation succeeds. Network/timeout/5xx do not destroy drafts. |
| Clear on actual denial / identity or authority loss | ACCEPT | 401/403, malformed identity, token/user identity replacement, owner-versus-nonowner authority transition, expiry and selected-scope revocation clear private UI. A recovery request itself must not clear a retained frame. |
| Clear all frames on every successful permissions-object difference | REJECT | Engineering supplied a new native counterexample: adding only Phone book to a message manager with unchanged Messages grant/token/role destroys an unsent draft. Preserve the selected iframe if freshly verified identity/owner-authority class and selected scope remain valid; reconcile/remove stale hidden frames separately. Name-only or semantically equivalent reordered grants must not discard work either. |
| Passive stale reload on My tools | ACCEPT deferral | Suppress throughout the tools route, including menu/loading/error states and legacy hash alias. Preserve existing explicit navigation guard/freshness and public-page refresh. Never call discard confirmation from a timer/focus callback. |
| Silent publication during Move | REJECT current behavior | Preserve destination album published state and selected track flags; never expose unrelated destination records as a side effect. |
| Move pre-action visibility disclosure | ACCEPT | Plain Move N recordings plus exact final public/hidden counts from current draft flags, destination state and missing-file status. Publish/unpublish option labels; visibility preview covers both directions. Existing revisions protect the state displayed. No extra modal or server acknowledgment bit in this minimal fix. |
| Explicit-route focus | ACCEPT | All successful explicit SPA link activations, including one-shot approved logical Back/Home history intent. Heading or labelled main fallback with preventScroll. No focus on hydration, polling, revalidation or ordinary native Back/Forward rewrite. Canceled dirty transitions preserve focus and history. |
| Blocked textbox label | ACCEPT | Concise accessible name, unchanged actual plain-text request/copy/sizing. |
| Home-only small-gold correction | ACCEPT | UX closed the background concern with24 native Home variants and a scoped #946f1e candidate, minimum4.614:1. Do not change base translucent-beige, urgent red, paired brown, fonts, weight or geometry. |
| Obsolete offline-publishing wording | ACCEPT | Replace only the retired clause; keep current local/offline/backup facts and no new publishing controls. |
| Shared calendar configuration | ACCEPT |10s request/body deadline, one shared pending load, existing successful cache and strict endpoint validation, failed pending state cleared, no endpoint guessing. |
| Request actor capture / cancellation | ACCEPT | Capture actor before shared config; account switch during wait cancels before dispatch; late old results cannot update/clear newer account. A caller abort cancels only that caller's wait/use, never another consumer's shared settings. |
| Abort composition fallback | ACCEPT | Scoped helper, native any when available, fallback preserving already-aborted input, abort reason, timeout, explicit cancellation and listener cleanup. Feature absence is tested as such, not relabeled physical Safari proof. |
| Lecture catalog / entry recovery | ACCEPT | Visible retry covers config-entry and catalog failure, bounded metadata JSON request, useful malformed/empty handling. Same audio/controller/listeners and generation-safe attempts; no unsolicited polling or interrupted active listening. |
| Public read-only JSON deadline/deduplication | ACCEPT narrowed scope |20s for four Hebrew JSON files and published.json, full body deadline, in-flight sharing only, existing cache/filter/404/offline/automatic-date behavior preserved; see details below. |
| Global CommunityCalendar unlock | DEFER | Real held-DNS coupling is documented, but removing global serialization is unsafe. Separate trusted staged-validation/atomic-commit design and race tests are needed. Do not claim fixed. |
| Statistics retention/compaction, paid logs, controller/framework rewrite | DEFER | No current data-loss/performance failure reproduced. Snapshot history/privacy/budget need explicit policy; no destructive cleanup or new logging collection. |
| New short deadlines/automatic retries for Yahrzeit writes, Drive streams, audio, payments or exports | REJECT for this batch | Ambiguous committed writes, duplicates, long streaming and external payment state differ from five small read-only JSON files. |
| Pinned development-tooling advisory fix | ACCEPT with final regression | Root has real isolated install, zero known advisories, service passes and CLI dry-run evidence. Keep a separable reviewable commit; current service/SQLite/WebSocket fixtures must still pass. Do not portray this as a proven production compromise. |

## New evidence that changed the acceptance rule

Engineering's unrelated-grant reproduction is stronger than a blanket rule that all grant changes should clear the current editor. The refined safe identity is token + user.id + owner-versus-nonowner authority class + currently selected task's effective permission. A newly granted unrelated Phone book capability or a changed display name does not remove the user's right to finish an unsent Messages draft. Hidden prepared documents can be discarded/reprepared independently. The initial suggestion to clear on literal editor/viewer changes is retracted after source review: those labels derive from unrelated Calendar/Messages switches, selected delegated tools use explicit grants, and /api/tools exposes owner:boolean rather than nonowner editor authority. No contrary current child branch was found. An owner-authority transition still clears; a nonowner viewer/editor label flip with the selected grant intact does not. The legacy whole-role API bumps token version and is still rejected through actual session validation. Selected-scope removal, account replacement, sign-out and expiry remain fail-closed.

QA also supplied a native API-contract actor-race reproduction during round1: a request initiated under synthetic owner A while settings were held went out as newly selected viewer B. It received403 and created no record, so it is not an authentication bypass. It demonstrates why capture-before-await is necessary alongside sharing the settings promise.

## Why the added read-only loader scope is acceptable

My round1 deferral concerned unmeasured broad networking changes and mutating requests whose apparent timeout might follow a completed server write. Root's clarified scope is only four public Hebrew JSON files plus published.json, totaling about33KB per Engineering's source measurement. They have no write/commit ambiguity and can be held/retried deterministically in a local browser. There is no contrary correctness evidence requiring rejection of that narrow addition.

Conditions:

1. Deadline includes body completion, not only response headers. A server that sends headers then stalls the JSON must also fail in a bounded way.
2. Shared pending state is released on every failure and after completion. A failed attempt cannot permanently poison later Retry.
3. Preserve the successful Hebrew table cache as before. Do not permanently cache mutable published settings after an explicit later read; keep cache:no-cache validation.
4. Share raw bytes/parsed immutable input only. `loadPublished({automatic,now})` must derive a separate automatic chart result for each caller's date/preview context. Do not cache computed charts by URL alone.
5. `fetchPublished`'s404 -> no saved payload and `loadPublished`'s error behavior must remain distinct, even if they share a raw request.
6. Preserve safe HTML-filter diagnostics, exact blocked URL and textContent rendering. A deadline must not invent a filter-block diagnosis or parse an HTML response as trusted markup.
7. Offline building must retain the self-contained file copy and zero-network table/published data replacement. Native file opening is a real regression check, not merely a successful build command.
8. Keep early Home menu/Info/installed-tools readiness, normal route navigation and canonical calculation outputs intact.

## Regression matrix for local Phase 5

| Change | Positive case | Error/race/edge case | Engine/evidence |
| --- | --- | --- | --- |
| Tools draft retention | Real synthetic manager writes a draft, repeated503 then successful recheck preserves exact frame/text/focus | Network reject, first-time failure, new hidden/opened tool blocked while stale;401/403/expiry/token/owner-authority/selected-grant loss clears | Native Chromium and actual Firefox representative case; existing home-tools/history suite |
| Unrelated grant/name changes | Add Phone book, change name or flip nonowner role via an unrelated Calendar/Messages grant; selected draft and frame remain | Remove selected grant, owner-authority change, map key reorder, stale hidden iframe reconciliation | Native local two-service fixture, no production data |
| Passive reload |25-hour Schedule messages focus/visibility/idle keeps the edit and opens no dialog | Explicit approved leave still refreshes safely; dirty cancellation preserves history; Home/week stale refresh still operates | Native Chromium clock; representative Firefox clock if supported |
| Config loader | Concurrent consumers produce one settings request and reuse a valid endpoint |10s held response/body, bad JSON/URL, missing endpoint, failure then recovery, file mode | Module tests plus native blocked settings; Firefox request behavior |
| Request identity | Unchanged A reads/writes as A | A->B or sign-out during settings, caller abort while second consumer continues, late A response/401 after B | Synthetic request-capture API contract, no real writes |
| Abort helper | Native and fallback paths yield the first reason and cancel promptly | Already aborted input, timeout, no listener accumulation, no shared-loader cancellation | Unit-level explicit feature absence; Firefox actual engine |
| Public JSON | Shared in-flight read plus unchanged ordinary/year/preview chart output | Held headers/body20s, failed load then Retry, filter HTML/plain text, HTTP404 semantics, fresh later published settings, distinct now values | Existing456 unit baseline plus native loader/offline smoke |
| Lecture retry | First failure then Try again shows catalog; valid empty catalog honest | Config failure, catalog503, malformed catalog, repeated retry/late result; no extra listeners/audio element/reported play | Native Chromium plus actual Firefox public/listening smoke; no physical car claims |
| Move | Reorder/move IDs and per-track flags maintained with correct final visibility counts | Populated and empty unpublished destination; hidden source -> published destination; mixed/missing flags; stale revisions; old clients still accepted safely | Isolated service matrix plus native management preview; no Drive writes |
| Route focus | Explicit keyboard, pointer and assistive-style link reaches destination context | Logical Back/Home approved popstate, canceled tool leave, modifier/download/external clicks, hydration/polling/native history unchanged | Chromium; Firefox representative Home/Week/Tools navigation |
| Label/contrast/copy | Named recovery textarea, tiny gold >=4.5:1 on scoped Home white | Copy fallback, urgent/paired/legacy colors and geometry, offline instructions remain true | Native UX DOM/style/clipboard cases, physical screen-reader remains unverified |
| Toolchain and build | Current service/SQLite/D1/WebSocket fixtures and CLI dry-run use new pin; public/offline build succeeds | Dist excludes private sources; import maps/assets/TV contract unchanged; no integration activation | Full selected local regression logs; advisory result recorded separately |

## Actual Firefox plan and remaining browser limits

Root verified actual native headless Firefox153 launch and a local rendered document. I will use the project Playwright firefox engine in Phase5 for a representative local public Home/Week/Donate, synthetic Messages/Tools, and public lecture/error/retry smoke, recording exact user agent, requests and console errors. This adds a second actual rendering engine. I will not call a desktop Firefox window an Android/iPhone hardware test or claim physical Bluetooth, Android Auto or CarPlay results.

WebKit remains blocked by missing host libraries and no permitted installation route. That limitation stays in the final report. Feature-absence tests cover the specific AbortSignal.any gap; they do not establish all of older Safari's APIs, audio routing, touch or OS behavior.

## Remaining risks / unresolved policy

- A previously downloaded public cover may remain in the device cache for its existing seven-day lifetime; this audit does not change that accepted image policy.
- Retaining a same-token unexpired active editor during a temporary validation outage means previously displayed data stays in that browser until a definitive loss is detected. Server authorization remains the boundary; no stale new frame or data request is trusted.
- Old management clients do not gain new Move warnings, but the server will enforce preserved destination state. A future stricter explicit-publication acknowledgment protocol is deliberately outside this fix.
- Canonical schedule/print calculations, accounts, PWA identity, token formats, saved fields and paused integration flags must not change.
- Timeouts and action cancellation must present honest recoverable states, not imply an uncertain mutation failed or automatically resend it.
- Physical Safari/phone/notification/payment/car and a production backup restoration remain outside local proof. Root's TV integration test is separate positive evidence; I do not appropriate it as my own device test.

Round2 is complete. All recommendations remain local/preparatory until root's Phase3 selection and the user's final production approval. No deployment is authorized by this note.
