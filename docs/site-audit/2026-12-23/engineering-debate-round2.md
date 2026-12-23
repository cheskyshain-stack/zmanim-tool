# Engineering critique, Phase 2 round 2

Reviewer: audit_admin, Architecture and Engineering. Read all three round1 notes and the supervising proposals. No source changes, commits or deployment. Decisions below are item-specific; acceptance is conditional on the stated implementation and tests, not permission to publish.

## New evidence changes the E1 boundary

A further native isolated reproduction adds only Phone book access to a Messages manager, preserving their message grant, same token, same editor role and a valid200 backend session. On parent focus/revalidation, `home-tools.js:91` clears and recreates the active Messages iframe because the entire permission object differs. The unsent message is lost without a dialog. Artifacts: `admin-unrelated-grant-repro.cjs`, `admin-unrelated-grant-result.json`, `admin-unrelated-grant-draft-loss.png`.

This is a demonstrated counterexample to the earlier broad statement that all fresh grant changes should clear the active view. Updating an unrelated grant is not loss of the selected tool's authority.

Root raised an additional valid refinement: the backend derives editor/viewer labels from calendar/messages grants. Adding an unrelated calendar grant to an explicitly authorized Schedule messages, Seats or lectures account can change viewer to editor even though the current tool's authority is unchanged. A blanket rule clearing every non-owner role change would recreate the same defect.

Preferred exact safe boundary:

- Same captured token and user.id, same owner-versus-non-owner authority class, and current selected task still permitted under the newly verified grants: retain the exact active iframe and draft.
- Prune inactive/prepared documents whose grants changed and update the available menu from fresh data. Do not remount the active editor merely to update unrelated switches, a display name or permission-key insertion order.
- An owner-authority transition, changed actor/token, selected-grant loss, owner-only task failure, expired session, confirmed401/403 or malformed verified identity fails closed and removes private content.
- While only a retryable network/timeout/5xx failure is known, retain the same already verified unexpired active frame, but do not reveal/open/prepare another private tool. Fresh first validation remains closed.
- Do not clear the retained actor/frame at the beginning of a retry request. A quiet status must not replace the iframe or move focus. Explicit approved leave remains guarded normally.

I sent this non-owner-role distinction to both peers and asked for any actual current child workflow where editor/viewer alone changes authority despite the selected explicit grant. The current tool bindings distinguish owner:boolean and explicit tool permission; calendar/messages cannot retain their own grant while the derived role becomes viewer. Until contrary evidence is produced, the narrower authority-class test is more accurate than literal role-string equality.

Required added cases: unrelated grant addition and removal with same selected authority; viewer->editor and editor->viewer caused by unrelated calendar/messages changes; display-name change; equivalent permission keys reordered; selected-grant revocation; owner-class/actor/token changes; expiry and malformed response. The existing exact-frame/draft503 recovery cases remain required.

## Item-by-item decisions

| Item | Decision | Ratification, rejection and remaining conditions |
| --- | --- | --- |
| E1 transient tools check destroys draft | ACCEPT, refined | Preserve only the verified current frame through retryable failures. Block new/prepared entries while stale. Include the newly reproduced unrelated-grant-loss case and the authority-class boundary above. Do not claim all data loss is solved if fresh unrelated grants still remount the editor. |
| QA-1 passive overnight tools reload | ACCEPT | Defer passive stale reload on the entire tools route, including opening/menu/error and legacy aliases. Explicit approved navigation can refresh. Never prompt from timers/focus; preserve public freshness and private expiry/revocation. |
| E7 silent destination publication | ACCEPT | Server must preserve destination album publication and all selected/unrelated per-track flags. Never publish unrelated tracks as an organizing side effect. Keep current revision and permission checks. |
| E7 chosen-track visibility preview | ACCEPT | Destination choices show Published/Unpublished. Use current draft flags plus destination state and !missing. Show final public/hidden counts immediately beside Move N recordings and an accurate success result. Both public->hidden and hidden->public directions matter. |
| New Move acknowledgment protocol | REJECT for this batch | It is unnecessary to enforce destination/unrelated-state preservation and adds stale-client migration states. It is not an authorization guarantee. A stronger policy requiring server-recognized intent for every hidden selected track is a separate product/API change. Old clients may lack the new UI wording; record that residual honestly. |
| QA-2 account settings single-flight/deadline | ACCEPT | Shared request owns a finite deadline, strict endpoint checks remain, failures clear pending, later retry recovers, no fallback production URL. One consumer's abort cannot cancel other waiters. |
| QA-2 captured request actor | ACCEPT | Capture token before config wait, reject a changed actor before dispatch, suppress late results after a switch, and never clear B's new session for A's401. Distinct cancellation does not mean a request already sent to the server was rolled back. |
| QA-3 AbortSignal.any fallback | ACCEPT | Small scoped helper, no global monkey patch, no runtime dependency. Preserve timeout, explicit abort, reason, already-aborted behavior and listener cleanup. Only feature-absence emulation is proven; no blanket old-Safari support claim. |
| QA-4 public lecture retry | ACCEPT | Bound JSON load and add Try again without recreating audio/controller/listeners. Empty catalog is a valid empty state. Malformed data gets stable readable error text. Late/repeated retries cannot overwrite a newer result. |
| UX-01 explicit route focus | ACCEPT | Focus heading/labelled main after successful explicit SPA link activation, including the one-shot intent for logical Back/Home through approved history transitions. No initial-hydration, polling or ordinary native Back/Forward focus takeover. Canceled leave changes neither focus nor history. |
| UX-02 recovery textbox name | ACCEPT | Concise accessible name on the real textarea, preserving message/copy/height behavior. |
| UX-03 Home gold contrast | ACCEPT revised narrow scope | UX now measured24 cases with minimum4.614:1 for the Home-only #946f1e candidate, unchanged geometry/weights and preserved urgent/paired colors. Leave the unmeasured translucent beige base token unchanged. |
| UX-04 offline wording | ACCEPT | Remove obsolete publishing instruction; retain true local backup guidance. Do not change release sizes or reintroduce a publishing control without evidence. |
| Public read-only table/published JSON20s deadlines and in-flight sharing | ACCEPT, constrained as below | Five existing static files total33,478bytes. This avoids indefinite read waits without ambiguous commit risk. Both peers now accept this narrowed scope. Preserve body-level timeout, filter diagnostics, retry, offline behavior and distinct caller semantics. |
| Yahrzeit mutation deadlines/retries | DEFER | A timeout can follow a committed create/update. Define idempotency and ambiguous-commit recovery before modifying writes or automatically retrying them. No generic JSON deadline may leak into long imports/audio/printing/payment frames. |
| E2 external validation inside global critical section | DEFER implementation; retain confirmed finding | The held-DNS reproduction is real, but the dedicated staged transaction/revalidation design is not a one-line fix. Document exact measured stall and concrete concurrency follow-up rather than call it fixed. |
| Blanket removal of DO serialization | REJECT | Would weaken duplicate/capacity/bootstrap/revision assumptions across unrelated operations. |
| Pinned Wrangler4.177.0 tooling update | ACCEPT as separable maintenance | Root's isolated installation has zero known advisory entries, service compatibility passes and CLI dry-run evidence. Broaden final service/WebSocket/D1/build regressions after selection. Runtime dependency scan already has zero known advisories, so no unsupported public-compromise claim. |
| Stale test selectors/counts | ACCEPT targeted maintenance | Assert explicit current permission labels and behavior; preserve the Phone book switch. Update retired refresh/modal setup expectations rather than restoring removed product controls or weakening gesture behavior. |
| E4 paid/production diagnostics activation | DEFER | Logging requires privacy, access, cost and retention choices. Safe aggregate/request-ID proposal is useful; do not auto-enable or log names/tokens/contents. |
| E5 retention/aggregation changes | DEFER | Benchmark real-sized synthetic history and define snapshot/export/restore guarantees. Deleting/compressing samples can change historical as-of results. |
| Broad framework/controller/bundle rewrite | REJECT in this fix batch | Static module graph is a lead, not a latency benchmark. Preserve canonical calculations, offline output, fast opening view and approved layout. Separately measure cold/cached critical paths before selective lazy loading. |

## Why the read-only20s expansion is acceptable

The earlier deferral objection concerned broad networking changes and mutation ambiguity. It does not supply contrary correctness evidence against the now-narrow five-file read-only proposal. The four Hebrew tables plus published settings total33,478bytes in current source. No database commit is involved.

Conditions are important:

1. The deadline covers body consumption as well as initial response headers. Returning a Response and clearing its timeout immediately would leave `text()`/JSON parsing hung.
2. Share only in-flight raw download/input. `loadPublished({automatic,now})` must still derive its own date-specific chart result for every caller. Do not reuse computed charts for another preview date/settings combination.
3. Keep current successful Hebrew table caching. Do not add a permanent published-settings memory cache that defeats a later explicit fresh read.
4. Keep `cache:no-cache`, path-specific error information, HTML/filter `blockedUrl` diagnosis and plain-text rendering. A timeout is not evidence that the filter company blocked the site, and must not be labeled as such.
5. Preserve the distinct404 contracts: `fetchPublished` can return data:null; `loadPublished` currently reports a schedule-download failure. Do not silently unify them.
6. Clear pending on both success and failure, allowing a healthy retry. A canceled caller must not poison other shared waiters.
7. Test held headers and held bodies, later recovery, concurrent callers, both404 paths, malformed/HTML replies, early Home buttons and Info, and the self-contained offline build where `loadTables()` is inlined and makes no fetch.
8. Do not apply the helper's short read deadline to audio streaming, exported PDFs, merchant frames, Drive scans, large imports or private mutations.

No actual production member's20s stall is claimed; this is a narrowly justified resilience addition with native fault-test acceptance criteria.

## Concrete deferred E2 work

Keep origin/body/rate checks and initial actor/input validation in a short trusted stage, perform bounded DNS outside the community-wide block, then re-enter an atomic mutation stage. Recheck current session/owner grant, duplicate address, capacity, first-owner/bootstrap state and relevant revisions before writing. Never accept a client 'domain checked' bit.

Required races: same-email registration yields one account; concurrent bootstrap yields one owner; capacity changes during DNS are honored; an invitation actor revoked while validation waits is denied; transient DNS creates no records and retries later; ordinary existing sessions/calendar reads do not wait behind held DNS. This should be a separate implementation proposal after the current confirmed safety fixes.

## Residual risks and explicit limits

- Keeping an existing verified frame visible during a temporary outage cannot prove whether an unseen remote revocation happened during that outage. That frame was already present. New private data/openings remain blocked, every write stays server-authorized, and expiry/confirmed revocation clears it.
- A mutation already dispatched under A may commit before the browser switches to B. Suppressing its stale response protects UI identity but cannot undo the commit. Do not automatically retry ambiguous writes as a new account or claim cancellation means not saved.
- Selected tracks can legitimately change effective visibility when moved between known published/unpublished containers. The approved preservation rule and exact result preview make that explicit; they do not create a new server publishing-intent protocol for stale clients.
- Private logging, historical retention/backup restoration, large-traffic capacity and broad bundle optimization remain follow-ups. They are not labeled fixed by small UI patches.
- Physical Safari/VoiceOver, actual cars/Bluetooth/Android Auto/CarPlay, external payment submission and real push delivery remain unverified. Root's separate TV integration test closes that checkout gap; it does not prove physical screen hardware.
- No production release is authorized by this debate. Local minimal implementation and independent regression review must precede the user's explicit deployment approval.

## Closing peer resolution

Both peers inspected the current controllers and explicitly accepted the owner-versus-non-owner refinement. Neither found a current non-owner role-only authority difference for the still-permitted tools. QA retracted literal role equality as too broad; the legacy role-changing API remains safe because it bumps the session version and the old token is denied. Thus the accepted E1 boundary above is backed by source evidence, the new native grant-loss reproduction and an actual change to the earlier peer recommendation.
