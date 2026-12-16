// One-shot vs staged data build: the same responses must give byte-identical data files (CLAUDE.md "Staged
// weekly data"). Runs scripts/build-data.mjs twice with one BUILD_ANCHOR and one CACHE_DIR: once in one process,
// once as BUILD_PHASE=global, one BUILD_PHASE=state process per place (as scripts/stage-data.mjs runs them) and
// BUILD_PHASE=assemble; then compares every file. Only build.json (timings, fetch times) and meta.json `fetched`
// may differ. Needs the network or a warm cache, so it is not part of the quick tests:
//   CACHE_DIR=<cache> STATES=VT,RI,DE node scripts/tests/oneshot-staged.test.mjs [workDir]
// Without CACHE_DIR it skips: the cache is what makes both builds read the very same responses.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!process.env.CACHE_DIR) { console.log('oneshot-staged: skipped (set CACHE_DIR, and STATES, default VT,RI,DE)'); process.exit(0); }
const STATES = (process.env.STATES || 'VT,RI,DE').split(',');
const WORK = process.argv[2] ? path.resolve(process.argv[2]) : mkdtempSync(path.join(os.tmpdir(), 'dd-oneshot-staged-'));
const anchor = process.env.BUILD_ANCHOR || new Date(Date.now() - 60000).toISOString();
const env = (extra) => ({ ...process.env, BUILD_ANCHOR: anchor, STATES: STATES.join(','), ...extra });
const run = (extra, label) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-data.mjs')], { env: env(extra), encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error(r.stdout.slice(-4000), r.stderr.slice(-4000)); throw new Error(`${label} failed`); }
  console.log(`  ${label}: ${Math.round((Date.now() - t) / 1000)}s`);
};
const one = path.join(WORK, 'oneshot'), staged = path.join(WORK, 'staged'), parts = path.join(WORK, 'parts');
for (const d of [one, staged, parts]) rmSync(d, { recursive: true, force: true });
console.log(`oneshot-staged: ${STATES.join(', ')}, anchor ${anchor}, in ${WORK}`);
run({ BUILD_OUT_DIR: one }, 'one-shot');
run({ BUILD_PHASE: 'global', BUILD_PARTS_DIR: parts }, 'global part');
for (const st of STATES) run({ BUILD_PHASE: 'state', BUILD_PARTS_DIR: parts, STATES: st }, `part data-${st}`);
run({ BUILD_PHASE: 'assemble', BUILD_PARTS_DIR: parts, BUILD_OUT_DIR: staged }, 'assemble');

const walk = (dir, base = dir, out = []) => {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) walk(p, base, out); else out.push(path.relative(base, p));
  }
  return out;
};
const a = walk(one).sort(), b = walk(staged).sort();
assert.deepEqual(b, a, 'the two builds wrote different file lists');
let same = 0;
for (const rel of a) {
  const x = readFileSync(path.join(one, rel)), y = readFileSync(path.join(staged, rel));
  if (rel === 'build.json') continue; // timings and fetch times only
  if (rel === 'meta.json') {
    const [mx, my] = [x, y].map((t) => { const m = JSON.parse(t); delete m.fetched; return JSON.stringify(m); });
    assert.equal(my, mx, 'meta.json differs (beyond fetched)');
  } else assert.ok(x.equals(y), `${rel} differs`);
  same++;
}
const crashes = a.filter((f) => f.startsWith('crashes/'));
assert.equal(crashes.length, STATES.length, 'one crashes/<ST>.json per place');
console.log(`oneshot-staged: ${same} files identical (${crashes.length} crash files); build.json not compared`);
if (!process.argv[2]) rmSync(WORK, { recursive: true, force: true });
