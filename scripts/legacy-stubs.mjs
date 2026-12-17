// The old <name>.html addresses (routes.mjs FIXED column 2): tiny noindex,follow stubs. build-fixed.mjs writes them, and
// build-pages.mjs writes them again once the posts exist, so their link list names every state hub and national post.
// - The first site's query pages (paths.js LEGACY_VIEWS: city.html?st=&city=, state.html, ranking.html, new.html,
//   carrier.html), still crawled from its old 2.3M-URL sitemap, load assets/js/legacy.js, which forwards to the most
//   useful real page (city post, else state hub, else /states/; carrier.html?dot= to the company view). No-JS visitors
//   get a meta refresh to /states/ (the target needs pages.json); canonical /states/.
// - Every other stub forwards at once to its new URL, keeping query and hash; canonical the new URL.
// Every stub lists real links (/states/, /blog/, each state hub, each national post), so a crawler that does not run
// the forward still follows into indexable pages. Never index them, never block them in robots.txt.
import fs from 'node:fs';
import path from 'node:path';
import { FIXED } from './routes.mjs';
import { STATE_NAMES } from '../assets/js/states.js';
import { LEGACY_VIEWS, STATES_HUB } from '../assets/js/paths.js';

const ORIGIN = 'https://dotdecoded.com';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const titleOf = (f) => (fs.readFileSync(f, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1] || '').replace(/ \| DOTDecoded$/, '');

/** The link list: only pages present in the site folder, so every link resolves. */
export function legacyLinks(site) {
  const has = (p) => fs.existsSync(path.join(site, p, 'index.html'));
  const top = [[STATES_HUB, 'Trucking companies by state'], ['/blog/', 'Blog: every post'], ['/us/', null]].filter(([p]) => has(p))
    .map(([p, t]) => [p, t || titleOf(path.join(site, p, 'index.html'))]);
  const hubs = Object.entries(STATE_NAMES).filter(([st]) => has(`/state/${st.toLowerCase()}/`)).sort((a, b) => a[1].localeCompare(b[1]))
    .map(([st, name]) => [`/state/${st.toLowerCase()}/`, `Trucking companies in ${name}`]);
  const usDir = path.join(site, 'us');
  const nat = fs.existsSync(usDir) ? fs.readdirSync(usDir, { withFileTypes: true }).filter((e) => e.isDirectory() && has(`/us/${e.name}/`))
    .map((e) => [`/us/${e.name}/`, titleOf(path.join(usDir, e.name, 'index.html'))]).sort((a, b) => a[0].localeCompare(b[0])) : [];
  const ul = (rows) => `<ul>${rows.map(([p, t]) => `<li><a href="${p}">${esc(t)}</a></li>`).join('')}</ul>`;
  return `<nav class="legacy-links" aria-label="Where to go">${ul(top)}${nat.length ? `<h2>National lists</h2>${ul(nat)}` : ''}${hubs.length ? `<h2>States</h2>${ul(hubs)}` : ''}</nav>`;
}

/** One stub. old: 'city.html'; url: its folder page ('/city/'); links: legacyLinks(). */
export function stubHtml(url, old, links = '') {
  const view = old in LEGACY_VIEWS;
  const target = view ? STATES_HUB : url;
  const go = view
    ? `<script type="module" src="/assets/js/legacy.js"></script>\n<noscript><meta http-equiv="refresh" content="0; url=${STATES_HUB}"></noscript>`
    : `<script>location.replace(${JSON.stringify(url)} + location.search + location.hash)</script>\n<meta http-equiv="refresh" content="0; url=${url}">`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${view ? 'Moved' : `Moved to ${url}`} | DOTDecoded</title>
<meta name="robots" content="noindex,follow">
<link rel="canonical" href="${ORIGIN}${target}">
${go}
</head><body><main><h1>This page has moved</h1>
<p>${view ? `Trucking data by state and city is at <a href="${STATES_HUB}">${ORIGIN}${STATES_HUB}</a>.` : `This page has moved to <a href="${url}">${ORIGIN}${url}</a>.`}</p>
${links}
</main></body></html>
`;
}

/** Writes every old-name stub into the site folder; returns how many. */
export function writeStubs(site, links = legacyLinks(site)) {
  let n = 0;
  for (const [url, old, src] of FIXED) {
    if (old === src) continue;
    fs.writeFileSync(path.join(site, old), stubHtml(url, old, links));
    n++;
  }
  return n;
}
