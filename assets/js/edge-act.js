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

/** Plug figures into the bottom bar (live-counters and the like), before the FMCSA figures: key -> HTML of
 *  `<span>label<b>figure</b></span>` items, each with its own honest label; '' removes them; fill(el), if given, fills each copy in place first. Use it as
 *  `import('./edge-act.js').then((m) => m.barAdd('live', html))` once the ticker has its figures (pre-rendered
 *  pages: at once; core.js views refill the band when meta.json is in, which drops plugged items). */
export function barAdd(key, html, fill) {
  const tr = $('.ticker .tk-track'), w0 = tr?.scrollWidth;
  for (const el of document.querySelectorAll(`.ticker [data-bar="${key}"]`)) el.remove();
  if (!tr) return;
  if (html) for (const box of [tr, ...tr.querySelectorAll('.tk-dup')]) box.insertAdjacentHTML('afterbegin', `<i class="bb-plug" data-bar="${key}" style="display:contents;font-style:normal">${html}</i>`);
  if (fill) for (const el of document.querySelectorAll(`.ticker [data-bar="${key}"]`)) fill(el);
  // What is on screen stays where it is (no layout shift): the crawl (below) moves on by the added width, a
  // still band (reduced motion) scrolls by it.
  if (tr.tkFit) tr.tkFit(true);
  else if (matchMedia('(prefers-reduced-motion: reduce)').matches) tr.parentElement.scrollLeft += tr.scrollWidth - w0;
}

/** The band's crawl (owner 2026-12-17: "sometimes text disappears"): a transform-only loop measured in px, one
 *  copy per lap at a steady 34 px/s, with as many aria-hidden copies as it takes to cover the window (no gap at
 *  2560 px or with short content). A width change (font swap, data refill, resize, figures plugged in) refits it
 *  without moving what is on screen: edge-act.js barAdd calls tr.tkFit(true) after adding at the front. Until it
 *  starts, a CSS keyframe (site.css `tk`) moves the band from the first paint; it takes over from the spot that one
 *  reached, so nothing jumps (owner 2026-12-17: "not when it stops"). A mouse resting on the figures, or keyboard
 *  focus on a link in them, pauses it; the go to top/bottom buttons and a touch never do. Reduced motion leaves the
 *  band still and scrollable (CSS). Started by barExtras (after a query view's refill), before any figure is
 *  plugged in. */
export function crawl() {
  const tr = $('.ticker .tk-track'), t = tr?.closest('.ticker');
  if (!tr || !tr.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let a, c = 0;
  const box = tr.parentElement, mouse = matchMedia('(hover: hover)');
  const hold = () => a && (box.matches(':has(:focus-visible)') || (mouse.matches && box.matches(':hover')) ? a.pause() : a.play());
  const fit = tr.tkFit = (front) => {
    const ds = tr.querySelectorAll('.tk-dup'), win = box.clientWidth;
    const w = Math.round(ds[0].getBoundingClientRect().left - tr.getBoundingClientRect().left);
    if (w <= 0 || !win) return;
    // First fit: where the CSS keyframe has the band now (read before copies are added: it moves by a share of the width).
    const x0 = c ? 0 : -new DOMMatrix(getComputedStyle(tr).transform).m41;
    tr.style.animation = 'none';
    let n = ds.length;
    for (; n * w < win; n++) tr.append(ds[0].cloneNode(true));
    for (; n > 1 && (n - 1) * w >= win; n--) tr.lastElementChild.remove();
    if (w === c) return;
    const x = c ? a.effect.getComputedTiming().progress * c : 0, d = w / 0.034;
    a?.cancel();
    a = tr.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-w}px)` }], { duration: d, iterations: Infinity });
    a.currentTime = ((((c ? (front ? x + w - c : x * w / c) : x0) % w) + w) % w) / w * d;
    c = w; hold();
  };
  if (!t.tkOn) for (const e of ['mouseover', 'mouseout', 'focusin', 'focusout']) t.addEventListener(e, () => setTimeout(() => $('.ticker .tk-track')?.tkHold?.()));
  t.tkOn = tr.tkHold = hold;
  fit(); // now, before barExtras plugs anything in at the front (the keyframe's spot is only right for the band as it is)
  const ro = new ResizeObserver(() => (tr.isConnected ? fit() : ro.disconnect()));
  ro.observe(tr); ro.observe(tr.parentElement);
}

/** The bar's extra figures, ahead of the FMCSA ones (core.js calls this on the first interaction): the inspection
 *  calendar item when an event is near (blitz.js blitzItem, same window as the alert under the header), then the
 *  compact live estimates (live-count.js, labelled "Live estimates" and linking to how they are made). Each goes
 *  in whole, in one step, and is skipped quietly when its data is missing. Links in the loop's hidden copy leave
 *  the tab order. */
export async function barExtras(first) {
  swipes(first);
  const tr = $('.ticker .tk-track');
  if (!tr) return;
  // A query view refills the band when meta.json is in; wait for that, or the items would be dropped.
  if (/^Loading/.test(tr.textContent)) await new Promise((res) => new MutationObserver((r, o) => { o.disconnect(); res(); }).observe($('#ticker'), { childList: true }));
  crawl();
  await loadCss();
  await barFacts();
  try {
    // Each copy of the loop gets its own counters, mounted off the page and moved in whole once filled, so the width is
    // known in the same step (the counters keep ticking: they hold the same nodes).
    const { mountLiveCounters } = await import('./live-count.js');
    const lines = [...document.querySelectorAll('.ticker .tk-track, .ticker .tk-dup')].map(() => Object.assign(document.createElement('i'), { className: 'bb-lc' }));
    await Promise.all(lines.map((el) => mountLiveCounters(el, { compact: true })));
    barAdd('live', '<span class="bb-x">Live estimates</span>', (el) => el.append(lines.shift()));
  } catch { barAdd('live', ''); }
  try {
    const it = $('#blitz') && (await import('./blitz.js')).blitzItem();
    if (it) barAdd('blitz', `<span class="bb-x bb-${esc(it.phase)}">Next roadside inspection event: <a href="${esc(it.href)}">${esc(it.text)}</a></span>`);
  } catch { /* no calendar item */ }
  for (const a of document.querySelectorAll('.ticker .tk-dup a')) a.tabIndex = -1;
}

/** The bar's facts beyond the page's own (owner 2026-12-18: "a bunch of random stuff"): `f` in estimates.json
 *  (build-pages barMore), [state code or '', item HTML]. Every national fact and 12 states, picked and ordered by a
 *  seed of the day and the page, so each day and page reads differently; the page's own state is left out (its
 *  facts are in the page). Skipped quietly without the file. */
async function barFacts() {
  try {
    const f = (await (await import('./live-count.js')).getSpec()).f || [];
    const own = (location.pathname.match(/^\/(?:state|city)\/([a-z]{2})\//) || [])[1]?.toUpperCase();
    let h = Math.floor(Date.now() / 864e5);
    for (const c of location.pathname) h = Math.imul(h ^ c.charCodeAt(0), 2654435761);
    const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) + 1013904223 | 0) >>> 0) / 4294967296;
    const mix = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const pick = [...f.filter(([st]) => !st), ...mix(f.filter(([st]) => st && st !== own)).slice(0, 12)];
    if (pick.length) barAdd('facts', mix(pick).map(([, x]) => `<span>${x}</span>`).join(''));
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
