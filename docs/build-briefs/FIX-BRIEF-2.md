# Foxdive security fixes, round 2

A re-review of HEAD 5e5c788 found these still open. Fix them. Test first: each must have a test that fails today.

1. Critical — taint starts too late (src/agent.ts:88, :436-448). Every observation already gives the model page text
   (link names, context, input values). Make the task tainted from its first observation. While tainted, `navigate` and
   `tab open` run without a card only if the exact URL (string-equal after URL normalisation, no added query or fragment)
   appears in the user's goal text or as an href in the current snapshot; anything else needs approval with the full URL shown.
2. Major — `select` and `drag` are rated `fill` (src/safety.ts:129) and taintRisk raises only `type` and off-site clicks
   (src/agent.ts:451-456). While tainted, `select` and `drag` need approval, and so does any click on an origin other than
   the task's first origin.
3. Major — the in-page approval card can be covered by a top-layer popover or a max-z-index sibling with pointer-events:none,
   so elementFromPoint passes and the real click hits Approve. Move the decision into UI the extension owns: open a small
   extension popup window (browser.windows.create({type:"popup", url: runtime.getURL("approve.html?...")})) showing the exact
   action (site, full URL, fields with full values, amount) with Approve/Deny; the in-page card becomes information only
   ("Waiting for your answer in the Foxdive window") with a button that focuses that window. Bind the answer to the foxgate
   token of the exact action. Deny if the window closes. Keep keyboard access (Enter=Approve only after 600 ms focus, Esc=Deny).
   Update the extension E2E (Chromium and Firefox) to answer in the popup window. In the web demo (web/), simulate the popup as a
   separate drawn window outside the page iframe, and keep its E2E green.

Done means: `npm run ci:local` green, REPORT.md table updated (round 2 rows), README Safety and Limits updated, and the
"Clickjacking gap" limit removed if the popup closes it. Do not push or publish.
