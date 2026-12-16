#!/usr/bin/env node
// Writes sitemap.xml and robots.txt for Google Search Console.
// Usage: node scripts/build-sitemaps.mjs <siteDir> [origin]
//   siteDir: folder that holds the pages, data/ and pages.json (written by build-pages.mjs; run that first)
//   origin:  default https://dotdecoded.com
// Lists only pages worth indexing: the fixed pages at the root and the pre-rendered state, list and
// city pages at clean path URLs. Never company pages and never query-string URLs (those are noindex shells).
// lastmod: a generated page's own data date (pages.json), a fixed page's last git commit, else the data build date.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = (process.argv[3] || 'https://dotdecoded.com').replace(/\/+$/, '');
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const meta = read(path.join(SITE, 'data', 'meta.json'));
const built = meta.builtAt.slice(0, 10);
const pagesFile = path.join(SITE, 'pages.json');
if (!fs.existsSync(pagesFile)) throw new Error('build-sitemaps: pages.json missing; run scripts/build-pages.mjs first');
const generated = read(pagesFile).pages;

// Fixed pages: everything at the root except per-visitor views and the old query-string shells.
const skip = new Set(['404.html', 'saved.html', 'compare.html', 'search.html', 'check.html', 'carrier.html', 'city.html', 'state.html', 'new.html', 'violations.html', 'ranking.html', 'states.html']);
const gitDate = (file) => {
  try { return execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: REPO, encoding: 'utf8' }).trim() || null; } catch { return null; }
};
const fixed = fs.readdirSync(SITE).filter((f) => f.endsWith('.html') && !skip.has(f)).sort()
  .map((f) => [f === 'index.html' ? '/' : `/${f}`, gitDate(f) || built]);
fixed.push(['/check.html', gitDate('check.html') || built]); // the job-offer checker form itself is worth indexing

const all = [...fixed, ...generated];
const seen = new Set();
const lines = [];
for (const [p, lastmod] of all) {
  if (seen.has(p) || p.includes('?')) continue;
  seen.add(p);
  lines.push(`  <url><loc>${xmlEsc(`${ORIGIN}${p}`)}</loc><lastmod>${lastmod}</lastmod></url>`);
}
if (lines.length > 50000) throw new Error(`build-sitemaps: ${lines.length} URLs is over the 50,000 per-file limit`);
// Remove sitemap files from older builds (sitemap-companies-N.xml, sitemap-places-N.xml, ...).
for (const f of fs.readdirSync(SITE)) if (/^sitemap.*\.xml$/.test(f)) fs.rmSync(path.join(SITE, f));
fs.writeFileSync(path.join(SITE, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(SITE, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
console.log(`sitemap.xml: ${lines.length.toLocaleString('en-US')} URLs (${fixed.length} fixed pages, ${generated.length.toLocaleString('en-US')} state, list and city pages)`);
