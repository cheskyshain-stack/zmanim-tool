# Phase 2, round 1: QA critique and refined designs

Reviewer: /root/audit_reliability. Read engineering-independent.md, ux-independent.md, qa-independent.md and decision-log.md in full. No product edits or deployment. This records substantive agreement, counterarguments and the tests needed before acceptance.

## Priorities after reviewing all three reports

1. E7 unintended publication and E1/QA-1 lost drafts are the highest-value confirmed fixes. They affect the owner's explicit choices and recoverability, not merely visual polish.
2. QA-2 bounded settings, actor identity and QA-3 missing abort composition protect reliability across several surfaces. Their scope is a shared helper, not an authentication redesign.
3. E2 slow DNS inside the object's global concurrency block is a demonstrated coupling problem, but its fix requires staged mutation semantics and new race tests. A blanket removal of serialization is unsafe.
4. QA-4 lecture retry and UX-01/02 focus/label defects are small, demonstrable usability fixes. UX-03/04 are narrowly scoped readability/copy fixes, not justification to redesign the approved layout.
5. Operations logging, historical-statistics compaction, broad controller refactors and source-only unbounded calls should be documented follow-ups rather than opportunistic changes to this patch set.

## Critique of engineering recommendations

### E1: retain verified work during a temporary account-check failure

Support, with precise boundaries. The retained object is the same existing iframe and its in-memory draft, not a new authorization grant or a reconstruction from browser storage. Retention is allowed only while the exact captured token still matches the current tab, the existing saved session is unexpired, and that tool was previously verified for that actor.

Counterargument: if access was revoked while connectivity failed, the old private view could remain visible. That view was already in this browser before the failure. Removing it does not revoke a screenshot or previously seen data, but it does destroy a current unsaved draft. Server-side authorization must continue to reject all disallowed reads/writes, and the UI must clear as soon as revocation, sign-out, expiry or a changed actor is actually detected. This does not justify retaining new private data fetched without a valid session.

Refined requirements:

- Keep the active verified editor visible during network/timeout/5xx failures and throughout the subsequent recovery request. Add a quiet retry state without remounting it.
- Do not open or warm additional private frames while verification is stale. Fresh first-time tools remain blocked until a successful check.
- Clear on definitive 401/403, same-tab token replacement, expiry and a successful response proving changed/revoked grants. Treat malformed identity data conservatively as an invalid validation result, not a new trusted user.
- Avoid disabling local editing just because the parent check failed. Writes remain authorized by the existing backend and ordinary send/save errors preserve drafts.
- A canceled navigation must keep both the original iframe and focus/history unchanged. An explicit approved leave still uses the existing guard.

Tests: network rejection, timeout, 503, recovery, failed first verification, opening another tool while stale, exact-token swap, expiry during the outage, revoked grants after reconnection, confirmed 401, and an active message/calendar/lecture draft.

### E7: moving a recording must not silently publish unrelated destination material

Confirmed by engineering's isolated reproduction and direct source review at worker/calendar/lectures.js:203. Preferred default is to preserve the destination album's publication state and every selected recording's individual flag. Explicit publishing remains a separate owner-controlled action.

Important countercase: an unpublished source may contain individually published recordings from an earlier published state. Moving them into an already published destination makes the selected recordings public even if no flag changes. The UI must therefore preview effective visibility in BOTH directions. Effective public availability is album.published && track.published && !track.missing.

Refined minimal UX: label destination choices Published/Unpublished and show a short inline pre-Move visibility summary for the selected recordings. Do not add a generic confirmation modal for every move. The submitted action must correspond to the publication state the user just saw; stale source/destination revisions continue to fail safely. Save a dirty source draft before calculating the final visible-state change, or ensure the draft flags used by the preview are exactly the flags submitted. A failed save or changed selection must not proceed with an outdated preview.

Do not recommend Publish all as the recovery action for a now-hidden move, since that can reveal unrelated deliberately unpublished recordings. A destination's Album published switch plus Save preserves per-track publication selections. The owner must see this semantic choice in the final review; previous tests may encode auto-publishing an empty new album even though the original user request did not explicitly authorize that side effect.

Acceptance boundary after the peers challenged it: do not add a new server acknowledgment flag in this first fix. Preserving the destination flag and unrelated tracks is the required server invariant; selected-track visibility follows the known, revision-checked destination with clear UI disclosure. A stricter server intent protocol would introduce old-client failure states and is a separate policy choice, not an authorization fix. Keep the primary action "Move N recordings" with exact inline counts rather than an unqualified "Move and publish".

Tests: published -> explicitly unpublished populated destination (no unrelated leak); published -> empty unpublished destination; unpublished source with true track flags -> published destination (clear disclosure); individual false flags remain false; missing tracks do not count as currently public; published -> published order and IDs preserved; duplicate/stale revisions/unauthorized requests denied; Drive sync still preserves moves and publication.

### E2: slow DNS scheduling

Support the finding. The reproduction isolates the five-second optional network work from unrelated existing-session reads. Do not fix it by moving a client-supplied "checked" flag into the trusted route or by removing blockConcurrencyWhile from all application operations.

Preferred staged design stays inside the trusted CommunityCalendar object:

1. Under a short critical section, enforce origin/session where applicable, rate limit, bounded body/field validation, initial duplicate/count checks and capture the mutation inputs.
2. Perform the existing bounded DNS validation outside that global block. Existing password/crypto implementation remains established and unchanged; no algorithm research or weakening is required.
3. Re-enter a short atomic mutation section and recheck current session/owner grants, bootstrap-owner state, duplicate email and capacity/relevant revisions before writing.

Tests need a held DNS response while ordinary owner/viewer reads complete, two concurrent same-email registrations yielding one account, concurrent owner setup yielding one owner, limits reached during the wait, an invitation session revoked during DNS, transient DNS failure creating no records and retrying later, and no global account/message/calendar data changes.

### E3-E6: maintenance and operations

- Correct stale nine-switch expectations by explicit label/permission behavior, not by deleting the Phone book switch or only increasing a magic number. Update retired Refresh calendar selectors and intentional chart-modal preconditions as test maintenance.
- Logging disabled is a deliberate privacy/budget-sensitive configuration, not by itself a confirmed outage. Do not enable paid diagnostics or collect account/message/contact identifiers as a side effect of an audit. Safe IDs/route family/status/duration with stated retention can be a separate proposal.
- Historical listening samples support arbitrary report snapshots and consistent per-play pagination. Blind compaction or retention deletion can change past percentages and break as-of semantics. Benchmark and define the historical contract before adding counters/aggregates or deleting anything.
- A short current architecture/access map is useful. Splitting large modules or migrating frameworks without a defect is not an accepted fix.
- Root's zero-advisory development-tooling candidate is worth an isolated pinned upgrade, only after actual Workerd/service compatibility checks. A lock-only advisory result does not prove the updated wrangler/miniflare test/deploy API remains compatible. Root subsequently reported a separately installed pinned candidate with zero advisory entries, real messages/account/lecture service passes and deployment dry-run success; that provides concrete compatibility evidence for the update. Keep it as a separable commit/review choice.

## Critique of UX recommendations

### Explicit route focus

Agree with UX-01. Prefer focusing the stable destination heading/main after all successful explicit internal-link activations, not keyboard-only. Assistive technology and switch controls can generate pointer-like clicks; the destination context is still lost when the activated node is removed. tabindex=-1 plus preventScroll preserves layout, and the ordinary focus-visible behavior should avoid adding unnecessary pointer outlines.

Do not refocus during hydration, minute updates, unread polling, frame warming or background revalidation. Do not rewrite ordinary native browser Back/Forward scroll/focus restoration as part of this patch.

Extra edge sent to UX: logical Back/Home links may call history.go and return from the click handler, with the view changing only in an approved popstate handler. A one-shot explicit navigation focus intent must survive that approved transition. Canceled draft guards and restored history must not steal focus.

Home has no ordinary visible H1. Define an accessible main-region fallback rather than add a new large visible heading that changes the approved design. Preserve modifier-click, middle-click, download and external navigation.

### Blocked-recovery textarea

Agree with UX-02. A concise accessible label is enough. Keep the actual filter-company message, plain-text insertion, copy fallback and auto-height behavior unchanged. No new visible form structure is necessary.

### Gold contrast

Agree with a scoped correction, not a global brand-color change. The proposed #946f1e exceeds 4.5:1 over white but that alone does not prove contrast over the older translucent beige or urgent variants. UX accepted the challenge and proposes scoping to the white Home card while checking paired, urgent and installed/theme states. Preserve the user's chosen normal weight and sizes; do not reintroduce bold or enlarged room text. The existing candle urgent red and paired brown should remain deliberate separate variants.

### Offline-program copy

Agree with UX-04. Remove the retired publishing instruction, preserve the offline/local-backup explanation and do not restore old publishing controls. Do not change advertised installer sizes without current release evidence.

## Defending and refining the shared settings / compatibility fixes

### Actor capture before awaiting configuration is part of QA-2

New native API-contract reproduction during this debate: on an isolated local document import the current calendar API, set synthetic owner A, initiate POST announcements while /data/calendar.json is held, switch this tab to viewer B, then release the settings response. The request is sent using B's token and returns403, although it began under A. No record is created. Evidence: qa-request-identity.json and check-request-identity.cjs. This is a helper-contract race, not a reproduced authorization bypass; normal gated tools often load settings before their forms become accessible, so do not exaggerate the common-path impact.

Preferred fix:

- Capture the current request actor/token before awaiting the shared settings promise.
- If that token no longer matches after the wait, reject/cancel without sending under the replacement account.
- Do not treat an account-change cancellation as401, since that can cause callers to clear or mislabel the newer account's valid session. Use a distinct cancellation/stale-action result.
- After an in-flight response, discard it if the request actor has changed. Never return A's private result into B's view or clear B because A got401.
- A caller-specific abort must stop only that caller. It must not abort the shared configuration fetch, poison other waiters, or leave a permanent rejected promise cached.
- Keep strict endpoint parsing and file:// behavior. Add no fallback service URL.

Regression: A -> B and A -> signed-out before settings resolution; account switch after request dispatch but before response; A401 cannot clear B; two consumers with one canceled; failed shared load can be retried; successful shared load is reused; existing valid account and invitation flows remain unchanged.

### AbortSignal.any fallback

A small shared helper is appropriate for the confirmed feature-absence failure. It must preserve native behavior for already-aborted inputs, abort reason, explicit caller cancellation, timeout and cleanup. Do not "fix" compatibility by silently removing deadlines or by ignoring a caller's cancellation. Limit the promise to the tested feature fallback; native Safari was blocked by host libraries and is still not validated. Broader support for browsers missing findLast, timeout, dialog or other unrelated primitives needs an explicit supported-browser policy, not ad hoc claims.

### Lecture retry and late loads

The visible Try again action must cover both initial configuration errors and public catalog errors. Initialize the audio/player/controller once. Retry only the failed loading step or reset the not-yet-started entry safely; do not rerun listener setup, install duplicate media handlers, replace the audio element or disturb a lecture already playing.

Protect repeated retries with a monotonic load generation or cancellation owned by that catalog attempt. A slow old response cannot overwrite a newer catalog/album selection. If retry is offered only on failed initial load, make that scope clear rather than turning it into an unsolicited active-library refresh. Reject malformed catalogs with a stable readable error rather than show raw TypeErrors. Empty valid catalogs must still say that nothing is published, not show a failure.

## Source-only unbounded calls: recommendation to defer wider changes

The metadata/config cases with native evidence merit this iteration. Broad loadTables/published/Yahrzeit changes should be a separately measured follow-up:

- Public published/table errors already have tested retry and filter diagnosis, and the Home opening view keeps its buttons useful while loading. Preserve that carefully.
- A Yahrzeit create/update timeout can occur after a server commit. Adding an automatic retry without an idempotent operation contract could create duplicates or overwrite concurrent work. Bound and preserve forms deliberately after testing ambiguous-commit behavior.
- Do not attach a short JSON deadline to streaming audio, exported PDFs, large images or long-running imports.
- This is a prioritization decision, not a claim that source-only unbounded requests are ideal or resolved.

## Round 1 exchanges and state

Substantive critiques were sent to both peers, not merely read. Engineering accepted the token-capture concern and added the reverse move-visibility scenario. UX accepted all-explicit-link focus, theme-scoped contrast checks and whole-tools passive reload deferral. The exact proof and implementation choices remain subject to root's Phase 3 review and the second debate round. No edit, production publish, destructive data change or integration activation has occurred.
