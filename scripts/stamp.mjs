// Cache busting and the site version (CLAUDE.md "Cache busting and version").
// GitHub Pages serves assets with a 4 hour max-age and our file names carry no version, so after a deploy
// a visitor could run old JS and CSS for hours. The built site therefore asks for every asset by a
// content stamp, `/assets/x?v=<8 hex of sha256>`, which changes only when that file's bytes change:
// - <link href> and <script src> in every page are rewritten to the stamped URL;
// - every page carries an import map from each asset path its modules can reach (moduleGraph: static
//   imports, import('...') and core.js asset('...'), all string literals) to its stamped URL, so imports
//   between files (relative or absolute) and asset() lookups (driver.css, violations.css, the driver JSON)
//   get the stamped URL without touching any import specifier or cascading a change to the importers.
//   One stamped URL per file also keeps one module instance per file;
// - the version "v<build date> · <short commit>" goes into a meta tag, the header watermark and the
//   footer, and is baked into the built core.js (SCRIPT_V) so a stale page or script shows a mismatch.
// Pure functions plus stampSite(); build-pages.mjs runs stampSite() last, check-pages.mjs re-checks it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';

export const SCRIPT_V_LINE = "const SCRIPT_V = 'dev';";
export const hashOf = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);

/** "v2026.12.16 · 7ebda91": build date (UTC) and the deployed commit (GITHUB_SHA, else the local HEAD). */
export function siteVersion(root, now = new Date()) {
  let sha = (process.env.GITHUB_SHA || '').slice(0, 7);
  if (!sha) try { sha = execSync('git rev-parse --short=7 HEAD', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { sha = 'local'; }
  return `v${now.toISOString().slice(0, 10).replace(/-/g, '.')} · ${sha}`;
}

/** { '/assets/js/core.js': '1a2b3c4d', ... } for every file under <site>/assets. */
export function assetStamps(site) {
  const out = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else out[`/${path.relative(site, f).split(path.sep).join('/')}`] = hashOf(fs.readFileSync(f));
    }
  };
  walk(path.join(site, 'assets'));
  return out;
}

// What a module can load: static and dynamic imports with a string literal, and core.js asset('...').
const SPEC = /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]|\basset\(\s*['"]([^'"]+)['"]\s*\)/g;
const specsOf = (code, from) => [...code.matchAll(SPEC)].map((m) => new URL(m[1] || m[2] || m[3] || m[4], `https://x${from}`)).filter((u) => u.host === 'x').map((u) => u.pathname);

/** assets/js module graph: path -> asset paths it may load. Throws on a load the build cannot follow. */
export function moduleGraph(site, stamps) {
  const g = new Map();
  for (const p of Object.keys(stamps)) {
    if (!p.endsWith('.js')) continue;
    const code = fs.readFileSync(path.join(site, p), 'utf8');
    if (/\bimport\s*\(\s*[^'"\s)]/.test(code)) throw new Error(`stamp: ${p} has an import() without a string literal, which no import map entry can cover`);
    if (/import\.meta\.url/.test(code)) throw new Error(`stamp: ${p} builds a URL from import.meta.url; use asset('/assets/...') from core.js`);
    const deps = specsOf(code, p);
    const bad = deps.filter((d) => !stamps[d]);
    if (bad.length) throw new Error(`stamp: ${p} loads missing ${bad.join(', ')}`);
    g.set(p, deps);
  }
  return g;
}

/** Sorted asset paths a page's modules can reach: module script srcs, inline module imports, then their graph. */
export function pageModules(html, graph) {
  const todo = [...html.matchAll(/<script type="module" src="(\/assets\/[^"?#]+)/g)].map((m) => m[1]);
  for (const [, code] of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) todo.push(...specsOf(code, '/'));
  const seen = new Set();
  while (todo.length) { const p = todo.pop(); if (seen.has(p)) continue; seen.add(p); todo.push(...(graph.get(p) || [])); }
  return [...seen].sort();
}

export const importMapOf = (paths, stamps) => `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(paths.map((p) => [p, `${p}?v=${stamps[p]}`])) })}</script>`;
export const watermark = (version) => `<span class="ver-wm" aria-hidden="true"><span>${version}</span></span>`;

/** One page: stamped asset URLs, version meta + import map before the first stylesheet or module, watermark, footer line. */
export function stampHtml(html, stamps, version, graph) {
  if (!/(?:src|href)="\/assets\//.test(html)) return html;
  // Idempotent: undo an earlier stamp (build-pages run again on the same site folder).
  html = html.replace(/<meta name="dd-version" content="[^"]*">\n(?:<script type="importmap">[^<]*<\/script>\n)?/g, '')
    .replace(/<span class="ver-wm" aria-hidden="true"><span>[^<]*<\/span><\/span>/g, '').replace(/ · Site version v[^<]*/g, '')
    .replace(/\b((?:src|href)="\/assets\/[^"?#]+)\?v=[0-9a-f]{8}"/g, '$1"');
  const mods = pageModules(html, graph);
  const missing = [];
  html = html.replace(/\b(src|href)="(\/assets\/[^"?#]+)"/g, (m, attr, p) => {
    if (!stamps[p]) { missing.push(p); return m; }
    return `${attr}="${p}?v=${stamps[p]}"`;
  });
  if (missing.length) throw new Error(`stamp: missing asset ${missing.join(', ')}`);
  const at = html.search(/<link rel="stylesheet"|<script type="module"/);
  if (at >= 0) html = `${html.slice(0, at)}<meta name="dd-version" content="${version}">\n${mods.length ? `${importMapOf(mods, stamps)}\n` : ''}${html.slice(at)}`;
  html = html.replace('</div></header>', `${watermark(version)}</div></header>`);
  html = html.replace(/(<p>© \d{4} DOTDecoded)(<\/p>)/, `$1 · Site version ${version}$2`);
  return html;
}

/** The built site: bake the version into core.js, stamp every HTML page (not data/ or assets/). */
export function stampSite(site, root) {
  const version = siteVersion(root);
  const core = path.join(site, 'assets', 'js', 'core.js');
  const src = fs.readFileSync(core, 'utf8');
  const line = /^const SCRIPT_V = (?:'dev'|"v[^"\n]*");$/m; // 'dev', or a version from an earlier run
  if (src.split('\n').filter((l) => line.test(l)).length !== 1) throw new Error(`stamp: core.js must hold exactly one ${SCRIPT_V_LINE}`);
  fs.writeFileSync(core, src.replace(line, `const SCRIPT_V = ${JSON.stringify(version)};`));
  const stamps = assetStamps(site);
  const graph = moduleGraph(site, stamps);
  let pages = 0, mapMax = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (dir !== site || !['data', 'assets', '.git', 'node_modules'].includes(e.name)) walk(f); continue; }
      if (!e.name.endsWith('.html')) continue;
      const html = fs.readFileSync(f, 'utf8');
      const out = stampHtml(html, stamps, version, graph);
      if (out !== html) { fs.writeFileSync(f, out); pages++; mapMax = Math.max(mapMax, out.match(/<script type="importmap">[^<]*<\/script>/)?.[0].length || 0); }
    }
  };
  walk(site);
  return { version, pages, assets: Object.keys(stamps).length, mapMax };
}
