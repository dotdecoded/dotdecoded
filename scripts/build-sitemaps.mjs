#!/usr/bin/env node
// Writes sitemap files and robots.txt for Google Search Console from the built data.
// Usage: node scripts/build-sitemaps.mjs <siteDir> [origin]
//   siteDir: folder that holds the pages and data/ (e.g. _site in the deploy workflow, or . locally)
//   origin:  default https://dotdecoded.com
// Output (in siteDir): sitemap.xml (index), sitemap-pages.xml, sitemap-places.xml,
//   sitemap-companies-N.xml (up to 45,000 URLs each), robots.txt.
import fs from 'node:fs';
import path from 'node:path';

const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = (process.argv[3] || 'https://dotdecoded.com').replace(/\/+$/, '');
const DATA = path.join(SITE, 'data');
const PER_FILE = 45000; // protocol limit is 50,000 URLs / 50 MB per file

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const meta = read(path.join(DATA, 'meta.json'));
const lastmod = meta.builtAt.slice(0, 10);
const url = (p) => `  <url><loc>${xmlEsc(`${ORIGIN}/${p}`)}</loc><lastmod>${lastmod}</lastmod></url>`;
const urlset = (lines) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`;
const files = [];
const write = (name, lines) => { fs.writeFileSync(path.join(SITE, name), urlset(lines)); files.push([name, lines.length]); };

// 1) Fixed pages worth indexing (not saved/compare/search results, which are per-visitor).
const skip = new Set(['saved.html', 'compare.html', 'search.html', 'check.html', 'carrier.html', 'city.html', 'state.html', 'new.html', 'violations.html', 'ranking.html']);
const pages = fs.readdirSync(SITE).filter((f) => f.endsWith('.html') && !skip.has(f)).sort()
  .map((f) => url(f === 'index.html' ? '' : f));
pages.push(url('check.html'), url('ranking.html'), url('violations.html'));
write('sitemap-pages.xml', pages);

// 2) States, cities, cargo lists, rankings, new companies, violations by state.
const places = [];
for (const { st } of meta.states) {
  const head = read(path.join(DATA, 'states', `${st}.json`));
  const full = path.join(DATA, 'states', `${st}-cities.json`);
  const cities = fs.existsSync(full) ? (read(full).cities || head.cities || []) : (head.cities || []);
  places.push(url(`state.html?st=${st}`), url(`new.html?st=${st}`), url(`violations.html?st=${st}`));
  for (const r of head.rankings || []) if (r.count !== 0) places.push(url(`ranking.html?st=${st}&r=${encodeURIComponent(r.slug)}`));
  for (const c of cities) {
    places.push(url(`city.html?st=${st}&city=${encodeURIComponent(c.slug)}`));
    for (const g of c.cargo || []) {
      const slug = typeof g === 'string' ? g : g.slug;
      if (slug) places.push(url(`city.html?st=${st}&city=${encodeURIComponent(c.slug)}&cargo=${encodeURIComponent(slug)}`));
    }
  }
}
for (const r of meta.nationalRankings || []) if (r && r.slug) places.push(url(`ranking.html?st=US&r=${encodeURIComponent(r.slug)}`));
if (meta.nationalRankings) places.push(url('violations.html?st=US'));
for (let i = 0; i * PER_FILE < places.length; i++) write(`sitemap-places-${i + 1}.xml`, places.slice(i * PER_FILE, (i + 1) * PER_FILE));

// 3) Every company page (keys of the carrier files are USDOT numbers).
const dots = [];
for (const f of fs.readdirSync(path.join(DATA, 'carriers'))) {
  if (!f.endsWith('.json')) continue;
  for (const dot of Object.keys(read(path.join(DATA, 'carriers', f)))) if (/^\d+$/.test(dot)) dots.push(Number(dot));
}
dots.sort((a, b) => a - b);
for (let i = 0; i * PER_FILE < dots.length; i++) write(`sitemap-companies-${i + 1}.xml`, dots.slice(i * PER_FILE, (i + 1) * PER_FILE).map((d) => url(`carrier.html?dot=${d}`)));

// 4) Index + robots.txt
const index = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map(([n]) => `  <sitemap><loc>${ORIGIN}/${n}</loc><lastmod>${lastmod}</lastmod></sitemap>`).join('\n')}\n</sitemapindex>\n`;
fs.writeFileSync(path.join(SITE, 'sitemap.xml'), index);
fs.writeFileSync(path.join(SITE, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
const total = files.reduce((a, [, n]) => a + n, 0);
console.log(`sitemaps: ${files.length} files + index, ${total.toLocaleString('en-US')} URLs (${dots.length.toLocaleString('en-US')} companies, ${places.length.toLocaleString('en-US')} place pages, ${pages.length} fixed pages)`);
