# UX debate, round 1

Read: engineering-independent.md, qa-independent.md, ux-independent.md and decision-log.md. Exchanged actual challenges and alternatives with both peer agents. No product edits.

## Resolved direction from peer exchange

### Protect unsaved work before cosmetic changes

Engineering E1 and QA-1 outrank small visual/copy corrections: both have a native reproduction that removes real unsaved input without the normal leave guard.

- A retryable parent session-check failure should retain only the already verified, same-token, unexpired active tool. It must not open or prepare additional tools from stale grants.
- A real401/403, token replacement, expiry or verified grant revocation must still clear private content. All writes and new openings remain server-authorized.
- Use a quiet inline retry/status message. Do not show a confirmation/recovery popup on focus, an idle timer or every minute. Do not replace the active iframe or change its input/focus merely to show the notice.
- Prefer neutral wording such as a connection/access-refresh interruption. Do not assert "You are offline" or "Your changes were not saved" for every503; those statements can be false.
- Passive overnight reload should be deferred for the whole Tools route, including its menu, opening/error states and legacy `#tools` alias. Calling `canLeave()` from a timer would create unexpected discard prompts. Guessing dirty state from the parent misses private editor types.
- Keep existing freshness behavior on the congregation Home/week/chart/Donate views, and keep the already approved explicit-navigation refresh path. Permission/session checks are separate from the stale-page reload and must continue.

Alternative considered: remove/cover the frame and reconstruct a draft after reconnect. Rejected for this batch because it needs per-tool draft serialization, interrupts users, and risks private persistence or lost non-text editor state.

### Keep move publication explicit and preserve unrelated content

Engineering E7 is a high-priority publication-intent defect. A Move must not publish a previously unpublished destination album and expose unrelated recordings.

Accepted the engineering counterexample: an individually Published recording in a globally unpublished source can become visible when moved into a published destination. Preserving album and per-track flags alone does not mean effective public visibility is unchanged.

Preferred minimal policy and UX:

1. Preserve the destination album's published state and every selected track's per-track flag. Do not reset hidden-source track flags merely to avoid explaining their effect.
2. Label destination choices Published/Unpublished.
3. Before Move, show a compact, count-based final result for the selected recordings using destination state, current draft flags and missing-file status. Example: "After moving, 2 recordings will be public and 1 will be hidden."
4. Keep the action as "Move N recordings" and state destination/result again on success.

Why this wording: unqualified "Move and publish" can imply publishing all selected tracks or the whole destination, which would be false for a mixed selection. "Become public" can also be inaccurate around dirty source edits that Move automatically saves. Final destination visibility counts are unambiguous. If root chooses consequence wording on the action, qualify its count and keep the total moved count visible.

A second confirmation is not necessary when the consequence is clearly visible next to a reversible explicit Move action. A new server acknowledgment flag is also not needed for the server to enforce preservation of destination and unrelated states. Such a flag would be a stale-client protocol policy, not an authorization guarantee. The important remaining cross-device behavior is revision conflict handling: stale destination information must cause an existing conflict/retry rather than silently applying different publication consequences.

Alternative: confirm publication of the entire destination during Move. Rejected as the default: reorganizing lectures should not make unrelated hidden material public, even if keeping a moved recording public is convenient. A future explicitly requested "Move and publish selected" feature would need separate, tightly scoped semantics.

### Scope route focus precisely

The initial native finding is focus lost to BODY after Home -> Week/Donate. Both peers support a bounded fix.

- Restore destination context after all successful explicit in-document link activations, not only clicks with `detail=0`. Assistive/switch input may generate pointer-like clicks.
- Use a programmatically focusable destination heading or a labelled main fallback with `preventScroll`. Home has no normal visible H1; do not introduce a new visible heading or alter approved layout just to supply focus.
- Do not focus on initial hydration, background refresh/polling, minute updates, permission rechecks or ordinary native browser Back/Forward restoration.
- QA identified an important edge: the explicit logical Home/My tools/Back links can use `backToPageNavigation()` and return early, with the actual render in an approved popstate transition. Carry a one-shot explicit-navigation focus intent through that approved transition. Do not make every popstate steal focus or change scroll restoration.
- A canceled dirty-tool leave must set neither focus intent nor a history entry, and must leave the actual editor/input focused.

Alternative: keyboard-only focus. Rejected after QA critique because it excludes some assistive activations without making the removed-anchor problem safer. Alternative: refocus every popstate/render. Rejected as unnecessary scope and scroll/focus theft risk.

## Minimal brand-preserving corrections

- UX-02: a concise accessible name on the shared filter-recovery textarea is a direct, low-risk correction. Keep its actual request text, auto-height and clipboard behavior.
- UX-03: peers correctly challenged a global gold-token change because the base component can use a translucent gold fill. The revised recommendation is to override `--tone-ink` only in the Home-specific `.is-home .luach-next-box` rule. Current Home makes the boxes transparent over an explicitly white parent. Leave the legacy/base beige token unchanged.
- Additional native evidence: `check-home-contrast.cjs` / `home-contrast-variants.json` measured24cases across375/768/1440, normal/paired/urgent/passed candle states, and system-area CSS on/off. A scoped candidate `#946f1e` gives all affected small Home text at least4.614:1, with unchanged element dimensions and font weights. Existing urgent red and paired brown remain unchanged. This is DOM/CSS emulation, not a physical installed-phone test. No stylesheet source was edited.
- UX-04: remove the obsolete offline-publishing clause or replace it with a brief local-versus-shared-site explanation. Do not invent a publishing UI. The displayed download size is not a confirmed defect without checking a current release asset.
- I do not recommend a branding/spacing/title-size/menu/payment/player rewrite. Measured representative pages already match the approved design and have no normal-width overflow.

## Reliability and engineering challenges

- QA-2 config sharing is justified, but a canceled consumer must not abort the shared request for other consumers; failures must clear pending state so Retry can succeed. Preserve endpoint validation and never guess a second production endpoint.
- QA-3 feature composition fallback should retain cancellation, timeout reason and listener cleanup. Feature-absence emulation is useful evidence; it must not be relabelled as physical Safari testing. A valid user should not see an access failure caused by a missing composition API.
- QA-4 should cover both configuration-entry and public-catalog errors with a real retry action. Retrying the library must not reinitialize audio/listeners or interrupt a currently playing lecture. Do not add automatic catalog polling as a substitute for a retry button.
- Engineering E2 DNS serialization is real but more invasive than the two unsaved-work fixes. If selected now, it needs atomic final duplicate/quota/grant revalidation and new concurrency regressions. Do not simply remove all Durable Object serialization. Otherwise record it as a separately scoped follow-up, not a false "fixed" claim.
- Engineering E3 is test/document drift. Include the actual nine permission labels and behavior; do not delete the intentional Phone book permission or derive every expectation from the same implementation just to make tests pass.
- Observability, cumulative-storage changes and controller extraction are recommendations, not demonstrated current failures. Do not enable paid/private logging, delete historical analytics, or introduce a framework rewrite in this batch.
- Root's103-module/882KB public source graph is an estimate, not real-user loading time. Before a broad bundling rewrite, measure cold/warm requests and meaningful paint on a controlled slow connection, preserving the fast opening HTML and offline/build constraints.
- A development dependency advisory fix is reasonable only with compatible pinned tooling and full current service/build regressions. Runtime scan currently has no known advisories; do not portray the tooling metadata as a proven public-site compromise.

## Decisions still requiring root's supervising selection / round 2

1. Accept the exact bounded focus intent implementation, including explicit history-based Back/Home links and no initial/poll focus.
2. Select final move button/status language. My preference is total moved count plus separate final public/hidden counts.
3. Decide whether DNS concurrency restructuring is included now or a separately scoped follow-up.
4. Confirm the limited Home-only gold override, not a base/global palette change.
5. Select dependency maintenance only after the candidate's regressions pass.

Production deployment remains contingent on the user's explicit audit approval. No deployment or source mutation occurred during this debate.
