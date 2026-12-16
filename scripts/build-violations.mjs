#!/usr/bin/env node
/**
 * DOTDecoded violations build ("what inspectors find").
 *
 * Source: FMCSA "Vehicle Inspections and Violations" (876r-jsdb). That file has no
 * carrier state, DOT number or date, so for each state we page that state's inspections
 * from the inspection file (fx4q-ay7w) and fetch their violations by inspection_id in
 * batches. Only inspections with at least one violation are looked up (viol_total > 0).
 * Violations are folded into counts batch by batch, so memory stays flat.
 *
 * Usage:   node scripts/build-violations.mjs
 * Env:     STATES=GA,CA     states to build (default: the states in data/meta.json, else GA)
 *          VIOL_OUT_DIR=... output folder (default data/viol)
 *          VIOL_SHARDS=1000 number of carrier shards (default 1000)
 *          RESUME=1         keep finished states from an interrupted run
 *          KEEP_PARTS=1     keep per-state results in <out>.parts after the swap, so a later
 *                           RESUME=1 KEEP_PARTS=1 VIOL_SHARDS=2000 run re-shards without refetching
 *          COMBINE_PASSES=8 shards are written in this many rounds to keep memory small
 *                           (must divide VIOL_SHARDS, else 1 round)
 *          VIOL_PARTS_DIR=... read/write per-state parts here instead of <out>.parts (never deleted)
 *          NATIONAL_STATES=all  national HOS benchmark from these parts ("all" = every part in the
 *                           parts folder) instead of only the STATES being published. US.json and
 *                           the United States view are written only when STATES covers that set.
 *          Publishing states one by one from kept national parts (no download, ~15 s):
 *            STATES=GA,TX,FL VIOL_PARTS_DIR=../dotdecoded-cache/viol-parts NATIONAL_STATES=all RESUME=1 \
 *              node --max-old-space-size=256 scripts/build-violations.mjs
 *          Parts live in ../dotdecoded-cache/viol-parts, beside the site folder, never deployed.
 *
 * WHEN THE 24-MONTH WINDOW MOVES (data/meta.json gets a new window), every kept part is stale.
 * The exact national benchmark then needs ONE FULL NATIONAL REFETCH (~25 min, ~3,100 requests):
 *   STATES=<all 56> VIOL_PARTS_DIR=../dotdecoded-cache/viol-parts VIOL_OUT_DIR=<scratch> \
 *     node --max-old-space-size=256 scripts/build-violations.mjs
 * (no RESUME: refetches every part), then the ~15 s command above for the live states.
 * Until then a partial build stops with "national part is for another window" rather than
 * publish a benchmark mixed from two windows; a stale published state alone is refetched.
 *          BUILD_ANCHOR=<ISO time>  the moment the window and meta.builtAt come from (default: now; the
 *                           window of data/meta.json wins when there is one and must agree). A staged
 *                           build (scripts/stage-data.mjs) passes its cycle anchor to every part.
 *          VIOL_PARTS_ONLY=1  fetch the parts of STATES into VIOL_PARTS_DIR and stop (no combine, no
 *                           swap): one resumable part per place for the staged build. The combine runs
 *                           later with every part present (RESUME=1 NATIONAL_STATES=all), no refetch.
 *          SODA_APP_TOKEN=... from the environment only; works without it, but strongly recommended on CI
 *                           (shared runner IPs get throttled). SODA_DELAY_MS and friends: scripts/soda-fetch.mjs
 *
 * Memory: Node only collects garbage when it must, so peak memory follows the heap limit, not
 * what the build needs. On a small CI runner use: node --max-old-space-size=256 scripts/build-violations.mjs
 * (the national combine finishes with a 192 MB heap, about 260 MB RSS).
 * Parts: <ST>.json (state file, codes, build stats) + <ST>.carriers.ndjson (one carrier per line).
 * Parts in the older single-file layout are split once on the next RESUME run.
 *
 * Output (built in <out>.tmp, swapped into <out> only when everything succeeded):
 *   meta.json                    categories, window, shard count, exact national HOS, sources
 *   <ST>.json                    per state: categories, top codes, leaders, months, HOS
 *   US.json                      all built states combined, plus a per-state table
 *   carriers/<shard>.json        per-carrier counts, carriers with 5+ inspections only
 *
 * Privacy: allow-list $select only; any forbidden column aborts the build.
 * Nothing here identifies a driver or an inspector: we keep only counts per carrier.
 */
import { mkdir, writeFile, rm, readFile, stat, readdir, rename, access } from 'node:fs/promises';
import path from 'node:path';
import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createSodaFetch } from './soda-fetch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const OUT = process.env.VIOL_OUT_DIR ? path.resolve(process.env.VIOL_OUT_DIR) : path.join(DATA, 'viol');
const TMP = `${OUT}.tmp`;
const KEEP_PARTS = process.env.KEEP_PARTS === '1';
const PARTS = process.env.VIOL_PARTS_DIR ? path.resolve(process.env.VIOL_PARTS_DIR)
  : KEEP_PARTS ? `${OUT}.parts` : path.join(TMP, '_parts');
const OWN_PARTS = !process.env.VIOL_PARTS_DIR && !KEEP_PARTS; // only then may the build delete them
const RESUME = process.env.RESUME === '1';
const SHARDS = Math.max(1, Number(process.env.VIOL_SHARDS) || 1000);
const APP_TOKEN = process.env.SODA_APP_TOKEN || '';
const PORTAL = 'https://data.transportation.gov';
const PAGE = 50000;
const ID_BATCH = 1000;   // inspection ids per violations request (~9 KB URL)
const PARALLEL = 4;
const MIN_INSP_FOR_RATE = 5;
const MIN_INSP_FOR_SHARD = 5; // fewer: the page says "not enough data" from the carrier record
// States table: a place's rates are shown only with this many inspections (driver inspections
// for hours of service). At 1,000, a 95% interval on a ~10% rate is about ±2 points.
const MIN_INSP_FOR_STATE_RATE = 1000;
const TOP_CODES = 40;

const DATASETS = {
  inspections: { id: 'fx4q-ay7w', name: 'FMCSA Vehicle Inspection File' },
  violations: { id: '876r-jsdb', name: 'FMCSA Vehicle Inspections and Violations' },
};

const FORBIDDEN = [
  /phone/i, /fax/i, /email/i, /officer/i, /street/i, /mailing/i, /license/i, /name/i,
  /vehicle_id_number/i, /\bvin\b/i, /plate/i, /policy_no/i, /dun_bradstreet/i, /shipper/i, /citation/i,
];
const INSP_COLS = ['inspection_id', 'dot_number', 'insp_date', 'insp_level_id', 'viol_total'];
const VIOL_COLS = ['inspection_id', 'viol_code', 'part_no', 'insp_viol_unit', 'insp_violation_category_id', 'out_of_service_indicator'];

/** Same rule the site uses to find a carrier's shard: dot % count, zero-padded. */
export const shardKey = (dot, count = SHARDS) => String(dot % count).padStart(String(count - 1).length, '0');

// Driver-friendly groups built from FMCSA's insp_violation_category_id.
// Category 99 ("unassigned") and anything unmapped fall back to the CFR part number.
export const CATEGORIES = [
  { key: 'brakes', label: 'Brakes', ids: [15, 16] },
  { key: 'lights', label: 'Lights', ids: [20] },
  { key: 'tires', label: 'Tires', ids: [23] },
  { key: 'wheels', label: 'Wheels, hubs & rims', ids: [24] },
  { key: 'hos', label: 'Hours of service & logs', ids: [2, 3, 4, 5, 6, 7, 49, 50] },
  { key: 'licence', label: 'Licence, CDL & medical card', ids: [1, 8, 53, 54] },
  { key: 'driving', label: 'Driving: speeding, seat belt, traffic', ids: [11, 12, 13, 40, 41, 42, 43, 44, 45, 46, 48] },
  { key: 'drugs', label: 'Drugs & alcohol', ids: [9, 10] },
  { key: 'cargo', label: 'Load securement', ids: [25, 34, 55] },
  { key: 'weight', label: 'Weight & size', ids: [47] },
  { key: 'periodic', label: 'Annual inspection paperwork', ids: [29] },
  { key: 'registration', label: 'Registration, markings & permits', ids: [51, 52] },
  { key: 'glass', label: 'Windshield & wipers', ids: [26] },
  { key: 'emergency', label: 'Emergency equipment', ids: [28] },
  { key: 'vehicle', label: 'Other truck & trailer parts', ids: [17, 18, 19, 21, 22, 27, 30] },
  { key: 'hazmat', label: 'Hazmat', ids: [31, 32, 33, 35, 36, 37, 38, 39] },
  { key: 'other', label: 'Other state & local laws', ids: [14] },
];
const CAT_INDEX = new Map(CATEGORIES.map((c, i) => [c.key, i]));
const BY_ID = new Map(CATEGORIES.flatMap((c) => c.ids.map((id) => [id, c.key])));
const HAZMAT_PARTS = new Set(['107', '171', '172', '173', '177', '178', '179', '180']);

function categoryOf(v) {
  if (v.part_no === '395') return 'hos'; // every Part 395 rule is hours of service
  const k = BY_ID.get(Number(v.insp_violation_category_id));
  if (k) return k;
  const p = v.part_no;
  if (p === '383' || p === '391') return 'licence';
  if (p === '393' || p === '396') return 'vehicle';
  if (HAZMAT_PARTS.has(p)) return 'hazmat';
  return 'other';
}
const isHos = (v) => v.part_no === '395' || v.viol_code === '392.2H';

// ---------------------------------------------------------------- helpers

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const clean = (s) => (s || '').toString().replace(/\s+/g, ' ').trim();
const exists = (p) => access(p).then(() => true, () => false);

const STATS = { requests: 0, retries: 0, throttled: 0, rows: 0, peakRss: 0 };
const memTimer = setInterval(() => { STATS.peakRss = Math.max(STATS.peakRss, process.memoryUsage().rss); }, 500);
memTimer.unref();

function checkPrivate(rows, id) {
  for (const row of rows.slice(0, 50)) {
    for (const key of Object.keys(row)) {
      if (FORBIDDEN.some((re) => re.test(key))) {
        throw new Error(`Privacy guard: dataset ${id} returned forbidden column "${key}". Fix the $select list.`);
      }
    }
  }
}

/** GET with retry and pacing; throttling, Retry-After and fail-fast rules: scripts/soda-fetch.mjs. */
const getJSON = createSodaFetch({ token: APP_TOKEN, log, stats: STATS });

/** Page through every row matching params, handing each page to onPage (nothing is kept here). */
async function sodaEach(id, params, label, onPage) {
  let total = 0;
  for (let offset = 0; ; offset += PAGE) {
    const qs = new URLSearchParams({ ...params, $order: ':id', $limit: String(PAGE), $offset: String(offset) });
    const page = await getJSON(`${PORTAL}/resource/${id}.json?${qs}`);
    checkPrivate(page, id);
    onPage(page);
    total += page.length; STATS.rows += page.length;
    log(`  ${label}: ${total.toLocaleString()} rows`);
    if (page.length < PAGE) return total;
  }
}

async function aggregate(id, params) {
  const rows = await getJSON(`${PORTAL}/resource/${id}.json?${new URLSearchParams(params)}`);
  checkPrivate(rows, id);
  STATS.rows += rows.length;
  return rows;
}

async function datasetUpdated(id) {
  try {
    const v = await getJSON(`${PORTAL}/api/views/${id}.json`, 3);
    const t = v.rowsUpdatedAt || v.viewLastModified;
    return t ? new Date(t * 1000).toISOString().slice(0, 10) : null;
  } catch { return null; }
}

async function writeJSON(dir, rel, data) {
  const file = path.join(dir, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data));
}
const readJSON = async (file) => JSON.parse(await readFile(file, 'utf8'));

// Carrier rows of a part live in <st>.carriers.ndjson, one JSON array per line, so the combine
// step can stream them instead of parsing one huge array (CA alone is ~100k rows).
const carrierFile = (st) => path.join(PARTS, `${st}.carriers.ndjson`);
async function writeLines(file, rows) {
  await mkdir(path.dirname(file), { recursive: true });
  const out = createWriteStream(file);
  let buf = '';
  for (const r of rows) {
    buf += JSON.stringify(r) + '\n';
    if (buf.length < 1 << 20) continue;
    const ok = out.write(buf);
    buf = '';
    if (!ok) await once(out, 'drain');
  }
  out.end(buf);
  await once(out, 'finish');
}
async function* readLines(file) {
  const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) if (line) yield JSON.parse(line);
}

// ---------------------------------------------------------------- window: same as data/meta.json

async function loadSiteMeta() {
  try { return await readJSON(path.join(DATA, 'meta.json')); } catch { return null; }
}
const ANCHOR = process.env.BUILD_ANCHOR ? new Date(process.env.BUILD_ANCHOR) : null;
if (ANCHOR && !Number.isFinite(+ANCHOR)) throw new Error(`BUILD_ANCHOR is not a date: ${process.env.BUILD_ANCHOR}`);
const PARTS_ONLY = process.env.VIOL_PARTS_ONLY === '1';
function computeWindow() {
  const now = ANCHOR || new Date();
  const cur = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const start = cur - 24;
  const ms = (idx) => new Date(Date.UTC(Math.floor(idx / 12), idx % 12, 1));
  return {
    start: ymd(ms(start)), mid: ymd(ms(start + 12)),
    end: ymd(new Date(ms(cur) - 86400000)), endExclusive: ymd(ms(cur)),
    months: Array.from({ length: 24 }, (_, i) => ms(start + i).toISOString().slice(0, 7)),
  };
}

const DRIVER_LEVELS = new Set(['1', '2', '3', '6']);

// ---------------------------------------------------------------- code descriptions (cached across states)

const DESC = new Map();
async function describe(codes) {
  const want = [...new Set(codes)].filter((c) => !DESC.has(c));
  for (let i = 0; i < want.length; i += 50) {
    const chunk = want.slice(i, i + 50);
    const rows = await aggregate(DATASETS.violations.id, {
      $select: 'viol_code, max(viol_desc) AS d', $group: 'viol_code',
      $where: `viol_code in (${chunk.map((c) => `'${c.replace(/'/g, "''")}'`).join(',')})`,
    });
    for (const c of chunk) DESC.set(c, '');
    for (const r of rows) DESC.set(clean(r.viol_code).toUpperCase(), clean(r.d));
  }
}

// ---------------------------------------------------------------- summaries shared by state and US files

const emptyCats = () => CATEGORIES.map(() => [0, 0]); // [violations, out-of-service]
const emptyMonths = () => Array.from({ length: 24 }, () => ({ n: 0, oos: 0, cats: CATEGORIES.map(() => 0) }));

/** codes: Map code -> { code, part, n, oos, d, cats: Map(catIndex -> count) } */
async function leaderLists(codes) {
  const list = [...codes.values()].map((e) => ({ ...e, cat: CATEGORIES[[...e.cats].sort((a, b) => b[1] - a[1])[0][0]].key }));
  const top = [...list].sort((a, b) => b.n - a.n || (a.code < b.code ? -1 : 1)).slice(0, TOP_CODES);
  const driverTop = list.filter((e) => e.d > 0).sort((a, b) => b.d - a.d || (a.code < b.code ? -1 : 1)).slice(0, 20);
  const oosTop = list.filter((e) => e.oos > 0).sort((a, b) => b.oos - a.oos || (a.code < b.code ? -1 : 1)).slice(0, 20);
  await describe([...top, ...driverTop, ...oosTop].map((e) => e.code));
  const row = (e) => ({ code: e.code, part: e.part, cat: e.cat, n: e.n, oos: e.oos, driver: e.d, desc: DESC.get(e.code) || '' });
  return { topCodes: top.map(row), driverLeaders: driverTop.map(row), oosLeaders: oosTop.map(row) };
}

// ---------------------------------------------------------------- per-state build

async function buildState(st, W) {
  log(`=== ${st} ===`);
  const t0 = Date.now(), r0 = STATS.requests, rt0 = STATS.retries;
  const monthIdx = new Map(W.months.map((m, i) => [m.replace('-', ''), i]));

  // inspection_id -> [dot, monthIndex, driverLevel, counted(withViol), hosCounted]
  const byId = new Map();
  const carriers = new Map();
  const carrier = (dot) => {
    let c = carriers.get(dot);
    if (!c) carriers.set(dot, (c = { n: 0, di: 0, withViol: 0, hosInsp: 0, v: 0, oos: 0, cats: emptyCats() }));
    return c;
  };
  let inspections = 0, stateDi = 0, violTotal = 0;
  await sodaEach(DATASETS.inspections.id, {
    $select: INSP_COLS.join(','),
    $where: `insp_carrier_state='${st}' AND insp_date >= '${W.start}' AND insp_date < '${W.endExclusive}'`,
  }, `${st} inspections`, (page) => {
    for (const r of page) {
      inspections++;
      const dot = num(r.dot_number);
      const mi = r.insp_date ? monthIdx.get(r.insp_date.slice(0, 6)) : undefined;
      if (!dot || mi === undefined) continue;
      const c = carrier(dot);
      const drv = DRIVER_LEVELS.has(String(r.insp_level_id));
      c.n++;
      if (drv) { c.di++; stateDi++; }
      violTotal += num(r.viol_total);
      if (num(r.viol_total) > 0) byId.set(r.inspection_id, [dot, mi, drv, false, false]);
    }
  });
  log(`${st}: ${inspections.toLocaleString()} inspections, ${byId.size.toLocaleString()} with violations`);

  // Fetch violations by inspection id and fold each batch in as it arrives.
  const stateCats = emptyCats();
  const codes = new Map();
  const months = emptyMonths();
  let total = 0, totalOos = 0, driverTotal = 0, unmatched = 0, withViol = 0, withHos = 0;
  const fold = (v) => {
    const i = byId.get(v.inspection_id);
    if (!i) { unmatched++; return; }
    const [dot, mi, drv] = i;
    const k = CAT_INDEX.get(categoryOf(v));
    const oos = v.out_of_service_indicator === 'Y';
    const c = carrier(dot);
    if (!i[3]) { i[3] = true; c.withViol++; withViol++; }
    c.v++; c.cats[k][0]++;
    if (oos) { c.oos++; c.cats[k][1]++; }
    stateCats[k][0]++; if (oos) stateCats[k][1]++;
    total++; if (oos) totalOos++;
    months[mi].n++; months[mi].cats[k]++; if (oos) months[mi].oos++;
    const code = clean(v.viol_code).toUpperCase();
    let e = codes.get(code);
    if (!e) codes.set(code, (e = { code, part: clean(v.part_no), n: 0, oos: 0, d: 0, cats: new Map() }));
    e.n++; if (oos) e.oos++;
    if (v.insp_viol_unit === 'D') { e.d++; driverTotal++; }
    e.cats.set(k, (e.cats.get(k) || 0) + 1);
    if (drv && !i[4] && isHos(v)) { i[4] = true; c.hosInsp++; withHos++; }
  };
  const ids = [...byId.keys()];
  const nBatches = Math.ceil(ids.length / ID_BATCH);
  let next = 0, done = 0;
  const worker = async () => {
    for (let b; (b = next < nBatches ? next++ : null) !== null;) {
      const chunk = ids.slice(b * ID_BATCH, (b + 1) * ID_BATCH);
      const rows = await aggregate(DATASETS.violations.id, {
        $select: VIOL_COLS.join(','), $where: `inspection_id in (${chunk.join(',')})`, $limit: String(PAGE),
      });
      if (rows.length >= PAGE) throw new Error('Violation batch hit the page limit; lower ID_BATCH');
      for (const r of rows) fold(r);
      if (++done % 100 === 0) log(`  ${st} violations: ${done}/${nBatches} batches, ${total.toLocaleString()} rows`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  log(`${st}: ${total.toLocaleString()} violations`);

  const stateFile = {
    st,
    inspections,
    inspectionsWithViolations: byId.size,
    violations: total,
    violTotalInInspectionFile: violTotal,
    oos: totalOos,
    driverViolations: driverTotal,
    categories: CATEGORIES.map((c, i) => ({ key: c.key, n: stateCats[i][0], oos: stateCats[i][1] })),
    ...(await leaderLists(codes)),
    months: months.map((m, i) => ({ month: W.months[i], n: m.n, oos: m.oos, cats: m.cats })),
    hos: { driverInsp: stateDi, withHos, rate: stateDi ? withHos / stateDi : null },
    unmatched,
  };
  const build = { seconds: Math.round((Date.now() - t0) / 1000), requests: STATS.requests - r0, retries: STATS.retries - rt0, batches: nBatches, carriers: carriers.size, inspectionsWithDetail: withViol };
  // Everything the final combine step needs, so a resumed run never refetches this state.
  // Carrier lines first: the part's .json existing means the part is complete (RESUME checks it).
  await writeLines(carrierFile(st), (function* () {
    for (const [dot, c] of carriers) yield [dot, c.n, c.di, c.withViol, c.hosInsp, c.v, c.oos, c.cats];
  })());
  await writeJSON(PARTS, `${st}.json`, {
    stateFile, build,
    codes: [...codes.values()].map((e) => [e.code, e.part, e.n, e.oos, e.d, [...e.cats]]),
  });
  log(`${st}: done in ${build.seconds}s, ${build.requests} requests, ${build.retries} retries`);
}

// ---------------------------------------------------------------- combine, write, swap

async function combine(states, W, updated, national = states) {
  log('Combining states');
  const codes = new Map();
  const cats = emptyCats();
  const months = emptyMonths();
  const table = [];
  const builds = {};
  const sum = { inspections: 0, inspectionsWithViolations: 0, violations: 0, violTotalInInspectionFile: 0, oos: 0, driverViolations: 0, unmatched: 0, driverInsp: 0, withHos: 0 };
  for (const st of states) {
    let part = await readJSON(path.join(PARTS, `${st}.json`));
    if (part.carriers) {
      // Older part with carriers inline: split it once into the streamable layout.
      await writeLines(carrierFile(st), part.carriers);
      delete part.carriers;
      await writeJSON(PARTS, `${st}.json`, part);
      part = await readJSON(path.join(PARTS, `${st}.json`));
    }
    const s = part.stateFile;
    if (!sameWindow(s, W)) throw new Error(`${st}: part is for another window than data/meta.json; rebuild it`);
    await writeJSON(TMP, `${st}.json`, s);
    builds[st] = part.build;
    for (const k of Object.keys(sum)) if (k in s) sum[k] += s[k];
    sum.driverInsp += s.hos.driverInsp; sum.withHos += s.hos.withHos;
    s.categories.forEach((c, i) => { cats[i][0] += c.n; cats[i][1] += c.oos; });
    s.months.forEach((m, i) => { months[i].n += m.n; months[i].oos += m.oos; m.cats.forEach((x, j) => { months[i].cats[j] += x; }); });
    table.push({ st, inspections: s.inspections, inspectionsWithViolations: s.inspectionsWithViolations, violations: s.violations, oos: s.oos, driverViolations: s.driverViolations, hos: s.hos, carriers: part.build.carriers });
    for (const [code, p, n, oos, d, cm] of part.codes) {
      let e = codes.get(code);
      if (!e) codes.set(code, (e = { code, part: p, n: 0, oos: 0, d: 0, cats: new Map() }));
      e.n += n; e.oos += oos; e.d += d;
      for (const [k, x] of cm) e.cats.set(k, (e.cats.get(k) || 0) + x);
    }
  }

  // Carrier shards: every shard file exists (possibly {}), so a lookup never 404s.
  // Built in PASSES rounds so memory stays small: round k re-reads the parts one at a time and
  // keeps only carriers with dot % PASSES === k. PASSES divides SHARDS, so those carriers fill
  // exactly the shards i with i % PASSES === k.
  let passes = Math.max(1, Number(process.env.COMBINE_PASSES) || 8);
  if (SHARDS % passes) passes = 1;
  let kept = 0, total = 0;
  for (let k = 0; k < passes; k++) {
    const carriers = new Map();
    // Published carriers: those seen in a published state's part. Their records add up every
    // part in `national` too, so a carrier that moved (e.g. CA to TX) gets the same full record
    // in a partial cut as in the national one.
    const published = new Set();
    for (const st of states) for await (const [dot] of readLines(carrierFile(st))) if (dot % passes === k) published.add(dot);
    for (const st of national) {
      for await (const [dot, n, di, wv, hos, v, oos, cc] of readLines(carrierFile(st))) {
        if (dot % passes !== k || !published.has(dot)) continue;
        // A carrier can be inspected under more than one carrier state (it moved): add them up.
        const c = carriers.get(dot);
        if (!c) { carriers.set(dot, { n, di, withViol: wv, hosInsp: hos, v, oos, cats: cc }); continue; }
        c.n += n; c.di += di; c.withViol += wv; c.hosInsp += hos; c.v += v; c.oos += oos;
        cc.forEach((x, i) => { c.cats[i][0] += x[0]; c.cats[i][1] += x[1]; });
      }
    }
    const shards = new Map();
    for (let i = k; i < SHARDS; i += passes) shards.set(i, {});
    for (const [dot, c] of carriers) {
      if (c.n < MIN_INSP_FOR_SHARD) continue;
      kept++;
      let cc = c.cats.map((x) => (x[0] ? x : 0));
      while (cc.length && !cc[cc.length - 1]) cc.pop();
      shards.get(dot % SHARDS)[dot] = {
        n: c.n, di: c.di, withViol: c.withViol, v: c.v, oos: c.oos, cats: cc,
        hos: { insp: c.hosInsp, of: c.di, rate: c.di >= MIN_INSP_FOR_RATE ? c.hosInsp / c.di : null },
      };
    }
    total += carriers.size;
    carriers.clear();
    const list = [...shards];
    for (let j = 0; j < list.length; j += 100) {
      await Promise.all(list.slice(j, j + 100).map(([i, v]) => writeJSON(TMP, `carriers/${shardKey(i)}.json`, v)));
    }
  }
  log(`Wrote ${SHARDS} shards in ${passes} pass${passes > 1 ? 'es' : ''}: ${kept.toLocaleString()} of ${total.toLocaleString()} carriers have ${MIN_INSP_FOR_SHARD}+ inspections`);

  // National HOS benchmark: an exact sum over `national` (a superset of the published states).
  // approximate: kept for about.js, which reads it (false now that this is an exact sum).
  const nat = { driverInsp: sum.driverInsp, withHos: sum.withHos };
  for (const st of national) {
    if (states.includes(st)) continue;
    const { stateFile: s } = await readJSON(path.join(PARTS, `${st}.json`));
    if (!sameWindow(s, W)) throw new Error(`${st}: national part is for another window than data/meta.json; rebuild all parts`);
    nat.driverInsp += s.hos.driverInsp; nat.withHos += s.hos.withHos;
  }
  const nationalHos = { ...nat, rate: nat.driverInsp ? nat.withHos / nat.driverInsp : null, scope: [...national], exact: true, approximate: false };
  // The United States view only when its numbers are the true national ones.
  const us = national.every((st) => states.includes(st));
  if (us) await writeJSON(TMP, 'US.json', {
    st: 'US', scope: states,
    inspections: sum.inspections,
    inspectionsWithViolations: sum.inspectionsWithViolations,
    violations: sum.violations,
    violTotalInInspectionFile: sum.violTotalInInspectionFile,
    oos: sum.oos,
    driverViolations: sum.driverViolations,
    categories: CATEGORIES.map((c, i) => ({ key: c.key, n: cats[i][0], oos: cats[i][1] })),
    ...(await leaderLists(codes)),
    months: months.map((m, i) => ({ month: W.months[i], n: m.n, oos: m.oos, cats: m.cats })),
    hos: { driverInsp: sum.driverInsp, withHos: sum.withHos, rate: sum.driverInsp ? sum.withHos / sum.driverInsp : null },
    unmatched: sum.unmatched,
    states: table,
  });

  await writeJSON(TMP, 'meta.json', {
    builtAt: (ANCHOR || new Date()).toISOString(),
    window: W,
    minInspForRate: MIN_INSP_FOR_RATE,
    minInspForShard: MIN_INSP_FOR_SHARD,
    minInspForStateRate: MIN_INSP_FOR_STATE_RATE,
    shards: SHARDS,
    shardRule: 'dot % shards, zero-padded to the digits of shards - 1',
    categories: CATEGORIES.map(({ key, label }) => ({ key, label })),
    hosDefinition: 'Share of driver inspections (levels 1, 2, 3, 6) with at least one hours-of-service violation (49 CFR Part 395).',
    national: { hos: nationalHos },
    us, // US.json exists (the published states are the whole national set)
    states: table.map(({ st, inspections, violations, hos, carriers: n }) => ({ st, carriers: n, inspections, violations, hos })),
    carriersInShards: kept,
    sources: Object.fromEntries(Object.entries(DATASETS).map(([k, d]) => [k, { ...d, url: `${PORTAL}/d/${d.id}`, updated: updated[k] }])),
  });
  // Build stats live in their own file: meta.json is fetched by every company page, this one by none.
  await writeJSON(TMP, 'build.json', { builtAt: (ANCHOR || new Date()).toISOString(), shards: SHARDS, states: builds });
  return { kept, carriers: total, nationalHos };
}

// A part is usable only if it was built for the same 24-month window as the site.
const sameWindow = (stateFile, W) => JSON.stringify(stateFile.months.map((m) => m.month)) === JSON.stringify(W.months);
async function partsIn(dir) {
  return (await readdir(dir)).filter((f) => /^[A-Z]{2}\.json$/.test(f)).map((f) => f.slice(0, 2)).sort();
}

async function main() {
  const t0 = Date.now();
  const siteMeta = await loadSiteMeta();
  const W = siteMeta?.window || computeWindow();
  if (ANCHOR && JSON.stringify(W) !== JSON.stringify(computeWindow())) throw new Error('BUILD_ANCHOR gives another window than data/meta.json');
  const STATES = process.env.STATES
    ? process.env.STATES.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : siteMeta?.states?.map((s) => s.st) || ['GA'];
  log(`Violations for ${STATES.length} states (${STATES.join(', ')}) | window ${W.start}–${W.end}${siteMeta ? ' (from data/meta.json)' : ''}`);
  log(`Output ${path.relative(ROOT, OUT) || OUT} via ${path.basename(TMP)}, ${SHARDS} shards${RESUME ? ', resuming' : ''}${APP_TOKEN ? ', app token set' : ', no app token'}`);

  if (!RESUME || KEEP_PARTS) await rm(TMP, { recursive: true, force: true }); // with KEEP_PARTS, tmp holds only combine output
  if (!RESUME && OWN_PARTS) await rm(PARTS, { recursive: true, force: true });
  if (!RESUME && !OWN_PARTS) for (const st of STATES) await rm(path.join(PARTS, `${st}.json`), { force: true });
  await mkdir(PARTS, { recursive: true });

  if (PARTS_ONLY && !process.env.VIOL_PARTS_DIR) throw new Error('VIOL_PARTS_ONLY=1 needs VIOL_PARTS_DIR');
  const updated = PARTS_ONLY ? {} : Object.fromEntries(await Promise.all(Object.entries(DATASETS).map(async ([k, d]) => [k, await datasetUpdated(d.id)])));
  for (const st of STATES) {
    const pf = path.join(PARTS, `${st}.json`);
    if (RESUME && await exists(pf)) {
      if (sameWindow((await readJSON(pf)).stateFile, W)) { log(`${st}: already built, skipping (RESUME=1)`); continue; }
      log(`${st}: part is for another window, rebuilding`);
    }
    await buildState(st, W);
  }
  if (PARTS_ONLY) {
    log(`Parts only (VIOL_PARTS_ONLY=1): ${STATES.join(', ')} in ${PARTS} (${Math.round((Date.now() - t0) / 1000)}s, ${STATS.requests} requests, ${STATS.retries} retries)`);
    return;
  }
  const natSpec = (process.env.NATIONAL_STATES || '').trim().toUpperCase();
  const NATIONAL = !natSpec ? STATES : natSpec === 'ALL' ? await partsIn(PARTS) : natSpec.split(',').map((x) => x.trim()).filter(Boolean);
  const missing = STATES.filter((st) => !NATIONAL.includes(st));
  if (missing.length) throw new Error(`NATIONAL_STATES must include every state in STATES (missing ${missing.join(', ')})`);
  const res = await combine(STATES, W, updated, NATIONAL);

  // Swap: only now does the live folder change.
  if (OWN_PARTS) await rm(PARTS, { recursive: true, force: true });
  const OLD = `${OUT}.old`;
  await rm(OLD, { recursive: true, force: true });
  if (await exists(OUT)) await rename(OUT, OLD);
  await rename(TMP, OUT);
  await rm(OLD, { recursive: true, force: true });

  let bytes = 0, files = 0, largest = 0;
  const walk = async (dir) => {
    for (const f of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) await walk(p);
      else { files++; const s = (await stat(p)).size; bytes += s; if (p.includes(`${path.sep}carriers${path.sep}`)) largest = Math.max(largest, s); }
    }
  };
  await walk(OUT);
  log(`National HOS (${res.nationalHos.scope.length} places): ${res.nationalHos.withHos.toLocaleString()} / ${res.nationalHos.driverInsp.toLocaleString()} = ${(res.nationalHos.rate * 100).toFixed(2)}%`);
  log(`Done in ${Math.round((Date.now() - t0) / 1000)}s: ${files} files, ${(bytes / 1048576).toFixed(1)} MB, largest shard ${(largest / 1024).toFixed(1)} KB, ${res.kept.toLocaleString()} carriers in shards`);
  log(`Requests ${STATS.requests}, retries ${STATS.retries}, throttled (429) ${STATS.throttled}, rows ${STATS.rows.toLocaleString()}, peak RSS ${(STATS.peakRss / 1048576).toFixed(0)} MB`);
}

main().catch((err) => { console.error(err); process.exit(1); });
