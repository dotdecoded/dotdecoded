#!/usr/bin/env node
// Checks the built site before it is published. Fails (exit 1) on any problem.
// Usage: node scripts/check-pages.mjs <siteDir> [origin]   (run after build-fixed, build-pages, build-sitemaps)
// - every generated page: unique title and description, a self canonical, JSON-LD blocks that parse and
//   include the types its kind needs (FAQPage questions must be visible on the page), no em or en dashes
// - every page (generated and fixed): every internal link resolves to a file in the site (and a #fragment into a
//   generated page to an id on it), and no link the site writes points at an old .html address
// - every page (generated and fixed): every data table in a .table-wrap sorts and gets the sticky header,
//   i.e. <table ... data-sort>, a <button> in every header cell, the wrap focusable with a label, and the
//   page loads a module that imports assets/js/core.js (which loads sortable.js and sticky-head.js)
// - every page that uses assets (scripts/stamp.mjs): every /assets/ src and href carries ?v=<content hash>
//   of a file that exists, and the page has the version meta and an import map whose stamped URLs match
//   every importable file under assets/ (skipped when checking the repo folder itself, which is unstamped)
// - no page (generated or fixed) loads Google's tag scripts: analytics is the light sender assets/js/ga.js
// - sitemap.xml lists only pages that exist and are indexable
// - old-name stubs (scripts/legacy-stubs.mjs): noindex,follow, the right canonical, the link list (state hubs, /states/), links
//   resolve; the first site's query pages (city.html, state.html, ...) load assets/js/legacy.js
// - blog layer (scripts/blog.mjs): the older index pages /blog/page/N/ are noindex, never in the sitemap, and their
//   links resolve; /feed.xml is RSS 2.0 whose items link to indexable posts, with dates no later than the build
import fs from 'node:fs';
import path from 'node:path';
import { FIXED } from './routes.mjs';
import { BADGE_PILL } from '../assets/js/badge-rule.js';
import { LEGACY_VIEWS, STATES_HUB } from '../assets/js/paths.js';
import { fileURLToPath } from 'node:url';
import { assetStamps, moduleGraph, pageModules } from './stamp.mjs';
import { TOW_NOTE } from './towing.mjs';

const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = (process.argv[3] || 'https://dotdecoded.com').replace(/\/+$/, '');
const { pages, kinds } = JSON.parse(fs.readFileSync(path.join(SITE, 'pages.json'), 'utf8'));
const NEED = {
  home: ['WebSite', 'Article', 'Dataset', 'FAQPage'],
  state: ['Article', 'BreadcrumbList', 'FAQPage', 'Dataset', 'ItemList'],
  ranking: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  national: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  cityList: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  city: ['Article', 'BreadcrumbList', 'FAQPage'],
  newWeek: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  newUs: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  revokedWeek: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  revokedUs: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  hub: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schools: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schoolsCity: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schoolsHub: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  question: ['BlogPosting', 'BreadcrumbList', 'FAQPage'],
  blog: ['Blog', 'BreadcrumbList'],
  blogTopic: ['CollectionPage', 'BreadcrumbList', 'ItemList'],
  cityCargo: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  towingUs: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  towing: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  towingCity: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  crash: ['Article', 'BreadcrumbList', 'FAQPage', 'Dataset', 'ItemList'],
  crashCounty: ['Article', 'BreadcrumbList', 'FAQPage', 'Dataset'],
  crashUs: ['Article', 'BreadcrumbList', 'FAQPage', 'Dataset', 'ItemList'],
  calendar: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  training: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  trainingUs: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
};
const fails = [];
const IN_REPO = SITE === path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAMPS = IN_REPO ? {} : assetStamps(SITE);
const GRAPH = IN_REPO ? new Map() : moduleGraph(SITE, STAMPS);
let stampedN = 0;
const fail = (p, msg) => { if (fails.length < 200) fails.push(`${p}: ${msg}`); else if (fails.length === 200) fails.push('... more'); };
const fileOf = (p) => path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
const exists = new Map();
const has = (p) => { if (!exists.has(p)) exists.set(p, fs.existsSync(fileOf(p))); return exists.get(p); };
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function checkLinks(p, html) {
  const base = /<base href="\/">/.test(html) ? '/' : p.replace(/[^/]*$/, '');
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)) {
    const raw = unesc(m[1]);
    if (/^(https?:|mailto:|tel:|data:|javascript:)/i.test(raw) || raw === '') continue;
    const u = new URL(raw, `${ORIGIN}${base}`);
    if (u.origin !== ORIGIN) continue;
    if (/\.html$/.test(u.pathname) && u.pathname !== '/404.html') { fail(p, `links to an old .html address: ${raw}`); continue; }
    if (u.pathname === '/404.html') continue;
    if (u.pathname === '/feed.xml') { if (!has(u.pathname)) fail(p, 'links to /feed.xml, which is missing'); continue; }
    if (u.pathname !== '/' && !u.pathname.endsWith('/')) { fail(p, `link without a trailing slash: ${raw}`); continue; }
    if (u.pathname !== u.pathname.toLowerCase()) fail(p, `link not lowercase: ${raw}`);
    if (!has(u.pathname)) fail(p, `broken link: ${raw}`);
    else if (u.hash && kinds[u.pathname] && !idsOf(u.pathname).has(decodeURIComponent(u.hash.slice(1)))) fail(p, `link to a missing anchor: ${raw}`);
  }
}
// ids of a generated page, for links with a #fragment into it (state hubs link to their section of /us/new-this-week/).
const ids = new Map();
const idsOf = (p) => { if (!ids.has(p)) ids.set(p, new Set([...fs.readFileSync(fileOf(p), 'utf8').matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))); return ids.get(p); };

// Sortable tables (CLAUDE.md "Tables"): markup on every table in a .table-wrap, and core.js on the page.
const coreMods = new Map();
const loadsCore = (html) => [...html.matchAll(/<script type="module" src="([^"]+)"/g)].some(([, src]) => {
  const f = path.join(SITE, src.replace(/^\//, '').replace(/[?#].*$/, ''));
  if (!coreMods.has(f)) coreMods.set(f, fs.existsSync(f) && (f.endsWith(`${path.sep}core.js`) || /from '\.\/core\.js'/.test(fs.readFileSync(f, 'utf8'))));
  return coreMods.get(f);
});
let tableN = 0;
// Cache busting (CLAUDE.md "Cache busting and version").
// Analytics goes through assets/js/ga.js only (since 2026-12-16): no page may load Google's tag scripts
// (gtm.js, gtag.js, analytics.js) or a dataLayer snippet in its head; they cost about 186 KB gz per first visit.
const GOOGLE_TAG = /googletagmanager\.com|google-analytics\.com\/(analytics|ga)\.js|\bgtag\(|GTM-[A-Z0-9]+/;
function checkAssets(p, html) {
  const g = html.match(GOOGLE_TAG); if (g) fail(p, `loads the Google tag (${g[0]}); analytics goes through assets/js/ga.js`);
  if (IN_REPO || !/(?:src|href)="\/assets\//.test(html)) return;
  stampedN++;
  for (const [, u] of html.matchAll(/\b(?:src|href)="(\/assets\/[^"]*)"/g)) {
    const [, file, v] = u.match(/^([^?#]+)(?:\?v=([0-9a-f]{8}))?$/) || [];
    if (!v) fail(p, `asset without a stamp: ${u}`);
    else if (!STAMPS[file]) fail(p, `stamped asset missing: ${u}`);
    else if (STAMPS[file] !== v) fail(p, `stale stamp: ${u} (file is ${STAMPS[file]})`);
  }
  if (!/<meta name="dd-version" content="v[^"]+">/.test(html)) fail(p, 'no dd-version meta');
  const m = html.match(/<script type="importmap">([^<]*)<\/script>/);
  let map = null;
  try { map = m && JSON.parse(m[1]).imports; } catch { /* reported below */ }
  if (!map) { if (/<script type="module"/.test(html)) fail(p, 'no import map'); return; }
  if (html.search(/<script type="module"/) < m.index) fail(p, 'import map after a module script');
  const need = pageModules(html.replace(/(src="\/assets\/[^"?]+)\?v=[0-9a-f]{8}"/g, '$1"'), GRAPH);
  for (const f of need) if (map[f] !== `${f}?v=${STAMPS[f]}`) fail(p, `import map: ${f} -> ${map[f] || 'missing'}`);
  for (const f of Object.keys(map)) if (!need.includes(f)) fail(p, `import map: ${f} is not used by the page`);
}
function checkTables(p, html) {
  let n = 0;
  for (const m of html.matchAll(/<div class="table-wrap"([^>]*)>\s*<table\b([^>]*)>([\s\S]*?)<\/table>/g)) {
    const [, wrapAttrs, tableAttrs, inner] = m;
    const head = inner.match(/<thead>([\s\S]*?)<\/thead>/)?.[1];
    if (!head) continue;
    n++;
    const cap = inner.match(/<caption[^>]*>([^<]*)/)?.[1] || tableAttrs;
    if (!/\sdata-sort\b/.test(tableAttrs)) fail(p, `table not sortable (no data-sort): ${cap}`);
    const ths = [...head.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)];
    if (!ths.length || ths.some(([, c]) => !c.includes('<button'))) fail(p, `table header cell without a sort button: ${cap}`);
    if (!/tabindex="0"/.test(wrapAttrs) || !/role="region"/.test(wrapAttrs) || !/aria-label="[^"]+"/.test(wrapAttrs)) fail(p, `table box not focusable or unlabelled: ${cap}`);
  }
  if (/<table\b[^>]*class="t[ "]/.test(html) && !n) fail(p, 'a table.t outside a .table-wrap box');
  if (n && !loadsCore(html)) fail(p, 'has tables but loads no module importing core.js (no sorting, no sticky header)');
  tableN += n;
}

const titles = new Map(), descs = new Map();
const typeCount = {};
for (const [p] of pages) {
  const html = fs.readFileSync(fileOf(p), 'utf8');
  const kind = kinds[p];
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
  const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1];
  const canon = html.match(/<link rel="canonical" href="([^"]*)"/g) || [];
  if (!title) fail(p, 'no title'); else if (titles.has(title)) fail(p, `title also on ${titles.get(title)}`); else titles.set(title, p);
  if (!desc) fail(p, 'no description'); else if (descs.has(desc)) fail(p, `description also on ${descs.get(desc)}`); else descs.set(desc, p);
  if (canon.length !== 1 || !canon[0].includes(`"${ORIGIN}${p}"`)) fail(p, `canonical: ${canon.join(' ') || 'missing'}`);
  if (/[–—]|&mdash;|&ndash;/.test(html)) fail(p, 'em or en dash');
  const types = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let o;
    try { o = JSON.parse(m[1]); } catch (e) { fail(p, `JSON-LD does not parse: ${e.message}`); continue; }
    types.push(o['@type']);
    typeCount[o['@type']] = (typeCount[o['@type']] || 0) + 1;
    if (o['@type'] === 'Dataset' && o.license !== `${ORIGIN}/about/#license`) fail(p, 'Dataset without license (/about/#license)');
    if (o['@type'] === 'FAQPage') for (const q of o.mainEntity) if (!html.includes(`<h3>${q.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</h3>`)) fail(p, `FAQ question not visible: ${q.name}`);
    if ((o['@type'] === 'Article' || o['@type'] === 'BlogPosting') && (!o.datePublished || !o.dateModified || o.datePublished > o.dateModified)) fail(p, `Article dates: ${o.datePublished} / ${o.dateModified}`);
  }
  for (const t of NEED[kind] || []) if (!types.includes(t)) fail(p, `missing ${t} JSON-LD (has ${types.join(', ')})`);
  // Safety badge (badge-rule.js BADGE_PILL): every pill is the one markup, a page with pills explains them in a
  // legend under a table with the rule's link, and the old bare check mark is gone.
  if (html.includes('class="sb"')) {
    const pills = html.match(/<b class="sb"[^>]*>[^<]*<\/b>/g) || [];
    if (pills.some((x) => x !== BADGE_PILL)) fail(p, `safety badge markup differs from BADGE_PILL: ${pills.find((x) => x !== BADGE_PILL)}`);
    if (!/<p class="muted tbl-foot sb-legend"><b class="sb"[^>]*>Safety badge<\/b> [^<]*<a href="\/about\/#badge">/.test(html)) fail(p, 'safety badge without its legend and /about/#badge link');
  }
  if (/<span class="sb"|✓<\/span>/.test(html)) fail(p, 'old safety badge check mark');
  // Towing posts pick companies by name: each one must say so in its intro note and its method line.
  if (/^towing/.test(kind) && (!html.includes('class="muted tow-note"') || !html.includes(TOW_NOTE) || !html.includes('<a rel="nofollow" href="/carrier/?dot='))) fail(p, 'towing post without its by-name note, method line or nofollow company links');
  if (kind === 'home') checkLiveBand(p, html);
  checkLinks(p, html);
  checkTables(p, html);
  checkAssets(p, html);
}
// Live estimates band on home (scripts/live-pages.mjs): when present, every tile carries an actual number with
// its "Actual through <date>" label, the method link, the source line, the crash fault note when crashes are
// shown, and a spec the browser can parse whose base values equal the static numbers. No check line without
// "FMCSA data shows". assets/live/estimates.json must exist and parse (the compact counters read it).
function checkLiveBand(p, html) {
  const band = html.match(/<section class="sec live" id="live">([\s\S]*?)<\/section>/)?.[1];
  if (!band) return;
  const spec = band.match(/data-spec='([^']*)'/)?.[1];
  let o = null;
  try { o = JSON.parse(spec.replace(/&#39;/g, "'").replace(/&amp;/g, '&')); } catch { fail(p, 'live band: data-spec missing or not JSON'); return; }
  for (const m of o.m) {
    const v = band.match(new RegExp(`data-id="${m.id}">([\\d,]+)<`))?.[1];
    if (!v || Number(v.replace(/,/g, '')) !== m.b) fail(p, `live band: ${m.id} static number ${v} is not the actual ${m.b}`);
    if (!(m.b >= 0 && m.t > 0 && m.e > m.t && m.r.length)) fail(p, `live band: ${m.id} spec incomplete`);
  }
  if ((band.match(/<div class="note lc-s"><b>Actual<\/b><\/div><div class="note">Actual through [A-Z][a-z]+ \d{1,2}, \d{4}: [\d,]+\.<\/div>/g) || []).length !== o.m.length) fail(p, 'live band: every tile needs its "Actual" tag and "Actual through <date>: <count>"');
  if (!band.includes('ticking at the recent rate') || !band.includes('href="/about/#estimates"')) fail(p, 'live band: honest estimate label or method link missing');
  if (!/<p class="src">Source: FMCSA data, as of [A-Z][a-z]+ \d{1,2}, \d{4}\.<\/p>/.test(band)) fail(p, 'live band: source line missing');
  if (o.m.some((m) => m.id === 'crash') && !band.includes('Crash reports do not show who was at fault.')) fail(p, 'live band: crash fault note missing');
  if ((band.match(/class="note lc-c"/g) || []).length !== (band.match(/FMCSA data shows [\d,]+ \(/g) || []).length) fail(p, 'live band: a check line without its actual figure');
  const jf = path.join(SITE, 'assets', 'live', 'estimates.json');
  try { if (JSON.parse(fs.readFileSync(jf, 'utf8')).m.length !== o.m.length) fail(p, 'live band: assets/live/estimates.json differs'); } catch { fail(p, 'live band: assets/live/estimates.json missing'); }
}

// Old-name stubs (scripts/legacy-stubs.mjs): noindex,follow, never in the sitemap, a link list into real pages; the first
// site's query pages (LEGACY_VIEWS) load legacy.js with canonical /states/, the others canonical their new URL.
function checkStub(url, old) {
  const f = path.join(SITE, old);
  if (!fs.existsSync(f)) { fail(old, 'old-name redirect stub missing'); return; }
  const html = fs.readFileSync(f, 'utf8');
  const view = old in LEGACY_VIEWS;
  if (!/<meta name="robots" content="noindex,follow">/.test(html)) fail(old, 'stub must be noindex,follow');
  const canon = html.match(/<link rel="canonical" href="https:\/\/dotdecoded\.com([^"]*)"/g) || [];
  if (canon.length !== 1 || !canon[0].endsWith(`${view ? STATES_HUB : url}"`)) fail(old, `stub canonical must be ${view ? STATES_HUB : url}`);
  if (/[–—]|&mdash;|&ndash;/.test(html)) fail(old, 'em or en dash');
  if (view && !/<script type="module" src="\/assets\/js\/legacy\.js[?"]/.test(html)) fail(old, 'query stub does not load legacy.js');
  if (!html.includes('<nav class="legacy-links"') || !html.includes(`<a href="${STATES_HUB}">`)) fail(old, 'stub without its link list');
  if (fs.existsSync(path.join(SITE, 'state')) && !/<a href="\/state\/[a-z]{2}\/">/.test(html)) fail(old, 'stub links no state hub');
  checkLinks(`/${old}`, html);
  checkAssets(`/${old}`, html);
}
let fixedN = 0;
for (const [url, old, src] of FIXED) {
  if (src && fs.existsSync(path.join(SITE, src)) && !(url === '/' && kinds['/'])) { const h = fs.readFileSync(path.join(SITE, src), 'utf8'); checkLinks(url, h); checkTables(url, h); checkAssets(url, h); fixedN++; }
  if (old !== src) checkStub(url, old);
}
if (fs.existsSync(path.join(SITE, '404.html'))) { const h = fs.readFileSync(path.join(SITE, '404.html'), 'utf8'); checkLinks('/404.html', h); checkAssets('/404.html', h); }
// Older blog index pages: written without a kind (not in pages.json), so they are checked here.
const blogPages = fs.existsSync(path.join(SITE, 'blog', 'page')) ? fs.readdirSync(path.join(SITE, 'blog', 'page')).filter((d) => /^\d+$/.test(d)).map((d) => `/blog/page/${d}/`) : [];
for (const p of blogPages) {
  const html = fs.readFileSync(fileOf(p), 'utf8');
  if (!/<meta name="robots" content="noindex,follow">/.test(html) || /rel="canonical"/.test(html)) fail(p, 'older blog page must be noindex,follow without a canonical');
  if (/[–—]|&mdash;|&ndash;/.test(html)) fail(p, 'em or en dash');
  checkLinks(p, html);
  checkAssets(p, html);
}
// /feed.xml (RSS 2.0)
let feedN = 0;
if (fs.existsSync(path.join(SITE, 'feed.xml'))) {
  const feed = fs.readFileSync(path.join(SITE, 'feed.xml'), 'utf8');
  if (!/^<\?xml version="1.0" encoding="UTF-8"\?>\s*<rss version="2.0"[\s\S]*<\/channel>\s*<\/rss>\s*$/.test(feed)) fail('/feed.xml', 'not an RSS 2.0 document');
  if (/[–—]/.test(feed)) fail('/feed.xml', 'em or en dash');
  const built = (JSON.parse(fs.readFileSync(path.join(SITE, 'pages.json'), 'utf8')).builtAt || '').slice(0, 10);
  for (const m of feed.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    feedN++;
    const link = m[1].match(/<link>([^<]*)<\/link>/)?.[1] || '';
    const pub = m[1].match(/<pubDate>([^<]*)<\/pubDate>/)?.[1];
    const p = link.startsWith(ORIGIN) ? link.slice(ORIGIN.length) : link;
    if (!kinds[p]) fail('/feed.xml', `item links to a page that is not a generated post: ${link}`);
    if (!pub || Number.isNaN(Date.parse(pub)) || new Date(pub).toISOString().slice(0, 10) > built) fail('/feed.xml', `item date missing or after the data date: ${link} ${pub}`);
  }
  if (!feedN) fail('/feed.xml', 'no items');
}
const sm = fs.existsSync(path.join(SITE, 'sitemap.xml')) ? fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8') : '';
const locs = [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].slice(ORIGIN.length));
for (const l of locs) {
  if (!has(l)) fail(l, 'in sitemap but no file');
  else if (/noindex/.test(fs.readFileSync(fileOf(l), 'utf8').slice(0, 6000))) fail(l, 'in sitemap but noindex');
}
console.log(`check-pages: ${pages.length} generated pages, ${fixedN} fixed pages, ${blogPages.length} older blog pages, ${feedN} feed items, ${tableN} sortable tables, ${IN_REPO ? 'stamps not checked (repo folder)' : `${stampedN} pages with stamped assets`}, ${locs.length} sitemap URLs; JSON-LD ${JSON.stringify(typeCount)}`);
if (fails.length) { console.log(`FAIL (${fails.length})\n${fails.join('\n')}`); process.exit(1); }
console.log('check-pages: all passed');
