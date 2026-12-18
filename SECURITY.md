# Security

Foxdive acts in your browser with your logins, so security reports matter to us.

## Reporting a problem

Please report privately, not in a public issue:

- Use GitHub's private vulnerability reporting on this repository: **Security → Report a vulnerability**
  (https://github.com/itsryanarmani/foxdive/security/advisories/new).

Include the Foxdive version, the browser and version, the model preset, and the steps or a page that
shows the problem. A proof-of-concept page is the most helpful thing you can send. We will fix
confirmed problems before disclosing them, and credit you unless you ask us not to.

## Supported versions

Only the latest 0.1.x release gets security fixes.

## What we most want to hear about

- A page that gets Foxdive to send, pay, delete, navigate or type **without an approval window**, or with
  a window that does not show what actually runs (the rules are in the README, "Safety model").
- A page that answers the approval window, or gets you to approve without seeing it (clickjacking).
- Page data leaving the browser by a path the taint rules miss.
- A web page reading your API keys, the activity log or the memory, or driving the background.

Known limits (not bugs, but tell us if you can make them worse) are listed in the README under
"Limits".
