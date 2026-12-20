# Proposed Asara B'Teves 10:30 Maariv location

Status: prepared for review only. The user has not approved implementing this change
on the live website. Do not merge or deploy this branch without that approval.

For weekday Asara B'Teves 5787 (December 20, 2026) and future years:

- Keep the time at 10:30 PM and mark it downstairs by underlining it on the poster.
- Use the same downstairs location on the weekly schedule and next-minyan display.
- Change the copyable fast-day message from 10:30m to 10:30d.
- Apply the shared poster data to public and admin print layouts consistently.

Preserve historical Asara schedules before 5787, all Friday rules, Shiva Asar B'Tammuz
and other days' 10:30 Maariv locations. The shared fast-day builder has a default-off
lateMaarivDownstairs option, enabled only by the proposed Asara rule from 5787 onward.

Verification: tests/asara-bteves.mjs checks the proposed underline and room across
future years, older reference schedules, shared weekly output and copyable text.
tests/shiva-asar-tammuz.mjs protects the other fast day's existing main-room Maariv.

If approved, update the standing instruction in CLAUDE.md to the new location and
remove its pending-proposal warning before merging. Until then, main and the live
website retain 10:30 Maariv in the main Bais Medrash.
