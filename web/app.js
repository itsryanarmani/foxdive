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
