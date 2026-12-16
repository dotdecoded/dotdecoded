#!/usr/bin/env node
// Pre-renders the article pages Google can read: real HTML at clean path URLs, built from the data.
// Usage: node scripts/build-pages.mjs <siteDir> [origin]
//   siteDir: folder holding the pages and data/ (_site in the deploy workflow). Pages are written into it.
//   origin:  default https://dotdecoded.com
// Writes: states/index.html (hub), state/<st>/index.html (56), state/<st>/<ranking>/index.html (every
//   list with a count), us/<ranking>/index.html (national lists), city/<st>/<city>/index.html (cities
//   that pass CITY_PAGE_MIN in assets/js/paths.js), 404.html, and pages.json (every path + lastmod,
//   read by build-sitemaps.mjs).
// Every number on a page comes from the data. A missing figure drops its sentence; nothing is padded.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE_NAMES } from '../assets/js/states.js';
import { cityHasPage, cityPagePath, statePagePath, rankingPagePath, CITY_PAGE_MIN, STATES_HUB } from '../assets/js/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = (process.argv[3] || 'https://dotdecoded.com').replace(/\/+$/, '');
const DATA = path.join(SITE, 'data');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const meta = read(path.join(DATA, 'meta.json'));
const BUILT = meta.builtAt.slice(0, 10);
const YEAR = BUILT.slice(0, 4);
const NAT = meta.national;
const SAFE = meta.thresholds.safest;

// ---------------------------------------------------------------- formatting
const nf = new Intl.NumberFormat('en-US');
const int = (n) => nf.format(n);
const pct = (r, d = 1) => `${(r * 100).toFixed(d)}%`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => { const s = String(d).replace(/-/g, ''); return `${MONTHS[Number(s.slice(4, 6)) - 1]} ${Number(s.slice(6, 8))}, ${s.slice(0, 4)}`; };
const monthYear = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const WIN_FROM = monthYear(meta.window.months[0]);
const WIN_TO = monthYear(meta.window.months[meta.window.months.length - 1]);
const noDash = (s) => s.replace(/\s*[\u2013\u2014]\s*/g, (m) => (/\s/.test(m) ? ', ' : ' to '));
// Same rule as core.js nice(): "B&H HEAVY HAUL LLC" -> "B&H Heavy Haul LLC".
const KEEP_UPPER = new Set(['LLC', 'LLP', 'LP', 'PC', 'PLLC', 'USA', 'US', 'II', 'III', 'IV', 'DBA', 'JR', 'SR', 'UPS', 'FedEx']);
const nice = (s) => (s || '').split(/(\s+|-|\/)/).map((w) => {
  if (!/[A-Za-z]/.test(w)) return w;
  const u = w.toUpperCase();
  if (KEEP_UPPER.has(u.replace(/[.,]/g, '')) || /&/.test(w) || !/[AEIOUY]/.test(u)) return u;
  return u[0] + u.slice(1).toLowerCase();
}).join('');
// Same rule as safety.js suspectSize(): self-reported fleet sizes that cannot be real.
const suspectSize = (pu, drv, insp) => (pu >= 100 && pu > 20 * Math.max(drv, 1)) || (pu >= 1000 && !insp);
const cmp = (rate, nat) => (rate < nat ? 'lower than' : rate > nat ? 'higher than' : 'the same as');
const list3 = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const placeName = (st) => (st === 'US' ? 'the United States' : STATE_NAMES[st] || st);
const RATING = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
// Land neighbours, for "vs neighbouring states". Islands and territories compare with the nation only.
const NEIGHBORS = {
  AL: 'FL GA MS TN', AZ: 'CA CO NM NV UT', AR: 'LA MO MS OK TN TX', CA: 'AZ NV OR', CO: 'AZ KS NE NM OK UT WY', CT: 'MA NY RI',
  DE: 'MD NJ PA', DC: 'MD VA', FL: 'AL GA', GA: 'AL FL NC SC TN', ID: 'MT NV OR UT WA WY', IL: 'IN IA KY MO WI', IN: 'IL KY MI OH',
  IA: 'IL MN MO NE SD WI', KS: 'CO MO NE OK', KY: 'IL IN MO OH TN VA WV', LA: 'AR MS TX', ME: 'NH', MD: 'DE PA VA WV DC',
  MA: 'CT NH NY RI VT', MI: 'IN OH WI', MN: 'IA ND SD WI', MS: 'AL AR LA TN', MO: 'AR IL IA KS KY NE OK TN', MT: 'ID ND SD WY',
  NE: 'CO IA KS MO SD WY', NV: 'AZ CA ID OR UT', NH: 'ME MA VT', NJ: 'DE NY PA', NM: 'AZ CO OK TX UT', NY: 'CT MA NJ PA VT',
  NC: 'GA SC TN VA', ND: 'MN MT SD', OH: 'IN KY MI PA WV', OK: 'AR CO KS MO NM TX', OR: 'CA ID NV WA', PA: 'DE MD NJ NY OH WV',
  RI: 'CT MA', SC: 'GA NC', SD: 'IA MN MT NE ND WY', TN: 'AL AR GA KY MS MO NC VA', TX: 'AR LA NM OK', UT: 'AZ CO ID NV NM WY',
  VT: 'MA NH NY', VA: 'KY MD NC TN WV DC', WA: 'ID OR', WV: 'KY MD OH PA VA', WI: 'IL IA MI MN', WY: 'CO ID MT NE SD UT',
};

// ---------------------------------------------------------------- quality bar (owner rule: no thin pages)
// A page is generated only when it has enough real, distinct data to say something specific.
const MIN_ROWS = 10;          // every list page shows a table of at least this many carriers
const STATE_MIN = { carriers: 200, insp: 500 }; // a state page needs this much to compare it with anything
const DUP_OVERLAP = 0.6;      // a list sharing this share of its top carriers with a list already kept is dropped
const cut = { stateThin: 0, rankShort: 0, rankDup: 0, cityThin: 0, cityShort: 0, cityListShort: 0, cityListDup: 0, natShort: 0, natDup: 0, newThin: 0 };
// Lists kept first when two overlap: the headline lists, then safety, then work, then size and cargo.
const LIST_ORDER = ['safest', 'biggest', 'safest-10-49', 'safest-50-199', 'safest-200-plus', 'most-improved', 'hazmat-safest', 'bus-safest', 'intrastate-safest', 'miles-per-truck', 'intrastate'];
const listRank = (slug) => { const i = LIST_ORDER.indexOf(slug); return i < 0 ? LIST_ORDER.length : i; };

// ---------------------------------------------------------------- rows (compact carrier rows, carrier-row.js)
const R = { dot: 0, name: 1, city: 2, pu: 3, drv: 4, vi: 5, vo: 6, di: 7, do: 8, crashes: 9, rating: 10 };
const rate = (oos, n) => (n >= 5 ? oos / n : null);
const rateCell = (oos, n) => (n >= 5 ? `${pct(oos / n)}<br><small>of ${int(n)}</small>` : `<small>${n ? 'Too few' : 'None'}</small>`);
const carrierCell = (r, city) => `<a href="/carrier.html?dot=${r[R.dot]}">${esc(nice(r[R.name]))}</a><br><small>USDOT ${r[R.dot]}${city ? `, ${esc(nice(r[R.city]))}` : ''}</small>`;
const ratingCell = (r) => esc(RATING[r[R.rating]] || 'None');
const fine = (r) => r[R.pu] > 0 && !suspectSize(r[R.pu], r[R.drv], r[R.vi] + r[R.di]);

function columns(kind, cols, { city = true } = {}) {
  const ix = Object.fromEntries((cols || []).map((c, i) => [c, i]));
  const name = ['Carrier', (r) => carrierCell(r, city)];
  const trucks = ['Trucks', (r) => int(r[R.pu]), 1];
  const veh = ['Vehicle OOS', (r) => rateCell(r[R.vo], r[R.vi]), 1];
  const drv = ['Driver OOS', (r) => rateCell(r[R.do], r[R.di]), 1];
  const crashes = ['Crashes', (r) => int(r[R.crashes]), 1];
  const rating = ['Rating', ratingCell];
  if (kind === 'improved') {
    const share = (a, b) => (b ? `${pct(a / b)}<br><small>${int(a)} of ${int(b)}</small>` : '');
    return [name, trucks,
      ['OOS 12 mo before', (r) => share(r[ix.priorOos], r[ix.priorChecks]), 1],
      ['OOS last 12 mo', (r) => share(r[ix.recentOos], r[ix.recentChecks]), 1],
      crashes, rating];
  }
  if (kind === 'miles') {
    return [name, trucks,
      ['Miles per truck', (r) => int(r[ix.milesPerTruck]), 1],
      ['Total miles', (r) => `${int(r[ix.miles])}<br><small>for ${esc(r[ix.milesYear])}</small>`, 1],
      ['Drivers', (r) => int(r[R.drv]), 1], veh];
  }
  if (kind === 'safest') {
    return [name, trucks,
      ['Out of service', (r) => `${pct((r[R.vo] + r[R.do]) / (r[R.vi] + r[R.di]))}<br><small>of ${int(r[R.vi] + r[R.di])} checks</small>`, 1],
      veh, drv, crashes, rating];
  }
  return [name, trucks, ['Drivers', (r) => int(r[R.drv]), 1], veh, drv, crashes, rating];
}

function table(rows, cols, caption) {
  if (!rows.length) return '';
  const th = cols.map(([l, , n]) => `<th${n ? '' : ' class="l"'}>${l}</th>`).join('');
  const body = rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(([l, f, n]) => `<td${n ? '' : l === 'Carrier' ? ' class="name"' : ' class="l"'}>${f(r)}</td>`).join('')}</tr>`).join('\n');
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th>#</th>${th}</tr></thead><tbody>\n${body}\n</tbody></table></div></div>`;
}

// ---------------------------------------------------------------- page shell
// The Google tag + consent block is taken from index.html so every page carries the same one.
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const TAG = indexHtml.slice(indexHtml.indexOf('<!-- Google tag'), indexHtml.indexOf('<meta charset'));
if (!TAG.includes('GTM-')) throw new Error('build-pages: Google tag block not found in index.html');
const ICON = indexHtml.match(/<link rel="icon"[^>]*>/)[0];

function page({ path: p, title, description, h1, crumbs, body, jsonld = [], noindex = false, nav = 'state' }) {
  const url = `${ORIGIN}${p}`;
  const crumbLd = crumbs && {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${ORIGIN}${href || p}` })),
  };
  const ld = [...jsonld, crumbLd].filter(Boolean).map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n');
  const cur = (k) => (k === nav ? ' aria-current="page"' : '');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
${TAG}<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="/">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex,follow">' : `<link rel="canonical" href="${esc(url)}">`}
${noindex ? '' : `<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:site_name" content="DOTDecoded">
`}${ICON}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f1ede4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#08090b" media="(prefers-color-scheme: dark)">
<script>try{var t=localStorage.getItem('dd-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}</script>
<link rel="stylesheet" href="/assets/css/site.css">
<link rel="stylesheet" href="/assets/css/lists.css">
<script type="module" src="/assets/js/static-page.js"></script>
${ld}
</head>
<body data-nav="${nav}" data-page="${p === '/404.html' ? '404' : p.split('/')[1] || 'index'}">
<a class="skip" href="${p}#main">Skip to content</a>
<div class="ticker" aria-label="Data status"><div class="wrap" id="ticker" tabindex="-1"><span><i class="pulse"></i>FMCSA public data</span><span>Built<b>${esc(longDate(BUILT))}</b></span><span>Natl vehicle OOS<b>${pct(NAT.vehicleOosRate)}</b></span><span>Natl driver OOS<b>${pct(NAT.driverOosRate)}</b></span></div></div>
<header class="site-header"><div class="wrap">
<a class="logo" href="/" aria-label="DOTDecoded home">DOT<span>Decoded</span></a>
<nav class="site-nav" aria-label="Main"><a href="/search.html">Search</a><a href="${STATES_HUB}"${cur('state')}>States</a><a href="/ranking.html"${cur('ranking')}>Rankings</a><a href="/compare.html">Compare</a><a href="/tools.html">Driver tools</a><a href="/learn.html">Learn</a></nav>
<form class="cmd" role="search" action="/search.html"><label class="sr-only" for="cmd-q">Search by company name, USDOT or MC number</label><span class="prompt" aria-hidden="true">&gt;</span><input id="cmd-q" name="q" autocomplete="off" placeholder="Name, USDOT or MC"><kbd aria-hidden="true" title="Press / to search">/</kbd></form>
<button class="theme-toggle" type="button"><i aria-hidden="true"></i><span>dark</span></button>
</div></header>
<main id="main" class="wrap post">
${crumbs ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([n, href], i) => (i === crumbs.length - 1 ? esc(n) : `<a href="${href}">${esc(n)}</a>`)).join(' › ')}</nav>` : ''}
<h1>${esc(h1)}</h1>
${body}
</main>
<footer class="site-footer"><div class="wrap">
<nav aria-label="Footer"><a href="/">Home</a><a href="/search.html">Search</a><a href="${STATES_HUB}">Trucking companies by state</a><a href="/ranking.html">Rankings</a><a href="/compare.html">Compare</a><a href="/check.html">Check a job offer</a><a href="/tools.html">Driver tools</a><a href="/saved.html">Saved companies</a><a href="/learn.html">Learn</a><a href="/about.html">How it works</a><a href="/about.html#sources">Data sources</a><a href="/about.html#privacy">Privacy</a><button class="linkish" type="button" id="cookie-settings">Cookie settings</button></nav>
<p>Built from public FMCSA data on data.transportation.gov. Not affiliated with the U.S. Department of Transportation. Always confirm a company's live record on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a>.</p>
<p id="built-at">Data built ${esc(longDate(BUILT))}, covering inspections and crashes from ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}.</p>
</div></footer>
<button class="btn lookup lookup-fab" type="button" aria-haspopup="dialog">Quick DOT lookup</button>
</body>
</html>
`;
  return noDash(html);
}

const article = (headline, description, p) => ({
  '@context': 'https://schema.org', '@type': 'Article', headline, description,
  datePublished: BUILT, dateModified: BUILT, mainEntityOfPage: `${ORIGIN}${p}`,
  author: { '@type': 'Organization', name: 'DOTDecoded', url: `${ORIGIN}/` },
  publisher: { '@type': 'Organization', name: 'DOTDecoded', url: `${ORIGIN}/` },
});
const itemList = (name, rows) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: Math.min(rows.length, 10),
  itemListElement: rows.slice(0, 10).map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: nice(r[R.name]) })),
});
const asOf = `<p class="src">Data as of ${esc(longDate(BUILT))}. Inspections and crashes from ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}. Source: FMCSA public data on data.transportation.gov. <a href="/about.html">How it works</a>.</p>`;
const sources = `<p class="src">Sources: ${Object.values(meta.sources).filter((s) => ['census', 'inspections', 'crashes', 'oosOrders'].some((k) => meta.sources[k] === s)).map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(', ')}. Crash counts include every reportable crash and do not show who was at fault. Trucks, drivers and miles are self-reported by each carrier on its MCS-150. Always confirm a company's live record on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a> before you sign on.</p>`;
const card = (h, inner, id) => `<section class="card"${id ? ` id="${id}"` : ''}><h2>${h}</h2>${inner}</section>`;

// ---------------------------------------------------------------- output
const out = [];      // [path, lastmod]
let bytes = 0;
const counts = { state: 0, ranking: 0, newWeek: 0, national: 0, city: 0, cityList: 0, hub: 0 };
function emit(p, html, kind, lastmod = BUILT) {
  const file = path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  bytes += Buffer.byteLength(html);
  if (kind) { counts[kind]++; out.push([p, lastmod]); }
}
for (const d of ['state', 'city', 'us', 'states']) fs.rmSync(path.join(SITE, d), { recursive: true, force: true });

// ---------------------------------------------------------------- titles for lists
const CARGO_NOUN = { 'general-freight': 'general freight', reefer: 'reefer', flatbed: 'flatbed', hazmat: 'hazmat', tanker: 'tanker', dump: 'dump truck and construction', 'dry-bulk': 'dry bulk', log: 'log and lumber', 'car-haulers': 'car hauling and tow-away', movers: 'moving', intermodal: 'intermodal container', livestock: 'livestock', grain: 'grain, feed and hay', produce: 'fresh produce', beverages: 'beverage', oilfield: 'oilfield equipment', garbage: 'garbage and refuse', passengers: 'bus and passenger' };
function listTitle(r, st) {
  const where = placeName(st);
  const fixed = {
    biggest: `Biggest trucking companies in ${where}`,
    safest: `Safest trucking companies in ${where}`,
    'safest-10-49': `Safest small trucking companies in ${where} (10 to 49 trucks)`,
    'safest-50-199': `Safest mid-size trucking companies in ${where} (50 to 199 trucks)`,
    'safest-200-plus': `Safest large trucking companies in ${where} (200+ trucks)`,
    'most-improved': `Most improved trucking companies in ${where}`,
    'miles-per-truck': `Trucking companies with the most miles per truck in ${where}`,
    'hazmat-safest': `Safest hazmat trucking companies in ${where}`,
    'bus-safest': `Safest bus and charter companies in ${where}`,
    intrastate: `Biggest trucking companies that stay in ${where}`,
    'intrastate-safest': `Safest trucking companies that stay in ${where}`,
  };
  if (fixed[r.slug]) return fixed[r.slug];
  if (r.slug.startsWith('cargo-')) {
    const k = r.slug.slice(6);
    return `Biggest ${CARGO_NOUN[k] || k.replace(/-/g, ' ')} companies in ${where}`;
  }
  return noDash(r.title.replace(new RegExp(` in ${st}$`), ` in ${where}`));
}

// ---------------------------------------------------------------- load everything
const states = meta.states.map((s) => s.st);
const heads = Object.fromEntries(states.map((st) => [st, read(path.join(DATA, 'states', `${st}.json`))]));
const rankFiles = new Map();
const rankingOf = (st, entry) => {
  const f = path.join(DATA, 'rankings', st, `${entry.file || entry.slug}.json`);
  if (!rankFiles.has(f)) rankFiles.set(f, read(f));
  const j = rankFiles.get(f);
  return j.lists && !j.rows ? j.lists[entry.slug] : j;
};
function citiesOf(st) {
  const dir = path.join(DATA, 'cities', st), m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir)) {
    if (!/^_[pb]\d+\.json$/.test(f) && !(heads[st].cityOwn || []).some((s) => f === `${s}.json`)) continue;
    const j = read(path.join(dir, f));
    if (j.cities && !j.summary) for (const [slug, c] of Object.entries(j.cities)) m.set(slug, c);
    else if (j.slug) m.set(j.slug, j);
  }
  return m;
}
const statePages = {};  // st -> { cities: [city objects with pages] }

// ---------------------------------------------------------------- shared place figures
const combined = (x) => (x.vi + x.di >= 5 ? (x.vo + x.do) / (x.vi + x.di) : null);
const rowSum = (rows) => rows.reduce((a, r) => ({ vi: a.vi + r[R.vi], vo: a.vo + r[R.vo], di: a.di + r[R.di], do: a.do + r[R.do] }), { vi: 0, vo: 0, di: 0, do: 0 });
const crashLine = (who, sum) => (sum.crashes
  ? `${who} were in ${plural(sum.crashes, 'reportable crash', 'reportable crashes')} over the same 24 months${sum.killed || sum.injured ? `, in which ${list3([sum.killed ? `${plural(sum.killed, 'person', 'people')} died` : '', sum.injured ? `${plural(sum.injured, 'person was', 'people were')} hurt` : ''].filter(Boolean))}` : ''}. Crash reports do not show who was at fault.`
  : `${who} had no reportable crashes over the same 24 months.`);
const tiles = (sum) => { const vr = rate(sum.vo, sum.vi), dr = rate(sum.do, sum.di); return `<div class="tiles"><div class="tile"><div class="label">Active carriers</div><div class="value">${int(sum.carriers)}</div></div><div class="tile"><div class="label">Inspections</div><div class="value">${int(sum.insp)}</div><div class="note">24 months</div></div>${vr != null ? `<div class="tile"><div class="label">Vehicle OOS</div><div class="value">${pct(vr)}</div><div class="note">national ${pct(NAT.vehicleOosRate)}</div></div>` : ''}${dr != null ? `<div class="tile"><div class="label">Driver OOS</div><div class="value">${pct(dr)}</div><div class="note">national ${pct(NAT.driverOosRate)}</div></div>` : ''}<div class="tile"><div class="label">Crashes</div><div class="value">${int(sum.crashes)}</div><div class="note">not a measure of fault</div></div></div>`; };
// Place comparison table: one row per place, the current one in bold.
function placeTable(caption, head, places, current) {
  const td = (x) => { const vr = rate(x.sum.vo, x.sum.vi), dr = rate(x.sum.do, x.sum.di); return `<td>${int(x.sum.carriers)}</td><td>${int(x.sum.insp)}</td><td>${vr != null ? pct(vr) : 'Too few'}</td><td>${dr != null ? pct(dr) : 'Too few'}</td><td>${int(x.sum.crashes)}</td>`; };
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th class="l">${head}</th><th>Carriers</th><th>Inspections</th><th>Vehicle OOS</th><th>Driver OOS</th><th>Crashes</th></tr></thead><tbody>\n${places.map((x) => `<tr><td class="name">${x.key === current ? `<b>${esc(x.name)}</b>` : x.href ? `<a href="${x.href}">${esc(x.name)}</a>` : esc(x.name)}</td>${td(x)}</tr>`).join('\n')}\n<tr><td class="name">United States</td><td>${int(meta.states.reduce((a, s) => a + s.carriers, 0))}</td><td>${int(NAT.totalInsp)}</td><td>${pct(NAT.vehicleOosRate)}</td><td>${pct(NAT.driverOosRate)}</td><td></td></tr>\n</tbody></table></div></div>`;
}

// ---------------------------------------------------------------- list selection (thresholds + near-duplicates)
/** Candidate lists -> the ones worth a page. items: [{ slug, rows, ... }]. Returns kept items; counts cuts. */
function pickLists(items, cuts) {
  const kept = [];
  const order = [...items].sort((a, b) => listRank(a.slug) - listRank(b.slug) || b.count - a.count);
  for (const it of order) {
    if (it.rows.length < MIN_ROWS) { cuts.short++; continue; }
    const dots = new Set(it.rows.map((r) => r[R.dot]));
    const dup = kept.find((k) => { let n = 0; for (const r of k.rows) if (dots.has(r[R.dot])) n++; return n / Math.min(dots.size, k.rows.length) >= DUP_OVERLAP; });
    if (dup) { cuts.dup++; it.dupOf = dup.slug; continue; }
    kept.push(it);
  }
  return kept;
}

// ---------------------------------------------------------------- list posts (state, national and city lists)
const RANK_ROWS = 25;
/**
 * One list post. it: { slug, kind, cols, rows, count, description, title }; place: { st, key, name, sum,
 * path(slug), hubPath, hubName, crumbs, live }. Place figures lead; the carrier table supports them.
 */
function listPost(it, place, siblings) {
  const { kind, rows } = it;
  const t = it.title;
  const p = place.path(it.slug);
  const listed = rowSum(rows);
  const where = place.name;
  const ps = [];
  if (kind === 'size' && it.count >= place.sum.carriers) ps.push(`${esc(place.noun)} has ${int(place.sum.carriers)} active carriers. The ${rows.length} biggest by reported trucks are below.`);
  else ps.push(`${int(it.count)} ${esc(place.noun)} ${it.count === 1 ? 'carrier qualifies' : 'carriers qualify'} for this list${kind === 'size' || kind === 'miles' ? `, out of ${int(place.sum.carriers)} active carriers` : `, out of ${int(place.sum.inspected)} that were inspected between ${WIN_FROM} and ${WIN_TO}`}. ${rows.length < it.count ? `The top ${rows.length} are below.` : 'All of them are below.'}`);
  const lc = combined(listed), pc = combined(place.sum), nc = (NAT.vehicleOos + NAT.driverOos) / (NAT.vehicleInsp + NAT.driverInsp);
  if (kind === 'improved') {
    const ix = Object.fromEntries(it.cols.map((c, i) => [c, i]));
    const pb = rows.reduce((a, r) => [a[0] + r[ix.priorOos], a[1] + r[ix.priorChecks], a[2] + r[ix.recentOos], a[3] + r[ix.recentChecks]], [0, 0, 0, 0]);
    ps.push(`Taken together, the ${rows.length} fleets listed went from ${pct(pb[0] / pb[1])} of checks ending out of service to ${pct(pb[2] / pb[3])}, over ${int(pb[1] + pb[3])} driver and vehicle checks.${pc != null ? ` The combined figure for all ${esc(place.noun)} carriers is ${pct(pc)}, and ${pct(nc)} nationally.` : ''}`);
  } else if (lc != null) {
    ps.push(`Together the ${rows.length} fleets listed had ${int(listed.vi + listed.di)} driver and vehicle checks, and ${pct(lc)} of them ended out of service. ${pc != null ? `For all ${esc(place.noun)} carriers the combined figure is ${pct(pc)}, and nationally ${pct(nc)}.` : `Nationally the combined figure is ${pct(nc)}.`}${(kind === 'size' || kind === 'miles') && place.sum.vi ? ` These fleets account for ${pct(listed.vi / place.sum.vi)} of the vehicle inspections of ${esc(place.noun)} carriers.` : ''}`);
  }
  if (kind === 'miles') {
    const ix = Object.fromEntries(it.cols.map((c, i) => [c, i]));
    const m = rows.map((r) => r[ix.milesPerTruck]).sort((a, b) => a - b);
    ps.push(`The fleets listed report between ${int(m[0])} and ${int(m[m.length - 1])} miles per truck a year.`);
  }
  ps.push(kind === 'safest' || kind === 'improved'
    ? 'A low out-of-service rate is a fact from roadside inspections, not a promise about any company. Read a company\'s full record before you sign on.'
    : 'Trucks, drivers and miles are what each carrier reports on its MCS-150 form. Sizes that cannot be real (more than 20 trucks per driver, or 1,000+ trucks never inspected) are left out.');
  const desc = noDash(`${t} (${YEAR}): ${it.count === rows.length ? `all ${rows.length}` : `the top ${rows.length} of ${int(it.count)}`} qualifying carriers${lc != null ? `, ${pct(lc)} of their inspections out of service vs ${pc != null ? `${pct(pc)} for all of ${where}` : `${pct(nc)} nationally`}` : ''}. FMCSA data, ${WIN_FROM} to ${WIN_TO}.`);
  const others = siblings.filter((x) => x.slug !== it.slug).map((x) => `<li><a href="${place.path(x.slug)}">${esc(x.title)}</a></li>`).join('');
  const body = `${asOf}
<div class="prose">
<p class="lede">${esc(noDash(it.description || ''))}</p>
${ps.map((x) => `<p>${x}</p>`).join('\n')}
</div>
${card(rows.length < it.count ? `Top ${rows.length}` : `All ${rows.length}`, table(rows, columns(kind, it.cols, { city: place.showCity }), t) + (place.live ? `<p class="tbl-foot"><a href="${place.live(it.slug)}">Sort and filter the full list</a></p>` : ''))}
${place.hubPath ? `<p><a href="${place.hubPath}">${esc(place.hubName)}</a>${it.twin ? ` · <a href="${it.twin}">The same list for the whole US</a>` : ''}</p>` : ''}
${others ? card(`More lists for ${esc(where)}`, `<ul class="linklist lists-one-col">${others}</ul>`) : ''}
${sources}`;
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, crumbs: [...place.crumbs, [t]], body, nav: 'ranking',
    jsonld: [article(`${t} (${YEAR})`, desc, p), itemList(t, rows)] });
}

/** A state's (or the nation's) ranking lists as candidates for pages. */
function stateLists(st, head) {
  return (head.rankings || []).filter((e) => e.count).map((e) => {
    const r = rankingOf(st, e);
    if (!r || !r.rows) return null;
    const kind = r.kind || e.kind;
    const rows = (kind === 'size' || kind === 'miles' ? r.rows.filter(fine) : r.rows).slice(0, RANK_ROWS);
    return { slug: e.slug, kind, cols: r.cols, rows, count: e.count, description: r.description || e.description, title: listTitle(e, st), group: e.group };
  }).filter(Boolean);
}

// ---------------------------------------------------------------- new companies this week (state post)
const NEW_MIN = MIN_ROWS; // at least this many registrations in the week, else no post that week
function newPost(st, s, hubName) {
  const f = path.join(DATA, 'states', `${st}-new.json`);
  if (!fs.existsSync(f)) return null;
  const n = read(f);
  const ix = Object.fromEntries(n.cols.map((c, i) => [c, i]));
  const week = n.rows.filter((r) => r[ix.added] > n.from.week);
  if (week.length < NEW_MIN) { cut.newThin++; return null; }
  const where = placeName(st), p = `${statePagePath(st)}new-this-week/`;
  const t = `New trucking companies in ${where} this week`;
  const inter = week.filter((r) => r[ix.operation] === 'A').length;
  const intra = week.filter((r) => r[ix.operation] === 'B' || r[ix.operation] === 'C').length;
  const byCity = {};
  for (const r of week) byCity[r[ix.city]] = (byCity[r[ix.city]] || 0) + 1;
  const topCities = Object.entries(byCity).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).filter(([, k]) => k >= 2).slice(0, 3);
  const cargoLabel = Object.fromEntries(meta.cargo.map((k) => [k.slug, k.label.replace(/ \(.*\)$/, '')]));
  const byCargo = {};
  for (const r of week) for (const k of r[ix.cargo]) byCargo[k] = (byCargo[k] || 0) + 1;
  const topCargo = Object.entries(byCargo).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const solo = week.filter((r) => r[ix.powerUnits] != null && r[ix.powerUnits] <= 1).length;
  const ps = [
    `FMCSA added ${plural(week.length, 'new carrier')} based in ${esc(where)} to its company census in the 7 days to ${esc(longDate(n.asOf))}, and ${int(n.rows.length)} in the last 30 days. ${esc(where)} has ${int(s.summary.carriers)} active carriers in all.`,
    `${int(inter)} of this week's registrations are interstate (they may haul across state lines) and ${int(intra)} say they will stay in ${esc(where)}. ${int(solo)} report one truck or none.`,
  ];
  if (topCities.length) ps.push(`The most new registrations came from ${list3(topCities.map(([c, k]) => `${esc(nice(c))} (${k})`))}.`);
  if (topCargo.length) ps.push(`The cargo boxes ticked most often are ${list3(topCargo.map(([k, c]) => `${esc((cargoLabel[k] || k).toLowerCase())} (${c})`))}.`);
  const inspected = week.filter((r) => r[ix.inspections] > 0).length;
  ps.push(`A new USDOT number is a registration, not proof the company is running trucks yet. ${inspected ? `${plural(inspected, 'of them has', 'of them have')} a roadside inspection on record so far.` : 'None of them has a roadside inspection on record yet.'} The census can lag a few days.`);
  const rows = week.slice(0, 50);
  const body = `${asOf}
<div class="prose">${ps.map((x) => `<p>${x}</p>`).join('\n')}</div>
${card(rows.length < week.length ? `Newest ${rows.length} of ${week.length}` : `All ${week.length}, newest first`, `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(t)}</caption><thead><tr><th class="l">Added</th><th class="l">Carrier</th><th>Trucks</th><th class="l">Operation</th></tr></thead><tbody>\n${rows.map((r) => `<tr><td class="l">${esc(longDate(r[ix.added]))}</td><td class="name"><a href="/carrier.html?dot=${r[ix.dot]}">${esc(nice(r[ix.name]))}</a><br><small>USDOT ${r[ix.dot]}, ${esc(nice(r[ix.city]))}</small></td><td>${r[ix.powerUnits] == null ? 'Unclear' : int(r[ix.powerUnits])}</td><td class="l">${r[ix.operation] === 'A' ? 'Interstate' : r[ix.operation] ? `Stays in ${esc(st)}` : 'Not given'}</td></tr>`).join('\n')}\n</tbody></table></div></div><p class="tbl-foot"><a href="/new.html?st=${st}&amp;span=month">The last 30 days</a></p>`)}
<p><a href="${statePagePath(st)}">${esc(hubName)}</a></p>
${sources}`;
  const desc = noDash(`${t}: ${week.length} carriers registered with FMCSA in the 7 days to ${longDate(n.asOf)}, ${inter} interstate and ${intra} intrastate${topCities.length ? `, most in ${nice(topCities[0][0])}` : ''}.`);
  const html = page({ path: p, title: `${t} | DOTDecoded`, description: desc, h1: t, crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], ['New this week']], body, nav: 'state', jsonld: [article(t, desc, p)] });
  return { p, html, lastmod: `${n.latestAdded.slice(0, 4)}-${n.latestAdded.slice(4, 6)}-${n.latestAdded.slice(6, 8)}`, title: t };
}

// ---------------------------------------------------------------- city hub + city lists
const CITY_PREVIEW = 10;
function cityLists(st, c) {
  const items = [];
  const safest = (c.safest || []).slice(0, RANK_ROWS);
  const city = nice(c.name);
  items.push({ slug: 'safest', kind: 'safest', cols: c.cols, rows: safest, count: (c.safest || []).length, title: `Safest trucking companies in ${city}, ${st}`,
    description: `Lowest combined out-of-service rate over 24 months. Only fleets with at least ${SAFE.minPowerUnits} trucks, at least ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections, no Unsatisfactory rating and no active out-of-service order. Bus and charter companies are not included.` });
  const big = (c.biggest || []).filter(fine);
  items.push({ slug: 'biggest', kind: 'size', cols: c.cols, rows: big.slice(0, RANK_ROWS), count: c.truncated ? c.summary.carriers : big.length, title: `Biggest trucking companies in ${city}, ${st}`,
    description: 'Ranked by power units (trucks and tractors) reported on the carrier\'s MCS-150.' });
  return items;
}

function cityHub(st, c, ctx, lists) {
  const sum = c.summary, where = placeName(st), city = nice(c.name);
  const p = cityPagePath(st, c.slug);
  const t = `Trucking companies in ${city}, ${st}`;
  const vr = rate(sum.vo, sum.vi), dr = rate(sum.do, sum.di);
  const sv = rate(ctx.sum.vo, ctx.sum.vi);
  const peers = ctx.cities;                          // every city page in the state, biggest first
  const rated = peers.filter((x) => rate(x.summary.vo, x.summary.vi) != null).sort((a, b) => rate(a.summary.vo, a.summary.vi) - rate(b.summary.vo, b.summary.vi));
  const pos = rated.findIndex((x) => x.slug === c.slug) + 1;
  const ps = [];
  ps.push(`${city} is home to ${plural(sum.carriers, 'active trucking or bus company', 'active trucking and bus companies')} registered with FMCSA, ${pct(sum.carriers / ctx.sum.carriers)} of all carriers based in ${esc(where)}. Between ${WIN_FROM} and ${WIN_TO}, inspectors checked ${int(sum.inspected)} of them at the roadside, ${plural(sum.insp, 'inspection')} in all.`);
  if (vr != null) ps.push(`Vehicles from ${city} carriers were put out of service in ${pct(vr)} of ${int(sum.vi)} vehicle inspections, ${cmp(vr, NAT.vehicleOosRate)} the national ${pct(NAT.vehicleOosRate)}${sv != null ? ` and ${cmp(vr, sv)} the ${esc(where)} rate of ${pct(sv)}` : ''}.${dr != null ? ` Drivers were put out of service in ${pct(dr)} of ${int(sum.di)} driver inspections (${esc(where)}: ${pct(rate(ctx.sum.do, ctx.sum.di))}, national: ${pct(NAT.driverOosRate)}).` : ''}`);
  if (pos && rated.length >= 3) ps.push(`Of the ${rated.length} ${esc(where)} cities with a page on this site, ${city} has the ${pos === 1 ? 'lowest' : pos === rated.length ? 'highest' : `${ordinal(pos)} lowest`} vehicle out-of-service rate. The lowest is ${pos === 1 ? city : `<a href="${cityPagePath(st, rated[0].slug)}">${esc(nice(rated[0].name))}</a>`} (${pct(rate(rated[0].summary.vo, rated[0].summary.vi))}) and the highest ${pos === rated.length ? city : `<a href="${cityPagePath(st, rated[rated.length - 1].slug)}">${esc(nice(rated[rated.length - 1].name))}</a>`} (${pct(rate(rated[rated.length - 1].summary.vo, rated[rated.length - 1].summary.vi))}).`);
  ps.push(crashLine(`${city} carriers`, sum) + (sum.crashes && ctx.sum.crashes ? ` That is ${pct(sum.crashes / ctx.sum.crashes)} of the crashes of ${esc(where)} carriers, from ${pct(sum.carriers / ctx.sum.carriers)} of its carriers.` : ''));
  const cargo = (c.cargo || []).filter((k) => k.carriers).sort((a, b) => b.carriers - a.carriers);
  if (cargo.length >= 3) ps.push(`The cargo ${city} carriers list most often is ${esc(cargo[0].label.replace(/ \(.*\)$/, '').toLowerCase())} (${int(cargo[0].carriers)}), then ${esc(cargo[1].label.replace(/ \(.*\)$/, '').toLowerCase())} (${int(cargo[1].carriers)}) and ${esc(cargo[2].label.replace(/ \(.*\)$/, '').toLowerCase())} (${int(cargo[2].carriers)}).`);
  const nSafe = (c.safest || []).length;
  ps.push(nSafe ? `${plural(nSafe, `${city} fleet meets`, `${city} fleets meet`)} the minimums for a safety ranking (${SAFE.minPowerUnits}+ trucks, ${SAFE.minDriverInsp}+ driver and ${SAFE.minVehicleInsp}+ vehicle inspections, no Unsatisfactory rating, no out-of-service order).` : `No ${city} fleet meets the minimums for a safety ranking yet (${SAFE.minPowerUnits}+ trucks and ${SAFE.minDriverInsp}+ driver and vehicle inspections).`);
  // Compare with the state's biggest cities (and this one, if it is not among them).
  const cmpCities = peers.slice(0, 10);
  if (!cmpCities.some((x) => x.slug === c.slug)) cmpCities.push(c);
  const placeRows = cmpCities.map((x) => ({ key: x.slug, name: nice(x.name), sum: x.summary, href: cityPagePath(st, x.slug) }));
  placeRows.push({ key: st, name: where, sum: ctx.sum, href: statePagePath(st) });
  const byName = Object.fromEntries(lists.map((l) => [l.slug, l]));
  const preview = (l, kind) => card(esc(l.title), table(l.rows.slice(0, CITY_PREVIEW), columns(kind, l.cols, { city: false }), l.title)
    + (l.slug === 'biggest' ? `<p class="tbl-foot"><a href="/city.html?st=${st}&amp;city=${c.slug}&amp;live=1">Sort, filter by cargo and see more ${esc(city)} carriers</a></p>` : `<p class="tbl-foot"><a href="${cityPagePath(st, c.slug)}${l.slug}/">See the ${l.rows.length < l.count ? `top ${l.rows.length}` : 'full list'}</a></p>`));
  const desc = noDash(`${t} (${YEAR}): ${int(sum.carriers)} carriers, ${int(sum.insp)} roadside inspections${vr != null ? `, ${pct(vr)} vehicle out-of-service rate vs ${sv != null ? `${pct(sv)} in ${where}` : `${pct(NAT.vehicleOosRate)} nationally`}` : ''}, ${int(sum.crashes)} crashes. FMCSA data.`);
  const near = peers.filter((x) => x.slug !== c.slug && !cmpCities.includes(x)).slice(0, 12);
  const body = `${asOf}
${tiles(sum)}
<div class="prose">${ps.map((x) => `<p>${x}</p>`).join('\n')}</div>
${card(`${esc(city)} vs other ${esc(where)} cities`, `<p class="muted">The ${esc(where)} cities with the most carriers. Out-of-service rates are the share of inspections that ended with the vehicle or driver taken off the road.</p>` + placeTable(`${city} compared with other ${where} cities`, 'City', placeRows, c.slug))}
${byName.safest ? preview(byName.safest, 'safest') : nSafe ? card(`Safest trucking companies in ${esc(city)}`, table(c.safest, columns('safest', c.cols, { city: false }), `Safest trucking companies in ${city}`)) : ''}
${byName.biggest ? preview(byName.biggest, 'size') : ''}
${cargo.length ? card(`What ${esc(city)} carriers haul`, `<p class="muted">Carriers ticking each cargo box on their MCS-150. One carrier can tick several. <a href="/city.html?st=${st}&amp;city=${c.slug}&amp;live=1">Carriers by cargo</a>.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Carriers by cargo in ${esc(city)}</caption><thead><tr><th class="l">Cargo</th><th>Carriers</th></tr></thead><tbody>${cargo.map((k) => `<tr><td class="l">${esc(noDash(k.label))}</td><td>${int(k.carriers)}</td></tr>`).join('')}</tbody></table></div></div>`) : ''}
${card(`More in ${esc(where)}`, `<p><a href="${statePagePath(st)}">${esc(ctx.hubName)}</a></p>${near.length ? `<ul class="linklist">${near.map((x) => `<li><a href="${cityPagePath(st, x.slug)}">${esc(nice(x.name))} <span>${int(x.summary.carriers)}</span></a></li>`).join('')}</ul>` : ''}`)}
${sources}`;
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`,
    crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city]], body, jsonld: [article(`${t} (${YEAR})`, desc, p)] });
}

// ---------------------------------------------------------------- state hubs
function stateHub(st, s, cities, lists, extra, stateRank) {
  const where = placeName(st), sum = s.summary;
  const p = statePagePath(st);
  const byName = Object.fromEntries(lists.map((l) => [l.slug, l]));
  const best = !!byName.safest;
  const t = best ? `Best trucking companies in ${where}` : `Trucking companies in ${where}`;
  const vr = rate(sum.vo, sum.vi), dr = rate(sum.do, sum.di);
  const ps = [];
  ps.push(`${esc(where)} has ${plural(sum.carriers, 'active trucking or bus company', 'active trucking and bus companies')} registered with FMCSA. Between ${WIN_FROM} and ${WIN_TO}, inspectors checked ${int(sum.inspected)} of them at the roadside, ${plural(sum.insp, 'inspection')} in all.`);
  if (vr != null) ps.push(`Vehicles were put out of service in ${pct(vr)} of ${esc(where)}'s ${int(sum.vi)} vehicle inspections, ${cmp(vr, NAT.vehicleOosRate)} the national rate of ${pct(NAT.vehicleOosRate)}.${dr != null ? ` Drivers were put out of service in ${pct(dr)} of driver inspections, ${cmp(dr, NAT.driverOosRate)} the national ${pct(NAT.driverOosRate)}.` : ''}${stateRank.pos ? ` That is the ${stateRank.pos === 1 ? 'lowest' : `${ordinal(stateRank.pos)} lowest`} vehicle out-of-service rate of the ${stateRank.of} states and territories we cover.` : ''}`);
  const nb = (NEIGHBORS[st] || '').split(' ').filter((x) => x && heads[x] && heads[x].summary);
  if (nb.length && vr != null) {
    const lower = nb.filter((x) => rate(heads[x].summary.vo, heads[x].summary.vi) > vr).map(placeName);
    const higher = nb.filter((x) => rate(heads[x].summary.vo, heads[x].summary.vi) < vr).map(placeName);
    ps.push(`Next to its neighbours, ${esc(where)}'s vehicle out-of-service rate is ${lower.length && higher.length ? `lower than ${list3(lower)} and higher than ${list3(higher)}` : lower.length ? `lower than all of them (${list3(lower)})` : `higher than all of them (${list3(higher)})`}.`);
  }
  ps.push(crashLine(`Carriers based in ${esc(where)}`, sum));
  const rc = cities.filter((x) => rate(x.summary.vo, x.summary.vi) != null).sort((a, b) => rate(a.summary.vo, a.summary.vi) - rate(b.summary.vo, b.summary.vi));
  if (cities.length >= 3) ps.push(`The cities with the most carriers are ${list3(cities.slice(0, 3).map((c) => `<a href="${cityPagePath(st, c.slug)}">${esc(nice(c.name))}</a> (${int(c.summary.carriers)})`))}. Among the ${rc.length} ${esc(where)} cities with a page here, carriers from <a href="${cityPagePath(st, rc[0].slug)}">${esc(nice(rc[0].name))}</a> have the lowest vehicle out-of-service rate (${pct(rate(rc[0].summary.vo, rc[0].summary.vi))}) and those from <a href="${cityPagePath(st, rc[rc.length - 1].slug)}">${esc(nice(rc[rc.length - 1].name))}</a> the highest (${pct(rate(rc[rc.length - 1].summary.vo, rc[rc.length - 1].summary.vi))}).`);
  const rated = (s.ratings.S || 0) + (s.ratings.C || 0) + (s.ratings.U || 0);
  if (rated) ps.push(`FMCSA has given ${plural(rated, `${where} carrier`)} a safety rating: ${int(s.ratings.S || 0)} Satisfactory, ${int(s.ratings.C || 0)} Conditional and ${int(s.ratings.U || 0)} Unsatisfactory. Most carriers are never rated, because FMCSA only rates the ones it audits.`);
  ps.push(best ? `${plural(byName.safest.count, `${where} fleet qualifies`, `${where} fleets qualify`)} for our safety ranking.` : `Fewer than ${MIN_ROWS} ${esc(where)} fleets meet the minimums for a safety ranking, so there is no safest list here. We would rather show nothing than rank on too few inspections.`);
  const desc = noDash(`${t} (${YEAR}): ${int(sum.carriers)} carriers, ${int(sum.insp)} roadside inspections${vr != null ? `, ${pct(vr)} vehicle out-of-service rate (national ${pct(NAT.vehicleOosRate)})` : ''}${stateRank.pos ? `, ${ordinal(stateRank.pos)} lowest of ${stateRank.of}` : ''}. Safest and biggest fleets and ${cities.length} cities.`);
  const nbRows = [st, ...nb].map((x) => ({ key: x, name: placeName(x), sum: heads[x].summary, href: statePagesBuilt.has(x) ? statePagePath(x) : null }));
  const cityRows = cities.slice(0, 15).map((c) => ({ key: c.slug, name: nice(c.name), sum: c.summary, href: cityPagePath(st, c.slug) }));
  const GROUPS = [['safety', 'Safety lists'], ['work', 'By kind of work'], ['size', 'Size and miles'], ['cargo', 'Biggest fleets by cargo']];
  const linksHtml = GROUPS.map(([g, label]) => {
    const items = lists.filter((r) => r.group === g);
    return items.length ? `<h3>${label}</h3><ul class="linklist lists-one-col">${items.map((r) => `<li><a href="${rankingPagePath(st, r.slug)}">${esc(r.title)} <span>${int(r.count)}</span></a></li>`).join('')}</ul>` : '';
  }).join('') + (extra ? `<h3>New companies</h3><ul class="linklist lists-one-col"><li><a href="${extra.p}">${esc(extra.title)}</a></li></ul>` : '');
  const body = `${asOf}
${tiles(sum)}
<div class="prose">${ps.map((x) => `<p>${x}</p>`).join('\n')}
${best ? `<p><b>How we pick the best.</b> "Best" here means the lowest combined out-of-service rate over 24 months of roadside inspections. A fleet only qualifies with at least ${SAFE.minPowerUnits} trucks, ${SAFE.minDriverInsp} driver inspections and ${SAFE.minVehicleInsp} vehicle inspections, no Unsatisfactory rating and no active out-of-service order. Bus and charter companies are listed separately. It is a fact from public records, not a verdict on any company. <a href="/about.html">The full method</a>.</p>` : ''}</div>
${nb.length ? card(`${esc(where)} vs neighbouring states`, placeTable(`${where} compared with neighbouring states`, 'State', nbRows, st)) : ''}
${cityRows.length ? card(`${esc(where)} cities compared`, `<p class="muted">The ${cityRows.length} cities with the most carriers.</p>` + placeTable(`${where} cities compared`, 'City', cityRows, null)) : ''}
${best ? card(`Safest trucking companies in ${esc(where)}`, table(byName.safest.rows.slice(0, 10), columns('safest', byName.safest.cols), byName.safest.title) + `<p class="tbl-foot"><a href="${rankingPagePath(st, 'safest')}">See the top ${byName.safest.rows.length}</a></p>`) : ''}
${byName.biggest ? card(`Biggest trucking companies in ${esc(where)}`, table(byName.biggest.rows.slice(0, 10), columns('size', byName.biggest.cols), byName.biggest.title) + `<p class="tbl-foot"><a href="${rankingPagePath(st, 'biggest')}">See the top ${byName.biggest.rows.length}</a></p>`) : ''}
${linksHtml ? card(`${esc(where)} lists`, linksHtml, 'rankings') : ''}
${cities.length ? card(`Trucking companies by city in ${esc(where)}`, `<p class="muted">Cities with at least ${CITY_PAGE_MIN.carriers} carriers, ${CITY_PAGE_MIN.inspected} of them inspected and ${CITY_PAGE_MIN.insp} inspections in 24 months. <a href="/state.html?st=${st}&amp;live=1">Charts and every city</a>.</p><ul class="linklist">${cities.map((c) => `<li><a href="${cityPagePath(st, c.slug)}">${esc(nice(c.name))} <span>${int(c.summary.carriers)}</span></a></li>`).join('')}</ul>`, 'cities') : `<p><a href="/state.html?st=${st}&amp;live=1">Charts and every city in ${esc(where)}</a></p>`}
${card('Fleet sizes', `<p class="muted">Carriers by number of trucks. Most are one-truck owner-operators.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(where)} carriers by fleet size</caption><thead><tr><th class="l">Trucks</th><th>Carriers</th></tr></thead><tbody>${s.sizes.map((x) => `<tr><td class="l">${esc(noDash(x.label))}</td><td>${int(x.carriers)}</td></tr>`).join('')}</tbody></table></div></div>`)}
<p><a href="/violations.html?st=${st}">What inspectors write up in ${esc(where)}</a></p>
${sources}`;
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`,
    crumbs: [['Home', '/'], ['States', STATES_HUB], [where]], body,
    jsonld: [article(`${t} (${YEAR})`, desc, p), ...(best ? [itemList(byName.safest.title, byName.safest.rows.slice(0, 10))] : [])] });
}

// ---------------------------------------------------------------- build
const usHead = fs.existsSync(path.join(DATA, 'states', 'US.json')) ? read(path.join(DATA, 'states', 'US.json')) : null;
const natAll = usHead ? stateLists('US', usHead) : [];
const natCuts = { short: 0, dup: 0 };
const natLists = pickLists(natAll, natCuts);
const natSlugs = new Set(natLists.map((l) => l.slug));
cut.natShort = natCuts.short; cut.natDup = natCuts.dup;

// Which states get a page (decided first, so neighbour tables only link to pages that exist).
const statePagesBuilt = new Set(states.filter((st) => {
  const s = heads[st];
  if (!s || !s.summary) return false;
  if (s.summary.carriers < STATE_MIN.carriers || s.summary.insp < STATE_MIN.insp) { cut.stateThin++; return false; }
  return true;
}));
const vrOf = (st) => rate(heads[st].summary.vo, heads[st].summary.vi);
const ranked = [...statePagesBuilt].filter((st) => vrOf(st) != null).sort((a, b) => vrOf(a) - vrOf(b));
const hubNames = {};
const dupLog = [];

for (const st of states) {
  if (!statePagesBuilt.has(st)) continue;
  const s = heads[st];
  const where = placeName(st);
  const all = citiesOf(st);
  const candidates = [...all.values()].filter((c) => {
    if (cityHasPage(c.summary)) return true;
    cut.cityThin++; return false;
  });
  const cuts = { short: 0, dup: 0 };
  const lists = pickLists(stateLists(st, s), cuts).sort((a, b) => listRank(a.slug) - listRank(b.slug) || b.count - a.count);
  cut.rankShort += cuts.short; cut.rankDup += cuts.dup;
  for (const l of lists) if (natSlugs.has(l.slug)) l.twin = rankingPagePath('US', l.slug);
  const hubName = lists.some((l) => l.slug === 'safest') ? `Best trucking companies in ${where}` : `Trucking companies in ${where}`;
  hubNames[st] = hubName;
  // Cities: each needs a biggest-fleet table of at least MIN_ROWS rows to be worth a page.
  const cityData = [];
  for (const c of candidates) {
    const cl = cityLists(st, c);
    const cc = { short: 0, dup: 0 };
    const keep = pickLists(cl, cc);
    if (!keep.some((l) => l.slug === 'biggest')) { cut.cityShort++; continue; }
    // The biggest fleets sit on the city page itself; only the safest list is a post of its own.
    cut.cityListShort += cc.short; cut.cityListDup += cc.dup;
    cityData.push([c, keep]);
  }
  const cities = cityData.map(([c]) => c).sort((a, b) => b.summary.carriers - a.summary.carriers || a.slug.localeCompare(b.slug));
  const extra = newPost(st, s, hubName);
  emit(statePagePath(st), stateHub(st, s, cities, lists, extra, { pos: ranked.indexOf(st) + 1, of: ranked.length }), 'state');
  const place = {
    st, name: where, noun: where, sum: s.summary, showCity: true, path: (slug) => rankingPagePath(st, slug),
    hubPath: statePagePath(st), hubName, crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)]],
    live: (slug) => `/ranking.html?st=${st}&amp;r=${slug}&amp;live=1`,
  };
  for (const l of lists) emit(rankingPagePath(st, l.slug), listPost(l, place, lists), 'ranking');
  if (extra) emit(extra.p, extra.html, 'newWeek', extra.lastmod);
  const ctx = { sum: s.summary, cities, hubName };
  for (const [c, keep] of cityData) {
    const city = nice(c.name);
    emit(cityPagePath(st, c.slug), cityHub(st, c, ctx, keep), 'city');
    const cplace = {
      st, name: `${city}, ${st}`, noun: city, sum: c.summary, showCity: false, path: (slug) => `${cityPagePath(st, c.slug)}${slug}/`,
      hubPath: cityPagePath(st, c.slug), hubName: `Trucking companies in ${city}, ${st}`,
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city, cityPagePath(st, c.slug)]],
      live: () => `/city.html?st=${st}&amp;city=${c.slug}&amp;live=1`,
    };
    for (const l of keep) if (l.slug !== 'biggest') emit(cplace.path(l.slug), listPost(l, cplace, keep.filter((x) => x.slug !== 'biggest')), 'cityList');
  }
  statePages[st] = { cities };
}
if (usHead) {
  heads.US = usHead;
  const place = {
    st: 'US', name: 'the United States', noun: 'US', sum: { ...NAT, carriers: meta.states.reduce((a, s) => a + s.carriers, 0), inspected: states.reduce((a, st) => a + (heads[st]?.summary?.inspected || 0), 0), vi: NAT.vehicleInsp, vo: NAT.vehicleOos, di: NAT.driverInsp, do: NAT.driverOos },
    showCity: true, path: (slug) => rankingPagePath('US', slug), hubPath: STATES_HUB, hubName: 'Trucking companies by state',
    crumbs: [['Home', '/'], ['States', STATES_HUB]], live: (slug) => `/ranking.html?st=US&amp;r=${slug}&amp;live=1`,
  };
  for (const l of natLists) { l.title = listTitle(l, 'US'); emit(rankingPagePath('US', l.slug), listPost(l, place, natLists), 'national'); }
}

// States hub
{
  const p = STATES_HUB;
  const rows = states.filter((st) => heads[st]?.summary).map((st) => {
    const s = heads[st].summary, vr = rate(s.vo, s.vi);
    return `<tr><td class="name">${statePagesBuilt.has(st) ? `<a href="${statePagePath(st)}">${esc(placeName(st))}</a>` : esc(placeName(st))}</td><td>${int(s.carriers)}</td><td>${int(s.insp)}</td><td>${vr != null ? pct(vr) : 'Too few'}</td><td>${int(statePages[st]?.cities.length || 0)}</td></tr>`;
  }).join('\n');
  const t = 'Best trucking companies by state';
  const lo = ranked[0], hi = ranked[ranked.length - 1];
  const desc = `Trucking companies in ${statePagesBuilt.size} US states and territories: safest and biggest fleets, out-of-service rates and city lists, from FMCSA public data (${YEAR}).`;
  const body = `${asOf}
<div class="prose"><p>Pick a state to see how its trucking companies do at roadside inspections, how it compares with its neighbours, its cities, and its safest and biggest fleets. Nationally, vehicles were put out of service in ${pct(NAT.vehicleOosRate)} of ${int(NAT.vehicleInsp)} vehicle inspections and drivers in ${pct(NAT.driverOosRate)} of ${int(NAT.driverInsp)} driver inspections between ${WIN_FROM} and ${WIN_TO}.</p>
${lo && hi ? `<p>The lowest vehicle out-of-service rate is in <a href="${statePagePath(lo)}">${esc(placeName(lo))}</a> (${pct(vrOf(lo))}) and the highest in <a href="${statePagePath(hi)}">${esc(placeName(hi))}</a> (${pct(vrOf(hi))}).</p>` : ''}</div>
${card('States and territories', `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Trucking companies by state</caption><thead><tr><th class="l">State</th><th>Carriers</th><th>Inspections</th><th>Vehicle OOS</th><th>City pages</th></tr></thead><tbody>\n${rows}\n</tbody></table></div></div>`)}
${natLists.length ? card('National lists', `<ul class="linklist lists-one-col">${natLists.map((e) => `<li><a href="${rankingPagePath('US', e.slug)}">${esc(e.title)} <span>${int(e.count)}</span></a></li>`).join('')}</ul>`) : ''}
${sources}`;
  emit(p, page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, crumbs: [['Home', '/'], ['States']], body, jsonld: [article(t, desc, p)] }), 'hub');
}

// 404 (GitHub Pages serves it for any missing path)
emit('/404.html', page({ path: '/404.html', title: 'Page not found | DOTDecoded', description: 'This page does not exist on DOTDecoded.', h1: 'Page not found', noindex: true, nav: '',
  body: `<div class="prose"><p>There is no page at this address. It may have moved when we gave every state and city its own page.</p>
<p>Try <a href="${STATES_HUB}">trucking companies by state</a>, a <a href="/search.html">company search</a> by name, USDOT or MC number, or the <a href="/">home page</a>.</p></div>` }));

fs.writeFileSync(path.join(SITE, 'pages.json'), JSON.stringify({ builtAt: meta.builtAt, pages: out }));
console.log(`pages: ${JSON.stringify(counts)}, total ${out.length} + 404; ${(bytes / 1e6).toFixed(1)} MB`);
console.log(`cut: ${JSON.stringify(cut)}`);
