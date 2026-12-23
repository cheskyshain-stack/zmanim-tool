# Engineering critique, Phase 2 round 1

Reviewer: audit_admin (Architecture and Engineering). Reviewed the engineering, UX and QA independent reports and the shared decision log. This is substantive round-1 critique, not a declaration that every item has consensus. No source code, records or deployment settings changed.

## Priority and scope judgment

1. Unsaved-work destruction (engineering E1 and QA-1) and unintended publication of unrelated recordings (E7) are the strongest demonstrated product failures. They deserve priority over cosmetic changes and broad performance work.
2. Bounded single-flight settings loading (QA-2), compatible cancellation composition (QA-3) and recoverable library loading (QA-4) are reasonable targeted reliability work, subject to the actor/cancellation invariants below.
3. Explicit-navigation focus (UX-01) and the recovery textbox label (UX-02) are useful accessibility fixes. They should not be inflated into a claim that the full website was tested with screen readers.
4. The small gold contrast adjustment and obsolete offline-copy wording (UX-03/04) are low-risk polish, preserving the current approved appearance. Fixing them does not justify a broader typography/layout redesign.
5. Test drift must be corrected so the meaningful regression suites can run, without restoring retired product controls or deleting the intentional Phone book grant to satisfy an old count.
6. DNS serialization, historical-storage growth, diagnostics, architecture extraction and cold-load splitting should be scoped deliberately. They are not blanket permission to redesign or unlock the existing data model.

## E1: keep the current editor during transient failure, without stale authority

Agreement: a temporary network/503 error is not evidence of sign-out. Replacing the actual iframe loses an in-memory draft, so storing only a status string or showing a generic retry page is insufficient.

Constraints I require:

- The retained actor must be the same token that was verified when the existing editor opened, and its saved server-issued session envelope must still be unexpired. This is UI retention, not new authorization.
- Clear immediately when a real response says 401/403, the account token is replaced/cleared, the stored expiry is reached, or a successful fresh check removes the selected grant.
- Never treat the failure as a reason to fall back to a remembered different account.
- Do not call `warm()` for additional private documents or reveal a different prepared tool while revalidation is failing. Hidden prepared frames may already have data; that does not make them a substitute for a new access check.
- A recovery request itself must not transition `user` or `ready` through a temporary empty value and destroy the retained iframe before its response arrives.
- A quiet inline connection/retry status should live outside the iframe so it does not replace the child DOM or move keyboard focus. Do not prompt from focus/poll timers.
- Opening tools from a fresh/unverified page still fails closed. Server-side permission checks for every mutation remain unchanged.

Implementation warning: merely deleting `user=null` in the catch block is incomplete. `allowed()` and the normal draw path would still use old grants to open/warm other tools. The navigation/opening guard must be explicit. Conversely, clearing the frame just because the URL temporarily changes during a blocked new-tool request also defeats the retention goal. The patch should define current-editor retention and new-opening behavior as separate states.

Alternative not selected for the first batch: export/restore drafts from each removed editor. That is more intrusive, difficult across Seats/Yahrzeits/messages and invites accidental private persistent storage.

Verification must cover network rejection, 503, a second failed retry and successful recovery while preserving the exact iframe and draft; additionally 401, changed token, expiry, grant revocation, and attempts to open a new tool while stale.

## QA-1: passive stale refresh must not discard tools work

I support deferring passive stale-tab reload throughout the My tools route, including a frame that is still opening. That is simpler and safer than trying to infer dirty state across all editors from a one-minute timer.

Preserve explicit navigation's existing `canLeave()` behavior. An explicitly approved safe transition can load the fresh app. Do not call `canLeave()` from focus, idle or visibility callbacks because it can produce unsolicited discard dialogs. Do not disable public Home/week/chart freshness or weaken expiry/revocation cleanup to preserve an editor.

Test focus, visibility/bfcache and idle cases with the seven-day session still valid; otherwise an expiry test can accidentally be mislabeled a stale-tab regression. Confirm that safe Home refresh and ordinary Back/Forward still work.

## E7: publication semantics and a reverse-direction counterexample

I prefer preserving the destination album's `published` state and every track's individual flag. Moving an item is not an unmentioned Publish album action. This prevents the reproduced exposure of unrelated existing destination tracks.

Counterargument retained: the old empty-destination behavior may have intentionally kept an already-public recording visible after organizing it into a new album. The user should see the change in behavior before deployment, rather than the team claiming there is only one reasonable product preference.

A second case complicates simple consensus: an explicitly unpublished SOURCE album can retain `track.published=true`. Moving that recording into an already published destination makes the selected recording public even if every stored flag is preserved. Effective visibility is `album.published && track.published && !missing`, not the individual track checkbox alone.

Therefore I challenged both peers to cover both directions:

- Published source -> unpublished destination: previously public selected recordings become unavailable.
- Unpublished source -> published destination: individually published selected recordings become visible.
- Individually unpublished recordings remain hidden in either destination, and missing recordings are not suddenly made available.

Preferred UI: Published/Unpublished destination labels and a persistent pre-Move explanation or count of the selected recordings' resulting effective visibility, followed by an accurate success status. UX prefers this to another modal. I accept that alternative if the consequence is visible before the Move action; it is a reversible organization operation and does not need an extra generic confirmation just for ceremony.

Do not recommend Publish all after a move: that can expose unrelated recordings that were individually unpublished. A separate explicit Album published plus Save action preserves per-track choices. If the product instead chooses to publish a destination during a move, the confirmation must explicitly include the existing recordings it will reveal; that is a larger design choice and not the default minimal patch.

Concurrency must remain revision-checked. A stale destination change should fail with409 and retain the form, not apply an outcome different from the pre-Move disclosure. Regression cases must include populated and empty destinations, both directions, per-track hidden states and no unrelated publication changes.

### Server acknowledgement flag: an open policy boundary

Root asked whether the move needs a new server acknowledgement field for stale-client safety. I lean against it in the minimal patch if the accepted invariant is preservation of destination publication and unrelated records: the server can enforce that directly, and the actor already has permission to publish. A new bit does not create authorization; it introduces an API migration and failure states for older clients.

The counterargument is valid: old clients still lack the new warning when selected tracks cross from hidden to visible. If the acceptance policy becomes "no hidden-to-public move without a server-recognized explicit intent", an acknowledgement plus expected visibility/state is justified, and stale clients should receive a safe refresh-required response before anything moves. That stricter product rule must be selected explicitly, not accidentally introduced under a small bug fix. I asked QA to challenge this tradeoff. Root's proposed Move and publish label should apply only to the selected tracks and never imply publishing all destination contents.

## QA-2 and QA-3: shared settings, actor capture and cancellation ownership

I support one shared in-flight configuration promise, a finite deadline and success-only validated endpoint caching. A failed request must clear pending state so later retry can recover. Keep the endpoint's existing strict URL checks and local-file behavior. A settings error must not invent a fallback server.

Important boundary: cancellation by one consumer must stop that consumer's waiting/use of the result, not abort the shared configuration fetch that other pages/components await. The shared loader owns its own deadline.

I asked QA to examine `calendarRequest` reading the current token only after `await calendarConfig()`. An operation initiated under account A must not silently dispatch as account B if the login changes during that wait. Capture the actor first, recheck before dispatch, and suppress stale responses after a later change. A late401 for A must never clear B's new session. QA agrees and is producing a separate synthetic contract reproduction; this race is not yet counted here as a newly confirmed native defect.

For missing `AbortSignal.any`, a small scoped helper can preserve cancellation semantics without a global monkey patch or a new runtime dependency. Test already-aborted inputs, explicit abort, timeout and listener removal. An availability shim must not silently remove timeouts or allow late writes/DOM updates after disposal. Continue labeling feature-absence emulation separately from actual Safari testing; `AbortSignal.timeout` and the other browser APIs still define a support floor.

## QA-4: retry the catalog without reinitializing the player

A clear Try again action and bounded JSON loading are suitable. A retry must reuse the existing controller/audio element and not install click/media handlers a second time. Do not add catalog polling that replaces an album being listened to. Validate enough response shape to present a useful generic message rather than exposing an internal TypeError from `buildCatalog`.

A streaming audio response is different from metadata JSON: a short metadata timeout must not be applied to a long recording. No new play should be counted solely because an initial catalog load failed and was retried.

## UX findings: preserve context and approved styling

UX-01: I agree with a destination heading or labelled main-region focus after an explicitly activated new in-document link. I asked UX to separate this from native Back/Forward restoration, which should preserve existing history scroll/focus behavior, and from background repaint/revalidation, which must not steal focus. Home has no obvious visible H1; a labelled main region is preferable to inventing a new large heading. Direct document loads keep the browser's normal focus behavior.

UX-02: add an accessible name to the actual recovery textarea, preserving the visible wording, clipboard fallback and sizing. This is a small direct correction with good native error-path evidence.

UX-03: the measured4.428:1 on white is below the normal-text threshold and a slight ink darkening is reasonable. Check other actual card backgrounds, especially the translucent gold fill outside the Home override, before asserting all states pass. Do not increase the font or restore bold room text, which the user explicitly rejected earlier.

UX-04: remove the obsolete publishing sentence rather than reintroducing a retired control. Keep accurate local-browser backup instructions. The displayed download size is not independently verified and must not be called a confirmed defect.

## E2: reject a naive global unlock

The held-DNS reproduction establishes head-of-line blocking, but removing the overall `blockConcurrencyWhile` would also remove assumptions that currently protect account limits, uniqueness, owner setup and revision-sensitive sequences.

A sound staged design needs:

1. Short trusted validation/rate-limit phase, including body/actor checks as appropriate.
2. External DNS without holding the community-wide critical section.
3. Atomic commit after rechecking current authentication/owner permission, duplicate email, counts, bootstrap ownership and relevant revision/state.

Never trust a client-supplied 'validated domain' bit. Deleting the timeout/cache or moving unbounded body/validation work to an unauthenticated new endpoint is also not a fix. This should be a separate concurrency patch with simultaneous-registration, grant-change-during-validation, duplicate and first-owner races covered. It is lower priority than the two proven draft losses and silent publication because current DNS waits are bounded and no production capacity failure was measured.

## Root evidence: tooling advisories and source graph size

The wrangler4.177.0 candidate is promising security maintenance, but dependency resolution alone does not prove compatibility. Root subsequently reports installing it in the separate candidate, a full advisory scan with zero known advisories, passing message/account/lecture service fixtures and a deployment CLI dry-run; those are meaningful additional compatibility checks. Current4.152.0 tooling underpins Workerd, Miniflare conversion, Durable Object/SQLite/D1 fixtures and WebSocket tests. Install and test the candidate separately before merging it into the application patch. Known advisory count is not proof of browser compromise; runtime scan is currently zero known advisories, and these four entries are development/deployment tooling. Keep a separate reviewable tooling diff and pinned lockfile.

The103-module/882038-byte public source graph is a useful optimization lead, not a measured mobile latency or compressed transfer cost. Do not solve it by pushing every feature into a single large bundle or removing the existing early Home/Info/tools behavior. First establish cold/cached loading and critical-path budgets, then selectively defer chart/admin/printing features behind stable route boundaries. Retain offline generation, canonical schedule builders and content-hashed imports. A wholesale framework rewrite is not justified by this evidence.

## Status after round 1

I sent substantive challenges to both peers about publication visibility in both directions and actor/cancellation ownership. Both accept retaining only the current verified editor during temporary failures; QA accepts the reverse publication case and is checking the actor race. UX now accepts the reverse-direction case and specifies draft flags for the preview because Move saves those edits first. UX also confirms focus only on successful explicit SPA link activation, leaving hydration, polling and native Back/Forward restoration alone. QA now also favors no new acknowledgement flag under the minimal invariant. UX objected that unqualified Move and publish implies the whole album or all selected tracks; I accepted that challenge. Our preferred wording is Move N recordings plus adjacent final-state counts (will be public / will be hidden), computed from draft flags, destination state and missing status. These are peer recommendations; root still owns the Phase3 decision. Round2 should resolve open UI semantics and decide which concurrency/performance work is deferred. No implementation or deployment has occurred.

### Closing exchange

All three reviewers currently recommend preserving destination/track state with no new acknowledgement protocol for the minimal fix. The selected-track visibility transition should be made explicit by the current client. Use final-state wording unless net transitions are calculated precisely, since dirty source edits are auto-saved before the move. This is evidence-based agreement on a bounded invariant, not approval to ship or a claim that stale clients show the new wording.
