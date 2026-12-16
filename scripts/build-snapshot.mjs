#!/usr/bin/env node
// Weekly per-carrier snapshot: the few census facts that change over time, for every active carrier, so
// later builds can find fleet growth, big fleet drops and new-company survival (ROADMAP Tier 4).
// Kept as a gzip file attached to a GitHub Release (tag snap-<ISO week>), NEVER committed.
//
// Usage: node scripts/build-snapshot.mjs <dataDir> <out.json.gz> [--tag <data-release-tag>]
// Reads the carrier shards of a built data/ folder (read only). Per carrier ONLY:
//   USDOT number, power units, drivers, status, date added, safety rating
// No names, no DBA, no city or address, no phone, no email, no officers. Grouped by state of record.
// status: "A" active in the census, "O" active with an out-of-service order on record.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CARRIER_FIELDS } from '../assets/js/datalayout.js';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const [dataArg, outArg] = args.filter((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--')));
if (!dataArg || !outArg) { console.error('usage: build-snapshot.mjs <dataDir> <out.json.gz> [--tag <tag>]'); process.exit(2); }
const DATA = path.resolve(dataArg);
const meta = JSON.parse(fs.readFileSync(path.join(DATA, 'meta.json'), 'utf8'));
if (meta.layout !== 2) throw new Error('build-snapshot reads the v2 data layout only');
const F = Object.fromEntries(CARRIER_FIELDS.map((k, i) => [k, i]));
const at = (r, k) => (F[k] < r.length ? r[F[k]] : 0);

const states = {};
let n = 0;
const dir = path.join(DATA, 'carriers');
for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
  const shard = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const [dot, r] of Object.entries(shard)) {
    if (!Array.isArray(r)) throw new Error(`carriers/${f}: record ${dot} is not a v2 array`);
    const st = at(r, 'st') || '';
    (states[st] ||= []).push([Number(dot), at(r, 'pu') || 0, at(r, 'drv') || 0, at(r, 'oos') ? 'O' : 'A', at(r, 'added') || '', at(r, 'rating') || '']);
    n++;
  }
}
for (const rows of Object.values(states)) rows.sort((a, b) => a[0] - b[0]);
const snap = {
  v: 1,
  dataDate: meta.builtAt.slice(0, 10),
  release: opt('--tag') || process.env.DATA_TAG || null,
  cols: ['dot', 'powerUnits', 'drivers', 'status', 'added', 'rating'],
  note: 'Active carriers in the FMCSA census as built by DOTDecoded. Power units and drivers are self-reported on the MCS-150. status: A active, O active with an out-of-service order. rating: S, C, U or empty (not rated).',
  states: Object.fromEntries(Object.keys(states).sort().map((st) => [st, states[st]])),
};
const gz = zlib.gzipSync(JSON.stringify(snap), { level: 9 });
fs.mkdirSync(path.dirname(path.resolve(outArg)), { recursive: true });
fs.writeFileSync(outArg, gz);
console.log(`snapshot: ${n} carriers in ${Object.keys(states).length} states, data ${snap.dataDate}, ${(gz.length / 1e6).toFixed(1)} MB gzip -> ${outArg}`);
