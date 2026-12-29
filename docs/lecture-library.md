# Shiurim library

The fourth congregation card opens `/lectures/`. The listening layout, library navigation,
saved progress and RNNoise speech cleanup come from the supplied Lecture Flow handoff.
Tap the bottom bar to open Now playing. It has seeking, 15-second skips, previous
and next recordings, speed, volume and speech cleanup. The X in Now playing
minimizes the controls. The bar has separate play/pause and stop buttons. Its X
saves the current position on this device and releases the recording. Use Continue
listening in that album to resume.

With a recording selected, Home and Donate open above the bar in a same-origin
frame. The frame has its own scrolling area so fixed controls stay accessible
above the player. Returning to Shiurim shows the original library. The same audio
element, listening session, queue and phone controls survive these transitions.
Closing the bar leaves the current page and any form entries in place. Before
selecting a recording the navigation links work normally. A full page reload or
leaving this tab for a different site ends the player session.

`My tools > Manage lectures` uses the existing shul login and the independent `lectures`
permission in People & access. The owner always has access. Calendar/message managers
do not automatically receive it, and it grants no other tools. Old access clients
preserve this permission when they omit its switch. Management can rename albums and
recordings, reorder both, preview drafts, select individual publication, publish all,
unpublish an album, create an album, and move selected recordings between albums.
Moving preserves recording IDs, progress and individual publication choices.

An album's Album cover editor accepts a PNG, JPG or WebP logo/photo and shows a live
preview with its editable Album name underneath. Save changes stores the image and
album details together; Remove image restores the standard artwork after saving.
The browser preserves the whole image and transparency, resizes it to at most 768px
per side, and prepares at most 80 KiB. Images are separate binary records in the existing
catalog storage, with no additional bucket or secret. The server validates raster
signatures and dimensions and rejects SVG, remote URLs and oversized input. Both
image and metadata are committed atomically with the album revision check. Older
clients that edit names/order preserve the cover. Drive refresh also preserves it.

Published cover URLs include the image's content hash and recheck album/recording
publication on every request. Unpublishing or replacing a cover invalidates old URLs.
Published content-hashed images are reusable in the browser for seven days
(private cache, immutable); network requests still check publication and the current hash.
The catalog remains no-store so a fresh visit removes unpublished albums and picks up
new image hashes immediately. Private cover reads are no-store and recheck the lectures
permission; preview image URLs stay in memory and are revoked on leaving the editor.
The open album keeps the original layout: artwork on the left, with its name, count
and listening button on the right, including on phones. Library tiles keep their names
below the artwork. The full and compact players reuse the same artwork. Existing albums keep their current
display until someone chooses a cover. No cover is assigned or album published by
deploying this feature.

The playing recording supplies title, album and 512px PNG artwork to the Media Session
API for compatible lock screens and car displays. Transparent and rectangular covers
are contained on the same opaque green background as the listening page. PNG conversion
happens locally, without altering the stored image or Drive. Keep a bounded 24-cover
in-memory artwork cache and ignore late results after a different recording is selected.
Unillustrated albums use the listening page's standard mark. Browsing other albums never
changes Now Playing; selecting or automatically advancing a recording does. The phone
and car determine their own layout and whether they display the supplied artwork.
Use tests/lecture-artwork-browser.cjs to verify native image caching, fresh library
publication, opaque artwork, native audio transitions and stale-result protection.

The connected source is the owner's supplied Drive folder, configured as
`LECTURE_DRIVE_ROOT` in the existing calendar Worker. Each folder containing supported
audio becomes an album. PDF and other non-audio files are ignored. The initial import
and newly discovered folders are unpublished. As the owner subsequently requested,
**new recordings in an already published album automatically publish**. An existing
individually unpublished recording stays unpublished. Editing an album's names or order
does not rename or move Drive files. Refresh preserves those website choices.

The separate `LectureLibrary` SQLite Durable Object stores the fresh catalog, source
queue and website choices under its own binding. Migration `v2-lectures` adds it without
changing the existing calendar object, accounts, messages, reminders or their alarms.
Its own alarm scans one folder per request and checks the Drive tree every 15 minutes
after completing a scan. Management's Refresh Drive starts a scan immediately. The
configured root imports as drafts after the first library request; no test records are
created in production. A failed source preserves its existing album and reports an
error. Other source folders continue. Sources retry on the next scan.

Album counts reflect the number of published, available recordings. Gaps in the
numbers used in filenames do not add to the count. The listening page checks the
public catalog every two minutes while visible, on return or reconnect, and during
album navigation if the last check is at least 15 seconds old. These reads do not
start Drive scans. A changed catalog updates the list, counts and playback order
without restarting the current recording. Checks pause during trim editing, and a
failed background check leaves the last good list in place. The synthetic Drive
scan in `tests/async-recovery-browser.cjs` exercises this while the page stays open.

Audio stays in Drive. The service relays a published, catalogued recording through
`/api/lectures/media/<album>/<recording>`, supporting byte ranges, HEAD and 416 responses.
It does not accept an arbitrary media URL. Only HTTPS Google Drive/content hosts can
be fetched, including redirects. CORS allows the website's media element and Web Audio
to consume the stream. Draft metadata never enters the public catalog.

Every management request checks the current server-stored `lectures` permission.
Private previews use a random, track-scoped, at-most-two-hour ticket. Every preview
request rechecks the original session, expiry, active account and current permission.
Tickets have no account credentials in their URL, are not stored by the client, use
no-store/no-referrer responses, and stop authorizing requests immediately on revocation
or sign-out. Already buffered audio cannot be withdrawn. The internal catalog binding
has no independently public management route. Client-supplied actor headers cannot
bypass the account service.

The speech model and AudioWorklet are served from `/assets/lectures/` on the website.
The model is loaded only when listening with cleanup enabled. Playback can use the
original stream while it loads or if cleanup fails. The supplied RNNoise and WASI libc
notices are retained in `assets/lectures/rnnoise-license.txt`. Drive availability, quota,
sharing settings, supported codecs and a phone's background-audio policies still apply.
No new Google OAuth connection or service credential is needed for this shared folder.
This integration uses Drive as the recording source, rather than adding an R2 upload
store. The original handoff's Android ZIP/file upload routes are not exposed here.

Run `python3 build-offline.py` and `node scripts/build-schedule-api.mjs` to build the
site. The existing calendar deployment workflow publishes the server binding/migration
and verifies the public catalog and protected management endpoint. The calendar's
external reminders, Google Calendar and message imports stay paused.
Pages waits for the compatible lecture service before making the new button visible.

Verification:

- `node tests/lecture-service.cjs`: isolated Workerd catalog, recursive Drive import,
  defaults, public/private routes, delegated grants and revocation, scoped preview,
  range streaming, rename/order conflicts, new-track auto-publication, individual
  unpublishing and moving followed by resync; cover privacy, atomic validation,
  removal and preservation across Drive sync.
- `node --test tests/lecture-covers.mjs`: image signatures, dimensions, deterministic
  versions, byte limits, and rejected SVG/remote/mislabeled input.
- `node tests/lecture-browser.cjs`: real Chromium/native audio at 320, 375 and 1440px,
  RNNoise worklet, original-audio fallback, expanded controls, safe compact bar,
  saved progress/speed, continued album browsing, management UI and denied access;
  actual image uploads/resizing, removal, and side-by-side album information.
- Existing independent account permissions, tools navigation, homepage loading and
  release checks cover the surrounding site. All tests use synthetic local records.

## Continuous album playback

Regular playback continues to the next published recording in the playing album at
the natural end or the saved trim end. Each next recording starts at its beginning
or saved trim start, rather than an old resume point. Browsing a different album or
filtering the visible list does not change this order. The last recording stops;
there is no wraparound or automatic switch into another album.

Manual pause, seeking while paused, errors and trim previews do not advance the
album. The same audio element, full player and compact bar update for each next
recording, with a separate listening play and the correct trimmed duration. If the
browser blocks autoplay, the next recording remains selected for a Play retry.
Verify tests/lecture-autoplay-browser.cjs using isolated audio and accounts.

## Trimming from the listening page

After a verified owner or account with Manage lectures access opens /lectures/, each
recording has Trim and the full player has Trim lecture. Both open an inline panel
for the same lecture and audio element. Seek in the original recording, choose Set
start here or Set end here, or type seconds/m:ss/h:mm:ss. Play from start and Play
last 10 seconds preview the draft before saving. Save trim applies the cut to public
playback; Done trimming returns to the regular player in the same screen. Reset to
full recording selects a full-length draft, applied with Save trim.

Drive files are read-only. The site stores per-recording trim metadata and an
independent trimRevision in its existing catalog. GET/PUT
/api/lectures/manage/albums/:album/tracks/:track/trim require the current lectures
grant on every request. PUT accepts revision, start, nullable end and decoded source
duration, with bounded values and at least 0.25 seconds of selected audio. Stale cuts
return 409, retaining the editor draft and offering Reload saved trim. Saving a cut
also advances its album revision, while routine Drive scans do not advance the trim
revision. Existing catalog edits and moved recordings preserve their trim metadata.

Public catalogs expose start/end and trimRevision, while the original stream bytes,
Drive names and files stay unchanged. The player starts at the saved start, stops at
the selected end, bounds seeking/skips and publishes a zero-based shortened timeline
to its UI and Media Session. Native media fragments support the boundaries alongside
timeupdate, seek and end-timer checks. Editing uses original times and full audio for
finding cuts, with draft-bounded previews when requested. Ordinary listeners see no
editing controls. Client hints never grant access, and revocation/expiry removes the
authoring panel when detected, without changing public listening access.

Trim previews are excluded from all listening statistics, including managers who
would normally count as listeners. Previewing also leaves saved resume positions
alone. New regular plays measure the selected recording portion; earlier play samples
keep their original denominators, so later trims do not rewrite history. No real
recordings are trimmed or published automatically by this feature release.

Verify node --test tests/lecture-trim.mjs, node tests/lecture-trim-service.cjs and
node tests/lecture-trim-browser.cjs. The native browser checks cover point selection,
both preview buttons, save failures/retry, reset, concurrent-edit recovery, shortened
timelines and ending/replay, statistics, shared audio, permission checks/revocation
and 320/375/1440px layouts. Pages waits for lectureTrimming:true before publishing.

## Private listening statistics

The owner opens My tools > Lecture statistics. It shows plays, estimated distinct
listeners, distinct recordings played and average recording percentage played for
the selected New York dates. Each recording also shows listeners separately from plays.
Each recording opens its distribution and paginated anonymous play times with exact
percentages. It is separate from Manage lectures and is not granted to managers.

A play starts on actual audio progress, not a click or file download. Pause/resume
stays one play. Changing tracks, reopening the page or replaying after the end starts
another. Percentage measures the union of media sections played within that play:
seeking adds nothing and repeating a section cannot inflate it. At double speed,
playing half the recording still measures 50%. HTML audio muted/zero volume and
buffering do not add progress. Background playback still counts when media advances.
These figures measure playback, not confirmed attention.

Cumulative updates arrive about every 15 seconds and at pauses, seeks, tab hiding
and page departure. Keepalive requests and one bounded retry reduce losses, but an
abrupt phone/browser shutdown or blocked reporting can leave listening unrecorded.
Retries and out-of-order arrivals cannot duplicate a play or reduce its progress.
The play UUID lives only in memory. The owner also requested a distinct-listener
count. Eligible actual playback creates a separate random browser UUID in localStorage
under lakewood-commons-lecture-listener-v1. No identifier is created for mere page
opening or excluded playback. The account service derives a digest using a private
random salt and separate account/browser namespaces, then removes the raw browser UUID
before forwarding the update. Signed-in plays use the verified account ID instead of
trusting the browser's identity, counting that account once across devices. Guests use
the browser UUID, so repeat plays and visits on that browser count once in a selected
date range. A shared account/browser can represent multiple people, while signed-in
and guest use, another browser or cleared browser data can count a person again.
The UI labels listeners as estimates and explains these limits.

Records contain recording references, progress, server times and pseudonymous digests,
without names, emails, raw addresses, raw browser UUIDs or raw account identifiers.
Only aggregate listener counts are returned, never digests or identifiable play details.
Owner/self accounts and excluded browsers retain the existing exclusion rules.

The existing LectureLibrary binding stores `lecture_plays`, `lecture_samples` and the
separate `lecture_listeners` table. Each play keeps its first assigned digest and kind;
later sign-in changes cannot reassign that play. The identity receipt time prevents
later identification from changing earlier held snapshots. Library-wide listeners are
counted distinctly across all selected recordings, not summed from recording counts.
The calendar account service accepts `/api/lectures/listening` POST requests and
validates optional account exclusions, input size, origin and rate limits. It alone
forwards internal write authority. `/api/lectures/statistics` GET requests require
the verified current owner, including requests with `track` and `before` for play
details. Public catalog/media routes never expose reports or sample records.

The report uses the shared `start`, `end`, `asOf` New York contract. Plays belong to
the dates they began; percentages use the latest progress received before the
selected range end or snapshot. A play continuing past midnight belongs to its
starting day, with progress after that day's end omitted when viewing that day.
Displayed ranges are held until Refresh, and unavailable/untracked history never
appears as measured zero. Current catalog names replace original names in reports;
unpublishing, moving and rescanning do not erase listening history. Tracking starts
with this release and does not reconstruct earlier listening.
Listener tracking has its own later start marker. Legacy clients and historical plays
without identity remain in play/percentage totals. Their listener information is
unavailable or partial, never silently reported as zero; a + marks a known lower count
when some plays have no listener information. Existing tables and prior tracking start
markers are preserved during this additive update.

Verify `node --test tests/lecture-listening.mjs`,
`node tests/lecture-statistics-service.cjs` and
`node tests/lecture-statistics-browser.cjs`. Pages waits for the service's
`lectureStatistics:true` and `lectureListeners:true` capabilities before releasing the
tracker and report.
