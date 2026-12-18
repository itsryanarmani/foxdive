# FOTW prototype template (copy of the files)

## index.html
```
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Prototype</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body class="bg-background text-foreground">
    <header class="border-b border-border p-4">
      <h1 class="text-2xl">Prototype name</h1>
      <div role="tablist" aria-label="Pages" class="tabs">
        <button role="tab" id="tab-prototype" aria-controls="prototype">Prototype</button>
        <button role="tab" id="tab-getting-started" aria-controls="getting-started">Getting started</button>
        <button role="tab" id="tab-traces" aria-controls="traces">Traces</button>
        <button role="tab" id="tab-cost" aria-controls="cost">Cost</button>
      </div>
    </header>

    <main class="p-4">
      <div role="tabpanel" id="prototype" aria-labelledby="tab-prototype">
        <div class="card bg-card border border-border p-6 stack">
          <h2 class="text-lg">Plan a trip</h2>
          <p class="text-muted-foreground text-sm">Replace this screen with your prototype. Use only the tokens in style.css.</p>
          <label for="destination" class="text-sm">Where to?</label>
          <input id="destination" class="border border-border bg-background text-foreground p-2" placeholder="A city" />
          <button class="bg-primary text-primary-foreground p-2">Find trips</button>
          <p class="text-primary text-sm">Three trips match.</p>
        </div>
      </div>

      <div role="tabpanel" id="getting-started" aria-labelledby="tab-getting-started" class="stack">
        <h2 class="text-lg">What it is</h2>
        <p>One sentence on what this prototype tests.</p>
        <h2 class="text-lg">Who it is for</h2>
        <p>The people who should try it, and what you want to learn from them.</p>
        <h2 class="text-lg">How to open it</h2>
        <p>Open the Prototype tab. Note any account or sample data it needs.</p>
        <h2 class="text-lg">How to change it</h2>
        <p>Edit the Prototype section of index.html. Add each prompt you use and its cost to the steps block at the end of the page.</p>
      </div>

      <div role="tabpanel" id="traces" aria-labelledby="tab-traces">
        <table class="border border-border">
          <caption class="text-lg">Prompts used to make this prototype</caption>
          <thead>
            <tr><th scope="col">Step</th><th scope="col">Prompt</th><th scope="col">Model</th><th scope="col">Tool</th><th scope="col">Date</th></tr>
          </thead>
          <tbody id="trace-rows"></tbody>
        </table>
      </div>

      <div role="tabpanel" id="cost" aria-labelledby="tab-cost">
        <table class="border border-border">
          <caption class="text-lg">Cost to make this prototype</caption>
          <thead>
            <tr><th scope="col">Step</th><th scope="col">Model</th><th scope="col">Input tokens</th><th scope="col">Output tokens</th><th scope="col">Cost (USD)</th></tr>
          </thead>
          <tbody id="cost-rows"></tbody>
          <tfoot>
            <tr><th scope="row" colspan="4">Total</th><td id="cost-total"></td></tr>
          </tfoot>
        </table>
      </div>
    </main>

    <script type="application/json" id="steps">
{
  "traces": [
    { "step": 1, "prompt": "Make a trip planner screen with one search field", "model": "model-name", "tool": "Claude Code", "date": "2026-01-01" },
    { "step": 2, "prompt": "Use only the design tokens for every color", "model": "model-name", "tool": "v0", "date": "2026-01-02" }
  ],
  "usage": [
    { "step": 1, "model": "model-name", "inputTokens": 1200, "outputTokens": 3400, "costUsd": 0.06 },
    { "step": 2, "model": "model-name", "inputTokens": 5100, "outputTokens": 2800, "costUsd": 0.05 }
  ]
}
    </script>
    <script src="app.js"></script>
  </body>
</html>
```

## app.js
```
const { traces = [], usage = [] } = JSON.parse(document.getElementById("steps").textContent);
const tabs = [...document.querySelectorAll('[role="tab"]')];

function select(id) {
  const tab = tabs.find((t) => t.getAttribute("aria-controls") === id) || tabs[0];
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
  }
  return tab;
}

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => {
    history.replaceState(null, "", "#" + tab.getAttribute("aria-controls"));
    select(tab.getAttribute("aria-controls"));
  });
  tab.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    select(tabs[(i + step + tabs.length) % tabs.length].getAttribute("aria-controls")).focus();
  });
});

function row(cells) {
  const tr = document.createElement("tr");
  for (const cell of cells) {
    const td = document.createElement("td");
    td.textContent = cell;
    tr.append(td);
  }
  return tr;
}

// Sum whole cents, so the total is the sum of the rows as shown.
const cents = usage.map((s) => Math.round(s.costUsd * 100));
const usd = (c) => (c / 100).toFixed(2);

document.getElementById("trace-rows").replaceChildren(...traces.map((s) => row([s.step, s.prompt, s.model, s.tool, s.date])));
document
  .getElementById("cost-rows")
  .replaceChildren(...usage.map((s, i) => row([s.step, s.model, s.inputTokens, s.outputTokens, usd(cents[i])])));
document.getElementById("cost-total").textContent = usd(cents.reduce((a, b) => a + b, 0));

select(location.hash.slice(1));
```

## style.css
```
/* Design tokens. Change the look here: the page uses only these. */
:root {
  --background: #ffffff;
  --foreground: #1a1c23;
  --card: #f6f7f9;
  --primary: #3451c7;
  --primary-foreground: #ffffff;
  --muted-foreground: #5b6070;
  --border: #d7dae2;
  --text-sm: 0.875rem;
  --text-base: 1rem;
  --text-lg: 1.25rem;
  --text-2xl: 1.75rem;
  --space-2: 0.5rem;
  --space-4: 1rem;
  --space-6: 1.5rem;
  --radius: 0.5rem;
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #14161c;
    --foreground: #eceef3;
    --card: #1e212a;
    --primary: #8ea2ff;
    --primary-foreground: #14161c;
    --muted-foreground: #a3a8b8;
    --border: #353a47;
  }
}

body { margin: 0; font: var(--text-base) / 1.5 system-ui, sans-serif; }
h1, h2, p { margin: 0; }
input, button { font: inherit; border-radius: var(--radius); }
button { border: 0; cursor: pointer; }
[hidden] { display: none !important; }

.bg-background { background: var(--background); }
.bg-card { background: var(--card); }
.bg-primary { background: var(--primary); }
.text-foreground { color: var(--foreground); }
.text-primary { color: var(--primary); }
.text-primary-foreground { color: var(--primary-foreground); }
.text-muted-foreground { color: var(--muted-foreground); }
.border { border: 1px solid; }
.border-b { border-bottom: 1px solid; }
.border-border { border-color: var(--border); }
.text-sm { font-size: var(--text-sm); }
.text-lg { font-size: var(--text-lg); font-weight: 600; }
.text-2xl { font-size: var(--text-2xl); font-weight: 700; }
.p-2 { padding: var(--space-2); }
.p-4 { padding: var(--space-4); }
.p-6 { padding: var(--space-6); }
.stack { display: grid; gap: var(--space-2); max-width: 32rem; }
.card { border-radius: var(--radius); }

.tabs { display: flex; gap: var(--space-2); margin-top: var(--space-4); }
.tabs [role="tab"] { background: none; color: var(--muted-foreground); padding: var(--space-2); }
.tabs [aria-selected="true"] { color: var(--primary); box-shadow: inset 0 -2px var(--primary); }
table { border-collapse: collapse; width: 100%; }
caption { text-align: start; padding-bottom: var(--space-2); }
th, td { text-align: start; padding: var(--space-2); border-bottom: 1px solid var(--border); }
tfoot { font-weight: 600; }
```

## SKILL.md
```
# Prototype template

- Build the screen in the Prototype section of `index.html`. Use only the classes and tokens in
  `style.css` (`bg-background`, `text-foreground`, `text-primary`, `border-border`, the
  `text-*` sizes and the `p-*` spacing). Do not write colors anywhere else; change a token in
  `:root` instead.
- Replace the placeholder copy in the Getting started section.
- The `steps` JSON block at the end of `index.html` has two lists. `traces` gets one object per
  prompt you used: `step`, `prompt`, `model`, `tool` and `date`. `usage` gets one per step:
  `step`, `model`, `inputTokens`, `outputTokens` and `costUsd`. The Traces and Cost tabs read
  them. Keep it valid JSON. Or pass the lists as `traces` and `usage` when you publish, and the
  publish step writes them into the block.
- Strip API keys and tokens from prompts. A publish refuses a prompt that holds `sk-ant-`, `sk-`
  or `ghp_` keys.
- Keep everything in this folder. Do not load scripts, styles or fonts from other sites.
- Set text with `textContent`, never `innerHTML`.
- Publish it with kind `site`.
```
