#!/usr/bin/env node
// Weekly history summary: one small JSON file per ISO week of the DATA date, kept in git under history/.
// Also keeps the live estimates of that data and the check of the previous saved ones (scripts/estimates.mjs).
// FMCSA only publishes today's numbers, so a week not saved is a week lost: this file is how the site can
// later say "US carriers up 0.3% since Dec 8". Aggregates only (national, per state, per city with a page):
// no per-company rows, no names, no personal data.
//
// Usage: node scripts/build-history.mjs <dataDir> [--out <historyDir>] [--tag <data-release-tag>] [--prev-snap <snap.json.gz>] [--snap <snap.json.gz>]
//   dataDir   a built data/ folder (read only): meta.json, states/, cities/
//   --out     where to write (default: history/ in the repo)
//   --tag     the data-* release the folder came from (or env DATA_TAG); recorded in the file
//   --snap / --prev-snap  optional per-carrier snapshots (scripts/build-snapshot.mjs) of this data and of the
//             previous one: adds, per state and nationally, how many USDOT numbers left or joined the active
//             census between the two data dates. Without both, those figures are absent (never guessed).
// The file is named after the ISO week of the data build date (meta.builtAt), never the day the script runs.
// Re-running for the same data writes the same bytes, so a scheduled run with no new data commits nothing.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { cityHasPage } from '../assets/js/paths.js';
import { slugify, CARRIER_FIELDS } from '../assets/js/datalayout.js';
import { estimateInputs, historyEstimates } from './estimates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const DATA = path.resolve(args.find((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--'))) || path.join(ROOT, 'data'));
const OUT = path.resolve(opt('--out') || path.join(ROOT, 'history'));
const TAG = opt('--tag') || process.env.DATA_TAG || null;
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** ISO 8601 week of a YYYY-MM-DD date: "2026-W51". */
export function isoWeek(ymd) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // the Thursday of this week decides the year
  const y = d.getUTCFullYear();
  const wk = Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}
const dash = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

const meta = read(path.join(DATA, 'meta.json'));
const dataDate = meta.builtAt.slice(0, 10);
const COLS = ['carriers', 'powerUnits', 'drivers', 'inspected', 'insp', 'di', 'do', 'vi', 'vo', 'crashes', 'killed', 'injured', 'newWeek', 'newMonth'];
const CITY_COLS = ['carriers', 'powerUnits', 'drivers', 'insp', 'di', 'do', 'vi', 'vo', 'crashes', 'newWeek'];
const row = (o, cols) => cols.map((k) => o[k] ?? 0);

// Cities, read the same way build-pages.mjs reads them (packed _p/_b bundles plus cities with their own file).
function citiesOf(st, head) {
  const dir = path.join(DATA, 'cities', st), m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir)) {
    if (!/^_[pb]\d+\.json$/.test(f) && !(head.cityOwn || []).some((s) => f === `${s}.json`)) continue;
    const j = read(path.join(dir, f));
    if (j.cities && !j.summary) for (const [slug, c] of Object.entries(j.cities)) m.set(slug, c);
    else if (j.slug) m.set(j.slug, j);
  }
  return m;
}

const states = {}, cities = {};
let newFrom = null;
const us = Object.fromEntries(COLS.map((k) => [k, 0]));
for (const { st } of meta.states) {
  const head = read(path.join(DATA, 'states', `${st}.json`));
  if (!head.summary) continue;
  const s = { ...head.summary };
  // New registrations: the week (7 days) and month (30 days) before the data date, from states/<st>-new.json.
  const nf = path.join(DATA, 'states', `${st}-new.json`);
  const cityNew = {};
  if (fs.existsSync(nf)) {
    const n = read(nf), ix = Object.fromEntries(n.cols.map((c, i) => [c, i]));
    const week = n.rows.filter((r) => r[ix.added] > n.from.week);
    s.newWeek = week.length; s.newMonth = n.rows.length;
    newFrom ||= n.from;
    for (const r of week) { const k = slugify(r[ix.city]); cityNew[k] = (cityNew[k] || 0) + 1; }
  }
  states[st] = row(s, COLS);
  for (const k of COLS) us[k] += s[k] || 0;
  const cs = {};
  for (const [slug, c] of [...citiesOf(st, head)].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!cityHasPage(c.summary)) continue; // only cities that can have a page (assets/js/paths.js)
    cs[slug] = row({ ...c.summary, newWeek: cityNew[slug] || 0 }, CITY_COLS);
  }
  if (Object.keys(cs).length) cities[st] = cs;
}
// National inspection figures come from meta.national (every inspection, as the site shows them), the
// rest is the sum of the 56 places.
const N = meta.national;
Object.assign(us, { insp: N.totalInsp, di: N.driverInsp, do: N.driverOos, vi: N.vehicleInsp, vo: N.vehicleOos });

const out = {
  v: 1,
  week: isoWeek(dataDate),
  dataDate,
  release: TAG,
  sources: Object.fromEntries(Object.entries(meta.sources || {}).map(([k, s]) => [k, s.updated || null])),
  window: { start: dash(meta.window.start), end: dash(meta.window.end) },
  newSince: newFrom ? { week: dash(newFrom.week), month: dash(newFrom.month) } : null,
  cols: COLS,
  cityCols: CITY_COLS,
  us: row(us, COLS),
  states,
  cities,
};

// Optional: USDOT numbers that left or joined the active census between two snapshots.
const snapPath = opt('--snap'), prevPath = opt('--prev-snap');
if (snapPath && prevPath && fs.existsSync(snapPath) && fs.existsSync(prevPath)) {
  const load = (p) => JSON.parse(zlib.gunzipSync(fs.readFileSync(p)));
  const cur = load(snapPath), prev = load(prevPath);
  if (cur.dataDate !== dataDate) throw new Error(`--snap is for ${cur.dataDate}, the data is ${dataDate}`);
  if (prev.dataDate < dataDate) {
    const dots = (s) => { const m = new Map(); for (const [st, rows] of Object.entries(s.states)) for (const r of rows) m.set(r[0], st); return m; };
    const a = dots(prev), b = dots(cur);
    const left = {}, joined = {};
    for (const [dot, st] of a) if (!b.has(dot)) left[st] = (left[st] || 0) + 1;
    for (const [dot, st] of b) if (!a.has(dot)) joined[st] = (joined[st] || 0) + 1;
    const sum = (o) => Object.values(o).reduce((x, y) => x + y, 0);
    out.census = { since: prev.dataDate, note: 'USDOT numbers that left or joined the active census between the two data dates, by the state of record (a move between states counts in neither).', left: { us: sum(left), ...left }, joined: { us: sum(joined), ...joined } };
  }
}

// Live estimates (scripts/estimates.mjs): this data's estimate, and the check of the newest earlier saved
// estimate against this data, so later builds can say how close each estimate was. Absent when the data
// has neither monthly series nor carrier shards.
{
  const prev = (fs.existsSync(OUT) ? fs.readdirSync(OUT) : []).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
    .map((f) => read(path.join(OUT, f))).filter((h) => h.dataDate < dataDate && h.estimates?.metrics)
    .sort((a, b) => a.dataDate.localeCompare(b.dataDate)).pop();
  const est = historyEstimates(estimateInputs(DATA, CARRIER_FIELDS), prev?.estimates);
  if (est) out.estimates = est;
}

fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, `${out.week}.json`);
const text = `${JSON.stringify(out)}\n`;
const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
if (old && JSON.parse(old).dataDate > dataDate) throw new Error(`${file} already holds newer data (${JSON.parse(old).dataDate}); not overwriting with ${dataDate}`);
if (old === text) console.log(`history: ${path.relative(process.cwd(), file)} unchanged (${dataDate})`);
else {
  fs.writeFileSync(file, text);
  console.log(`history: wrote ${path.relative(process.cwd(), file)} for data ${dataDate}${TAG ? ` (${TAG})` : ''}: ${Object.keys(states).length} places, ${Object.values(cities).reduce((a, c) => a + Object.keys(c).length, 0)} cities, ${Buffer.byteLength(text)} bytes`);
}
