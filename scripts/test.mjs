// One command for every automated test (docs/TESTING.md has what each protects, and when to run it).
//
//   node scripts/test.mjs unit    [--data <data dir>] [--site <built site>]       Tier 1, no network, seconds
//   node scripts/test.mjs build   <site dir> [--origin https://dotdecoded.com]    Tier 2, a built site (data/ linked)
//   node scripts/test.mjs browser --base <url> [--data-base <url>] [--full]       Tier 3, Chrome + Playwright
//   node scripts/test.mjs browser --site <site dir> [...]                         ...serving the site itself
//   node scripts/test.mjs all     <site dir> [--base <url>] [--data-base <url>]   Tiers 1 to 3
//   options: --json <file> (the summary as JSON), --verbose (print every test's output), --only <name,name>
//
// Tier 1 runs every scripts/tests/*.test.mjs it finds (a new test file runs with no change here); the few that need
// something (a data dir, a built site, a warm Socrata cache) get it from the options or are skipped with the reason.
// Tier 3 runs the known browser tests with their quick settings, then any other tests/*.mjs with --base (and
// --data-base when given). Without --base the site dir is served on a free port the way GitHub Pages does
// (404.html with status 404 for a missing path, no caching). Exit code 1 when any test fails; skips never fail.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const flag = (n) => argv.includes(`--${n}`);
const mode = argv[0];
const positional = argv[1] && !argv[1].startsWith('--') ? path.resolve(argv[1]) : null;
const SITE = positional || (opt('site') ? path.resolve(opt('site')) : null);
const DATA = opt('data') ? path.resolve(opt('data')) : SITE && fs.existsSync(path.join(SITE, 'data', 'meta.json')) ? path.join(SITE, 'data') : null;
const ONLY = opt('only') ? new Set(opt('only').split(',')) : null;
const VERBOSE = flag('verbose');
const results = [];

/** Run one test: node <file> <args>, with a timeout; record PASS/FAIL, seconds and a note. */
function run(tier, name, file, args = [], { env = {}, timeout = 120, note = '' } = {}) {
  if (ONLY && !ONLY.has(name)) return Promise.resolve();
  const t0 = Date.now();
  process.stdout.write(`[${tier}] ${name} ... `);
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [file, ...args], { cwd: ROOT, env: { ...process.env, ...env } });
    let out = '';
    const take = (d) => { out += d; if (VERBOSE) process.stdout.write(d); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    const kill = setTimeout(() => { out += `\ntimed out after ${timeout} s`; p.kill('SIGKILL'); }, timeout * 1000);
    p.on('close', (code) => {
      clearTimeout(kill);
      const s = (Date.now() - t0) / 1000, ok = code === 0;
      const last = out.trim().split('\n').filter(Boolean).slice(-1)[0] || '';
      console.log(`${ok ? 'PASS' : 'FAIL'} (${s.toFixed(1)} s)`);
      if (!ok && !VERBOSE) console.log(out.trim().split('\n').slice(-30).map((l) => `    ${l}`).join('\n'));
      results.push({ tier, name, result: ok ? 'PASS' : 'FAIL', seconds: +s.toFixed(1), note: note || (ok ? last : `exit ${code}: ${last}`).slice(0, 110) });
      resolve(ok);
    });
  });
}
const skip = (tier, name, why) => { if (!ONLY || ONLY.has(name)) { console.log(`[${tier}] ${name} ... SKIP (${why})`); results.push({ tier, name, result: 'SKIP', seconds: 0, note: why }); } };

// ------------------------------------------------------------------ Tier 1: unit
async function unit() {
  const dir = path.join(ROOT, 'scripts', 'tests');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.mjs')).sort()) {
    const name = f.replace(/\.test\.mjs$/, ''), file = path.join(dir, f);
    if (name === 'datalayout') {
      if (DATA) await run('unit', name, file, [DATA], { note: `data ${DATA}` });
      else skip('unit', name, 'needs a data dir: --data <dir> or a site with data/ linked');
    } else if (name === 'oneshot-staged') {
      if (process.env.CACHE_DIR) await run('unit', name, file, [], { timeout: 1800 });
      else skip('unit', name, 'needs CACHE_DIR (warm Socrata cache); run after a data build change');
    } else if (name === 'place-rate' && SITE && DATA === path.join(SITE, 'data')) {
      await run('unit', name, file, [SITE], { note: 'code checks and the built site' });
    } else {
      await run('unit', name, file);
    }
  }
}

// ------------------------------------------------------------------ Tier 2: build checks on a built site
async function build() {
  if (!SITE || !fs.existsSync(path.join(SITE, 'index.html'))) { skip('build', 'check-pages', 'needs a built site dir (node scripts/test.mjs build <site>)'); return; }
  await run('build', 'check-pages', path.join(ROOT, 'scripts', 'check-pages.mjs'), [SITE, opt('origin', 'https://dotdecoded.com')], { timeout: 600 });
  if (DATA === path.join(SITE, 'data')) await run('build', 'place-rate-site', path.join(ROOT, 'scripts', 'tests', 'place-rate.test.mjs'), [SITE]);
  else skip('build', 'place-rate-site', 'needs data/ linked in the site (the deploy removes it after the build)');
  if (DATA) await run('build', 'release-guard', path.join(ROOT, 'scripts', 'check-data-release.mjs'), [DATA], { timeout: 900 });
  else skip('build', 'release-guard', 'needs a data dir');
  // Site size: the deploy's 1 GB limit (GitHub Pages), counted without data/ as deployed.
  if (!ONLY || ONLY.has('site-size')) {
    let bytes = 0, files = 0;
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (d === SITE && e.name === 'data') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) { bytes += fs.statSync(p).size; files++; } } };
    walk(SITE);
    const ok = bytes < 1e9;
    results.push({ tier: 'build', name: 'site-size', result: ok ? 'PASS' : 'FAIL', seconds: 0, note: `${files} files, ${(bytes / 1e6).toFixed(1)} MB without data/ (limit 1,000 MB)` });
    console.log(`[build] site-size ... ${ok ? 'PASS' : 'FAIL'} (${(bytes / 1e6).toFixed(1)} MB)`);
  }
}

// ------------------------------------------------------------------ Tier 3: browser
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.gz': 'application/gzip' };
/** Serve dir like GitHub Pages: dir/ -> index.html, missing -> 404.html with status 404, no caching. */
function serve(dir) {
  const root = fs.realpathSync(dir);
  const srv = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { rel = '/'; }
    let f = path.join(root, path.normalize(rel));
    if (!f.startsWith(root)) f = path.join(root, '404.html.none');
    try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch { /* missing */ }
    const send = (code, file) => {
      res.writeHead(code, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
    };
    if (fs.existsSync(f) && fs.statSync(f).isFile()) send(200, f);
    else if (fs.existsSync(path.join(root, '404.html'))) send(404, path.join(root, '404.html'));
    else { res.writeHead(404); res.end('not found'); }
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

async function playwrightOk() {
  const { createRequire } = await import('node:module');
  const req = createRequire(path.join(ROOT, 'tests', 'x.js'));
  for (const n of ['playwright', 'playwright-core']) { try { req.resolve(n); return true; } catch { /* next */ } }
  return !!process.env.PLAYWRIGHT_PATH && fs.existsSync(process.env.PLAYWRIGHT_PATH);
}

async function browser() {
  if (!(await playwrightOk())) {
    for (const n of ['acceptance', 'mobile', 'tables', 'bar', 'notfound']) skip('browser', n, 'Playwright not found: npm install in tests/, or set PLAYWRIGHT_PATH');
    return mode === 'browser' ? results.push({ tier: 'browser', name: 'playwright', result: 'FAIL', seconds: 0, note: 'browser mode asked for, Playwright missing' }) : null;
  }
  let base = opt('base'), srv = null;
  if (!base) {
    if (!SITE) { skip('browser', 'all', 'needs --base <url> or a site dir to serve'); return; }
    srv = await serve(SITE);
    base = `http://127.0.0.1:${srv.address().port}`;
    console.log(`serving ${SITE} at ${base}`);
  }
  const db = opt('data-base') ? ['--data-base', opt('data-base')] : [];
  const T = path.join(ROOT, 'tests');
  const accArgs = flag('full') ? ['--states', opt('states', 'GA,TX')] : ['--only', 'home,state', '--states', 'GA'];
  await run('browser', 'acceptance', path.join(T, 'acceptance.mjs'), ['--base', base, ...db, ...accArgs, '--no-third-party', '--quiet'], { timeout: flag('full') ? 3600 : 600, note: flag('full') ? undefined : 'home and state budgets, GA' });
  await run('browser', 'mobile', path.join(T, 'mobile.mjs'), ['--base', base], { timeout: 900 });
  await run('browser', 'tables', path.join(T, 'tables.mjs'), ['--base', base, ...(flag('full') ? [] : ['--pages', '/,/state/ga/'])], { timeout: 900 });
  await run('browser', 'bar', path.join(T, 'bar.mjs'), ['--base', base], { timeout: 900 });
  await run('browser', 'notfound', path.join(T, 'notfound.mjs'), ['--base', base], { timeout: 300 });
  // Any other browser test added to tests/ runs too, with --base (and --data-base).
  const known = new Set(['acceptance.mjs', 'mobile.mjs', 'tables.mjs', 'bar.mjs', 'notfound.mjs']);
  for (const f of fs.readdirSync(T).filter((x) => x.endsWith('.mjs') && !known.has(x)).sort()) await run('browser', f.replace(/\.mjs$/, ''), path.join(T, f), ['--base', base, ...db], { timeout: 900 });
  srv?.close();
}

// ------------------------------------------------------------------ main
const t0 = Date.now();
if (mode === 'unit') await unit();
else if (mode === 'build') await build();
else if (mode === 'browser') await browser();
else if (mode === 'all') { await unit(); await build(); await browser(); }
else { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^\/\/ ?/gm, '')); process.exit(mode ? 2 : 0); }

const w = (k, n) => Math.max(n, ...results.map((r) => String(r[k]).length));
const cols = [['tier', 6], ['name', 4], ['result', 6], ['seconds', 7], ['note', 4]].map(([k, n]) => [k, Math.min(110, w(k, n))]);
console.log(`\n${cols.map(([k, n]) => k.padEnd(n)).join('  ')}\n${cols.map(([, n]) => '-'.repeat(n)).join('  ')}`);
for (const r of results) console.log(cols.map(([k, n]) => (k === 'seconds' ? String(r[k]).padStart(n) : String(r[k]).padEnd(n))).join('  '));
const n = (x) => results.filter((r) => r.result === x).length;
console.log(`\n${n('PASS')} passed, ${n('FAIL')} failed, ${n('SKIP')} skipped in ${((Date.now() - t0) / 1000).toFixed(0)} s. ${n('FAIL') ? 'FAIL' : 'PASS'}`);
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ mode, ranAt: new Date().toISOString(), results }, null, 1));
process.exit(n('FAIL') ? 1 : 0);
