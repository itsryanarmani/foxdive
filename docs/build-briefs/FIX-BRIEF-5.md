# Foxdive round 5 (last review item) + demo goal tweak

Test first. Keep `npm run ci:local` green. Do not push or publish.

1. Major — scroll direction is free on another origin. While tainted, on any origin other than the task's first origin,
   every `scroll` asks (with or without a ref). `point` and `annotate` with a ref must not call scrollIntoView on such an
   origin (draw only if the element is already visible; otherwise ask or skip with a caption). Unit test with the
   "scroll down for 1, up for 0" page on evil.example after a goal URL navigation; E2E check if cheap.
2. Web demo (web/): the form goal ("Fill form, don't send") now opens 6 windows because its details are not in the goal.
   Change that goal chip's text so the values it types appear in the goal (for example "Fill the booking form for Sam
   Rivera, sam.rivera@example.com, +1 555 0100, window seat, but don't send it"), so only the send asks. Keep its E2E,
   shots (retake approval.png and hero.png if they change) and web/REPORT.md in sync.
3. REPORT.md round 5 row; README Safety line.
