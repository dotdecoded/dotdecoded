#!/usr/bin/env node
// Checks the built site before it is published. Fails (exit 1) on any problem.
// Usage: node scripts/check-pages.mjs <siteDir> [origin]   (run after build-fixed, build-pages, build-sitemaps)
// - every generated page: unique title and description, a self canonical, JSON-LD blocks that parse and
//   include the types its kind needs (FAQPage questions must be visible on the page), no em or en dashes
// - every page (generated and fixed): every internal link resolves to a file in the site (and a #fragment into a
//   generated page to an id on it), and no link the site writes points at an old .html address
// - sitemap.xml lists only pages that exist and are indexable
import fs from 'node:fs';
import path from 'node:path';
import { FIXED } from './routes.mjs';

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
  hub: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schools: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schoolsCity: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
  schoolsHub: ['Article', 'BreadcrumbList', 'FAQPage', 'ItemList'],
};
const fails = [];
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
    if (u.pathname !== '/' && !u.pathname.endsWith('/')) { fail(p, `link without a trailing slash: ${raw}`); continue; }
    if (u.pathname !== u.pathname.toLowerCase()) fail(p, `link not lowercase: ${raw}`);
    if (!has(u.pathname)) fail(p, `broken link: ${raw}`);
    else if (u.hash && kinds[u.pathname] && !idsOf(u.pathname).has(decodeURIComponent(u.hash.slice(1)))) fail(p, `link to a missing anchor: ${raw}`);
  }
}
// ids of a generated page, for links with a #fragment into it (state hubs link to their section of /us/new-this-week/).
const ids = new Map();
const idsOf = (p) => { if (!ids.has(p)) ids.set(p, new Set([...fs.readFileSync(fileOf(p), 'utf8').matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))); return ids.get(p); };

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
    if (o['@type'] === 'FAQPage') for (const q of o.mainEntity) if (!html.includes(`<h3>${q.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</h3>`)) fail(p, `FAQ question not visible: ${q.name}`);
    if (o['@type'] === 'Article' && (!o.datePublished || !o.dateModified || o.datePublished > o.dateModified)) fail(p, `Article dates: ${o.datePublished} / ${o.dateModified}`);
  }
  for (const t of NEED[kind] || []) if (!types.includes(t)) fail(p, `missing ${t} JSON-LD (has ${types.join(', ')})`);
  checkLinks(p, html);
}
let fixedN = 0;
for (const [url, old, src] of FIXED) {
  if (src && fs.existsSync(path.join(SITE, src)) && !(url === '/' && kinds['/'])) { checkLinks(url, fs.readFileSync(path.join(SITE, src), 'utf8')); fixedN++; }
  if (old !== src && !fs.existsSync(path.join(SITE, old))) fail(old, 'old-name redirect stub missing');
}
if (fs.existsSync(path.join(SITE, '404.html'))) checkLinks('/404.html', fs.readFileSync(path.join(SITE, '404.html'), 'utf8'));
const sm = fs.existsSync(path.join(SITE, 'sitemap.xml')) ? fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8') : '';
const locs = [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].slice(ORIGIN.length));
for (const l of locs) {
  if (!has(l)) fail(l, 'in sitemap but no file');
  else if (/noindex/.test(fs.readFileSync(fileOf(l), 'utf8').slice(0, 6000))) fail(l, 'in sitemap but noindex');
}
console.log(`check-pages: ${pages.length} generated pages, ${fixedN} fixed pages, ${locs.length} sitemap URLs; JSON-LD ${JSON.stringify(typeCount)}`);
if (fails.length) { console.log(`FAIL (${fails.length})\n${fails.join('\n')}`); process.exit(1); }
console.log('check-pages: all passed');
