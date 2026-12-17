#!/usr/bin/env node
/**
 * Guard for a new data release: run on the freshly built data/ before it is packed and published,
 * so a broken FMCSA week (an empty pull, a missing state, a paging bug) never becomes the Latest release.
 *
 * Usage:  node scripts/check-data-release.mjs <dataDir> [--prev <previous data/meta.json>] [--report <file.json>]
 * Exit 1 with one line per problem; exit 0 prints a short summary.
 *
 * Structural checks (always): meta.json and build.json parse, all 56 places present with carriers > 0, every
 * state has its three state files (and, when the release has them, all 56 -revoked.json files and the national
 * US-revoked-week.json), each folder the build owns is non-empty, no empty or unparsable JSON file,
 * national rankings exist, the violations view (viol/meta.json, viol/US.json, one file per place, carrier
 * shards) exists, total size under the 1 GB Pages limit, and no street address, PO box or state and ZIP left in
 * any name, DBA or city (scripts/no-address.mjs: every short string in every file; a carrier's city also may not
 * be a unit, a road or end in a ZIP).
 * Against the previous release (--prev): data date newer, US carriers within -MAX_US_DROP / +MAX_US_RISE,
 * each place within -MAX_STATE_DROP (places with at least MIN_STATE_FOR_PCT carriers), national inspections
 * within -MAX_INSP_DROP. Thresholds are env-overridable (fractions, e.g. MAX_US_DROP=0.05).
 */
import fs from 'node:fs';
import path from 'node:path';
import { STATE_NAMES } from '../assets/js/states.js';
import { hasAddress, cityHasAddress } from './no-address.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
const DIR = path.resolve(args.find((a, i) => !a.startsWith('--') && !['--prev', '--report'].includes(args[i - 1])) || 'data');
const PREV = opt('--prev');
const REPORT = opt('--report');
const num = (k, d) => { const v = Number(process.env[k] ?? d); if (!(v >= 0)) throw new Error(`${k} must be a number >= 0`); return v; };
const T = {
  MAX_US_DROP: num('MAX_US_DROP', 0.05),        // a normal week moves US carriers by well under 1%
  MAX_US_RISE: num('MAX_US_RISE', 0.10),        // a big jump usually means duplicated rows (Socrata paging)
  MAX_STATE_DROP: num('MAX_STATE_DROP', 0.15),
  MIN_STATE_FOR_PCT: num('MIN_STATE_FOR_PCT', 500), // tiny territories swing by a few carriers
  MAX_INSP_DROP: num('MAX_INSP_DROP', 0.10),
  MAX_BYTES: num('MAX_BYTES', 1_000_000_000),   // GitHub Pages refuses a site over 1 GB
};
const CODES = Object.keys(STATE_NAMES);
const OWNED = ['carriers', 'cities', 'rankings', 'states', 'search', 'mc', 'insurance'];
const problems = [];
const bad = (m) => problems.push(m);
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

let meta = null;
try { meta = readJSON(path.join(DIR, 'meta.json')); } catch (e) { bad(`meta.json missing or unreadable: ${e.message}`); }
if (meta) {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(meta.builtAt || '')) bad(`meta.builtAt is not a date: ${meta.builtAt}`);
  if (meta.layout !== 2) bad(`meta.layout is ${meta.layout}, expected 2`);
  if (meta.nationalRankings !== 'US') bad('no national rankings (meta.nationalRankings): was this a build of all 56 places?');
  const got = new Map((meta.states || []).map((s) => [s.st, s]));
  for (const st of CODES) {
    const s = got.get(st);
    if (!s) { bad(`${st}: missing from meta.states`); continue; }
    if (!(s.carriers > 0)) bad(`${st}: ${s.carriers} carriers`);
    for (const f of [`${st}.json`, `${st}-cities.json`, `${st}-new.json`]) if (!fs.existsSync(path.join(DIR, 'states', f))) bad(`states/${f} missing`);
  }
  for (const st of got.keys()) if (!CODES.includes(st)) bad(`${st}: unexpected place in meta.states`);
  // Authority inactive this week (#21): optional (a staged cycle whose global part predates it has none),
  // but all or nothing: every place's file and the national head, or none of them.
  const rev = CODES.filter((st) => fs.existsSync(path.join(DIR, 'states', `${st}-revoked.json`)));
  if (rev.length && rev.length < CODES.length) bad(`states/<ST>-revoked.json exists for ${rev.length} of ${CODES.length} places (missing: ${CODES.filter((st) => !rev.includes(st)).join(', ')})`);
  if (rev.length && !fs.existsSync(path.join(DIR, 'states', 'US-revoked-week.json'))) bad('states/US-revoked-week.json missing (the places have -revoked.json)');
  if (!(meta.national?.totalInsp > 0)) bad('meta.national.totalInsp is empty');
  // Insurance filings (ROADMAP #18): one file per USDOT % insShards, every one present.
  if (!(Number.isInteger(meta.insShards) && meta.insShards > 0)) bad(`meta.insShards is ${meta.insShards}: no insurance files`);
  else {
    const n = fs.existsSync(path.join(DIR, 'insurance')) ? fs.readdirSync(path.join(DIR, 'insurance')).filter((f) => f.endsWith('.json')).length : 0;
    if (n !== meta.insShards) bad(`insurance/ has ${n} files, meta.insShards says ${meta.insShards}`);
  }
}
try { readJSON(path.join(DIR, 'build.json')); } catch (e) { bad(`build.json missing or unreadable: ${e.message}`); }
for (const f of OWNED) {
  const d = path.join(DIR, f);
  if (!fs.existsSync(d) || !fs.readdirSync(d).length) bad(`${f}/ is missing or empty`);
}
// Crash posts (data/crashes/<ST>.json): a warning, not a failure, so a staged cycle whose parts were fetched
// before the crash pull existed still publishes; the page build skips places without a file.
const C = path.join(DIR, 'crashes');
const noCrash = CODES.filter((st) => !fs.existsSync(path.join(C, `${st}.json`)));
if (noCrash.length) console.log(`::warning::crashes/ has no file for ${noCrash.length} places (${noCrash.slice(0, 10).join(', ')}${noCrash.length > 10 ? ', ...' : ''}): no crash posts for them this week`);
const V = path.join(DIR, 'viol');
for (const f of ['meta.json', 'US.json', ...CODES.map((st) => `${st}.json`)]) if (!fs.existsSync(path.join(V, f))) bad(`viol/${f} missing`);
if (!fs.existsSync(path.join(V, 'carriers')) || !fs.readdirSync(path.join(V, 'carriers')).length) bad('viol/carriers/ is missing or empty');

// Addresses typed into the name, DBA or city box (privacy): the data build cuts them, this proves it did.
const addr = { n: 0, samples: [] };
const addrHit = (rel, what, v) => { addr.n++; if (addr.samples.length < 20) addr.samples.push(`${rel}: ${what} "${v}"`); };
function scanAddresses(rel, j) {
  if (rel.startsWith(`carriers${path.sep}`)) {
    for (const [dot, r] of Object.entries(j)) {
      if (!Array.isArray(r)) continue;
      if (typeof r[0] === 'string' && hasAddress(r[0])) addrHit(rel, `USDOT ${dot} name`, r[0]);
      if (typeof r[1] === 'string' && hasAddress(r[1])) addrHit(rel, `USDOT ${dot} dba`, r[1]);
      if (typeof r[2] === 'string' && cityHasAddress(r[2])) addrHit(rel, `USDOT ${dot} city`, r[2]);
    }
    return;
  }
  (function walkJ(x) {
    if (typeof x === 'string') { if (x.length < 300 && /\d/.test(x) && /[A-Za-z]/.test(x) && hasAddress(x)) addrHit(rel, 'text', x); }
    else if (x && typeof x === 'object') for (const k in x) walkJ(x[k]);
  })(j);
}

let files = 0, bytes = 0;
if (fs.existsSync(DIR)) {
  for (const p of walk(DIR)) {
    const size = fs.statSync(p).size;
    files++; bytes += size;
    const rel = path.relative(DIR, p);
    if (!size) { bad(`${rel} is empty`); continue; }
    if (p.endsWith('.json')) {
      let j;
      try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { bad(`${rel} is not valid JSON`); continue; }
      scanAddresses(rel, j);
    }
  }
}
if (addr.n) {
  bad(`${addr.n} street addresses, PO boxes or ZIPs left in names, DBAs or cities (fix scripts/no-address.mjs or its use in the build), first: ${addr.samples.join('; ')}`);
}
if (bytes >= T.MAX_BYTES) bad(`data is ${bytes} bytes, over the ${T.MAX_BYTES} byte Pages limit`);

const usNow = meta ? (meta.states || []).reduce((a, s) => a + (s.carriers || 0), 0) : 0;
const summary = { dataDate: meta?.builtAt?.slice(0, 10), window: meta?.window && `${meta.window.start}-${meta.window.end}`, usCarriers: usNow, totalInsp: meta?.national?.totalInsp, files, bytes, addresses: addr.n };

if (PREV && meta) {
  const prev = readJSON(PREV);
  const pct = (a, b) => (b ? (a - b) / b : 0);
  if (!(meta.builtAt > prev.builtAt)) bad(`data date ${meta.builtAt} is not newer than the previous release (${prev.builtAt})`);
  const usPrev = (prev.states || []).reduce((a, s) => a + (s.carriers || 0), 0);
  const d = pct(usNow, usPrev);
  if (d < -T.MAX_US_DROP) bad(`US carriers fell ${(d * 100).toFixed(1)}% (${usPrev} -> ${usNow}), limit ${T.MAX_US_DROP * 100}%`);
  if (d > T.MAX_US_RISE) bad(`US carriers rose ${(d * 100).toFixed(1)}% (${usPrev} -> ${usNow}), limit ${T.MAX_US_RISE * 100}%`);
  const prevBy = new Map((prev.states || []).map((s) => [s.st, s.carriers]));
  for (const s of meta.states || []) {
    const p = prevBy.get(s.st);
    if (p >= T.MIN_STATE_FOR_PCT && pct(s.carriers, p) < -T.MAX_STATE_DROP) bad(`${s.st}: carriers fell ${(pct(s.carriers, p) * 100).toFixed(1)}% (${p} -> ${s.carriers}), limit ${T.MAX_STATE_DROP * 100}%`);
  }
  const di = pct(meta.national?.totalInsp || 0, prev.national?.totalInsp || 0);
  if (di < -T.MAX_INSP_DROP) bad(`national inspections fell ${(di * 100).toFixed(1)}%, limit ${T.MAX_INSP_DROP * 100}%`);
  Object.assign(summary, { prevDataDate: prev.builtAt?.slice(0, 10), prevUsCarriers: usPrev, usChangePct: +(d * 100).toFixed(2), inspChangePct: +(di * 100).toFixed(2) });
}

if (REPORT) fs.writeFileSync(REPORT, JSON.stringify({ ok: !problems.length, problems, summary, thresholds: T }, null, 1));
console.log(JSON.stringify(summary));
if (problems.length) {
  for (const m of problems.slice(0, 50)) console.error(`::error::${m}`);
  if (problems.length > 50) console.error(`... and ${problems.length - 50} more`);
  console.error(`Data check FAILED (${problems.length} problems): not publishing.`);
  process.exit(1);
}
console.log('Data check passed.');
