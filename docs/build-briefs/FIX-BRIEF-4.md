# Foxdive round 4 (from the re-review of c279099 and the round 3 rule)

Test first for each item. Keep `npm run ci:local` green. Do not push or publish.

1. Major — leak through a cross-origin page link (src/agent.ts:474, :494; src/safety.ts:93, :103). While tainted,
   `navigate` or `tab open` to an origin other than the task's first origin asks, the same as a click with `leaves`,
   even when the URL is an exact snapshot link. On any origin other than the first, `hover`, `scroll` to a ref and every
   `press` (not only Enter) ask too. Test: injected mail links to evil.example; model navigates (must ask), then hovers /
   presses arrow keys (must ask).
2. Round 3 rule — only text from the GOAL may skip approval for `type` on the starting origin. Text from memory facts,
   custom instructions or saved profile values must still ask (the starting origin can be an attacker page that reads
   field values as they fill). Update tests and docs.
3. README Safety/Limits, REPORT.md (round 4 rows), and the bench numbers for the scripted planner.
