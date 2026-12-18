# Foxdive round 3: cut approval noise without reopening the leak

After round 2, every typed field opens an approval window (the checkout opens 5, the demo form 7; scripted runs fell
from ~15-38 to ~1.8 steps/s). Make one narrow, deliberate exception, test first:

- `type` (without Enter/submit) runs without approval while tainted ONLY when all hold: the target is on the task's
  starting origin; the target is not a password field; and the typed text is user-sourced: it appears verbatim
  (case-insensitive, whitespace-normalised) in the goal text, in saved memory facts/custom instructions, or is the
  user's own profile value the user saved in Foxdive settings. Any other text (anything that could come from page data)
  still asks. Add unit tests: page-derived text still asks; goal text on the same origin runs; goal text on another
  origin asks; password field asks.
- Consider the same rule for `select` when the chosen option's label appears verbatim in the goal. Do it only if simple.
- The final send/submit/pay still asks, as now.
- Re-run the bench for the scripted planner and update README tables with the new numbers (mark Ollama rows as pre-round-2).
- Update E2E expectations (fewer windows), README Safety/Limits and REPORT.md (round 3 row). `npm run ci:local` green.
Do not push or publish.
