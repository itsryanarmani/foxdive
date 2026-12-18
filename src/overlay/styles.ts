// Overlay CSS, inside a closed shadow root so pages cannot restyle it.
// The fox is the create-foxkit mascot (MIT), as foxmate uses it.
export const FOX_SVG = `<svg class="fox-mascot" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><g class="fx-rig"><g class="fx-tail"><path d="M60 86C76 88 92 78 92 60c0-12-6-20-12-22 2 12-2 24-14 30-6 4-10 10-6 18Z"/><path class="fx-c" d="M80 38c6 2 12 10 12 20-4-4-8-6-12-6 2-5 2-10 0-14Z"/></g><path d="M33 92c-2-18 6-32 17-32s19 14 17 32Z"/><path class="fx-c" d="M42 92c0-13 3-22 8-22s8 9 8 22Z"/><g class="fx-head"><g class="fx-el"><path d="M25 36 27 9l18 17Z"/><path class="fx-i" d="M29 31 30 16l10 10Z"/></g><g class="fx-er"><path d="M75 36 73 9 55 26Z"/><path class="fx-i" d="M71 31 70 16 60 26Z"/></g><path d="M20 37c6-10 18-14 30-14s24 4 30 14c-4 12-17 22-30 26-13-4-26-14-30-26Z"/><path class="fx-c" d="M20 37c9 5 19 8 30 9 11-1 21-4 30-9-4 12-17 22-30 26-13-4-26-14-30-26Z"/><g class="fx-eyes"><path class="fx-k fx-open" d="M36 40a3 4 0 0 0 6 0 3 4 0 0 0-6 0m22 0a3 4 0 0 0 6 0 3 4 0 0 0-6 0"/><path class="fx-joy" d="M35 41q4-5 8 0m14 0q4-5 8 0"/></g><ellipse class="fx-k" cx="50" cy="56" rx="3" ry="2"/></g></g></svg>`;

const FOX_CSS = `.fox-mascot{display:block;width:100%;height:100%;overflow:visible;fill:var(--fox-fur);--fox-fur:oklch(.7 .17 48);--fox-cream:oklch(.96 .02 80);--fox-ink:oklch(.2 .02 40)}
.fox-mascot *{transform-box:fill-box;transform-origin:bottom;stroke:none}
.fx-c{fill:var(--fox-cream)}.fx-k{fill:var(--fox-ink)}.fx-i{fill:oklch(.47 .12 38)}
.fx-rig{animation:var(--fx-ra,fx-b 4s infinite)}
.fx-tail{transform-origin:0 96%;rotate:var(--fx-tr,-6deg);animation:var(--fx-ta,fx-s 3.4s infinite)}
.fx-head{rotate:var(--fx-hr);animation:var(--fx-ha)}
.fx-el{rotate:var(--fx-e);animation:fx-e 5.2s 1s infinite}
.fx-er{rotate:calc(-1*var(--fx-e,0deg))}
.fx-eyes{translate:var(--fx-et);animation:var(--fx-ea)}
.fx-open{display:var(--fx-o);animation:fx-w 4.6s infinite}
.fx-joy{display:var(--fx-j,none);fill:none;stroke:var(--fox-ink);stroke-width:2.6;stroke-linecap:round}
[data-state=thinking]>.fox-mascot{--fx-et:-2px -1.8px;--fx-hr:6deg;--fx-ha:fx-n 2.4s infinite;--fx-ea:fx-x 3s infinite}
[data-state=acting]>.fox-mascot{--fx-et:-2px 1.3px;--fx-hr:4deg;--fx-ha:fx-n .8s infinite;--fx-ea:fx-x 1.6s infinite}
[data-state=done]>.fox-mascot{--fx-ra:fx-h .6s;--fx-o:none;--fx-j:inline;--fx-e:5deg}
[data-state=error]>.fox-mascot,[data-state=stopped]>.fox-mascot{--fx-ra:fx-r .45s;--fx-hr:-4deg;--fx-e:-18deg;--fx-tr:-16deg;--fx-et:0 2px}
[data-state=waiting]>.fox-mascot,[data-state=paused]>.fox-mascot{--fx-hr:8deg;--fx-ha:fx-n 2.8s infinite;--fx-et:2px 2px;--fx-e:8deg}
@keyframes fx-b{50%{transform:translateY(.8px)}}
@keyframes fx-s{50%{transform:rotate(12deg)}}
@keyframes fx-e{90%,96%{transform:none}93%{transform:rotate(-12deg)}}
@keyframes fx-w{96%{transform:none}98%{transform:scaleY(.1)}}
@keyframes fx-n{50%{transform:translateY(1px) rotate(-3deg)}}
@keyframes fx-x{50%{transform:translateX(4px)}}
@keyframes fx-h{40%{transform:translateY(-9px)}}
@keyframes fx-r{25%{transform:translateX(-2px)}50%{transform:translateX(2px)}}`;

export const CSS = `${FOX_CSS}
:host{all:initial}
*{box-sizing:border-box}
.root{font:13px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f172a;--blue:#3380FF;--blue-d:#2563eb;--ink:#0f172a;--glass:rgba(15,23,42,.92)}
/* Cursor buddy */
.buddy{position:fixed;left:0;top:0;width:22px;height:22px;pointer-events:none;z-index:4;opacity:0;transition:opacity .2s;will-change:transform}
.buddy.on{opacity:1}
.buddy svg{width:22px;height:22px;filter:drop-shadow(0 0 var(--glow,8px) rgba(51,128,255,.85));transform:rotate(var(--rot,-35deg)) scale(var(--sc,1));transform-origin:50% 50%}
.bubble{position:fixed;left:0;top:0;pointer-events:none;z-index:4;background:var(--blue);color:#fff;font:500 12px/1.2 system-ui,sans-serif;padding:5px 9px;border-radius:6px;box-shadow:0 0 14px rgba(51,128,255,.55);white-space:nowrap;max-width:280px;overflow:hidden;text-overflow:ellipsis;opacity:0;transform:scale(.5);transform-origin:0 0;transition:opacity .15s,transform .25s cubic-bezier(.2,.9,.3,1.3)}
.bubble.on{opacity:1;transform:scale(1)}
.ring{position:fixed;pointer-events:none;z-index:3;border:2px solid var(--blue);border-radius:8px;box-shadow:0 0 0 4px rgba(51,128,255,.18);opacity:0;transition:opacity .2s}
.ring.on{opacity:1}
.ripple{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:2px solid var(--blue);pointer-events:none;z-index:3;animation:rip .45s ease-out forwards}
@keyframes rip{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
/* Annotations (page coordinates) */
.notes{position:absolute;left:0;top:0;width:0;height:0;z-index:2}
.note-box{position:absolute;border:2.5px solid #f97316;border-radius:8px;background:rgba(249,115,22,.08);pointer-events:none}
.note-text{position:absolute;background:#f97316;color:#fff;font:600 12px/1.3 system-ui,sans-serif;padding:4px 8px;border-radius:6px;width:max-content;max-width:280px;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2);transform:translateY(-100%)}
.note-text.below{transform:none}
.note-arrow{position:absolute;pointer-events:none;overflow:visible}
/* Command bar */
.bar{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);width:min(620px,calc(100vw - 24px));z-index:5;pointer-events:auto;display:none}
.bar.on{display:block;animation:pop .18s ease-out}
@keyframes pop{from{transform:translate(-50%,12px);opacity:0}to{transform:translate(-50%,0);opacity:1}}
.pill{display:flex;align-items:center;gap:8px;background:var(--glass);backdrop-filter:blur(10px);border:1px solid rgba(148,163,184,.25);border-radius:999px;padding:6px 6px 6px 8px;box-shadow:0 12px 32px rgba(2,6,23,.35),0 0 0 1px rgba(51,128,255,.15)}
.fox{width:30px;height:30px;flex:none}
.goal{flex:1;min-width:0;background:transparent;border:0;outline:0;color:#f8fafc;font:15px/1.3 system-ui,sans-serif;padding:6px 2px}
.goal::placeholder{color:#94a3b8}
.wave{width:64px;height:26px;display:none;flex:none}
.listening .wave{display:block}
.btn{border:0;border-radius:999px;height:34px;min-width:34px;padding:0 12px;font:600 13px system-ui,sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none}
.btn svg{width:16px;height:16px;fill:currentColor}
.mic{background:#1e293b;color:#e2e8f0;padding:0;width:34px}
.listening .mic{background:#ef4444;color:#fff;box-shadow:0 0 0 4px rgba(239,68,68,.25)}
.go{background:var(--blue);color:#fff}
.stop{background:#ef4444;color:#fff;display:none}
.running .stop{display:inline-flex}
.running .go{display:none}
.under{display:flex;justify-content:space-between;gap:10px;margin:6px 14px 0;color:#e2e8f0;font-size:12px;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.caps{list-style:none;margin:0;padding:0;min-width:0;flex:1;display:flex;flex-direction:column;align-items:flex-start}
.caps li{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;background:rgba(15,23,42,.82);max-width:100%;padding:2px 8px;border-radius:6px;margin-top:3px}
.caps li.old{color:#cbd5e1;background:rgba(15,23,42,.9)}
.caps li[data-kind=blocked],.caps li[data-kind=fail]{background:rgba(185,28,28,.9)}
.caps li[data-kind=shield]{background:rgba(124,58,237,.92)}
.caps li[data-kind=done]{background:rgba(22,101,52,.92)}
.hint{color:#cbd5e1;white-space:nowrap;align-self:flex-end;background:rgba(15,23,42,.6);padding:2px 6px;border-radius:6px}
.state{background:var(--blue);color:#fff;font:600 11px system-ui,sans-serif;padding:3px 8px;border-radius:999px;display:none;flex:none;white-space:nowrap}
.running .state,.state[data-s=done],.state[data-s=stopped],.state[data-s=error]{display:block}
.state[data-s=done]{background:#16a34a}.state[data-s=stopped],.state[data-s=error]{background:#dc2626}
.state[data-s=paused],.state[data-s=waiting]{background:#f59e0b;color:#1c1917}
/* Cards */
.bar.carded .under{display:none}
.card{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);width:min(520px,calc(100vw - 24px));background:#fff;color:var(--ink);border-radius:14px;box-shadow:0 18px 48px rgba(2,6,23,.35),0 0 0 1px rgba(15,23,42,.08);padding:14px 16px;z-index:6;pointer-events:auto;animation:pop .18s ease-out}
.card h3{margin:0 0 6px;font:700 15px system-ui,sans-serif;display:flex;align-items:center;gap:8px}
.badge{font:700 11px system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;padding:2px 7px;border-radius:999px;background:#dbeafe;color:#1d4ed8}
.badge[data-scope=pay]{background:#fef3c7;color:#92400e}
.badge[data-scope=danger]{background:#fee2e2;color:#b91c1c}
.card pre{margin:8px 0 10px;background:#f1f5f9;border-radius:8px;padding:8px 10px;font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;color:#0f172a}
.card p{margin:0 0 8px;color:#334155}
.row{display:flex;gap:8px;justify-content:flex-end;align-items:center}
.row .fine{margin-right:auto;color:#64748b;font-size:11px}
.ok{background:#16a34a;color:#fff}
.no{background:#e2e8f0;color:#0f172a}
.card input{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font:14px system-ui,sans-serif;margin:4px 0 10px}
@media (prefers-reduced-motion:reduce){.bar.on,.card{animation:none}.fox-mascot *{animation:none!important}}
`;

/** Builds nodes from a fixed template string (never page data), without innerHTML. */
export function fragment(doc: Document, html: string): DocumentFragment {
  const parsed = new (doc.defaultView as Window & typeof globalThis).DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const frag = doc.createDocumentFragment();
  for (const n of Array.from(parsed.body.childNodes)) frag.append(doc.importNode(n, true));
  return frag;
}
