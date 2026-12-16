// A staged build (global, state, assemble phases) and a one-shot build of the same responses must write the
// same data files. Needs Socrata responses: set CACHE_DIR to a warm cache (or accept a slow network run).
// Run: CACHE_DIR=<cache> [STATES=VT] [BUILD_ANCHOR=2026-12-16T00:00:00.000Z] node scripts/tests/staged-oneshot.test.mjs
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!process.env.CACHE_DIR) { console.log('staged-oneshot: CACHE_DIR not set, skipped (it would fetch everything from Socrata)'); process.exit(0); }
const tmp = mkdtempSync(path.join(tmpdir(), 'dd-stage-'));
const env = { ...process.env, STATES: process.env.STATES || 'VT', BUILD_ANCHOR: process.env.BUILD_ANCHOR || '2026-12-16T00:00:00.000Z' };
const run = (extra) => {
  const r = spawnSync(process.execPath, ['scripts/build-data.mjs'], { cwd: ROOT, env: { ...env, ...extra }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`build-data ${JSON.stringify(extra)} failed:\n${r.stdout.slice(-2000)}\n${r.stderr.slice(-2000)}`);
};
const parts = path.join(tmp, 'parts'), staged = path.join(tmp, 'staged'), oneshot = path.join(tmp, 'oneshot');
try {
  for (const phase of ['global', 'state']) run({ BUILD_PHASE: phase, BUILD_PARTS_DIR: parts });
  run({ BUILD_PHASE: 'assemble', BUILD_PARTS_DIR: parts, BUILD_OUT_DIR: staged });
  run({ BUILD_OUT_DIR: oneshot });
  const files = (dir, rel = '') => readdirSync(path.join(dir, rel)).flatMap((n) => (statSync(path.join(dir, rel, n)).isDirectory() ? files(dir, path.join(rel, n)) : [path.join(rel, n)])).sort();
  const a = files(staged), b = files(oneshot);
  assert.deepEqual(a, b, 'same file list');
  assert.ok(a.some((f) => f.startsWith('insurance/')), 'insurance files written');
  let n = 0;
  for (const f of a) {
    const x = readFileSync(path.join(staged, f), 'utf8'), y = readFileSync(path.join(oneshot, f), 'utf8');
    if (f === 'meta.json' || f === 'build.json') {
      const strip = (t) => { const o = JSON.parse(t); delete o.fetched; delete o.fetch; delete o.build; return o; }; // when each part was fetched, build seconds
      assert.deepEqual(strip(x), strip(y), f);
    } else assert.equal(x, y, `${f} differs`);
    n++;
  }
  console.log(`staged-oneshot ok: ${n} files identical (${env.STATES}; meta.json and build.json apart from fetch times)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
