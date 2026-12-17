# Shiurim library

The fourth congregation card opens `/lectures/`. The listening layout, library navigation,
saved progress and RNNoise speech cleanup come from the supplied Lecture Flow handoff.
The small bottom player is an opener, with a separate play/pause button and read-only
progress. Seeking, back/forward 15 seconds, previous/next recordings, speed, volume and
speech cleanup belong in the expanded native dialog. Album navigation keeps the same
audio element playing. Progress and preferences are stored on the listener's device.

`My tools > Manage lectures` uses the existing shul login and the independent `lectures`
permission in People & access. The owner always has access. Calendar/message managers
do not automatically receive it, and it grants no other tools. Old access clients
preserve this permission when they omit its switch. Management can rename albums and
recordings, reorder both, preview drafts, select individual publication, publish all,
unpublish an album, create an album, and move selected recordings between albums.
Moving preserves recording IDs, progress and individual publication choices.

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
  unpublishing and moving followed by resync.
- `node tests/lecture-browser.cjs`: real Chromium/native audio at 320, 375 and 1440px,
  RNNoise worklet, original-audio fallback, expanded controls, safe compact bar,
  saved progress/speed, continued album browsing, management UI and denied access.
- Existing independent account permissions, tools navigation, homepage loading and
  release checks cover the surrounding site. All tests use synthetic local records.
