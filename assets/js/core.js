// DOTDecoded shared helpers: data loading, formatting, layout, lookup pop-up, tables.
// carriercodec.js (carrier files and record decoding for both data layouts) is loaded on the first company
// lookup, datapaths.js (search files) on the first name search, so pages that never fetch a company or
// search don't download them, and a company lookup never downloads the search paths. A failed load is retried.
// Where the browser fetches data files: the dotdecoded/dotdecoded-data Pages site, which mirrors data/
// (data/meta.json is served at DATA_BASE + 'meta.json'). The data is not in this site's Pages artifact.
// Fallback if the custom domain fails: 'https://dotdecoded.github.io/dotdecoded-data/'. The deploy workflow and
// tests/acceptance.mjs read this line: keep it one line with a single-quoted URL ending in '/'.
// the ticker label, same wording as every source line
import { SOURCE } from './source.js';
// the light GA4 sender (no Google tag script)
import { send } from './ga.js';
export const DATA_BASE = 'https://data.dotdecoded.com/';
/** 'data/x.json' -> DATA_BASE + 'x.json'; any other path is left alone. */
export const dataUrl = (p) => (p.startsWith('data/') ? DATA_BASE + p.slice(5) : p);
// Build version, set in the built site by scripts/stamp.mjs (keep this exact line).
const SCRIPT_V = 'dev';
/** An asset path -> its stamped URL from the page's import map (scripts/stamp.mjs). */
export const asset = (p) => { try { return import.meta.resolve(p); } catch { return p; } };

let dataLayout = null, dataPaths = null;
const loadDataLayout = () => (dataLayout ||= import('./carriercodec.js').catch((e) => { dataLayout = null; throw e; }));
// Search needs only the paths half of the layout (datapaths.js; scripts read both through datalayout.js).
const loadDataPaths = () => (dataPaths ||= import('./datapaths.js').catch((e) => { dataPaths = null; throw e; }));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------- data

const cache = new Map();
export function getJSON(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(dataUrl(path)).then((res) => {
      if (!res.ok) throw Object.assign(new Error(`Could not load ${path} (HTTP ${res.status})`), { status: res.status });
      return res.json();
    }));
  }
  return cache.get(path);
}
const orEmpty = (p) => p.catch((e) => { if (e.status === 404) return {}; throw e; });

export const getMeta = () => getJSON('data/meta.json');
export const getState = (st) => getJSON(`data/states/${st}.json`);

export async function getCarrier(dot) {
  dot = Number(dot);
  if (!Number.isInteger(dot) || dot <= 0) return null;
  const [meta, { carrierShardPath, decodeCarrier }] = await Promise.all([getMeta(), loadDataLayout()]);
  const shard = await orEmpty(getJSON(carrierShardPath(dot, meta)));
  const rec = shard[dot];
  return rec ? decodeCarrier(rec, meta, dot) : null;
}

export async function dotFromMC(mc) {
  mc = Number(mc);
  if (!Number.isInteger(mc) || mc <= 0) return null;
  const [meta, { mcShardPath }] = await Promise.all([getMeta(), loadDataLayout()]);
  const shard = await orEmpty(getJSON(mcShardPath(mc, meta)));
  return shard[mc] || null;
}

/** "MC-123", "mc 123" -> mc; "USDOT 123", "DOT#123", "123" -> dot; else a name. */
export function parseQuery(raw) {
  const q = (raw || '').trim();
  let m = /^(?:MC|MX|FF)[\s#:-]*(\d{1,8})$/i.exec(q);
  if (m) return { type: 'mc', n: Number(m[1]) };
  m = /^(?:US\s*)?(DOT)?[\s#:-]*(\d{1,8})$/i.exec(q);
  // explicit: the person wrote "DOT"/"USDOT", so a miss must not fall back to the MC lookup.
  if (m) return { type: 'dot', n: Number(m[2]), explicit: !!m[1] };
  return { type: 'name', q };
}

/** Resolve a DOT/MC query to a carrier record (bare numbers try DOT first, then MC). */
export async function resolveNumber(p) {
  if (p.type === 'dot') {
    const c = await getCarrier(p.n);
    if (c || p.explicit) return c;
    const viaMc = await dotFromMC(p.n);
    return viaMc ? getCarrier(viaMc) : null;
  }
  if (p.type === 'mc') {
    const dot = await dotFromMC(p.n);
    return dot ? getCarrier(dot) : null;
  }
  return null;
}

const norm = (s) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Name search. Returns rows [dot, name, dba, city, powerUnits, st] (st is undefined on the old
 * one-state layout). Which files to read comes from datapaths.js, so this works on both layouts.
 */
export async function searchNames(q, limit = 60) {
  const nq = norm(q);
  if (!nq) return [];
  const [meta, { searchPlan, searchPlanTree, searchRow, searchIndexPath, searchTreePath, searchGroupPath }] = await Promise.all([getMeta(), loadDataPaths()]);
  const indexPath = searchIndexPath(meta), treePath = searchTreePath(meta);
  const tokens = nq.split(' ');
  if (!indexPath) {
    // Old layout: one file per first letter, sorted by fleet size.
    const rows = await orEmpty(getJSON(searchPlan(q, null).files[0]));
    if (!Array.isArray(rows)) return [];
    const scored = [];
    for (const r of rows) {
      const n = norm(r[1]), d = norm(r[2]);
      const hay = `${n} ${d}`;
      if (!tokens.every((t) => hay.includes(t))) continue;
      scored.push([n === nq || d === nq ? 0 : n.startsWith(nq) || d.startsWith(nq) ? 1 : 2, r]);
      if (scored.length > 5000) break;
    }
    // stable: keeps fleet-size order within a score
    scored.sort((a, b) => a[0] - b[0]);
    return scored.slice(0, limit).map((x) => x[1]);
  }
  // New layout: names sorted alphabetically and cut into equal-size files; read one or two of them. The
  // two-level index (newer builds) costs a query about 1 to 2 KB of index instead of the whole flat list.
  const plan = treePath ? await searchPlanTree(q, await getJSON(treePath), (g) => getJSON(searchGroupPath(g))) : searchPlan(q, await getJSON(indexPath));
  const files = await Promise.all(plan.files.map((f) => getJSON(f).catch((e) => { if (e.status === 404) return []; throw e; })));
  const seen = new Set(), scored = [];
  for (const raw of files.flat()) {
    const r = searchRow(raw);
    if (seen.has(r.dot)) continue;
    const n = norm(r.name), d = norm(r.dba);
    if (!plan.partial && plan.prefix && !n.startsWith(plan.prefix) && !d.startsWith(plan.prefix)) continue;
    const words = `${n} ${d}`.split(' ');
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue;
    seen.add(r.dot);
    scored.push([n === nq || d === nq ? 0 : n.startsWith(nq) || d.startsWith(nq) ? 1 : 2, r.pu == null ? -1 : r.pu, [r.dot, r.name, r.dba, r.city, r.pu, r.st]]);
  }
  // best match first, then bigger fleets; unclear sizes last
  scored.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  return scored.slice(0, limit).map((x) => x[2]);
}

// ---------------------------------------------------------------- formatting

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const nf = new Intl.NumberFormat('en-US');
const cf = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export const int = (n) => (n == null ? 'n/a' : nf.format(n));
export const compact = (n) => (n == null ? 'n/a' : n < 10000 ? nf.format(n) : cf.format(n));
export const pct = (r, digits = 1) => (r == null ? 'n/a' : `${(r * 100).toFixed(digits)}%`);
export const plural = (n, one, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "20261006" or "2026-10-06" -> "Oct 6, 2026" */
export function date(d) {
  if (!d) return 'n/a';
  const s = String(d).replace(/-/g, '');
  const y = s.slice(0, 4), m = Number(s.slice(4, 6)), day = Number(s.slice(6, 8));
  if (!y || !m) return 'n/a';
  return day ? `${MONTHS[m - 1]} ${day}, ${y}` : `${MONTHS[m - 1]} ${y}`;
}
/** "2026-10" -> "Oct 2026" or "Oct" */
export const month = (ym, withYear = true) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}${withYear ? ` ${ym.slice(0, 4)}` : ''}`;
export const monthsSince = (d) => {
  if (!d) return null;
  const s = String(d).replace(/-/g, ''), now = new Date();
  return (now.getFullYear() - Number(s.slice(0, 4))) * 12 + (now.getMonth() + 1 - Number(s.slice(4, 6)));
};

const KEEP_UPPER = new Set(['LLC', 'LLP', 'LP', 'PC', 'PLLC', 'USA', 'US', 'II', 'III', 'IV', 'DBA', 'JR', 'SR', 'UPS', 'FedEx']);
/** "B&H HEAVY HAUL LLC" -> "B&H Heavy Haul LLC" */
export function nice(s) {
  if (!s) return '';
  return s.split(/(\s+|-|\/)/).map((w) => {
    if (!/[A-Za-z]/.test(w)) return w;
    const u = w.toUpperCase();
    if (KEEP_UPPER.has(u.replace(/[.,]/g, '')) || /&/.test(w) || !/[AEIOUY]/.test(u)) return u;
    return u[0] + u.slice(1).toLowerCase();
  }).join('');
}
export const carrierName = (c) => nice(c.dba || c.name);

// ---------------------------------------------------------------- layout

/** '/learn/mc-number/' -> 'learn-mc-number', '/tools/hos/' -> 'tool-hos', '/' -> 'index' (the names
 *  analytics used when pages were files like learn-mc-number.html, so reports stay comparable). */
const pageType = (p) => p.replace(/^\/|\/$|\.html$/g, '').replace(/^tools\/(?=.)/, 'tool-').replace(/^rankings$/, 'ranking').replace(/\//g, '-') || 'index';

/** The ticker band: a live label, then the items twice (the copy is aria-hidden) so the CSS scroll loops
 *  without a gap. Same markup as the band scripts/build-pages.mjs writes into the article pages. */
export function tickerHtml(items) {
  return `<span class="tk-live"><i class="pulse"></i>${SOURCE}</span><div class="tk-win"><div class="tk-track">${items.join('')}<span class="tk-dup" aria-hidden="true">${items.join('')}</span></div></div>`;
}

export function layout(active) {
  // Pre-rendered pages (scripts/build-pages.mjs) ship their own header and footer; only wire them up.
  const pre = !!document.querySelector('.site-header');
  if (!pre) document.body.insertAdjacentHTML('afterbegin', `
    <a class="skip" href="${location.pathname}#main">Skip to content</a>
    <div class="ticker" aria-label="FMCSA data at a glance"><div class="wrap" id="ticker" tabindex="-1"><span class="tk-live"><i class="pulse"></i>${SOURCE}</span><div class="tk-win"><div class="tk-track"><span>Loading</span></div></div></div></div>
    <header class="site-header"><div class="wrap">
      <a class="logo" href="/" aria-label="DOTDecoded home">DOT<span>Decoded</span></a>
      <nav class="site-nav" aria-label="Main">
        <a href="/search/" ${active === 'search' ? 'aria-current="page"' : ''}>Search</a>
        <a href="/states/" ${active === 'state' ? 'aria-current="page"' : ''}>States</a>
        <a href="/rankings/" ${active === 'ranking' ? 'aria-current="page"' : ''}>Rankings</a>
        <a href="/compare/" ${active === 'compare' ? 'aria-current="page"' : ''}>Compare</a>
        <a href="/tools/" ${active === 'tools' || active === 'check' ? 'aria-current="page"' : ''}>Tools</a>
        <a href="/learn/" ${active === 'learn' || active === 'about' ? 'aria-current="page"' : ''}>Learn</a>
      </nav>
      ${document.getElementById('q') || document.getElementById('hero-q') ? '' : `<form class="cmd" role="search" action="/search/">
        <label class="sr-only" for="cmd-q">Search by company name, USDOT or MC number</label>
        <span class="prompt" aria-hidden="true">&gt;</span>
        <input id="cmd-q" name="q" autocomplete="off" placeholder="Name, USDOT or MC">
        <kbd aria-hidden="true" title="Press / to search">/</kbd>
      </form>`}
      <button class="hdr-lookup" type="button" aria-haspopup="dialog" aria-label="Quick DOT lookup"><i aria-hidden="true"></i>Lookup</button>
      <button class="theme-toggle" type="button"><i aria-hidden="true"></i><span></span></button>
    </div></header>`);
  // Pre-rendered pages ship one copy of the ticker figures; add the aria-hidden copy the scroll loops on.
  const track = pre && $('.tk-track');
  if (track && !$('.tk-dup', track)) track.insertAdjacentHTML('beforeend', `<span class="tk-dup" aria-hidden="true">${track.innerHTML}</span>`);
  setupThemeToggle();
  setupVersion();
  const cmd = document.getElementById('cmd-q');
  if (cmd) document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    e.preventDefault(); cmd.focus();
  });
  if (!pre) document.body.insertAdjacentHTML('beforeend', `<button class="btn lookup lookup-fab" type="button" aria-haspopup="dialog">Quick DOT lookup</button>`);
  if (!pre) getMeta().then((m) => {
    $('#ticker').innerHTML = tickerHtml([
      ['Built', date(m.builtAt.slice(0, 10))],
      ['Window', `${date(m.window.start)} to ${date(m.window.end)}`],
      ['Natl vehicle OOS', pct(m.national.vehicleOosRate)],
      ['Natl driver OOS', pct(m.national.driverOosRate)],
      ['Inspections', int(m.national.totalInsp)],
      ...m.states.map((s) => [`${s.st} carriers`, int(s.carriers)]),
    ].map(([k, v]) => `<span>${esc(k)}<b>${esc(v)}</b></span>`)); }).catch(() => {});
  // The built site has the footer in every page (scripts/build-pages.mjs). Served without it (the repo
  // root in a local preview), add the same markup, with the data date once meta.json is in.
  if (!$('.site-footer')) import('./footer.js').then(({ footerHtml, dataLine }) => {
    $('.lookup-fab').insertAdjacentHTML('beforebegin', footerHtml());
    addColorPick();
    getMeta().then((m) => { $('#built-at').textContent = dataLine(date(m.builtAt.slice(0, 10))); }).catch(() => {});
  }).catch(() => {});
  setupLookup();
  setupDriver();
  // The road in the side gutters (road.js), after load and idle, only when each gutter beside the content column
  // holds the one-lane road (EDGE + GAP + SLIM in road.js: 112 px), measured here first so nothing loads otherwise
  // (CLAUDE.md "Page chrome: the road"). A window widened later loads it then.
  const gut = () => {
    const r = $('.site-header .wrap')?.getBoundingClientRect();
    if (!r || Math.min(r.left, document.documentElement.clientWidth - r.right) < 112) return;
    removeEventListener('resize', gut);
    (self.requestIdleCallback || setTimeout)(() => import('./road.js').catch(() => {}));
  };
  if (document.readyState === 'complete') gut(); else addEventListener('load', gut, { once: true });
  addEventListener('resize', gut, { passive: true });
  // Inspection calendar alert under the header (blitz.js; the bar is in the page HTML, written by build-pages).
  // (layout() has a local `track` for the ticker strip: pass the analytics sender by another name.)
  if (document.getElementById('blitz')) import('./blitz.js').then((m) => m.mountBlitz(sendEvent)).catch(() => {});
  setupTracking(active);
  // Suggestions as you type, on the header and home search boxes. The module is fetched only when a
  // search box is first focused or touched, so pages that never search don't pay for it.
  for (const id of ['cmd-q', 'hero-q']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const load = () => {
      el.removeEventListener('focus', load); el.removeEventListener('pointerdown', load);
      import('./autocomplete.js').then(({ attachAutocomplete }) => attachAutocomplete(el)).catch(() => {});
    };
    el.addEventListener('focus', load); el.addEventListener('pointerdown', load);
    if (document.activeElement === el) load();
  }
}

/** Light/dark switch ('dd-theme') and the footer colour theme picker ('dd-color'); meta theme-color follows. */
const THEME_COLOR = { market: ['#f6f6f9', '#0b0d18'], terminal: ['#f1ede4', '#08090b'] };
function setupThemeToggle() {
  const root = document.documentElement, btn = $('.theme-toggle');
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const current = () => root.dataset.theme || (mq.matches ? 'dark' : 'light');
  const paint = () => {
    const next = current() === 'dark' ? 'light' : 'dark';
    $('span', btn).textContent = next;
    btn.setAttribute('aria-label', `Switch to ${next} theme`);
    const [light, dark] = THEME_COLOR[root.dataset.color] || THEME_COLOR.market;
    $$('meta[name="theme-color"]').forEach((m) => { m.content = (root.dataset.theme || (/dark/.test(m.media) ? 'dark' : 'light')) === 'dark' ? dark : light; });
  };
  btn.addEventListener('click', () => {
    root.dataset.theme = current() === 'dark' ? 'light' : 'dark';
    // Private mode: lasts for this page only.
    try { localStorage.setItem('dd-theme', root.dataset.theme); } catch {}
    track('dd_theme', { theme: root.dataset.theme });
    paint();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'color-pick') return;
    root.dataset.color = e.target.value;
    // Private mode.
    try { localStorage.setItem('dd-color', e.target.value); } catch {}
    paint();
    track('dd_color', { color_theme: e.target.value });
  });
  mq.addEventListener('change', paint);
  addColorPick();
  paint();
}

// Colour theme picker after "Cookie settings" (added here: no page bytes).
function addColorPick() {
  const c = document.getElementById('cookie-settings');
  if (!c || document.getElementById('color-pick')) return;
  const cur = document.documentElement.dataset.color === 'terminal' ? 'terminal' : 'market';
  c.insertAdjacentHTML('afterend', `<label class="ft-color" for="color-pick">Colors <select id="color-pick">${['market', 'terminal'].map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${v[0].toUpperCase()}${v.slice(1)}</option>`).join('')}</select></label>`);
}

// Version watermark (CLAUDE.md "Cache busting and version"); warning tint if page and script builds differ.
function setupVersion() {
  const pageV = document.querySelector('meta[name="dd-version"]')?.content;
  const wrap = $('.site-header .wrap');
  if (!pageV || !wrap) return;
  let wm = $('.ver-wm', wrap);
  if (!wm) { wrap.insertAdjacentHTML('beforeend', '<span class="ver-wm" aria-hidden="true"><span></span></span>'); wm = $('.ver-wm', wrap); wm.firstChild.textContent = pageV; }
  if (SCRIPT_V !== pageV) { wm.classList.add('ver-warn'); wm.firstChild.textContent = `page ${pageV} / script ${SCRIPT_V}`; }
}

/**
 * The lookup dialog lives in lookup.js and is fetched when the button is first used (click, Enter or
 * Space all fire click). Hover, touch or keyboard focus starts the download a moment early.
 */
function setupLookup() {
  let mod = null;
  const load = () => (mod ||= import('./lookup.js').catch((e) => { mod = null; throw e; }));
  for (const btn of $$('.lookup-fab, .hdr-lookup')) {
    for (const ev of ['pointerenter', 'pointerdown', 'focus']) btn.addEventListener(ev, () => { load().catch(() => {}); }, { once: true });
    btn.addEventListener('click', () => { load().then((m) => m.openLookup()).catch((e) => console.error(e)); });
  }
}

// Driver tools: "Near me" in the header, Driver and Axle fix in a dock that hides at the footer (driver.js).
function setupDriver() {
  const b = (f, c, t, i = '<i aria-hidden="true"></i>') => `<button class="${c}" type="button" data-drv="${f}" aria-haspopup="dialog" aria-expanded="false">${i}${t}</button>`;
  $('.theme-toggle').insertAdjacentHTML('beforebegin', b('openNear', 'hdr-near', '<span>Near me</span>').replace('>', ' aria-label="Trucking companies near me">'));
  document.body.insertAdjacentHTML('beforeend', `<div class="drv-dock">${b('openDrawer', 'btn drv-tab', 'Driver', '')}${b('openAxle', 'btn drv-axle', 'Axle fix')}</div>`);
  document.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-drv]');
    if (t) import('./driver.js').then((m) => m[t.dataset.drv](t)).catch((x) => console.error(x));
  });
  // Tables: a click anywhere in a header cell acts on its sort button (the label is narrower than the
  // cell); sortable.js on the first header click of a table[data-sort]; sticky-head.js on the first
  // scroll with a table (its floating copy passes clicks on itself).
  document.addEventListener('click', (e) => {
    const th = e.target.closest?.('th'), b = th?.querySelector('button');
    if (!b || th.closest('.thead-float')) return;
    if (!b.contains(e.target)) { b.click(); return; }
    if (th.closest('table[data-sort]')) import('./sortable.js').then((m) => m.sortBy(b)).catch((x) => console.error(x));
  });
  const sh = () => { if ($('.table-wrap thead')) { removeEventListener('scroll', sh); import('./sticky-head.js').catch(() => {}); } };
  addEventListener('scroll', sh, { passive: true });
  const ft = $('.site-footer');
  if (ft && window.IntersectionObserver) new IntersectionObserver(([e]) => document.body.classList.toggle('ft-in', e.isIntersecting)).observe(ft);
}

export function fail(err) {
  console.error(err);
  $('#main').innerHTML = `<div class="alert bad"><strong>Something went wrong</strong>${esc(err.message)}</div>`;
}

/* ---- Analytics (GA4 through the light sender ga.js, since 2026-12-16; no Google tag script) ----
   track() sends a named event to GA4 (ga.js applies the consent rules) and keeps the old dataLayer push, which
   lookup.js still reads. Page modules call it for their own actions; setupTracking() adds the page view with its
   context, every click, form submit, print and script error, and the list events (table_sort, list_link_click,
   related_click, near_me_link). Every event and its parameters: CLAUDE.md "Analytics events". */
const sendEvent = (event, params) => track(event, params);
export function track(event, params = {}) {
  // Never break the page.
  try { (window.dataLayer = window.dataLayer || []).push({ event, ...params }); send(event, params); } catch {}
}

const clip = (v, n = 100) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Search text is sent as typed; only email addresses are masked (Google Analytics does not accept them).
const clean = (v, n = 80) => clip(v, n).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');

// Generated posts: what kind of post, and its state, city and list, from the clean path (query views already
// carry theirs as page_st/page_city/page_r). '/state/ga/safest/' -> state_list, GA, list_slug 'safest'.
function postCtx(p, ctx) {
  const s = p.split('/').filter(Boolean), [a] = s, o = {};
  o.page_kind = !a ? 'home' : a === 'state' ? ['state_view', 'state_hub'][s.length - 1] || 'state_list'
    : a === 'city' ? (s.length === 1 ? 'city_view' : s.length === 3 ? 'city_hub' : 'city_list')
    : a === 'us' ? 'us_list' : a === 'blog' ? (s.length === 1 ? 'blog' : 'blog_post') : a === 'rankings' ? 'ranking_view' : a === 'new' ? 'new_view' : ctx.page_type;
  if ((a === 'state' || a === 'city') && s[1]) o.page_st = s[1].toUpperCase();
  if (a === 'city' && s[2]) o.page_city = s[2];
  const list = a === 'state' ? s[2] : a === 'city' ? s[3] : a === 'us' ? s[1] : null;
  if (list) o.list_slug = list;
  // a post under a list, e.g. a county crash post /state/ga/truck-crashes/fulton/
  if (a === 'state' && s[3]) o.page_sub = s[3];
  // build-pages' kind of the post (exact, e.g. towingCity)
  const k = document.querySelector('meta[name="dd-kind"]')?.content;
  if (k) o.post_kind = k;
  return o;
}

// Where an outside link goes: SAFER, FMCSA's registry or licensing record, the builder, a school's site, other.
const outKind = (u, el) => (/safer\.fmcsa/.test(u.host) ? 'safer' : /tpr\.fmcsa/.test(u.host) ? 'registry' : /motus\.dot/.test(u.host) ? 'motus' : /fmcsa|dot\.gov|ecfr|legislat/.test(u.host) ? 'government'
  : /artivicolab/.test(u.host) ? 'artivicolab' : /\bugc\b/.test(el.rel) ? 'school' : 'other');

/** Search events: what kind of query (USDOT, MC or a name) and its length, beside the term itself. */
export const queryInfo = (t) => { const s = String(t || '').trim(); return { query_kind: /^\d+$/.test(s) ? 'dot' : /^mc\W*\d+$/i.test(s) ? 'mc' : s ? 'name' : 'empty', query_length: s.length }; };

const tableName = (t) => clip(t?.caption?.textContent || t?.closest('.table-wrap')?.getAttribute('aria-label') || t?.closest('section')?.querySelector('h2')?.textContent || t?.id || 'table', 80);
const linkType = (u) => (u.origin !== location.origin ? 'outside' : (u.pathname.match(/^\/(carrier|city|state|us|blog|learn|tools)\//)?.[1] || 'other').replace('carrier', 'company'));

// A link picked from a list: a table row, the related posts, or the Near me result.
function listClick(el, href, kind) {
  const u = new URL(href, location.href), link_type = linkType(u), link_path = clip(u.origin === location.origin ? u.pathname + u.search : u.host, 100);
  const td = el.closest('td, th'), t = td?.closest('table');
  if (t && !t.closest('.thead-float')) {
    const row = td.parentElement, c0 = row.cells[0]?.textContent.trim();
    const col = t.tHead?.rows[0]?.cells[td.cellIndex]?.textContent.trim();
    track('list_link_click', { table: tableName(t), column: clip(col, 40) || undefined, position: /^\d+$/.test(c0) ? +c0 : row.sectionRowIndex + 1, link_type, link_path, page_kind: kind });
  } else if (el.closest('#related')) track('related_click', { link_type, link_path, page_kind: kind });
  else if (el.closest('.drv-links')) track('near_me_link', { link_type, link_path, page_kind: kind });
}

// A click on a table's sort button (the real header; the floating copy passes its clicks to it). The
// direction is read once the table has sorted (sortable.js loads on the first click; lists re-render).
function sortClick(e, kind) {
  const th = e.target.closest?.('th'), b = th?.querySelector('button');
  if (!b || !b.contains(e.target) || th.closest('.thead-float')) return;
  const t = th.closest('table'), host = (th.closest('.table-wrap') || t).parentElement, i = [...host.querySelectorAll('table')].indexOf(t), col = th.cellIndex;
  setTimeout(() => {
    const now = host.querySelectorAll('table')[i]?.tHead?.rows[0]?.cells[col];
    track('table_sort', { table: tableName(t), column: clip(th.textContent.replace(/[▲▼]/g, ''), 40), dir: now?.getAttribute('aria-sort') || 'none', page_kind: kind });
  }, 400);
}

const openCompany = (dot, el, via = 'link') => import('./company-modal.js').then((m) => m.openCompany(dot, el, via), () => { location.href = '/carrier/?dot=' + dot; });

function setupTracking(active) {
  const q = new URLSearchParams(location.search);
  const ctx = { page_type: document.body.dataset.page || pageType(location.pathname), nav_section: active || 'other', theme: document.documentElement.dataset.theme || 'auto', color_theme: document.documentElement.dataset.color || 'market' };
  for (const k of ['st', 'city', 'cargo', 'r', 'dot', 'a', 'b', 'q']) if (q.get(k)) ctx[`page_${k}`] = clean(q.get(k));
  Object.assign(ctx, ctx.page_type === '404' ? { page_kind: '404', missing_path: clip(location.pathname + location.search, 100) } : postCtx(location.pathname, ctx));
  send('page_view', ctx);
  if (q.get('q')) send('view_search_results', { search_term: clean(q.get('q')) });
  track('dd_page', ctx);

  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('a, button, summary, [role="option"]');
    if (!el) return;
    const href = el.tagName === 'A' ? el.href : '';
    const external = !!href && new URL(href, location.href).origin !== location.origin;
    const u = href && new URL(href, location.href), dot = u && u.pathname === '/carrier/' && u.searchParams.get('dot');
    track(external ? 'dd_outbound' : 'dd_click', {
      // A company link's text is its name, often a person's (sole proprietors): send the USDOT number instead.
      click_text: dot ? `USDOT ${dot}` : clip(el.getAttribute('aria-label') || el.textContent, 80),
      out_kind: external ? outKind(u, el) : undefined,
      click_url: href ? clip(href, 200) : undefined,
      click_kind: el.tagName.toLowerCase(),
      click_id: el.id || undefined,
      click_class: clip(el.className, 60) || undefined,
      click_area: el.closest('header') ? 'header' : el.closest('footer') ? 'footer' : el.closest('dialog') ? 'dialog' : 'main',
      safer: /safer\.fmcsa\.dot\.gov/i.test(href) || undefined,
    });
    // Company pop-up (company-modal.js, owner decision 2026-12-16): a plain click on a company link opens the
    // summary in a dialog. The link stays for no-JS visitors, new tabs and modifier clicks; data-full links
    // ("Full report") and /carrier/ itself, the full view, are left alone. A failed module load navigates.
    if (dot && !(external || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || el.target || el.hasAttribute('data-full') || location.pathname == '/carrier/')) { e.preventDefault(); openCompany(+dot, el); }
    if (href) listClick(el, href, ctx.page_kind);
    if (external && /\bugc\b/.test(el.rel)) track('school_site_click', { link_host: u.host, page_kind: ctx.page_kind, page_st: ctx.page_st });
    if (dot && ctx.page_type === 'search') track('search_result_click', { dot: +dot, recent: !!el.closest('.recent-list') || undefined });
    if (u && u.pathname === '/feed.xml' && !external) track('feed_click', { page_kind: ctx.page_kind });
  }, { capture: true });
  document.addEventListener('click', (e) => sortClick(e, ctx.page_kind), { capture: true });
  // A page opened with #dot=N (a shared pop-up address) opens the pop-up at once.
  const h = /^#dot=(\d+)$/.exec(location.hash);
  if (h) openCompany(+h[1], null, 'hash');

  document.addEventListener('submit', (e) => {
    const f = e.target; const field = f.querySelector?.('input[type="search"], input[name="q"], input:not([type])');
    // Driver tools promise that what people type stays on their phone, so their entries are never sent.
    const tool = !!f.closest?.('.tool, .tool-form');
    track('dd_form', { form_id: f.id || f.getAttribute('action') || 'form', search_term: field && !tool ? clean(field.value) : undefined });
  }, { capture: true });

  addEventListener('beforeprint', () => track('dd_print', { page_type: ctx.page_type }));
  // Script errors, at most 5 a page (a loop that throws must not flood GA4), with the file and line.
  let errs = 0;
  const err = (message, source) => { if (errs++ < 5) track('dd_error', { error_message: clip(message, 150), error_source: clip(source, 120), page_kind: ctx.page_kind }); };
  addEventListener('error', (e) => err(e.message, e.filename && `${e.filename}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => err(`promise: ${e.reason?.message || e.reason}`, e.reason?.stack?.split('\n')[1]));

  const open = () => import('./consent.js').then((m) => m.showConsentBanner()).catch(() => {});
  document.addEventListener('click', (e) => { if (e.target.closest?.('#cookie-settings')) open(); });
  // Blocked storage: ask each visit.
  let saved = null; try { saved = localStorage.getItem('dd-consent'); } catch {}
  if (!saved) open();
}
