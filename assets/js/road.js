// The road in the side gutters (owner 2026-12-17: "on wider screen the left and right side are empty, we can
// have an animation of trucks ... on the road"). Decoration only: aria-hidden, no pointer events, no data
// fetch. core.js imports this module after load and idle, and only when both gutters beside the content
// column have room for at least the one-lane road (owner 2026-12-17: laptops too, whenever the sides are
// empty), so phones and narrow windows never download it. Two one-way roads, like the two sides of a divided highway with the
// page as the median: the left one runs down, the right one up. Each vehicle is a flat top-down SVG whose
// lane track slides with a transform animation (compositor only, nothing else animates). The layer sits at
// z-index -1 under every band of the page (header, alert, hero, footer, bottom bar), with body made
// transparent over the identical html background, and is placed from the measured content column, so it can
// never cover text. Paused while the tab is hidden; parked (paused mid-road) for prefers-reduced-motion;
// hidden in print, while the cookie banner is open, and when the gutter is narrower than the road.
// Colours come only from theme tokens (CLAUDE.md "Page chrome: the road").
// Road widths: two lanes (ROAD) where the gutter allows, else one lane (SLIM); EDGE keeps clear of the edge
// tabs (2rem from 1,240 px, a 1rem handle below; wider ones are measured), GAP of the content column. core.js loads this module only
// when SPACE fits on both sides; keep the two in step.
const ROAD = 120, SLIM = 56, EDGE = 40, GAP = 16;
const mix = (v, p) => `color-mix(in srgb,var(--${v}) ${p}%,var(--bg))`;
const CSS = `html.rd-on body{background:transparent}
.rd{position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.9}
.rd[hidden],.consent-open .rd{display:none}
.rd-r{position:absolute;top:var(--t);bottom:var(--b);width:${ROAD}px;contain:strict;background:${mix('text', 2)};mask-image:linear-gradient(transparent,var(--text) 48px,var(--text) calc(100% - 48px),transparent)}
.rd-s{position:absolute;inset:0 12px;overflow:hidden;background:repeating-linear-gradient(${mix('text', 20)} 0 18px,transparent 0 46px) 50% 0/2px 100% no-repeat,${mix('text', 6)};border:2px solid ${mix('text', 16)};border-width:0 2px}
.rd-dn .rd-s{border-right-color:${mix('warn', 50)}}
.rd-up .rd-s{border-left-color:${mix('warn', 50)}}
.rd-t{position:absolute;left:var(--x);top:0;height:100%;width:22px;animation:rd-go var(--d) linear var(--l) infinite}
.rd-up .rd-t{animation-direction:reverse}
.rd-t svg{position:absolute;bottom:100%;left:0;width:22px;overflow:visible}
.rd-up svg{rotate:180deg}
@keyframes rd-go{to{transform:translateY(calc(100% + 110px))}}
.rd-p .rd-t{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.rd-t{animation-play-state:paused}}
@media print{.rd{display:none}}
.rd-n .rd-r{width:${SLIM}px}
.rd-n .rd-s{inset:0 6px;background:${mix('text', 6)}}
.rd-n .rd-t{left:9px}
.rd-n .rd-f,.rd-n .rd-sg{display:none}
.rd-sg{position:absolute;top:14px;left:2px;right:2px;z-index:1;padding:4px 3px;background:var(--good-bg);color:var(--good-ink);border:1px solid ${mix('good', 55)};text-align:center;font:600 .6rem/1.25 var(--mono);letter-spacing:.03em}
.rd-sg b{display:block;font-size:.72rem}
.rd-sg small{display:block;margin-top:2px;font:400 .55rem/1.2 var(--font);letter-spacing:0}
.rd-tr{fill:${mix('text', 15)};stroke:${mix('text', 24)};stroke-width:.6}
.rd-k{fill:none;stroke:${mix('text', 24)};stroke-width:.6}
.rd-cab{fill:${mix('accent-fill', 42)}}
.rd-ws{fill:${mix('text', 38)}}
.rd-tk{fill:${mix('series-2', 34)}}
.rd-hz{fill:${mix('bad', 60)}}
.rd-fb{fill:${mix('warn', 24)}}
.rd-ld{fill:${mix('text', 20)}}
.rd-bus{fill:${mix('series-1', 34)}}`;

// Vehicles, nose at the bottom (the up road turns them round). 22 px wide; L is the length.
const cab = (y) => `<rect class="rd-cab" x="2" y="${y}" width="18" height="19" rx="4"/><rect class="rd-ws" x="4" y="${y + 13}" width="14" height="3" rx="1"/><rect class="rd-cab" x="0" y="${y + 9}" width="22" height="2"/>`;
const ribs = (h, s) => `<path class="rd-k" d="${Array.from({ length: Math.floor(h / s) - 1 }, (_, i) => `M2 ${(i + 1) * s}h18`).join('')}"/>`;
const KINDS = {
  box: (L = 86) => `<rect class="rd-tr" x="1" width="20" height="${L - 22}" rx="1.5"/>${ribs(L - 22, 8)}${cab(L - 19)}`,
  tank: (L = 80) => `<rect class="rd-tk" x="2" width="18" height="${L - 22}" rx="8"/><path class="rd-k" d="M11 4V${L - 26}"/>${cab(L - 19)}`,
  hazmat: (L = 80, m = (L - 22) / 2) => `${KINDS.tank(L)}<rect class="rd-hz" x="7" y="${m - 4}" width="8" height="8" transform="rotate(45 11 ${m})"/>`,
  flat: (L = 84) => `<rect class="rd-fb" x="1" width="20" height="${L - 22}" rx="1"/><rect class="rd-ld" x="3" y="5" width="16" height="16"/><rect class="rd-ld" x="3" y="26" width="16" height="14"/><path class="rd-k" d="M1 13h20M1 33h20"/>${cab(L - 19)}`,
  truck: (L = 52) => `<rect class="rd-tr" x="1" width="20" height="${L - 22}" rx="1.5"/>${ribs(L - 22, 8)}${cab(L - 19)}`,
  bus: (L = 66) => `<rect class="rd-bus" x="1" width="20" height="${L}" rx="4"/><rect class="rd-ld" x="5" y="6" width="12" height="14" rx="1"/><rect class="rd-ws" x="3" y="${L - 6}" width="16" height="3" rx="1"/>`,
};
const svg = (k) => { const s = KINDS[k](), L = +s.match(/height="(\d+)"/)[1] + (k === 'bus' ? 0 : 22); return `<svg viewBox="0 0 22 ${L}" height="${L}">${s}</svg>`; };
// [kind, lane x, seconds for the whole road, delay in seconds]. One speed per lane, half a lap apart, so
// vehicles in a lane keep their distance; the outer lane is the slow one.
const LANES = {
  dn: [['box', 9, 38, 0], ['tank', 9, 38, -19], ['flat', 55, 25, -6], ['bus', 55, 25, -18.5]],
  up: [['hazmat', 55, 34, -4], ['truck', 55, 34, -21], ['box', 9, 23, -11], ['flat', 9, 23, -22.5]],
};
const road = (d, sign) => `<div class="rd-r rd-${d}"><div class="rd-s">${LANES[d].map(([k, x, s, l]) => `<div class="rd-t${x === (d === 'dn' ? 55 : 9) ? ' rd-f' : ''}" style="--x:${x}px;--d:${s}s;--l:${l}s">${svg(k)}</div>`).join('')}</div>${sign}</div>`;

// A gantry sign over each road with a figure the page already shows in its ticker, with its date and source
// (never fetched, never invented); no sign when the page lacks the figure or the date.
function signs() {
  const asOf = (document.getElementById('built-at')?.textContent.match(/as of ([^.]+)\./) || [])[1];
  // The bar's items say what they count (build-pages barNational, core.js): matched by their words (once the band
  // crawls, items come and go; edge-act.js crawl keeps the page's own in a `.tk-page` template).
  const fig = (re) => [...document.querySelectorAll('.ticker .tk-track > span'), ...(document.querySelector('.ticker .tk-page')?.content.children || [])].find((s) => re.test(s.textContent))?.querySelector('b')?.textContent;
  const sign = (n, what) => (asOf && n ? `<div class="rd-sg"><b>${n}</b>${what}<small>FMCSA data, as of ${asOf}</small></div>` : '');
  return [sign(fig(/^[\d,]+ active trucking and bus companies in the US$/), 'active carriers'), sign(fig(/^[\d,]+ roadside inspections from /), 'inspections in 24 months')];
}

const el = document.createElement('div');
el.className = 'rd';
el.setAttribute('aria-hidden', 'true');
el.hidden = true;
const [s1, s2] = signs();
el.innerHTML = `<style>${CSS}</style>${road('dn', s1)}${road('up', s2)}`;
document.body.append(el);
const [rl, rr] = el.querySelectorAll('.rd-r');

// Place both roads from the content column (every .wrap on screen) and the bars above and below.
function place() {
  const vw = document.documentElement.clientWidth, vh = innerHeight;
  let l = vw, r = 0, b = 0;
  // (The ticker's own box is a bar, not the column: pinned to the bottom it spans the width.)
  for (const w of document.querySelectorAll('.wrap')) {
    const x = w.closest('.ticker') ? {} : w.getBoundingClientRect();
    if (x.width && x.height) { l = Math.min(l, x.left); r = Math.max(r, x.right); }
  }
  // Top: below the header, the inspection alert under it and the ticker when it sits above the header (rather
  // than pinned to the bottom), as they stand at the top of the page.
  const q = (s) => document.querySelector(s), tk = q('.ticker'), pin = tk && getComputedStyle(tk).position === 'fixed';
  const t = (q('.site-header')?.offsetHeight || 0) + (q('#blitz')?.offsetHeight || 0) + (tk && !pin ? tk.offsetHeight : 0);
  // Bottom: above whatever is pinned to the bottom of the screen (the bar of moving figures, buttons).
  for (const x of [...document.querySelectorAll(`.drv-dock, .lookup-fab${pin ? ', .ticker' : ''}`)].map((e) => e.getBoundingClientRect())) {
    if (x.height && x.top > vh / 2) b = Math.max(b, vh - x.top);
  }
  // Two lanes when both gutters hold one, one lane (fast lane and signs hidden) when they hold the slim road.
  // Edge tabs: clear the widest one on each side, at least EDGE.
  let el0 = EDGE, er0 = EDGE;
  for (const x of [...document.querySelectorAll('.edge-tab, .drv-tab')].map((e) => e.getBoundingClientRect())) {
    if (!x.width) continue;
    if (x.left < 4) el0 = Math.max(el0, x.right + 8);
    if (x.right > vw - 4) er0 = Math.max(er0, vw - x.left + 8);
  }
  const al = l - el0 - GAP, ar = vw - r - er0 - GAP, m = Math.min(al, ar), W = m >= ROAD ? ROAD : m >= SLIM ? SLIM : 0;
  const on = W > 0;
  el.classList.toggle('rd-n', W === SLIM);
  el.hidden = !on;
  document.documentElement.classList.toggle('rd-on', on);
  if (!on) return;
  el.style.setProperty('--t', `${t + 8}px`);
  el.style.setProperty('--b', `${b + 12}px`);
  rl.style.left = `${el0 + (al - W) / 2}px`;
  rr.style.left = `${r + GAP + (ar - W) / 2}px`;
}
let f = 0;
addEventListener('resize', () => { cancelAnimationFrame(f); f = requestAnimationFrame(place); });
document.addEventListener('visibilitychange', () => el.classList.toggle('rd-p', document.hidden));
place();
