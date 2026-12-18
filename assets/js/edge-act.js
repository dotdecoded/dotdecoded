// What the page chrome's buttons do (core.js setupEdges loads this on the first tab click, swipe or top/bottom
// click): open the left drawer (driver.js) or the right one (below: look up a company by USDOT or MC number,
// the result opening in the Quick DOT lookup pop-up of lookup.js, search by name, the checks and compare),
// send their open and close events, and jump to the top or bottom of the page. The right drawer's stylesheet
// (side.css) loads on its first open. It shows no figures of its own, so it needs no source line.
import { $, esc, parseQuery, track, asset } from './core.js';

const DRAWER = { l: ['dialog.drv-drawer', 'driver', 'left'], r: ['dialog.look-drawer', 'lookup', 'right'] };
const wired = new WeakSet();
let how = '', opened = 0;

/** Open a side drawer ('l' or 'r'); via is 'tab' or 'swipe'. */
export async function openEdge(side, via) {
  const tab = $(`.edge-${side}`);
  if (side === 'l') await (await import('./driver.js')).openDrawer(tab);
  else await openLook(tab);
  const [sel, drawer, s] = DRAWER[side], d = $(sel);
  if (!d?.open) return;
  opened = Date.now();
  track('side_drawer_open', { side: s, drawer, via });
  if (wired.has(d)) return;
  wired.add(d);
  d.addEventListener('cancel', () => { how = 'escape'; });
  d.addEventListener('click', (e) => { how = e.target === d ? 'overlay' : e.target.closest('.close') ? 'button' : how; }, { capture: true });
  d.addEventListener('close', () => {
    track('side_drawer_close', { side: s, drawer, how: how || 'other', seconds: Math.round((Date.now() - opened) / 1000) });
    how = '';
  });
}

// ---------------------------------------------------------------- the bottom bar
// Owner 2026-12-18: "a bit of glitches on footer where the text just disapear", then "dont make it long enough load
// data short enought but schedule deferent thing per hour all day long". The band never holds more than the window
// and an item or two ahead (a conveyor: an item that has left on the left is dropped, the next one is added on the
// right), so the moving layer stays a few thousand px wide; the old loop of two to four copies of every fact reached
// 52,000 to 61,000 px, past what Safari paints for a moving layer. Each lap reads: the source item, the pinned items
// (barAdd: calendar, live estimates), then this hour's share of the facts (HOUR_N of them, picked from a pool shuffled
// by the UTC day and the page path, the next slice every hour, so the whole pool goes by over the day). A new hour
// starts at the next lap; new pinned items or facts start a new lap with the next item added.
const V = 0.034, SPAN = 1e5, AHEAD = 240, HOUR_N = 8;
const bar = { pin: new Map(), page: null, facts: null, lap: [], li: 0, day: -1, order: [] };

/** Pin items to every lap of the bottom bar (live counters and the like), after the source item and before the facts:
 *  key -> HTML of `<span>label<b>figure</b></span>` items, each with its own honest label; '' removes them; fill(el),
 *  if given, fills each copy as it is added. They show from the next item added (no layout shift: items are only ever
 *  added past the right edge). Use it as `import('./edge-act.js').then((m) => m.barAdd('live', html))`. */
export function barAdd(key, html, fill) {
  if (html) bar.pin.set(key, { html, fill }); else bar.pin.delete(key);
  barNew();
}

/** One lap: the source item, the pinned items (by key), this hour's facts; before the facts are in, the page's own. */
function lapNow() {
  const p = bar.page || [], pool = bar.facts && [...p.slice(1), ...bar.facts];
  if (!pool?.length) return [...p.slice(0, 1), ...[...bar.pin].sort().map((x) => x[1]), ...p.slice(1)];
  const hr = Math.floor(Date.now() / 36e5), day = Math.floor(hr / 24);
  if (bar.day !== day) {
    let h = day;
    for (const c of location.pathname) h = Math.imul(h ^ c.charCodeAt(0), 2654435761);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) + 1013904223 | 0) >>> 0) / 4294967296;
    const a = [...pool];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    bar.day = day; bar.order = a;
  }
  const o = bar.order, n = Math.min(HOUR_N, o.length);
  return [...p.slice(0, 1), ...[...bar.pin].sort().map((x) => x[1]), ...Array.from({ length: n }, (_, i) => o[(hr * HOUR_N + i) % o.length])];
}

/** One item as an element: a lone `<span>` as it is, anything else (several spans, counters) in an inline `.bb-u`. */
function unit(e) {
  const t = document.createElement('template');
  t.innerHTML = e.html ?? e;
  const c = t.content, one = c.childElementCount === 1 && c.firstElementChild.tagName === 'SPAN' && !e.fill;
  const el = one ? c.firstElementChild : Object.assign(document.createElement('i'), { className: 'bb-u' });
  if (!one) el.append(c);
  e.fill?.(el);
  return el;
}
const nextUnit = () => {
  if (bar.li >= bar.lap.length) { bar.lap = lapNow(); bar.li = 0; }
  return unit(bar.lap[bar.li++]);
};

/** Pinned items or facts changed: the moving band starts a new lap with its next item; a still band (reduced motion)
 *  shows the new lap at once. */
function barNew() {
  const tr = $('.ticker .tk-track');
  if (!tr) return;
  if (tr.tkRun) { bar.li = Infinity; return; }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!bar.page) keepPage(tr);
  bar.lap = lapNow(); bar.li = 0;
  for (const el of tr.children) el.tkStop?.();
  tr.replaceChildren(...bar.lap.map(unit));
}
/** The page's own items (the strip's first copy, then build-pages' `.tk-more` extras of a state page). */
const pageItems = (tr) => [...[...tr.children].filter((e) => !e.matches('.tk-dup')), ...($('.ticker .tk-more')?.content.children || [])].map((e) => e.outerHTML);
/** Note them once, and keep them in a `.tk-page` template for road.js (its signs read the page's own figures). */
const keepPage = (tr) => {
  bar.page = pageItems(tr);
  tr.parentElement.append(Object.assign(document.createElement('template'), { className: 'tk-page', innerHTML: bar.page.join('') }));
  return bar.page;
};

/** The band's crawl, from the first interaction (the CSS keyframe `tk` before it): a transform-only Web Animation
 *  at a steady 34 px/s over a short conveyor of items (above). It takes over in the same frame from the spot the
 *  keyframe reached, measured on the item at the window's left edge, so nothing jumps (owner 2026-12-17: "not when
 *  it stops"). Each frame it only compares the animation's offset with the first item's width; past it, the item is
 *  dropped and the offset taken back by the measured width, in the same frame (nothing on screen moves), and items
 *  are added until the band reaches AHEAD px past the window (also on a resize or rotation). A mouse resting on the
 *  figures, or keyboard focus on a link in them, pauses it; the go to top/bottom buttons and a touch never do.
 *  Reduced motion leaves the band still and scrollable (CSS). */
export function crawl() {
  const tr = $('.ticker .tk-track'), t = tr?.closest('.ticker');
  if (!tr || tr.tkRun || !tr.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = tr.parentElement, mouse = matchMedia('(hover: hover)'), wl = box.getBoundingClientRect().left;
  const page = bar.page || keepPage(tr), k = tr.querySelectorAll(':scope > :not(.tk-dup)').length;
  // Every item in order (first copy, then the aria-hidden copy's), each with its place in the page's list.
  const all = [...tr.children].flatMap((e) => (e.matches('.tk-dup') ? [...e.children] : [e]));
  all.forEach((e, i) => { e.tkI = i % k; });
  // Its text's left (box plus padding: the first item's padding changes with tk-run) stays where it is.
  const tx = (e) => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft);
  const ref = all.find((e) => e.getBoundingClientRect().right > wl) || all[0], x0 = tx(ref);
  tr.style.animation = 'none';
  for (const d of tr.querySelectorAll('.tk-dup')) d.replaceWith(...d.children);
  tr.classList.add('tk-run');
  while (tr.firstElementChild !== ref) tr.firstElementChild.remove();
  bar.lap = page; bar.li = ref.tkI + 1;
  const a = tr.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-SPAN}px)` }], { duration: SPAN / V, iterations: Infinity });
  a.currentTime = Math.max(0, tx(ref) - x0) / V;
  // Offsets in layout px (no transform): how far the band has moved, and where it must have more items by.
  const off = () => (a.currentTime % (SPAN / V)) * V;
  // The rest of the old copies beyond the window wait their turn in the page's list instead.
  for (let l = tr.lastElementChild; l !== ref && l.offsetLeft - tr.firstElementChild.offsetLeft - off() > box.clientWidth + AHEAD; l = tr.lastElementChild) { bar.li = l.tkI; l.remove(); }
  let w0 = 0, lim = 0;
  const fill = () => {
    while (tr.offsetWidth - off() < box.clientWidth + AHEAD) tr.append(nextUnit());
    lim = tr.offsetWidth - box.clientWidth - AHEAD / 2;
  };
  // Each frame: past the first item's width, drop it (the second item's layout offset before and after tells the
  // exact width taken back); near the end of the items, add more.
  const step = () => {
    if (!tr.isConnected) return;
    const x = off();
    if (x >= w0 || x >= lim) {
      let o = x, f;
      while ((f = tr.firstElementChild) && f.nextElementSibling) {
        const s = f.nextElementSibling, b4 = s.offsetLeft;
        if (o < b4 - f.offsetLeft) break;
        f.tkStop?.(); f.remove();
        o -= b4 - s.offsetLeft;
        if (!s.nextElementSibling) tr.append(nextUnit());
      }
      if (o !== x) a.currentTime = o / V;
      fill();
      w0 = (f = tr.firstElementChild).nextElementSibling ? f.nextElementSibling.offsetLeft - f.offsetLeft : 0;
    }
    requestAnimationFrame(step);
  };
  // (Keyboard focus on a link may scroll the window to it; leaving puts it back, where the conveyor measures from.)
  const hold = () => (box.matches(':has(:focus-visible)') || (mouse.matches && box.matches(':hover')) ? a.pause() : (box.scrollLeft = 0, a.play()));
  if (!t.tkOn) for (const e of ['mouseover', 'mouseout', 'focusin', 'focusout']) t.addEventListener(e, () => setTimeout(() => $('.ticker .tk-track')?.tkHold?.()));
  t.tkOn = tr.tkHold = hold;
  tr.tkRun = 1;
  fill(); hold(); step();
  const ro = new ResizeObserver(() => (tr.isConnected ? fill() : ro.disconnect()));
  ro.observe(box);
}

/** The bar's extras (core.js calls this on the first interaction): the crawl, then pinned to every lap the inspection
 *  calendar item when an event is near (blitz.js blitzItem, same window as the alert under the header) and the
 *  compact live estimates (live-count.js, labelled "Live estimates" and linking to how they are made), and the facts
 *  pool (barFacts). Each is skipped quietly when its data is missing. */
export async function barExtras(first) {
  swipes(first);
  const tr = $('.ticker .tk-track');
  if (!tr) return;
  // A query view refills the band when meta.json is in; wait for that, or the band would loop "Loading".
  if (/^Loading/.test(tr.textContent)) await new Promise((res) => new MutationObserver((r, o) => { o.disconnect(); res(); }).observe($('#ticker'), { childList: true }));
  await loadCss();
  crawl();
  await barFacts();
  try {
    // Each live item mounts its own counters at the current estimate as it is added (they keep ticking), and stops them when it is dropped.
    const { mountLiveCounters, getSpec } = await import('./live-count.js'), spec = await getSpec();
    if (spec.m?.length) barAdd('live', '<span class="bb-x">Live estimates</span>', (el) => {
      const i = Object.assign(document.createElement('i'), { className: 'bb-lc' });
      el.append(i);
      mountLiveCounters(i, { compact: true, spec }).then((s) => { el.tkStop = s; });
    });
  } catch { barAdd('live', ''); }
  try {
    const it = $('#blitz') && (await import('./blitz.js')).blitzItem();
    if (it) barAdd('blitz', `<span class="bb-x bb-${esc(it.phase)}">Next roadside inspection event: <a href="${esc(it.href)}">${esc(it.text)}</a></span>`);
  } catch { /* no calendar item */ }
}

/** The facts pool beyond the page's own (owner 2026-12-18: "a bunch of random stuff", then "schedule deferent thing
 *  per hour"): `f` in estimates.json (build-pages barMore), [state code or '', item HTML], every national fact and
 *  every state but the page's own (its facts are in the page). Skipped quietly without the file. */
async function barFacts() {
  try {
    const f = (await (await import('./live-count.js')).getSpec()).f || [];
    const own = (location.pathname.match(/^\/(?:state|city)\/([a-z]{2})\//) || [])[1]?.toUpperCase();
    bar.facts = f.filter(([st]) => st !== own).map(([, x]) => `<span>${x}</span>`);
    if (!bar.page) keepPage($('.ticker .tk-track'));
    barNew();
  } catch { /* no facts */ }
}

/** A swipe back toward the drawer's own edge closes it. */
export function swipeClose() {
  how = 'swipe';
  $('dialog[open]')?.close();
}

/** Touch swipes: in from a screen edge (24 px) opens that side's drawer once 40 px inward, 60 px back toward its
 *  edge closes an open one; a mostly vertical move cancels. Installed on the first interaction (barExtras), with
 *  that first touch, so a swipe that is the visit's first gesture still works. */
let sx, sy, from = '';
const swipeStart = (e) => {
  const t = e.touches?.[0] || e, d = $('dialog[open]');
  sx = t.clientX; sy = t.clientY;
  from = e.touches?.length > 1 ? '' : d ? (d.matches('.drv-drawer') ? 'xl' : d.matches('.look-drawer') ? 'xr' : '') : sx < 24 ? 'l' : sx > innerWidth - 24 ? 'r' : '';
};
function swipes(first) {
  addEventListener('touchstart', swipeStart, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!from) return;
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy, s = from.slice(-1), x = from[0] === 'x', inward = s === 'l' ? dx : -dx;
    if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) from = '';
    else if (x ? inward < -60 : inward > 40) { from = ''; x ? swipeClose() : openEdge(s, 'swipe'); }
  }, { passive: true });
  if (first?.type === 'touchstart' || first?.pointerType === 'touch') swipeStart(first); // pointerdown comes first
}

/** Go to top ('l', the up button) or bottom; keyboard focus lands there too (the logo or the footer). */
export function jump(side) {
  const top = side === 'l', el = document.documentElement;
  track('page_jump', { dir: top ? 'top' : 'bottom', from_pct: Math.round(100 * scrollY / Math.max(1, el.scrollHeight - innerHeight)) });
  const go = () => scrollTo({ top: top ? 0 : el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  go();
  // Cards that load as they come near (the company view's violations) can grow the page during the scroll:
  // follow the end up to 3 more times.
  let n = 3;
  const again = () => { if (scrollY + innerHeight < el.scrollHeight - 2 && n--) { go(); addEventListener('scrollend', again, { once: true }); } };
  if (!top) addEventListener('scrollend', again, { once: true });
  const to = top ? $('.site-header .logo') : $('.site-footer');
  if (!to) return;
  if (!top) to.tabIndex = -1;
  to.focus({ preventScroll: true });
}

// ---------------------------------------------------------------- the right drawer

let dlg = null, cssP = null;
const loadCss = () => (cssP ||= new Promise((res) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: asset('/assets/css/side.css') });
  l.onload = l.onerror = res;
  document.head.append(l);
}));

const LINKS = [
  ['/search/', 'Search companies by name', 'Every active carrier, by name, city or state.'],
  ['/check/', 'Check a job offer', 'Does the company that offered you a job match an active carrier?'],
  ['/broker-check/', 'Check a broker', 'Authority, bond and the dates on file.'],
  ['/compare/', 'Compare two companies', 'Inspections, out-of-service rates and crashes side by side.'],
  ['/saved/', 'Saved companies', 'The companies you saved on this device.'],
];

function build() {
  document.body.insertAdjacentHTML('beforeend', `<dialog class="side-dlg look-drawer" aria-labelledby="look-t"><header><h2 id="look-t">Lookup and checks</h2><button class="close" type="button" aria-label="Close">×</button></header>
<div class="side-body"><form class="look-form" role="search" novalidate><label for="look-q">USDOT, MC number or company name</label>
<div class="searchbar"><input id="look-q" name="q" autocomplete="off" placeholder="e.g. 21800, MC123456 or a name"><button class="btn">Check</button></div>
<p class="side-fine">A number opens the quick lookup; a name goes to search.</p></form>${$('#blitz') ? '<section class="side-cal side-links" aria-labelledby="look-cal"></section>' : ''}
<nav class="side-links" aria-label="Lookup and checks">${LINKS.map(([href, t, d]) => `<a href="${href}"><b>${esc(t)}</b><span>${esc(d)}</span></a>`).join('')}</nav></div></dialog>`);
  dlg = $('dialog.look-drawer');
  $('.close', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    const o = dlg.opener;
    if (!o) return;
    o.setAttribute('aria-expanded', 'false');
    if (o.isConnected && o.getClientRects().length) o.focus();
  });
  $('.side-cal', dlg)?.addEventListener('click', calClick);
  $('form', dlg).addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#look-q').value.trim();
    if (!v) return;
    const p = parseQuery(v);
    if (p.type === 'name') { location.href = `/search/?q=${encodeURIComponent(p.q)}`; return; }
    // The number goes through the same pop-up as the header Lookup button (one lookup, one result card).
    import('./lookup.js').then((m) => {
      m.openLookup();
      const i = $('#lookup-q');
      i.value = v;
      i.form.requestSubmit();
    }).catch((x) => console.error(x));
  });
}

/** Open the drawer (building it the first time); focus goes to the field. */
export async function openLook(opener) {
  await loadCss();
  if (!dlg) build();
  dlg.opener = opener || null;
  opener?.setAttribute('aria-expanded', 'true');
  for (const o of document.querySelectorAll('dialog[open]')) if (o !== dlg) o.close();
  await calFill();
  if (!dlg.open) dlg.showModal();
  $('#look-q').focus();
}

// The inspection calendar in the drawer (owner 2026-12-18: "when the inspection calendar bar is dismissed we should
// be able to see it again ... grouped with lookup pull"): the events of the page's alert bar (blitz.js, read from
// the page, no fetch; the module is already loaded by core.js on a page with the bar), a link to the calendar, and
// "Show the alert again" when the visitor dismissed the bar. Refilled on every open, so the countdowns are current.
async function calFill() {
  const box = $('.side-cal', dlg), bar = $('#blitz');
  if (!box || !bar) return;
  const { blitzLines, rangeText, whenText, BLITZ_PATH } = await import('./blitz.js');
  const lines = blitzLines();
  box.innerHTML = `<h3 id="look-cal">Inspection calendar</h3><ul>${lines.map((x) => `<li${x.phase === 'now' ? ' class="now"' : ''}><a href="${BLITZ_PATH}#ev-${esc(x.id)}" data-ev="${esc(x.id)}"><b>${esc(x.name)}</b><span>${esc(`${rangeText(x.start, x.end)}. ${whenText(x.start, x.end, new Date(), x.by)}`)}</span></a></li>`).join('')}
<li><a href="${BLITZ_PATH}" data-ev="all"><b>${lines.length ? 'All dates and the busiest months' : 'No inspection event in the next five months'}</b><span>The inspection calendar: CVSA and FMCSA dates, inspections by month.</span></a></li></ul>${lines.length && bar.hidden ? '<p><button class="btn side-again" type="button">Show the alert again</button></p>' : ''}`;
}

async function calClick(e) {
  const a = e.target.closest('a[data-ev]');
  if (a) { track('blitz_drawer_click', { event_id: a.dataset.ev }); return; }
  if (!e.target.closest('.side-again')) return;
  const bar = $('#blitz'), { BLITZ_OFF, blitzLines } = await import('./blitz.js'), lines = blitzLines();
  try { localStorage.removeItem(BLITZ_OFF); } catch { /* private mode */ }
  bar.hidden = false;
  track('blitz_alert_show_again', { event_id: lines[0]?.id || '', count: lines.length });
  // After the close: the modal lock gives the scroll position back and the drawer focuses its tab first.
  dlg.addEventListener('close', () => {
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    $('#blitz li:not([hidden]) a')?.focus({ preventScroll: true });
  }, { once: true });
  dlg.close();
}

// ---------------------------------------------------------------- modal lock

// The page behind a modal stays still (owner 2026-12-18: "back stuff from the modal can still be scrolled").
// Loading this module wraps showModal for the whole page: the drawers (this file, driver.js), the company pop-up
// and the Quick DOT lookup (company-modal.js imports this file for it; lookup.js imports company-modal.js). While any modal is open the
// body is pinned (position: fixed at minus the scroll position, html overflow hidden), which also stops iOS
// Safari's touch and rubber-band scrolling of the page; the position comes back exactly when the last one closes.
// A second modal over the first (the lookup pop-up from the right drawer) keeps the lock.
const P = HTMLDialogElement.prototype, showM = P.showModal, de = document.documentElement;
let lockY = -1;

const anyOpen = () => { try { return !!document.querySelector('dialog:modal'); } catch { return !!document.querySelector('dialog[open]'); } };

function lock() {
  if (lockY >= 0) return;
  lockY = scrollY;
  const bar = innerWidth - de.clientWidth, b = document.body.style;
  de.style.overflow = 'hidden';
  Object.assign(b, { position: 'fixed', top: `${-lockY}px`, left: '0', right: '0', paddingRight: bar ? `${bar}px` : '' });
}

function unlock() {
  if (lockY < 0 || anyOpen()) return;
  const b = document.body.style;
  for (const k of ['position', 'top', 'left', 'right', 'paddingRight']) b[k] = '';
  de.style.overflow = '';
  de.style.scrollBehavior = 'auto';
  scrollTo(0, lockY);
  de.style.scrollBehavior = '';
  lockY = -1;
}

if (!P.ddLock) {
  P.ddLock = true;
  P.showModal = function () { lock(); try { showM.call(this); } catch (e) { unlock(); throw e; } };
  // close does not bubble; a capturing listener on the document still sees every dialog's.
  document.addEventListener('close', () => unlock(), true);
}
