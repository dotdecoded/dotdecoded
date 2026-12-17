// One-shot vs staged data build: the same responses must give byte-identical data files (CLAUDE.md "Staged
// weekly data"). Runs scripts/build-data.mjs (as a child process: importing it would start a build) with one
// BUILD_ANCHOR and one CACHE_DIR: once in one process, and staged as BUILD_PHASE=global, one BUILD_PHASE=state
// process per place (as scripts/stage-data.mjs runs them) and BUILD_PHASE=assemble; then compares every file.
// Every data file must be byte-identical; meta.json and build.json may differ only in fetch times and build
// seconds (`fetched`, `fetch`, `build`). Also checks that the per-place files of the newer features exist:
// one crashes/<ST>.json, one states/<ST>-revoked.json and one states/<ST>-days.json per place, and insurance/ files.
// Needs the network or a warm cache, so it is not part of the quick tests:
//   CACHE_DIR=<cache> [STATES=VT,DE] [BUILD_ANCHOR=2026-12-16T00:00:00.000Z] [TEST_FORCE_NATIONAL=1] node scripts/tests/oneshot-staged.test.mjs [workDir]
// Without CACHE_DIR it skips: the cache is what makes both builds read the very same responses. A workDir
// argument keeps the two builds there for inspection; without one a temp folder is used and removed.
// (Folded from two tests on 2026-12-16: this one and staged-oneshot.test.mjs from insurance-history.)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
if (!process.env.CACHE_DIR) { console.log('oneshot-staged: skipped (set CACHE_DIR, and STATES, default VT,RI,DE)'); process.exit(0); }
const STATES = (process.env.STATES || 'VT,RI,DE').split(',');
const WORK = process.argv[2] ? path.resolve(process.argv[2]) : mkdtempSync(path.join(os.tmpdir(), 'dd-oneshot-staged-'));
const anchor = process.env.BUILD_ANCHOR || '2026-12-16T00:00:00.000Z';
const env = (extra) => ({ ...process.env, BUILD_ANCHOR: anchor, STATES: STATES.join(','), ...extra });
const run = (extra, label) => {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/build-data.mjs')], { cwd: ROOT, env: env(extra), encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error(r.stdout.slice(-4000), r.stderr.slice(-4000)); throw new Error(`${label} failed`); }
  console.log(`  ${label}: ${Math.round((Date.now() - t) / 1000)}s`);
};
const one = path.join(WORK, 'oneshot'), staged = path.join(WORK, 'staged'), parts = path.join(WORK, 'parts');
try {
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
  const strip = (t) => { const o = JSON.parse(t); delete o.fetched; delete o.fetch; delete o.build; return o; }; // when each part was fetched, build seconds
  let same = 0;
  for (const rel of a) {
    const x = readFileSync(path.join(one, rel)), y = readFileSync(path.join(staged, rel));
    if (rel === 'meta.json' || rel === 'build.json') assert.deepEqual(strip(y), strip(x), `${rel} differs (beyond fetch times)`);
    else assert.ok(x.equals(y), `${rel} differs`);
    same++;
  }
  const crashes = a.filter((f) => f.startsWith('crashes/'));
  assert.equal(crashes.length, STATES.length, 'one crashes/<ST>.json per place');
  for (const st of STATES) assert.ok(a.includes(path.join('states', `${st}-revoked.json`)), `states/${st}-revoked.json written`);
  for (const st of STATES) {
    const f = path.join('states', `${st}-days.json`);
    assert.ok(a.includes(f), `${f} written`);
    const d = JSON.parse(readFileSync(path.join(one, f), 'utf8')), m = JSON.parse(readFileSync(path.join(one, 'states', `${st}.json`), 'utf8')).monthly;
    assert.equal(d.n.reduce((x, y) => x + y, 0), m.reduce((x, y) => x + y.n, 0), `${f}: days add up to the monthly inspections`);
  }
  assert.ok(a.some((f) => f.startsWith('insurance/')), 'insurance files written');
  const us = path.join(one, 'states', 'US-revoked-week.json');
  if (existsSync(us)) { // national files: only with every place or TEST_FORCE_NATIONAL=1
    const h = JSON.parse(readFileSync(us, 'utf8'));
    const sum = STATES.reduce((s, st) => s + JSON.parse(readFileSync(path.join(one, 'states', `${st}-revoked.json`), 'utf8')).rows.length, 0);
    assert.equal(h.total, sum, 'national total = sum of the places (companies in no active census are not counted)');
    assert.equal(h.unplaced, undefined, 'no count of companies outside the census');
  }
  console.log(`oneshot-staged: ${same} files identical (${crashes.length} crash files, ${STATES.length} revoked files${existsSync(us) ? ', national revoked head' : ''}; meta.json and build.json apart from fetch times)`);
} finally {
  if (!process.argv[2]) rmSync(WORK, { recursive: true, force: true });
}
