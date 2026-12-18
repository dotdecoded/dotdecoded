#!/usr/bin/env node
/**
 * DOTDecoded data build.
 *
 * Pulls FMCSA public data from the DOT open data portal (data.transportation.gov,
 * Socrata SODA API, no key required), keeps only non-private fields, and writes
 * small static JSON files under ./data for the static site to read.
 *
 * Usage:   node scripts/build-data.mjs
 * Env:     STATES=GA            comma-separated states to build (default GA); STATES=ALL = the 56 US codes
 *          DATA_LAYOUT=2        2 (default): sharded/packed layout for all states (assets/js/datalayout.js)
 *                               1: the original GA-only layout (dot % 1000 shards, plain records)
 *          SODA_APP_TOKEN=...   Socrata app token, strongly recommended on CI (anonymous calls from shared
 *                               runner IPs get throttled); SODA_DELAY_MS, SODA_TRIES, SODA_MAX_WAIT_MS,
 *                               SODA_RETRY_BUDGET_MS tune the retry policy (scripts/soda-fetch.mjs)
 *          SNAPSHOT=1           also write a per-state snapshot to snapshots/<st>/<date>.json.gz (gitignored;
 *                               the weekly per-carrier snapshot for Releases is scripts/build-snapshot.mjs)
 *          BUILD_OUT_DIR=/some/dir  build into that folder and stop: data/ is not touched (for checking a build)
 *          BUILD_TEST_FAIL_SWAP=n  test only: fail after n folders were swapped (checks the rollback)
 *          CACHE_DIR=/some/dir  keep raw API responses there and reuse them on the
 *                               next run (for development; never point it inside the site)
 *          BUILD_ANCHOR=<ISO time>  the moment every date of the build comes from (24-month window,
 *                               mileage cutoff year, "new companies" windows, meta.builtAt). Default: now.
 *          BUILD_PHASE=global|state|assemble  a staged build (scripts/stage-data.mjs), in resumable parts:
 *                               global   national averages, OOS orders, dataset dates, pending Motus
 *                                        suspension notices, the week's authority status changes and the
 *                                        Motus insurance files (insurance.json),
 *                                        into <BUILD_PARTS_DIR>/global/
 *                               state    one part per place in STATES, into <BUILD_PARTS_DIR>/data-<ST>/
 *                                        (needs the global part there)
 *                               assemble everything across places (national lists, the national new-this-week
 *                                        files, carrier shards, MC files, search, meta.json, build.json) from the global part and the
 *                                        data-<ST> parts of every place in STATES, then the usual swap into data/
 *                               Unset (default): all three in one process, which is exactly the same code
 *                               path, so a staged build and a one-shot build of the same responses write the
 *                               same files. Every part must have the same BUILD_ANCHOR.
 *          BUILD_FETCH_LOG=file  assemble only: JSON { partId: { start, end } } of the other parts' fetch
 *                               times (violations, schools), recorded with these in build.json
 *          TEST_FORCE_NATIONAL=1  test only: national lists from a partial set of places (to compare a
 *                               staged and a one-shot build of a few places; never for a release: the
 *                               guard requires all 56 places)
 *
 * Safe rebuilds: everything is written to a temporary folder next to data/. Only when
 * the whole build succeeds are the folders this script owns (OWNED below) and meta.json
 * swapped into data/. Anything else in data/ (folders written by other scripts) is
 * never touched, and a failed build leaves data/ exactly as it was.
 *
 * Privacy: we only ever $select an allow-list of columns, and the build fails if
 * any private column (phones, emails, officer names, street addresses, plates,
 * VINs) ever shows up in a response.
 */
import { mkdir, writeFile, readFile, readdir, rename, rm, appendFile, cp, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeCarrier, carrierShardPath, mcShardPath, CARRIER_FIELDS, normKey, slugify as layoutSlug, cityHash, NEW_WEEK_PART_ROWS, usNewWeekPath, stateCategoriesPath, stateDaysPath, usRevokedWeekPath } from '../assets/js/datalayout.js';
import { dayCounter } from './inspection-days.mjs';
import { newCategories, addCarrier, packCategories } from './categories.mjs';
import { createSodaFetch } from './soda-fetch.mjs';
import { cutAddress, cityNoAddress } from './no-address.mjs';
import { AUTH_SOURCES, fetchSuspensions, fetchStateAuthority, buildAuthority, fetchAuthChanges, fetchGrants, revokedForPlace, sameDayForPlace } from './authority.mjs';
import { CRASH_PLACE_COLS, crashPlaceWhere, aggregate as aggregateCrashPlace } from './crash-place.mjs';
import { INS_SOURCES, fetchInsurance, insuranceIndex, buildInsurance, monthsBefore } from './insurance.mjs';
import { insurancePath, insuranceFileText, packInsurance } from '../assets/js/datalayout-insurance.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const OUT_ONLY = process.env.BUILD_OUT_DIR ? path.resolve(process.env.BUILD_OUT_DIR) : '';
const FINAL_OUT = OUT_ONLY || path.join(ROOT, `.data-build-${process.pid}`); // swapped into DATA on success
// Where writeJSON() and the cross-state sink write right now: FINAL_OUT, or a part folder while a
// place is being built as a part (useOut).
let OUT = FINAL_OUT;
const PHASE = (process.env.BUILD_PHASE || '').trim();
if (!['', 'global', 'state', 'assemble'].includes(PHASE)) throw new Error('BUILD_PHASE must be global, state or assemble');
// Staged parts live here (stage-data.mjs); a one-shot build keeps its parts in a temp folder beside OUT.
const PARTS_DIR = PHASE ? path.resolve(process.env.BUILD_PARTS_DIR || '') : `${FINAL_OUT}.parts`;
if (PHASE && !process.env.BUILD_PARTS_DIR) throw new Error('BUILD_PHASE needs BUILD_PARTS_DIR');
const OWNED = ['carriers', 'cities', 'rankings', 'states', 'search', 'mc', 'crashes', 'insurance']; // + meta.json
const CACHE_DIR = process.env.CACHE_DIR || '';
const MAX_FILES = Number(process.env.MAX_FILES || 18000); // the host allows 20,000 files for the whole site
const HISTORY = path.join(ROOT, 'snapshots'); // gitignored; history/ in git holds only the weekly summaries (build-history.mjs)
// The 50 states, DC and the five inhabited territories. Canadian and Mexican codes are left out.
export const US_CODES = ['AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN',
  'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'PR', 'GU', 'VI', 'AS', 'MP'];
const STATES_RAW = (process.env.STATES || 'GA').trim().toUpperCase();
const STATES = STATES_RAW === 'ALL' ? US_CODES : STATES_RAW.split(',').map((s) => s.trim()).filter(Boolean);
for (const st of STATES) if (!US_CODES.includes(st)) throw new Error(`Unknown state code ${st}`);
const LAYOUT = Number(process.env.DATA_LAYOUT || 2);
if (![1, 2].includes(LAYOUT)) throw new Error('DATA_LAYOUT must be 1 or 2');
if (LAYOUT === 1 && STATES.length > 1) throw new Error('DATA_LAYOUT=1 is the GA-only layout: build one state with it');
// v2 sizes. All tunable from the environment; the defaults keep each fetch small on a phone.
const envInt = (k, d) => { const v = Number(process.env[k] || d); if (!Number.isInteger(v) || v <= 0) throw new Error(`${k} must be a positive integer`); return v; };
// One size cap drives every file a page fetches: each is packed close to MAX_FILE_GZ_KB gzipped
// and the build fails if any goes more than 10% over (exceptions: FILE_CAP_EXCEPTIONS).
// The cap is per top-level folder: one default, lower for the files the busiest pages fetch.
const MAX_FILE_GZ = envInt('MAX_FILE_GZ_KB', 35) * 1024;        // default cap (search, cities, rankings, states)
const FOLDER_CAP_GZ = {
  carriers: envInt('CARRIER_FILE_GZ_KB', 20) * 1024,             // company, check, compare, saved pages
  mc: envInt('MC_FILE_GZ_KB', 20) * 1024,                        // MC-number lookups
  insurance: envInt('INSURANCE_FILE_GZ_KB', 20) * 1024,          // company view insurance card, job-offer check (on scroll)
  search: envInt('SEARCH_FILE_GZ_KB', 16) * 1024,                // one or two per search (35 until 2026-12-16: 34 KB per typed name)
};
const capFor = (folder) => FOLDER_CAP_GZ[folder] || MAX_FILE_GZ;
const targetFor = (folder) => Math.floor(capFor(folder) * 0.97); // what packing aims for
const PACK_TARGET = targetFor('default');
// Loaded only on request (-cities, -new) or read only by the page build (-revoked; the browser reads the
// national US-revoked-week files, which are split to the cap); search/index.json (the flat list of every search
// file's first key) only by pages built before the two-level index (search/ix.json), kept so they keep working
// until they are replaced.
const FILE_CAP_EXCEPTIONS = [/^states\/[A-Z]{2}-cities\.json$/, /^states\/[A-Z]{2}-new\.json$/, /^states\/[A-Z]{2}-revoked\.json$/, /^search\/index\.json$/];
const CARRIER_SHARDS = Number(process.env.CARRIER_SHARDS || 0);  // 0 = smallest dot % N whose biggest shard fits the cap
const MC_SHARDS = Number(process.env.MC_SHARDS || 0);            // 0 = the same rule for MC -> USDOT files
const CITY_PACK_MIN = envInt('CITY_PACK_MIN', 200);              // cities this big are packed first-fit (state file maps them)
const CITY_OWN_MIN = Number(process.env.CITY_OWN_MIN || 0);      // 0 = every city in a hash bundle; N = cities with N+ carriers get their own file
const BUNDLE_MAX = envInt('CITY_BUNDLE_KB', 100) * 1024;        // target size of a small-city bundle (hash-split)
// City files a city view reads (first-screen bundles _p and _b, cargo bundles _c) aim well under the cities cap:
// a view reads one of each (2026-12-16: hashed small-city bundles 16 KB gz, packed big-city bundles 12 KB gz so the
// biggest cities (11 to 13 KB each) sit alone, cargo bundles 50 KB raw; until then 35 KB gz and 110 KB raw). The cap
// stays 35 because one big city's cargo lists alone can be about 29 KB gz.
const CITY_TARGET = Math.floor(envInt('CITY_FILE_GZ_KB', 16) * 1024 * 0.97);
const CITY_PACKED_TARGET = Math.floor(envInt('CITY_PACKED_GZ_KB', 12) * 1024 * 0.97);
const CARGO_BUNDLE_MAX = envInt('CITY_CARGO_KB', 50) * 1024;    // city cargo-list bundle cap, raw (one city may exceed it alone)
// Ranking first views (2026-12-16): a live list view (/rankings/?st=&r=) reads one bundle of first rows (_l, about
// 1.2 KB gz a list) instead of a 35 KB bundle of whole lists (_r); the rest of the rows load on "Show more" or a sort.
const RANK_LEAD_ROWS = envInt('RANK_LEAD_ROWS', 25);
const RANK_LEAD_TARGET = Math.floor(envInt('RANK_LEAD_GZ_KB', 10) * 1024 * 0.97);
const SEARCH_FILE_MAX = Math.round(capFor('search') * 3.4);       // raw size rows gather to before the gzip fit
const SEARCH_TOP = envInt('SEARCH_TOP', 1500);                  // biggest fleets nationally, for short or very common queries
const SEARCH_QUICK = envInt('SEARCH_QUICK', 300);                // rows in search/top-s.json
const SEARCH_GROUP = envInt('SEARCH_GROUP', 64);                // search files per group file of the two-level index
const STATE_TOP_CITIES = 10;                                    // cities kept in the small state file
const CRASH_COUNTIES = JSON.parse(await readFile(path.join(ROOT, 'scripts', 'crash-counties.json'), 'utf8')); // build-county-names.mjs
const APP_TOKEN = process.env.SODA_APP_TOKEN || '';
const PORTAL = 'https://data.transportation.gov';
const PAGE = 50000;

// Thresholds shared with the front end (also written to meta.json).
const MIN_INSP_FOR_RATE = 5;      // fewer inspections than this -> "not enough data"
const MIN_INSP_FOR_TREND = 5;     // per 12-month period
const TREND_DEADBAND = 0.03;      // +/- 3 percentage points counts as "about the same"
const SAFEST = { minPowerUnits: 10, minDriverInsp: 20, minVehicleInsp: 20 };
const CITY_MIN_CARRIERS = 3;
const CITY_LIST_CAP = 500;
// City x cargo lists ("reefer companies in Atlanta") live inside the city file, so they
// cost no extra files. A list is only written when the city has this many carriers of that cargo.
const CITY_CARGO = { minCarriers: 20, maxRows: 200 };
const NEW_DAYS = { week: 7, month: 30 }; // "new companies" windows, counted back from the build date
const RANKING_SIZE = 100;          // rows kept in a size-ranked list
const SAFEST_LIST_SIZE = 250;      // rows kept in a safety-ranked list
const SIZE_GROUPS = [
  { slug: '10-49', label: '10 to 49 trucks', min: 10, max: 49 },
  { slug: '50-199', label: '50 to 199 trucks', min: 50, max: 199 },
  { slug: '200-plus', label: '200 or more trucks', min: 200, max: Infinity },
];
// "Most improved": inspection checks needed in EACH 12-month period.
const IMPROVED = { minChecksPerPeriod: 20, minPowerUnits: 5 };
// Miles per truck: skip tiny fleets, stale mileage and numbers no truck can run.
const MILES = { minPowerUnits: 10, maxPerTruck: 200000, maxAgeYears: 2 };

export const DATASETS = {
  census: { id: 'az4n-8mr2', name: 'FMCSA Company Census File' },
  inspections: { id: 'fx4q-ay7w', name: 'FMCSA Vehicle Inspection File' },
  crashes: { id: 'aayw-vxb3', name: 'FMCSA Crash File' },
  oosOrders: { id: 'p2mt-9ige', name: 'FMCSA Out of Service Orders' },
  ...AUTH_SOURCES, // authority, motus, suspensions: scripts/authority.mjs
};

// Columns that must never be published. Any response containing one aborts the build.
const FORBIDDEN = [
  /phone/i, /fax/i, /email/i, /officer/i, /street/i, /mailing/i, /license/i,
  /vehicle_id_number/i, /\bvin\b/i, /policy_no/i, /dun_bradstreet/i, /shipper/i,
  // Motus column names: telephone, ZIP, colonia (MX neighbourhood), mailing address, mail flags.
  /telno/i, /zip/i, /colonia/i, /^mail_/i, /undeliverable/i, /^bus_city$/i, /rfc_number/i,
];

// Cargo families -> MCS-150 cargo checkboxes. The census has no equipment type,
// so e.g. "flatbed" means "hauls the kinds of freight that usually go on flatbeds".
export const CARGO = [
  { slug: 'general-freight', label: 'General freight', fields: ['crgo_genfreight'] },
  { slug: 'reefer', label: 'Reefer (refrigerated food & meat)', fields: ['crgo_coldfood', 'crgo_meat'] },
  { slug: 'flatbed', label: 'Flatbed freight (metal, building materials, machinery)', fields: ['crgo_metalsheet', 'crgo_bldgmat', 'crgo_machlrg'] },
  { slug: 'hazmat', label: 'Hazmat', fields: [], hazmat: true },
  { slug: 'tanker', label: 'Tanker freight (liquids, gases, chemicals)', fields: ['crgo_liqgas', 'crgo_chem'] },
  { slug: 'dump', label: 'Dump & construction', fields: ['crgo_construct'] },
  { slug: 'dry-bulk', label: 'Dry bulk', fields: ['crgo_drybulk'] },
  { slug: 'log', label: 'Logs, poles & lumber', fields: ['crgo_logpole'] },
  { slug: 'car-haulers', label: 'Car haulers & tow-away', fields: ['crgo_motoveh', 'crgo_drivetow'] },
  { slug: 'movers', label: 'Movers (household goods)', fields: ['crgo_household'] },
  { slug: 'intermodal', label: 'Intermodal containers', fields: ['crgo_intermodal'] },
  { slug: 'livestock', label: 'Livestock', fields: ['crgo_livestock'] },
  { slug: 'grain', label: 'Grain, feed & hay', fields: ['crgo_grainfeed'] },
  { slug: 'produce', label: 'Fresh produce', fields: ['crgo_produce'] },
  { slug: 'beverages', label: 'Beverages', fields: ['crgo_beverages'] },
  { slug: 'oilfield', label: 'Oilfield equipment', fields: ['crgo_oilfield'] },
  { slug: 'garbage', label: 'Garbage & refuse', fields: ['crgo_garbage'] },
  { slug: 'passengers', label: 'Passengers', fields: ['crgo_passengers'] },
];
const CARGO_FIELDS = [...new Set(CARGO.flatMap((c) => c.fields))];

const CENSUS_COLS = [
  'dot_number', 'legal_name', 'dba_name', 'phy_city', 'phy_state', 'status_code',
  'carrier_operation', 'classdef', 'hm_ind', 'power_units', 'total_drivers', 'total_cdl',
  'mcs150_date', 'mcs150_mileage', 'mcs150_mileage_year', 'add_date',
  'safety_rating', 'safety_rating_date', 'business_org_desc', ...CARGO_FIELDS,
];

// ---------------------------------------------------------------- helpers

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const clean = (s) => (s || '').toString().replace(/\s+/g, ' ').trim();

// Some carriers type a phone number, email or an ID number into the name or DBA box. Never
// publish those: cut them out, tidy, and drop the field if nothing with letters is left.
// Web addresses stay (a trade name like "HUBCAPS.COM" is what's painted on the truck); a DBA that
// is only a social handle is dropped. Counted for the build log, with digit-masked samples.
const PHONE_RE = /(?:\+?1[\s.-]*)?\(?\b\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}\b/g;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const ID_RES = [
  /\b\d{3}-\d{2}-\d{4}\b/g,               // SSN shape
  /\b\d{2}-\d{7}\b/g,                     // EIN shape
  /\b(?:\d{4}[ -]){3}\d{1,4}\b/g,         // card shape, grouped
  /\d{9,}/g,                              // any run of 9+ digits, even glued to letters
];
// VIN shape: 17 characters from the VIN alphabet (no I, O, Q) with at least 4 digits.
const VIN_RE = /\b[A-HJ-NPR-Z0-9]{17}\b/gi;
const isVinLike = (m) => (m.match(/\d/g) || []).length >= 4;
// Labels left dangling once their number is cut: "(EIN", "SSN:", "TAX ID #", ...
const ID_LABEL_TAIL = /[\s(]*\b(?:F?EIN|SSN|TAX ?ID|TIN|VIN|ID|NO|NUMBER)\b[\s:#.()-]*$/i;
const HANDLE_ONLY = /^@[A-Z0-9_.]{2,}$/i;
const scrubbed = { n: 0, handles: 0, digits: 0, short: 0, addrName: 0, addrDba: 0, addrCity: 0, samples: [] };
const mask = (x) => x.replace(/\d/g, '#');
function noContact(s) {
  const t = clean(s);
  if (!t) return t;
  // No letters at all: years, dates of birth, tax or ID numbers, card-like digit runs. Not a name.
  if (!/[A-Za-z]/.test(t)) { scrubbed.digits++; return ''; }
  if (HANDLE_ONLY.test(t)) { scrubbed.handles++; return ''; }
  let cut = t.replace(EMAIL_RE, ' ').replace(PHONE_RE, ' ');
  cut = cut.replace(VIN_RE, (m) => (isVinLike(m) ? ' ' : m));
  for (const re of ID_RES) cut = cut.replace(re, ' ');
  if (cut !== t) cut = cut.replace(ID_LABEL_TAIL, '').replace(/\(\s*\)/g, ' ').replace(/\(([^)]*)$/, '$1');
  if (cut === t) return t;
  const out = cut.replace(/\s+/g, ' ').replace(/^[\s\-–,.;:/#]+|[\s\-–,.;:/#]+$/g, '').trim();
  scrubbed.n++;
  // Fewer than 3 letters left after a cut ("BN" from "BN#########") is a stub, not a name: drop it
  // like a letterless one (the legal name then falls back to "USDOT n").
  const letters = (out.match(/[A-Za-z]/g) || []).length;
  if (letters > 0 && letters < 3) scrubbed.short++;
  const kept = letters >= 3 ? out : '';
  if (scrubbed.samples.length < 400) scrubbed.samples.push([mask(t), mask(kept)]);
  return kept;
}
// Street addresses and PO boxes typed into the name, DBA or city box (scripts/no-address.mjs): cut from a
// name or DBA (a legal name left empty falls back to "USDOT n", a DBA is dropped); a city that is an address
// becomes no city (noCity, like a blank one), a ZIP after a city is cut. Counted per field for the build log.
function noAddress(s, field) {
  const out = cutAddress(s);
  if (out !== s) {
    scrubbed[field]++;
    if (scrubbed.samples.length < 400) scrubbed.samples.push([mask(s), mask(out)]);
  }
  return out;
}
function cityOf(raw) {
  const t = clean(raw);
  const out = cityNoAddress(t);
  if (out !== t) scrubbed.addrCity++;
  return out.toUpperCase();
}
const slugify = layoutSlug; // one rule, shared with the pages
const pad = (n, len) => String(n).padStart(len, '0');

function checkPrivate(rows, id) {
  for (const row of rows) {
    for (const key in row) {
      if (FORBIDDEN.some((re) => re.test(key))) {
        throw new Error(`Privacy guard: dataset ${id} returned forbidden column "${key}". Fix the $select list.`);
      }
    }
  }
}

// Throttling, Retry-After, pacing and fail-fast rules: scripts/soda-fetch.mjs.
const fetchJSON = createSodaFetch({ token: APP_TOKEN, log });

async function getJSON(url, tries) {
  if (!CACHE_DIR) return fetchJSON(url, tries);
  const file = path.join(CACHE_DIR, `${createHash('sha1').update(url).digest('hex')}.json`);
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* not cached yet */ }
  const data = await fetchJSON(url, tries);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return data;
}

/**
 * Fetch every row matching params, paging through the SODA API. map (optional) turns each row into what
 * is kept as its page arrives (null drops it), so a big pull never holds every full row at once.
 */
async function soda(id, params, label = id, map = null) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const qs = new URLSearchParams({ ...params, $order: ':id', $limit: String(PAGE), $offset: String(offset) });
    const page = await getJSON(`${PORTAL}/resource/${id}.json?${qs}`);
    checkPrivate(page, id);
    for (const r of page) { const x = map ? map(r) : r; if (x != null) rows.push(x); }
    log(`  ${label}: ${rows.length.toLocaleString()} rows`);
    if (page.length < PAGE) return rows;
  }
}

async function aggregate(id, params) {
  const qs = new URLSearchParams(params);
  return getJSON(`${PORTAL}/resource/${id}.json?${qs}`);
}

async function datasetUpdated(id) {
  try {
    const v = await getJSON(`${PORTAL}/api/views/${id}.json`, 3);
    const t = v.rowsUpdatedAt || v.viewLastModified;
    return t ? new Date(t * 1000).toISOString().slice(0, 10) : null;
  } catch {
    return null;
  }
}

async function writeJSON(rel, data) { // data: a value, or an already-serialized JSON string
  const file = path.join(OUT, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
}

// ---------------------------------------------------------------- packing to the size cap

const gzLen = (text) => gzipSync(text, { level: 6 }).length;

/**
 * Smallest N such that grouping items by key % N keeps the biggest group under PACK_TARGET
 * gzipped. keys: numbers; lens: serialized bytes per item; groupText(n, j): the file text of group j.
 * Sizes by raw bytes, calibrating the raw->gzip ratio on the biggest groups until it holds.
 */
function chooseModulus(keys, lens, groupText, target = PACK_TARGET) {
  const total = keys.length;
  if (!total) return 1;
  const sums = (n) => { const s = new Float64Array(n); for (let i = 0; i < total; i++) s[keys[i] % n] += lens[i]; return s; };
  const maxOf = (s) => { let m = 0; for (let k = 0; k < s.length; k++) if (s[k] > m) m = s[k]; return m; };
  const smallestN = (budget) => {
    let lo = 1, hi = total;
    if (maxOf(sums(hi)) > budget) return hi;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (maxOf(sums(mid)) <= budget) hi = mid; else lo = mid + 1; }
    return lo;
  };
  let ratio = 0.3, best = null;
  for (let it = 0; it < 10; it++) {
    const n = smallestN(target / ratio);
    const s = sums(n);
    const top = [...s.keys()].sort((a, b) => s[b] - s[a]).slice(0, 6);
    const gz = top.map((j) => gzLen(groupText(n, j)));
    const worst = Math.max(...gz);
    const seen = Math.max(...gz.map((g, i) => g / Math.max(1, s[top[i]])));
    if (worst <= target && (best === null || n < best)) best = n;
    if (worst <= target && Math.abs(seen - ratio) < 0.002) break;
    ratio = worst <= target ? Math.max(seen, ratio * 0.98) : seen * 1.01;
  }
  return best ?? smallestN((target / ratio) * 0.9);
}

/** Group item indexes by key % n. */
function groupByModulus(keys, n) {
  const groups = Array.from({ length: n }, () => []);
  for (let i = 0; i < keys.length; i++) groups[keys[i] % n].push(i);
  return groups;
}

/**
 * Split named items (each [name, jsonText]) into hash bundles: item -> bundle hash(name) % n, with
 * the smallest n whose biggest bundle stays under PACK_TARGET gzipped. Returns { n, bundles: [[name, text]...][] }.
 */
function hashBundles(items, hash, wrap, target = PACK_TARGET) {
  if (!items.length) return { n: 0, bundles: [] };
  const est = items.reduce((a, [, t]) => a + gzLen(t), 0);
  let n = Math.max(1, Math.ceil(est / (target * 1.1)));
  for (;;) {
    const bundles = Array.from({ length: n }, () => []);
    for (const it of items) bundles[hash(it[0]) % n].push(it);
    const worst = Math.max(...bundles.map((b) => gzLen(wrap(b))));
    if (worst <= target || n >= items.length) return { n, bundles };
    n += Math.max(1, Math.ceil(n * 0.03));
  }
}

/**
 * v2: every data file a page fetches must gzip to at most MAX_FILE_GZ (+10%), apart from the
 * listed on-request exceptions. Throws (nothing is published) when one is over. Returns per-folder stats.
 */
async function checkFileCap() {
  const over = [], folders = {};
  const walk = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '.tmp') await walk(full); continue; }
      if (e.name.endsWith('.json') === false) continue;
      const rel = path.relative(OUT, full).split(path.sep).join('/');
      if (rel === 'meta.json' || rel === 'build.json') continue;
      const g = gzLen(await readFile(full));
      const top = rel.split('/')[0];
      const f = (folders[top] ??= { files: 0, gzBytes: 0, maxGz: 0, maxFile: null, sizes: [] });
      f.files++; f.gzBytes += g; f.sizes.push(g);
      if (g > f.maxGz) { f.maxGz = g; f.maxFile = rel; }
      if (g > capFor(top) * 1.1 && !FILE_CAP_EXCEPTIONS.some((re) => re.test(rel))) over.push(`${rel} (${(g / 1024).toFixed(1)} KB gz, cap ${capFor(top) / 1024})`);
    }
  };
  await walk(OUT);
  for (const f of Object.values(folders)) { f.sizes.sort((a, b) => a - b); f.medianGz = f.sizes[f.sizes.length >> 1]; }
  for (const [k, f] of Object.entries(folders)) log(`  ${k}: ${f.files} files, ${(f.gzBytes / 1e6).toFixed(1)} MB gz, cap ${capFor(k) / 1024} KB, max ${(f.maxGz / 1024).toFixed(1)} KB gz (${f.maxFile}), median ${(f.medianGz / 1024).toFixed(1)} KB gz`);
  if (over.length) throw new Error(`Size cap: ${over.length} files over their folder's cap (+10%): ${over.slice(0, 10).join(', ')}. Nothing was published.`);
  return {
    exceptions: FILE_CAP_EXCEPTIONS.map((re) => re.source),
    folders: Object.fromEntries(Object.entries(folders).map(([k, f]) => [k, { files: f.files, capGzKb: capFor(k) / 1024, maxGzKb: +(f.maxGz / 1024).toFixed(1), medianGzKb: +(f.medianGz / 1024).toFixed(1), maxFile: f.maxFile }])),
  };
}

/**
 * v2: every non-empty ranking list of a place, split in two (since 2026-12-16):
 * - first views rankings/<ST>/_l<k>.json ({ st, lists: { slug: { ...list, rows: first RANK_LEAD_ROWS, listed, more } } }),
 *   packed to RANK_LEAD_TARGET so a live list view reads one small file; index[].file names it.
 * - the rest of the rows rankings/<ST>/_r<k>.json ({ st, items: { slug: rows } }), packed to PACK_TARGET; the
 *   lead's `more` names it. A list of RANK_LEAD_ROWS or fewer rows has no `more`.
 * Readers: rankingFromFile + rankingMorePath/moreRows (datapaths.js) in the browser, rankingOf in build-pages.
 */
function packRankings(st, index, list) {
  const leads = [], rest = [];
  for (const [, json] of list) {
    const { rows, ...head } = json;
    if (rows.length > RANK_LEAD_ROWS) rest.push([json.slug, JSON.stringify(rows.slice(RANK_LEAD_ROWS))]);
    leads.push([json.slug, { ...head, rows: rows.slice(0, RANK_LEAD_ROWS), listed: rows.length }]);
  }
  const wrapRest = (b) => `{"st":${JSON.stringify(st)},"items":{${b.map(([slug, t]) => `${JSON.stringify(slug)}:${t}`).join(',')}}}`;
  const moreOf = new Map();
  const restBins = packFirstFit(rest, wrapRest);
  restBins.forEach((b, k) => b.forEach(([slug]) => moreOf.set(slug, `_r${k}`)));
  const items = leads.map(([slug, lead]) => [slug, JSON.stringify(moreOf.has(slug) ? { ...lead, more: moreOf.get(slug) } : lead)]);
  const wrap = (b) => `{"st":${JSON.stringify(st)},"lists":{${b.map(([slug, t]) => `${JSON.stringify(slug)}:${t}`).join(',')}}}`;
  const bins = packFirstFit(items, wrap, RANK_LEAD_TARGET);
  const fileOf = new Map();
  bins.forEach((b, k) => b.forEach(([slug]) => fileOf.set(slug, `_l${k}`)));
  for (const r of index) if (fileOf.has(r.slug)) r.file = fileOf.get(r.slug);
  return [...bins.map((b, k) => [`rankings/${st}/_l${k}.json`, wrap(b)]), ...restBins.map((b, k) => [`rankings/${st}/_r${k}.json`, wrapRest(b)])];
}

/** First-fit-decreasing pack of named items into bundles whose gzipped text stays under PACK_TARGET. */
function packFirstFit(items, wrap, target = PACK_TARGET) {
  // Sum of single-item gzip sizes overestimates a bundle's; only bundles whose estimate is near
  // the target are gzipped for real.
  const sized = items.map((it) => [it, gzLen(wrap([it]))]).sort((a, b) => b[1] - a[1]);
  const bins = [];
  for (const [it, g] of sized) {
    let placed = false;
    for (const b of bins) {
      if ((b.est + g) * 0.8 > target) continue;
      if ((b.est + g) <= target || gzLen(wrap([...b.items, it])) <= target) { b.items.push(it); b.est += g; placed = true; break; }
    }
    if (!placed) bins.push({ items: [it], est: g });
  }
  return bins.map((b) => b.items);
}

// Cross-state outputs (carrier shards, MC lookups, search) are appended to temporary NDJSON
// files state by state and turned into their final JSON once at the end (finalize()).
let TMP = path.join(OUT, '.tmp');
/** Point writeJSON() and the sink at another folder (a part being built, or the final output). */
function useOut(dir) { OUT = dir; TMP = path.join(dir, '.tmp'); }
const sink = {
  buf: new Map(),
  add(rel, value) { let b = this.buf.get(rel); if (!b) this.buf.set(rel, (b = [])); b.push(JSON.stringify(value)); },
  async flush() {
    const dirs = new Set();
    for (const [rel, lines] of this.buf) {
      const file = path.join(TMP, rel);
      const dir = path.dirname(file);
      if (!dirs.has(dir)) { await mkdir(dir, { recursive: true }); dirs.add(dir); }
      await appendFile(file, `${lines.join('\n')}\n`);
    }
    this.buf.clear();
  },
};
async function readLines(file) {
  return (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const listTmp = async (dir) => { try { return await readdir(path.join(TMP, dir)); } catch { return []; } };

// Output writers for everything that spans states (carrier records, MC lookups, search rows).
// The build only calls write*() per carrier and finish() once at the end; how the rows are
// spooled and which files they become lives here alone (with the paths in datalayout.js), so a
// different packaging (e.g. a few packed files read by byte range) is a change to these writers.
const writers = {
  carriers: {
    write(c, layoutMeta) {
      if (LAYOUT === 1) {
        const key = path.basename(carrierShardPath(c.dot, layoutMeta), '.json');
        sink.add(`carriers/${key}`, [c.dot, { ...c, noCity: undefined }]);
      } else {
        sink.add(`carriers/s${pad(c.dot % 64, 2)}`, [c.dot, encodeCarrier(c, layoutMeta)]); // spool; shards cut in finish()
      }
    },
    /**
     * patches: Map dot -> carrier object whose record changed after it was written (national ranks).
     * v2: picks the shard count (CARRIER_SHARDS, or the smallest dot % N under the size cap) and
     * sets layoutMeta.carrierShards, which carrierShardPath reads.
     */
    async finish(layoutMeta, patches) {
      let shards = 0, biggestShard = 0;
      if (LAYOUT === 1) {
        for (const name of await listTmp('carriers')) {
          const out = {};
          for (const [dot, rec] of await readLines(path.join(TMP, 'carriers', name))) out[dot] = patches.get(dot) || rec;
          const json = JSON.stringify(out);
          biggestShard = Math.max(biggestShard, json.length);
          await writeJSON(`carriers/${name}.json`, json);
          shards++;
        }
        return { shards, biggestShard };
      }
      const keys = [], texts = [];
      for (const name of await listTmp('carriers')) {
        for (const [dot, rec] of await readLines(path.join(TMP, 'carriers', name))) {
          const p = patches.get(dot);
          keys.push(dot); texts.push(JSON.stringify(p ? encodeCarrier(p, layoutMeta) : rec));
        }
      }
      const entry = (i) => `"${keys[i]}":${texts[i]}`;
      const lens = texts.map((t, i) => t.length + String(keys[i]).length + 4);
      const groupText = (n, j) => { const parts = []; for (let i = 0; i < keys.length; i++) if (keys[i] % n === j) parts.push(entry(i)); return `{${parts.join(',')}}`; };
      const n = CARRIER_SHARDS || chooseModulus(keys, lens, groupText, targetFor('carriers'));
      layoutMeta.carrierShards = n;
      const gz = [];
      for (const [j, idx] of groupByModulus(keys, n).entries()) {
        const json = `{${idx.map(entry).join(',')}}`;
        biggestShard = Math.max(biggestShard, json.length);
        gz.push(gzLen(json));
        await writeJSON(carrierShardPath(j, layoutMeta).replace(/^data\//, ''), json);
        shards++;
      }
      gz.sort((a, b) => a - b);
      return { shards, biggestShard, gzMax: gz[gz.length - 1] || 0, gzMedian: gz[gz.length >> 1] || 0 };
    },
  },
  mc: {
    write(mc, dot) { sink.add(LAYOUT === 1 ? `mc/${pad(mc % 100, 2)}` : `mc/s${pad(mc % 16, 2)}`, [mc, dot]); },
    /** v2: picks the MC file count like the carrier shards and sets layoutMeta.mcShards. */
    async finish(layoutMeta) {
      if (LAYOUT === 1) {
        for (const name of await listTmp('mc')) {
          const out = {};
          for (const [mc, dot] of await readLines(path.join(TMP, 'mc', name))) out[mc] = dot;
          await writeJSON(`mc/${name}.json`, out);
        }
        return { files: (await listTmp('mc')).length };
      }
      const map = new Map();
      for (const name of await listTmp('mc')) for (const [mc, dot] of await readLines(path.join(TMP, 'mc', name))) map.set(mc, dot);
      const keys = [...map.keys()], vals = keys.map((k) => map.get(k));
      const entry = (i) => `"${keys[i]}":${vals[i]}`;
      const lens = keys.map((k, i) => String(k).length + String(vals[i]).length + 4);
      const groupText = (n, j) => { const parts = []; for (let i = 0; i < keys.length; i++) if (keys[i] % n === j) parts.push(entry(i)); return `{${parts.join(',')}}`; };
      const n = MC_SHARDS || chooseModulus(keys, lens, groupText, targetFor('mc'));
      layoutMeta.mcShards = n;
      let gzMax = 0;
      for (const [j, idx] of groupByModulus(keys, n).entries()) {
        const json = `{${idx.map(entry).join(',')}}`;
        gzMax = Math.max(gzMax, gzLen(json));
        await writeJSON(mcShardPath(j, layoutMeta).replace(/^data\//, ''), json);
      }
      return { files: n, gzMax };
    },
  },
  insurance: {
    write(dot, rec) { if (LAYOUT === 2) sink.add(`insurance/s${pad(dot % 16, 2)}`, [dot, packInsurance(rec)]); }, // packed, names in place
    /**
     * v2: insurance/<k>.json, k = USDOT % insShards (datalayout-insurance.js), the smallest count whose
     * biggest file fits the cap, like the MC files. head: { asOf, since, src } written into every file.
     */
    async finish(layoutMeta, head) {
      const recs = new Map();
      for (const name of await listTmp('insurance')) for (const [dot, rec] of await readLines(path.join(TMP, 'insurance', name))) recs.set(dot, rec);
      if (LAYOUT !== 2 || !recs.size || !head) return { files: 0, carriers: 0, gzMax: 0 };
      const keys = [...recs.keys()].sort((a, b) => a - b);
      // Size once each name is a 2 or 3 digit index into the file's table (the table itself is small).
      const named = (docks) => docks.reduce((t, [, cur, ev]) => t + (cur || []).reduce((a, p) => a + p[1].length, 0) + (ev || []).reduce((a, e) => a + e[2].length, 0), 0);
      const lens = keys.map((k) => { const r = recs.get(k); return JSON.stringify(r).length - named(r) + String(k).length + 4; });
      const groupText = (n, j) => insuranceFileText(keys.filter((k) => k % n === j).map((k) => [k, recs.get(k)]), head);
      const n = chooseModulus(keys, lens, groupText, targetFor('insurance'));
      layoutMeta.insShards = n;
      let gzMax = 0;
      for (const [j, idx] of groupByModulus(keys, n).entries()) {
        const json = insuranceFileText(idx.map((i) => [keys[i], recs.get(keys[i])]), head);
        gzMax = Math.max(gzMax, gzLen(json));
        await writeJSON(insurancePath(j, layoutMeta).replace(/^data\//, ''), json);
      }
      return { files: n, carriers: keys.length, gzMax };
    },
  },
  search: {
    top: [], // biggest fleets, kept to SEARCH_TOP
    write(c, st) {
      // Implausible (typo) fleet sizes are written as null and sorted last.
      const pu = plausibleSize(c) ? c.pu : null;
      if (LAYOUT === 2) {
        const r = [c.dot, c.name, c.dba && c.dba !== c.name ? c.dba : '', c.city, st, pu];
        const keys = new Set([normKey(c.name), ...(c.dba ? [normKey(c.dba)] : [])]);
        for (const k of keys) sink.add(`search/${Buffer.from(k.slice(0, 2)).toString('hex') || 'empty'}`, [k, r]);
        if (pu) {
          this.top.push(r);
          if (this.top.length > SEARCH_TOP * 2) { this.top.sort((a, b) => b[5] - a[5] || a[0] - b[0]); this.top.length = SEARCH_TOP; }
        }
      } else {
        const letter = (x) => { const ch = x.toLowerCase().replace(/[^a-z0-9]/g, '')[0] || '0'; return /[0-9]/.test(ch) ? '0' : ch; };
        const keys = new Set([letter(c.name), ...(c.dba ? [letter(c.dba)] : [])]);
        for (const k of keys) sink.add(`search/${k}`, [c.dot, c.name, c.dba || '', c.city, pu]);
      }
    },
    async finish() {
    const searchStats = { files: 0, biggest: 0, rows: 0 };
    if (LAYOUT === 1) {
      for (const name of await listTmp('search')) {
        const rows = await readLines(path.join(TMP, 'search', name));
        rows.sort((x, y) => (x[4] == null) - (y[4] == null) || (y[4] ?? 0) - (x[4] ?? 0));
        await writeJSON(`search/${name}.json`, rows);
        searchStats.files++;
      }
    } else {
      // Buckets are the first two key characters (hex-named); sorted by the decoded prefix they
      // come out in key order. Rows are cut into files of at most SEARCH_FILE_MAX bytes.
      const buckets = (await listTmp('search')).map((h) => [h, h === 'empty' ? '' : Buffer.from(h, 'hex').toString()]);
      buckets.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
      const files = []; // separator keys: file i holds keys >= files[i] (and < files[i + 1])
      let cur = [], curBytes = 2, prevLast = null; // cur: [key, row] pairs
      // Write one range file of exactly these rows.
      const emit = async (part) => {
        const json = JSON.stringify(part.map((x) => x[1]));
        const name = `r${pad(files.length, 4)}`;
        await writeJSON(`search/${name}.json`, json);
        searchStats.biggest = Math.max(searchStats.biggest, json.length);
        const firstKey = part[0][0];
        // Shortest prefix of the first key that still sorts after the previous file's last key.
        let sep = firstKey;
        if (prevLast !== null && firstKey > prevLast) for (let k = 1; k <= firstKey.length; k++) if (firstKey.slice(0, k) > prevLast) { sep = firstKey.slice(0, k); break; }
        if (prevLast === null) sep = '';
        files.push(sep);
        prevLast = part[part.length - 1][0];
      };
      // Rows gather up to a raw size a bit past the cap; the file then takes the longest run of
      // them that gzips under the search target, and the rest start the next file (until 2026-12-16
      // the rest became a small file of its own: about half the files were a few KB).
      const target = targetFor('search');
      const fits = (n) => gzLen(JSON.stringify(cur.slice(0, n).map((x) => x[1]))) <= target;
      const flushFile = async (last = false) => {
        while (cur.length) {
          let n = cur.length;
          if (!fits(n)) { let lo = 1, hi = n - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; } n = lo; }
          await emit(cur.slice(0, n));
          cur = cur.slice(n);
          if (!last) break;
        }
        curBytes = 2 + cur.reduce((a, x) => a + JSON.stringify(x[1]).length + 1, 0);
      };
      for (const [h] of buckets) {
        const rows = await readLines(path.join(TMP, 'search', h));
        rows.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1][0] - y[1][0]));
        for (const [key, r] of rows) {
          const size = JSON.stringify(r).length + 1;
          if (cur.length && curBytes + size > SEARCH_FILE_MAX) await flushFile();
          cur.push([key, r]); curBytes += size; searchStats.rows++;
        }
      }
      await flushFile(true);
      const top = this.top;
      top.sort((a, b) => b[5] - a[5] || a[0] - b[0]);
      top.length = Math.min(top.length, SEARCH_TOP);
      // top.json is a search file too: keep the most rows that fit the search cap.
      { let lo = 1, hi = top.length; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (gzLen(JSON.stringify(top.slice(0, mid))) <= target) lo = mid; else hi = mid - 1; } top.length = Math.min(top.length, lo); }
      await writeJSON('search/top.json', top);
      // A small head of the same list, for instant suggestions before any range file arrives.
      await writeJSON('search/top-s.json', top.slice(0, SEARCH_QUICK));
      await writeJSON('search/index.json', { v: 2, top: 'top', quick: 'top-s', rows: searchStats.rows, maxBytes: SEARCH_FILE_MAX, name: 'r', digits: 4, files });
      // Two-level index (datalayout.js searchPlanTree, meta.search.tree): ix.json holds the first key of every group
      // of SEARCH_GROUP files, ix/<g>.json the first keys of group g's files. A query reads about 1 to 2 KB of index.
      const groups = [];
      for (let g = 0; g * SEARCH_GROUP < files.length; g++) {
        groups.push(files[g * SEARCH_GROUP]);
        await writeJSON(`search/ix/${g}.json`, files.slice(g * SEARCH_GROUP, (g + 1) * SEARCH_GROUP));
      }
      await writeJSON('search/ix.json', { v: 3, top: 'top', quick: 'top-s', rows: searchStats.rows, name: 'r', digits: 4, group: SEARCH_GROUP, files: files.length, groups });
      searchStats.files = files.length + 4 + groups.length;
    }
      return searchStats;
    },
  },
};

async function countFiles(dir) {
  let n = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await countFiles(path.join(dir, e.name)) : 1;
  return n;
}

/** Move the finished build into data/, replacing only what this script owns. */
async function swapIn() {
  await mkdir(DATA, { recursive: true });
  const old = path.join(OUT, '.old');
  await mkdir(old, { recursive: true });
  const done = [];
  try {
    for (const dir of OWNED) {
      const fresh = path.join(OUT, dir), live = path.join(DATA, dir);
      let hadLive = true;
      try { await rename(live, path.join(old, dir)); } catch (e) { if (e.code !== 'ENOENT') throw e; hadLive = false; }
      done.push([dir, hadLive]);
      await rename(fresh, live);
      if (process.env.BUILD_TEST_FAIL_SWAP && done.length >= Number(process.env.BUILD_TEST_FAIL_SWAP)) {
        throw new Error(`BUILD_TEST_FAIL_SWAP: simulated failure after swapping ${done.length} folder(s)`);
      }
    }
    await rename(path.join(OUT, 'meta.json'), path.join(DATA, 'meta.json'));
    await rename(path.join(OUT, 'build.json'), path.join(DATA, 'build.json'));
  } catch (err) {
    // Put back whatever was already moved so data/ is as it was.
    for (const [dir, hadLive] of done.reverse()) {
      const live = path.join(DATA, dir);
      try {
        await rm(live, { recursive: true, force: true });
        if (hadLive) await rename(path.join(old, dir), live);
      } catch (e) { console.error(`Could not restore data/${dir}: ${e.message}`); }
    }
    throw err;
  }
}

// ---------------------------------------------------------------- time window

// 24 full calendar months ending last month. Recent = last 12, prior = the 12 before.
// `now` is the build's anchor: process start, or BUILD_ANCHOR for a staged build whose parts are fetched
// hours apart (they must share one window). Every date the build writes comes from it, meta.builtAt
// included, so the data date is never later than the moment the first part started fetching.
const now = process.env.BUILD_ANCHOR ? new Date(process.env.BUILD_ANCHOR) : new Date();
if (!Number.isFinite(+now)) throw new Error(`BUILD_ANCHOR is not a date: ${process.env.BUILD_ANCHOR}`);
const curMonthIdx = now.getUTCFullYear() * 12 + now.getUTCMonth();
const startIdx = curMonthIdx - 24;
const monthStart = (idx) => new Date(Date.UTC(Math.floor(idx / 12), idx % 12, 1));
const WINDOW = {
  start: ymd(monthStart(startIdx)),
  mid: ymd(monthStart(startIdx + 12)),
  end: ymd(new Date(monthStart(curMonthIdx) - 86400000)), // last day of last month
  endExclusive: ymd(monthStart(curMonthIdx)),
  months: Array.from({ length: 24 }, (_, i) => monthStart(startIdx + i).toISOString().slice(0, 7)),
};
const monthOf = (d) => (num(d.slice(0, 4)) * 12 + num(d.slice(4, 6)) - 1) - startIdx; // d = YYYYMMDD
const inWindow = `>= '${WINDOW.start}' AND %s < '${WINDOW.endExclusive}'`;

const DRIVER_LEVELS = new Set(['1', '2', '3', '6']);
const VEHICLE_LEVELS = new Set(['1', '2', '5', '6']);

// ---------------------------------------------------------------- national averages

async function nationalAverages() {
  log('National out-of-service averages');
  const where = `insp_date ${inWindow.replace('%s', 'insp_date')}`;
  const by = async (extra) => {
    const rows = await aggregate(DATASETS.inspections.id, {
      $select: 'insp_level_id, count(*) AS n',
      $group: 'insp_level_id',
      $where: extra ? `${where} AND ${extra}` : where,
    });
    return Object.fromEntries(rows.map((r) => [r.insp_level_id, num(r.n)]));
  };
  const [all, dOos, vOos] = await Promise.all([
    by(null),
    by('driver_oos_total::number > 0'),
    by('vehicle_oos_total::number > 0'),
  ]);
  const sum = (obj, levels) => [...levels].reduce((s, l) => s + (obj[l] || 0), 0);
  const di = sum(all, DRIVER_LEVELS), dout = sum(dOos, DRIVER_LEVELS);
  const vi = sum(all, VEHICLE_LEVELS), vout = sum(vOos, VEHICLE_LEVELS);
  return {
    driverInsp: di, driverOos: dout, driverOosRate: di ? dout / di : null,
    vehicleInsp: vi, vehicleOos: vout, vehicleOosRate: vi ? vout / vi : null,
    totalInsp: Object.values(all).reduce((a, b) => a + b, 0),
  };
}

// ---------------------------------------------------------------- per-state build

function emptyInsp() {
  return { n: 0, clean: 0, di: 0, do: 0, vi: 0, vo: 0, viol: 0, last: null, r: [0, 0, 0, 0], p: [0, 0, 0, 0], m: Array.from({ length: 24 }, () => [0, 0]) };
}
function emptyCrash() {
  return { n: 0, fatal: 0, killed: 0, injured: 0, tow: 0, last: null, r: 0, p: 0, m: Array(24).fill(0) };
}

// Self-reported fleet sizes contain typos (e.g. 100,001 trucks and 4 drivers); keep
// them out of size rankings and search order. Same rule as suspectSize() in assets/js/safety.js.
function plausibleSize(c) {
  const inspected = c.insp ? c.insp.di + c.insp.vi : 0;
  if (c.pu >= 100 && c.pu > 20 * Math.max(c.drv, 1)) return false;
  if (c.pu >= 1000 && !inspected) return false;
  return true;
}

const rate = (oos, insp, min = MIN_INSP_FOR_RATE) => (insp >= min ? oos / insp : null);

// ---------------------------------------------------------------- list helpers (states and national)

// Compact row used by city & ranking lists.
const row = (c) => [
  c.dot, c.dba || c.name, c.city, c.pu, c.drv,
  c.insp ? c.insp.vi : 0, c.insp ? c.insp.vo : 0,
  c.insp ? c.insp.di : 0, c.insp ? c.insp.do : 0,
  c.crash ? c.crash.n : 0, c.rating || '',
];
const ROW_COLS = ['dot', 'name', 'city', 'powerUnits', 'drivers', 'vehicleInsp', 'vehicleOos', 'driverInsp', 'driverOos', 'crashes', 'rating'];

const qualifiesSafest = (c) => c.insp && c.pu >= SAFEST.minPowerUnits && c.insp.di >= SAFEST.minDriverInsp &&
  c.insp.vi >= SAFEST.minVehicleInsp && c.rating !== 'U' && !c.oos;
// Bus, tour and charter companies: the only cargo box is passengers, or every
// classification is a passenger one. Mixed carriers count as truck fleets.
const passengerOnly = (c) => (c.cargo.length === 1 && c.cargo[0] === 'passengers')
  || (!!c.cls && c.cls.split(';').every((x) => /PASSENGER/.test(x)));
const truckSafest = (c) => qualifiesSafest(c) && !passengerOnly(c);
const combinedOos = (c) => (c.insp.do + c.insp.vo) / (c.insp.di + c.insp.vi);
const safestSort = (a, b) => combinedOos(a) - combinedOos(b) || (b.insp.di + b.insp.vi) - (a.insp.di + a.insp.vi) || b.pu - a.pu || a.dot - b.dot;
const intrastate = (c) => c.op === 'B' || c.op === 'C';
const isSized = (c) => c.pu > 0 && plausibleSize(c);

// Self-reported yearly mileage we are willing to do arithmetic with.
const minMilesYear = now.getUTCFullYear() - MILES.maxAgeYears;
const milesPerTruck = (c) => {
  const year = /^\d{4}$/.test(c.milesYear || '') ? Number(c.milesYear) : 0;
  if (!c.miles || c.miles <= 1 || c.pu < 1 || year < minMilesYear || year > now.getUTCFullYear()) return null;
  const per = c.miles / c.pu;
  return per > MILES.maxPerTruck ? null : Math.round(per);
};
// Crashes are counted over 24 months, mileage is for one year: use two years of miles.
const crashesPerMillionMiles = (c) => (milesPerTruck(c) == null || c.miles < 1e6 ? null
  : Math.round(((c.crash ? c.crash.n : 0) / (2 * c.miles / 1e6)) * 100) / 100);
const improvement = (c) => {
  if (!c.insp || c.oos || c.rating === 'U' || !plausibleSize(c) || c.pu < IMPROVED.minPowerUnits || passengerOnly(c)) return null;
  const [rdi, rdo, rvi, rvo] = c.insp.r, [pdi, pdo, pvi, pvo] = c.insp.p;
  const rN = rdi + rvi, pN = pdi + pvi;
  if (rN < IMPROVED.minChecksPerPeriod || pN < IMPROVED.minChecksPerPeriod) return null;
  const drop = (pdo + pvo) / pN - (rdo + rvo) / rN;
  return drop >= TREND_DEADBAND ? { drop, cols: [pN, pdo + pvo, rN, rdo + rvo] } : null;
};
const placeCategories = (list) => { const acc = newCategories(CARGO); for (const c of list) addCarrier(acc, c); return packCategories(acc); };
const summarize = (list) => {
  const s = { carriers: list.length, powerUnits: 0, drivers: 0, inspected: 0, insp: 0, di: 0, do: 0, vi: 0, vo: 0, crashes: 0, killed: 0, injured: 0 };
  for (const c of list) {
    s.powerUnits += c.pu; s.drivers += c.drv;
    if (c.insp) { s.inspected++; s.insp += c.insp.n; s.di += c.insp.di; s.do += c.insp.do; s.vi += c.insp.vi; s.vo += c.insp.vo; }
    if (c.crash) { s.crashes += c.crash.n; s.killed += c.crash.killed; s.injured += c.crash.injured; }
  }
  return s;
};
// Is a carrier a candidate for any national list? (Keeps the national pool small.)
const nationalCandidate = (c) => (isSized(c) && qualifiesSafest(c)) || !!improvement(c)
  || (isSized(c) && c.pu >= MILES.minPowerUnits && milesPerTruck(c) != null);

/**
 * The ranking lists for one place (a state, or 'US' for national lists). Sets carrier.rank on
 * carriers in the published rows of safety lists. opts.national: national set of lists;
 * opts.biggestPool / opts.biggestCount: for national biggest, the pre-cut pool and the full count.
 * Returns { index: [...], files: [[relPath, json], ...] } with cargo lists marked cargo: true.
 */
function buildRankings(st, carriers, opts = {}) {
  const place = st === 'US' ? 'the US' : st;
  const index = [];
  const files = [];
  const ranking = (slug, group, kind, title, description, list, o = {}) => {
    const count = o.count ?? list.length;
    if (!list.length) { index.push({ slug, group, kind, title, description, count: 0 }); return; } // shown as "not enough data"
    const published = list.slice(0, o.limit || RANKING_SIZE);
    // Safety lists: each carrier in the published rows learns its place (carrier.rank, read by carrier.js).
    if (kind === 'safest' || kind === 'improved') {
      // "Safest fleets in Georgia" -> "Safest fleets" (the rank carries st); "... that stay in GA" stays whole.
      const group = / that stay in /.test(title) ? title : title.replace(` in ${place}`, '');
      published.forEach((c, i) => (c.rank ||= []).push({ n: i + 1, of: count, group, slug, st }));
    }
    const rows = published.map((c) => (o.extra ? [...row(c), ...o.extra(c)] : row(c)));
    index.push({ slug, group, kind, title, description, count });
    files.push([`rankings/${st}/${slug}.json`, { st, slug, group, kind, title, description, count, cols: [...ROW_COLS, ...(o.extraCols || [])], rows }, group === 'cargo']);
  };

  const safestCols = ['inspections', 'cleanInspections', 'crashesPerMillionMiles'];
  const safestExtra = (c) => [c.insp.n, c.insp.clean, crashesPerMillionMiles(c)];
  const safestOpts = { limit: SAFEST_LIST_SIZE, extraCols: safestCols, extra: safestExtra };
  const safestRule = `at least ${SAFEST.minDriverInsp} driver inspections and ${SAFEST.minVehicleInsp} vehicle inspections in 24 months, no Unsatisfactory rating, and no active out-of-service order`;
  const sized = carriers.filter(isSized);
  const safestAny = sized.filter(qualifiesSafest).sort(safestSort);
  const safestAll = safestAny.filter((c) => !passengerOnly(c));
  const safestBus = safestAny.filter(passengerOnly);
  const noBus = ' Bus, tour and charter companies (passengers as their only cargo, or a passenger-only classification) are listed separately.';
  const improved = carriers.map((c) => [c, improvement(c)]).filter((x) => x[1]).sort((a, b) => b[1].drop - a[1].drop || b[0].pu - a[0].pu || a[0].dot - b[0].dot);
  const improvedBy = new Map(improved.map(([c, i]) => [c.dot, i.cols]));
  const byMiles = sized.filter((c) => c.pu >= MILES.minPowerUnits && milesPerTruck(c) != null)
    .sort((a, b) => milesPerTruck(b) - milesPerTruck(a) || b.pu - a.pu || a.dot - b.dot);
  const biggest = opts.biggestPool ? opts.biggestPool.filter(isSized).sort((a, b) => b.pu - a.pu || a.dot - b.dot) : sized;

  ranking('biggest', 'size', 'size', `Biggest fleets in ${place}`, 'Ranked by power units (trucks and tractors) reported on the carrier\'s MCS-150.', biggest, { count: opts.biggestCount });
  ranking('safest', 'safety', 'safest', `Safest fleets in ${place}`,
    `Lowest combined out-of-service rate over 24 months. Only fleets with at least ${SAFEST.minPowerUnits} power units, ${safestRule}.${noBus}`,
    safestAll, safestOpts);
  for (const g of SIZE_GROUPS) {
    ranking(`safest-${g.slug}`, 'safety', 'safest', `Safest fleets with ${g.label} in ${place}`,
      `Fleets reporting ${g.label}, lowest combined out-of-service rate over 24 months first. Only fleets with ${safestRule}.${noBus}`,
      safestAll.filter((c) => c.pu >= g.min && c.pu <= g.max), safestOpts);
  }
  ranking('most-improved', 'safety', 'improved', `Most improved fleets in ${place}`,
    `Biggest drop in combined out-of-service rate, last 12 months against the 12 months before. Only fleets with at least ${IMPROVED.minPowerUnits} power units, at least ${IMPROVED.minChecksPerPeriod} inspection checks in each period, a drop of at least ${Math.round(TREND_DEADBAND * 100)} percentage points, no Unsatisfactory rating, and no active out-of-service order.${noBus}`,
    improved.map((x) => x[0]), { limit: SAFEST_LIST_SIZE, extraCols: ['priorChecks', 'priorOos', 'recentChecks', 'recentOos'], extra: (c) => improvedBy.get(c.dot) });
  ranking('miles-per-truck', 'size', 'miles', `Most miles per truck in ${place}`,
    `Yearly miles divided by power units, both self-reported on the MCS-150. Only fleets with at least ${MILES.minPowerUnits} power units and mileage reported for ${minMilesYear} or later. Figures above ${MILES.maxPerTruck.toLocaleString('en-US')} miles per truck are left out as not believable.`,
    byMiles, { extraCols: ['miles', 'milesYear', 'milesPerTruck'], extra: (c) => [c.miles, Number(c.milesYear), milesPerTruck(c)] });
  ranking('hazmat-safest', 'work', 'safest', `Safest hazmat fleets in ${place}`,
    `Carriers registered to haul hazardous materials, lowest combined out-of-service rate over 24 months first. Only fleets with at least ${SAFEST.minPowerUnits} power units, ${safestRule}.${noBus}`,
    safestAll.filter((c) => c.hm), safestOpts);
  ranking('bus-safest', 'work', 'safest', `Safest bus and charter fleets in ${place}`,
    `Bus, tour and charter companies (passengers as their only cargo, or a passenger-only classification), lowest combined out-of-service rate over 24 months first. Only fleets with at least ${SAFEST.minPowerUnits} power units, ${safestRule}.`,
    safestBus, safestOpts);
  if (opts.national) return { index, files };

  ranking('intrastate', 'work', 'size', `Biggest fleets that stay in ${st}`,
    `Carriers registered as intrastate: they report hauling only inside ${st}. Ranked by power units reported on the MCS-150. Intrastate says where the freight moves, not how long a shift is.`,
    sized.filter(intrastate));
  ranking('intrastate-safest', 'work', 'safest', `Safest fleets that stay in ${st}`,
    `Carriers registered as intrastate (hauling only inside ${st}), lowest combined out-of-service rate over 24 months first. Only fleets with at least ${SAFEST.minPowerUnits} power units, ${safestRule}.${noBus}`,
    safestAll.filter(intrastate), safestOpts);
  for (const k of CARGO) {
    ranking(`cargo-${k.slug}`, 'cargo', 'size', `${k.label}: biggest fleets in ${st}`,
      k.hazmat ? 'Carriers registered to haul hazardous materials, ranked by power units reported on the MCS-150.'
        : `Carriers that list "${k.label}" as cargo on their MCS-150, ranked by power units. Carriers tick these boxes themselves.`,
      sized.filter((c) => c.cargo.includes(k.slug)));
  }
  return { index, files };
}

function trendOf(ins) {
  if (!ins) return { dir: 'none' };
  const [rdi, rdo, rvi, rvo] = ins.r;
  const [pdi, pdo, pvi, pvo] = ins.p;
  const rIns = rdi + rvi, pIns = pdi + pvi;
  if (rIns < MIN_INSP_FOR_TREND || pIns < MIN_INSP_FOR_TREND) return { dir: 'none' };
  const recent = (rdo + rvo) / rIns, prior = (pdo + pvo) / pIns;
  const diff = recent - prior;
  return { dir: diff <= -TREND_DEADBAND ? 'better' : diff >= TREND_DEADBAND ? 'worse' : 'same', recent, prior };
}

async function buildState(st, national, sharedOos, ctx) {
  log(`=== ${st} ===`);
  const tState = Date.now();

  log('Census (active carriers)');
  const census = await soda(DATASETS.census.id, {
    $select: CENSUS_COLS.join(','),
    $where: `phy_state='${st}' AND status_code='A'`,
  }, `${st} census`);

  log('Inspections (24 months)');
  const inspRows = await soda(DATASETS.inspections.id, {
    $select: 'dot_number,insp_date,insp_level_id,driver_oos_total,vehicle_oos_total,viol_total',
    $where: `insp_carrier_state='${st}' AND insp_date ${inWindow.replace('%s', 'insp_date')}`,
  }, `${st} inspections`);

  log('Crashes (24 months)');
  const crashRows = await soda(DATASETS.crashes.id, {
    $select: 'dot_number,report_date,fatalities,injuries,tow_away',
    $where: `crash_carrier_state='${st}' AND report_date ${inWindow.replace('%s', 'report_date')}`,
  }, `${st} crashes`);

  // Crashes that happened in this place, by any carrier (the pull above is by the carrier's home state):
  // counties, months and conditions for the crash posts (scripts/crash-place.mjs).
  log('Crashes in the state (24 months)');
  const placeCrashRows = await soda(DATASETS.crashes.id, {
    $select: CRASH_PLACE_COLS.join(','),
    $where: crashPlaceWhere(st, WINDOW.start, WINDOW.endExclusive),
  }, `${st} crashes in state`);

  log('Operating authority (Motus)');
  const authRows = await fetchStateAuthority(soda, st);

  // --- aggregate inspections
  const insp = new Map();
  const stateMonthly = Array.from({ length: 24 }, () => ({ n: 0, oos: 0, crashes: 0 }));
  const stateDays = dayCounter(WINDOW.start, WINDOW.endExclusive); // inspections per day (states/<ST>-days.json)
  for (const r of inspRows) {
    const dot = num(r.dot_number);
    if (!dot || !r.insp_date) continue;
    const mi = monthOf(r.insp_date);
    if (mi < 0 || mi > 23) continue;
    let a = insp.get(dot);
    if (!a) insp.set(dot, (a = emptyInsp()));
    const lvl = String(r.insp_level_id);
    const dOut = num(r.driver_oos_total) > 0, vOut = num(r.vehicle_oos_total) > 0;
    const period = mi >= 12 ? a.r : a.p;
    a.n++;
    a.viol += num(r.viol_total);
    if (num(r.viol_total) === 0) a.clean++; // inspection with no violations written up
    if (DRIVER_LEVELS.has(lvl)) { a.di++; period[0]++; if (dOut) { a.do++; period[1]++; } }
    if (VEHICLE_LEVELS.has(lvl)) { a.vi++; period[2]++; if (vOut) { a.vo++; period[3]++; } }
    a.m[mi][0]++;
    if (dOut || vOut) a.m[mi][1]++;
    stateMonthly[mi].n++;
    if (dOut || vOut) stateMonthly[mi].oos++;
    stateDays.add(r.insp_date, dOut || vOut);
    if (!a.last || r.insp_date > a.last) a.last = r.insp_date;
  }

  // --- aggregate crashes
  const crash = new Map();
  for (const r of crashRows) {
    const dot = num(r.dot_number);
    if (!dot || !r.report_date) continue;
    const mi = monthOf(r.report_date);
    if (mi < 0 || mi > 23) continue;
    let c = crash.get(dot);
    if (!c) crash.set(dot, (c = emptyCrash()));
    c.n++;
    const killed = num(r.fatalities);
    if (killed > 0) c.fatal++;
    c.killed += killed;
    c.injured += num(r.injuries);
    if (r.tow_away === 'Y') c.tow++;
    if (mi >= 12) c.r++; else c.p++;
    c.m[mi]++;
    stateMonthly[mi].crashes++;
    if (!c.last || r.report_date > c.last) c.last = r.report_date;
  }

  // --- authority by DOT (scripts/authority.mjs: one entry per docket, official Motus file first)
  const { byDot: auth, stats: authStats } = buildAuthority(authRows, ctx.suspensions);

  // --- build carrier records
  const carriers = [];
  for (const c of census) {
    const dot = num(c.dot_number);
    if (!dot) continue;
    const cargo = CARGO.filter((k) => (k.hazmat ? c.hm_ind === 'Y' : k.fields.some((f) => c[f] === 'X'))).map((k) => k.slug);
    const i = insp.get(dot) || null;
    const k = crash.get(dot) || null;
    const city = cityOf(c.phy_city);
    const rec = {
      dot,
      name: noAddress(noContact(c.legal_name), 'addrName') || `USDOT ${dot}`,
      dba: noAddress(noContact(c.dba_name), 'addrDba') || null,
      city,
      citySlug: slugify(city),
      st,
      op: c.carrier_operation || null,
      cls: clean(c.classdef) || null,
      org: clean(c.business_org_desc) || null,
      hm: c.hm_ind === 'Y',
      pu: num(c.power_units),
      drv: num(c.total_drivers),
      cdl: num(c.total_cdl),
      mcs150: c.mcs150_date || null,
      miles: num(c.mcs150_mileage) || null,
      milesYear: c.mcs150_mileage_year || null,
      added: c.add_date || null,
      rating: c.safety_rating || null,
      ratingDate: c.safety_rating_date || null,
      cargo,
      insp: i,
      crash: k,
      auth: auth.get(dot) || [],
      oos: sharedOos.get(dot) || null,
    };
    rec.trend = trendOf(i);
    carriers.push(rec);
  }
  carriers.sort((a, b) => b.pu - a.pu || a.dot - b.dot);
  log(`${st}: ${carriers.length.toLocaleString()} carriers, ${insp.size.toLocaleString()} inspected, ${crash.size.toLocaleString()} with crashes`);

  // --- insurance on file and ended in the last 24 months (scripts/insurance.mjs), by USDOT and docket
  const insRecs = new Map();
  const insStats = { carriers: 0, withOnFile: 0, withCancel: 0, cancellations: 0, listedEvents: 0, unlisted: 0 };
  for (const c of carriers) {
    const rec = buildInsurance(ctx.insurance, c.dot, c.auth.map((a) => a.docket), ctx.insHead.asOf, ctx.insHead.since);
    if (!rec) continue;
    insRecs.set(c.dot, rec);
    insStats.carriers++;
    if (rec.dockets.some((d) => d.cur.length)) insStats.withOnFile++;
    const cancels = rec.dockets.reduce((a, d) => a + (d.counts.cancel || 0), 0);
    if (cancels) { insStats.withCancel++; insStats.cancellations += cancels; }
    for (const d of rec.dockets) {
      insStats.listedEvents += d.ev.length;
      insStats.unlisted += Object.values(d.counts).reduce((a, b) => a + b, 0) - d.ev.filter((e) => e.end <= ctx.insHead.asOf).length;
    }
  }
  log(`${st}: insurance for ${insStats.carriers.toLocaleString()} carriers (${insStats.withOnFile.toLocaleString()} with a filing on file, ${insStats.withCancel.toLocaleString()} with a cancellation in 24 months)`);

  // --- authority coverage (build.json): rows per file, and how many carriers have any Motus entry.
  const authCoverage = { ...authStats, carriersWithAuth: carriers.filter((c) => c.auth.length).length, insurance: insStats };
  log(`${st}: authority for ${authCoverage.carriersWithAuth.toLocaleString()} carriers (${authStats.fromOfficial.toLocaleString()} authorities from the official Motus file, ${authStats.fromComplete.toLocaleString()} from the complete file, ${authStats.suspended} pending suspension notices)`);

  // --- cross-state outputs go to the sink (finalized in main). Called at the end, after
  // rankings have set carrier.rank.
  const layoutMeta = ctx.layoutMeta;
  const emitCrossState = () => {
    for (const c of carriers) {
      writers.carriers.write(c, layoutMeta);
      for (const a of c.auth) { const m = /^MC(\d+)$/.exec(a.docket); if (m) writers.mc.write(num(m[1]), c.dot); }
      if (insRecs.has(c.dot)) writers.insurance.write(c.dot, insRecs.get(c.dot));
      writers.search.write(c, st);
    }
  };

  // --- cities
  const byCity = new Map();
  for (const c of carriers) {
    if (!c.citySlug) { c.noCity = true; continue; }
    if (!byCity.has(c.citySlug)) byCity.set(c.citySlug, []);
    byCity.get(c.citySlug).push(c);
  }
  const cityIndex = [];
  const cityFiles = [];
  let cityCargoLists = 0;
  for (const [slug, list] of byCity) {
    if (list.length < CITY_MIN_CARRIERS) { for (const c of list) c.noCity = true; continue; }
    const name = list[0].city;
    const summary = summarize(list);
    const biggestList = list.slice(0, CITY_LIST_CAP);
    // Cargo lists point into one row pool: the biggest rows first, then extra rows only cargo lists need.
    const pool = new Map(biggestList.map((c, i) => [c.dot, i]));
    const extra = [];
    const cargo = [];
    for (const k of CARGO) {
      const all = list.filter((c) => c.cargo.includes(k.slug));
      if (all.length < CITY_CARGO.minCarriers) continue;
      const ranked = all.filter((c) => c.pu > 0 && plausibleSize(c));
      const idx = ranked.slice(0, CITY_CARGO.maxRows).map((c) => {
        if (!pool.has(c.dot)) { pool.set(c.dot, biggestList.length + extra.length); extra.push(c); }
        return pool.get(c.dot);
      });
      cargo.push({ slug: k.slug, label: k.label, carriers: all.length, ranked: ranked.length, idx });
      cityCargoLists++;
    }
    cityIndex.push({ slug, name, carriers: list.length, powerUnits: summary.powerUnits, cargo: cargo.map((x) => x.slug) });
    const first = {
      st, slug, name, summary,
      cols: ROW_COLS,
      biggest: biggestList.map(row),
      safest: list.filter(truckSafest).sort(safestSort).slice(0, 25).map(row),
      truncated: list.length > CITY_LIST_CAP,
    };
    if (LAYOUT === 2) {
      // First screen only; the cargo lists go to a shared cargo bundle loaded when a chip is picked.
      first.cargo = cargo.map(({ idx, ...k }) => k);
      cityFiles.push([slug, first, cargo.length ? { rows: extra.map(row), idx: Object.fromEntries(cargo.map((k) => [k.slug, k.idx])) } : null]);
    } else {
      cityFiles.push([slug, { ...first, cargoRows: extra.map(row), cargo }, null]); // rows referenced by cargo[].idx past the end of biggest
    }
  }
  cityIndex.sort((a, b) => b.carriers - a.carriers);
  // v2: big cities get their own first-screen file; small ones share cities/<ST>/_b<hash % n>.json,
  // so a page finds any city from the small state file alone (cityOwn + cityBundles). Cargo lists
  // are packed into cities/<ST>/_c<k>.json and each city file names its bundle (cargoFile).
  const cityOut = [];
  const cityLayout = { cityOwn: [], cityBundles: 0 };
  if (LAYOUT === 2) {
    const entryOf = new Map(cityIndex.map((e) => [e.slug, e]));
    const bytes = (x) => JSON.stringify(x).length;
    // cargo bundles: biggest cities first, first-fit into bundles of at most CARGO_BUNDLE_MAX
    const cargoBundles = [];
    for (const [slug, first, cargoPart] of [...cityFiles].sort((a, b) => entryOf.get(b[0]).carriers - entryOf.get(a[0]).carriers || (a[0] < b[0] ? -1 : 1))) {
      if (!cargoPart) continue;
      const size = bytes(cargoPart) + slug.length + 4;
      let b = cargoBundles.find((x) => x.bytes + size <= CARGO_BUNDLE_MAX);
      if (!b) { b = { bytes: 20, json: { st, cities: {} }, name: `_c${cargoBundles.length}` }; cargoBundles.push(b); }
      b.json.cities[slug] = cargoPart;
      b.bytes += size;
      first.cargoFile = b.name;
    }
    for (const b of cargoBundles) cityOut.push([`cities/${st}/${b.name}.json`, b.json]);
    // first-screen files, packed to the cap: cities with CITY_PACK_MIN+ carriers are packed
    // first-fit into _p<k> bundles (the state file maps slug -> k); the many small ones go to
    // _b<hash % n> bundles, which need no map. CITY_OWN_MIN, if set, gives big cities their own file.
    const ownMin = CITY_OWN_MIN || Infinity;
    const wrap = (b) => `{"st":${JSON.stringify(st)},"cities":{${b.map(([slug, t]) => `${JSON.stringify(slug)}:${t}`).join(',')}}}`;
    const carriersOf = (slug) => entryOf.get(slug).carriers;
    const packed = cityFiles.filter(([slug]) => carriersOf(slug) >= CITY_PACK_MIN && carriersOf(slug) < ownMin).map(([slug, first]) => [slug, JSON.stringify(first)]);
    const hashed = cityFiles.filter(([slug]) => carriersOf(slug) < CITY_PACK_MIN).map(([slug, first]) => [slug, JSON.stringify(first)]);
    const pbins = packFirstFit(packed, wrap, CITY_PACKED_TARGET);
    cityLayout.cityPacked = {};
    pbins.forEach((b, k) => { cityOut.push([`cities/${st}/_p${k}.json`, wrap(b)]); for (const [slug] of b) cityLayout.cityPacked[slug] = k; });
    const { n, bundles } = hashBundles(hashed, cityHash, wrap, CITY_TARGET);
    cityLayout.cityBundles = n;
    bundles.forEach((b, k) => cityOut.push([`cities/${st}/_b${k}.json`, wrap(b)]));
    for (const [slug, first] of cityFiles) {
      if (carriersOf(slug) >= ownMin) { cityOut.push([`cities/${st}/${slug}.json`, first]); cityLayout.cityOwn.push(slug); }
    }
    log(`${st}: ${cityIndex.length} cities: ${cityLayout.cityOwn.length} own files, ${pbins.length} packed + ${n} hashed first-screen bundles, ${cargoBundles.length} cargo bundles (${cityCargoLists} city x cargo lists)`);
  } else {
    for (const [slug, json] of cityFiles) cityOut.push([`cities/${st}/${slug}.json`, json]);
    log(`${st}: ${cityIndex.length} cities in ${cityOut.length} files; ${cityCargoLists} city x cargo lists inside them`);
  }

  // --- rankings
  const { index: rankings, files: rankingList } = buildRankings(st, carriers);
  const rankingFiles = [];
  if (LAYOUT === 2) {
    rankingFiles.push(...packRankings(st, rankings, rankingList));
  } else {
    for (const [rel, json] of rankingList) rankingFiles.push([rel, json]);
  }
  // National pool: carriers that could make a national list, plus this state's biggest fleets.
  if (ctx.nationalPool) {
    const sized = carriers.filter(isSized);
    ctx.nationalStats.sized += sized.length;
    const seen = new Set();
    for (const c of sized.slice(0, RANKING_SIZE)) { ctx.nationalPool.push(c); seen.add(c.dot); }
    for (const c of carriers) if (!seen.has(c.dot) && nationalCandidate(c)) ctx.nationalPool.push(c);
  }

  // --- new companies (census add date), last NEW_DAYS.month days before the build date
  const daysAgo = (n) => ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n)));
  const newFrom = { week: daysAgo(NEW_DAYS.week), month: daysAgo(NEW_DAYS.month) };
  const authState = (c) => (c.auth.some((a) => a.common === 'A' || a.contract === 'A' || a.carrier === 'A') ? 'active'
    : c.auth.some((a) => a.appPend) ? 'pending' : c.auth.length ? 'inactive' : 'none');
  const newList = carriers.filter((c) => c.added && c.added > newFrom.month && c.added <= ymd(now))
    .sort((a, b) => b.added.localeCompare(a.added) || b.pu - a.pu || a.dot - b.dot);
  const newFile = {
    st, asOf: ymd(now), from: newFrom, days: NEW_DAYS,
    latestAdded: carriers.reduce((m, c) => (c.added && c.added <= ymd(now) && c.added > m ? c.added : m), ''),
    cols: ['dot', 'name', 'city', 'added', 'powerUnits', 'drivers', 'operation', 'hazmat', 'cargo', 'authority', 'inspections'],
    rows: newList.map((c) => [c.dot, c.dba || c.name, c.city, c.added, plausibleSize(c) ? c.pu : null, c.drv, c.op || '', c.hm ? 1 : 0, c.cargo, authState(c), c.insp ? c.insp.n : 0]),
  };
  const newCounts = { week: newList.filter((c) => c.added > newFrom.week).length, month: newList.length, from: newFrom };

  // --- state summary
  const ratings = { S: 0, C: 0, U: 0, none: 0 };
  for (const c of carriers) ratings[c.rating in ratings ? c.rating : 'none']++;
  const sizes = [[1, 1], [2, 5], [6, 10], [11, 50], [51, 100], [101, 500], [501, Infinity]].map(([lo, hi]) => ({
    label: hi === Infinity ? `${lo}+` : lo === hi ? `${lo}` : `${lo} to ${hi}`,
    carriers: carriers.filter((c) => c.pu >= lo && c.pu <= hi).length,
  }));
  const stateFile = {
    st,
    summary: summarize(carriers),
    ratings,
    sizes,
    cargo: CARGO.map((k) => ({ slug: k.slug, label: k.label, carriers: carriers.filter((c) => c.cargo.includes(k.slug)).length })),
    monthly: stateMonthly,
    cities: cityIndex,
    rankings,
    newCompanies: newCounts,
  };
  // v2: the state file is a small head every page can load; the full city list is a second file.
  let citiesFile = null;
  if (LAYOUT === 2) {
    citiesFile = { st, cities: cityIndex };
    Object.assign(stateFile, {
      cities: cityIndex.slice(0, STATE_TOP_CITIES).map(({ slug, name, carriers, powerUnits }) => ({ slug, name, carriers, powerUnits })),
      cityCount: cityIndex.length,
      ...cityLayout,
    });
  }

  // --- write
  log(`${st}: writing files`);
  emitCrossState();
  await sink.flush();
  await Promise.all(cityOut.map(([f, v]) => writeJSON(f, v)));
  await Promise.all(rankingFiles.map(([f, v]) => writeJSON(f, v)));
  await writeJSON(`states/${st}.json`, stateFile);
  if (citiesFile) await writeJSON(`states/${st}-cities.json`, citiesFile);
  // Trucking by category (scripts/categories.mjs): build time only (home and /states/), so its own file, not the state head pages load.
  await writeJSON(stateCategoriesPath(st).slice('data/'.length), { st, ...placeCategories(carriers) });
  // Inspections per day (scripts/inspection-days.mjs): build time only (the inspection calendar post), its own file.
  await writeJSON(stateDaysPath(st).slice('data/'.length), { st, ...stateDays.out() });
  await writeJSON(`states/${st}-new.json`, newFile);
  const crashPlace = aggregateCrashPlace(st, placeCrashRows, { monthOf, counties: CRASH_COUNTIES[st] || {}, window: WINDOW, asOf: ymd(now) });
  await writeJSON(`crashes/${st}.json`, crashPlace);
  log(`${st}: ${crashPlace.total.n.toLocaleString()} crashes in the state (${crashPlace.records.toLocaleString()} vehicle records), ${crashPlace.counties.length} counties, county not given for ${crashPlace.unknownCounty.toLocaleString()}`);
  // Authority that went inactive this week (global part's AuthHist changes joined to this census by USDOT).
  // Absent when the global part predates it: no file, and the pages skip the posts.
  let revokedWeek = null;
  if (ctx.revoked) {
    const byDot = new Map(carriers.map((c) => [c.dot, { name: c.dba || c.name, city: c.city, pu: plausibleSize(c) ? c.pu : null }]));
    const rows = revokedForPlace(ctx.revoked, byDot);
    const sameDay = sameDayForPlace(ctx.revoked, byDot);
    revokedWeek = rows.length;
    await writeJSON(`states/${st}-revoked.json`, {
      st, asOf: ctx.revoked.asOf, from: ctx.revoked.from, days: NEW_DAYS.week, reasons: ctx.revoked.reasons,
      ...(sameDay != null ? { sameDay } : {}),
      cols: ['dot', 'name', 'city', 'date', 'powerUnits', 'auth'], authCols: ['docket', 'type', 'date', 'reason'], rows,
    });
    log(`${st}: ${rows.length.toLocaleString()} companies with an authority that went inactive this week`);
  }

  if (process.env.SNAPSHOT) {
    const snap = {
      asOf: ymd(now), window: WINDOW, national, summary: stateFile.summary,
      cols: ['powerUnits', 'drivers', 'driverInsp', 'driverOos', 'vehicleInsp', 'vehicleOos', 'crashes', 'rating'],
      carriers: Object.fromEntries(carriers.filter((c) => c.insp || c.crash).map((c) => [c.dot, [
        c.pu, c.drv, c.insp?.di || 0, c.insp?.do || 0, c.insp?.vi || 0, c.insp?.vo || 0, c.crash?.n || 0, c.rating || '',
      ]])),
    };
    const file = path.join(HISTORY, st, `${new Date().toISOString().slice(0, 10)}.json.gz`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, gzipSync(JSON.stringify(snap)));
    log(`${st}: snapshot -> ${path.relative(ROOT, file)}`);
  }

  const seconds = Math.round((Date.now() - tState) / 1000);
  log(`${st}: done in ${seconds}s (heap ${Math.round(process.memoryUsage().heapUsed / 1e6)} MB, rss ${Math.round(process.memoryUsage().rss / 1e6)} MB)`);
  if (revokedWeek != null) authCoverage.revokedWeek = revokedWeek;
  return { st, carriers: carriers.length, cities: cityIndex.length, ratings, authCoverage, seconds };
}

// ---------------------------------------------------------------- main

/** Turn the temporary NDJSON files into the final carrier shards, MC lookups and search files. */
async function finalize(layoutMeta, patches, insHead) {
  await sink.flush();
  const carriers = await writers.carriers.finish(layoutMeta, patches);
  const mc = await writers.mc.finish(layoutMeta);
  const insurance = await writers.insurance.finish(layoutMeta, insHead);
  const search = await writers.search.finish();
  await rm(TMP, { recursive: true, force: true });
  return { ...carriers, mc, insurance, search };
}

// ---------------------------------------------------------------- parts (one-shot and staged builds)
// A build is three steps: the global part (fetched once for every place), one part per place, and the
// assembly of everything that spans places. A one-shot build runs them in one process through the same
// part folders, so a staged build (parts fetched in separate runs, scripts/stage-data.mjs) and a one-shot
// build of the same responses write the same files.

const partDir = (id) => path.join(PARTS_DIR, id);
const ZERO_SCRUB = () => ({ n: 0, handles: 0, digits: 0, short: 0, addrName: 0, addrDba: 0, addrCity: 0, samples: [] });
const newLayoutMeta = () => {
  const cargo = CARGO.map(({ slug, label, fields, hazmat }) => ({ slug, label, fields, hazmat: !!hazmat }));
  return LAYOUT === 2 ? { layout: 2, carrierShards: CARRIER_SHARDS, cargo } : { cargo };
};
let partTmp = ''; // the part folder being written, removed if the build fails

/** Write a part into <dir>.tmp-<pid>, then rename it: a part folder that exists is complete. */
async function writePart(id, fill) {
  const dir = partDir(id);
  partTmp = `${dir}.tmp-${process.pid}`;
  await rm(partTmp, { recursive: true, force: true });
  await mkdir(partTmp, { recursive: true });
  await fill(partTmp);
  await rm(dir, { recursive: true, force: true });
  await rename(partTmp, dir);
  partTmp = '';
}

/** Every part must come from the same anchor (and so the same window), or the assembly refuses it. */
function checkAnchor(id, part) {
  if (part.anchor !== now.toISOString()) throw new Error(`${id}: part was built for BUILD_ANCHOR ${part.anchor}, this build is ${now.toISOString()}; rebuild it or use its anchor`);
  if (JSON.stringify(part.window) !== JSON.stringify(WINDOW)) throw new Error(`${id}: part is for another 24-month window`);
}

/**
 * Global part: national averages, OOS orders, dataset dates, pending suspension notices (authority.mjs)
 * and the two Motus insurance files (insurance.mjs; their rows in insurance.json beside global.json,
 * read only by the state phase).
 */
async function fetchGlobal() {
  const start = new Date().toISOString();
  const weekFrom = ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - NEW_DAYS.week)));
  const [national, oosRows, updated, susp, rev, insUpdated, grants] = await Promise.all([
    nationalAverages(),
    soda(DATASETS.oosOrders.id, { $select: 'dot_number,oos_date,oos_reason', $where: 'rescind_date IS NULL' }, 'OOS orders'),
    Promise.all(Object.entries(DATASETS).map(async ([k, d]) => [k, await datasetUpdated(d.id)])),
    fetchSuspensions(soda, ymd(now)),
    fetchAuthChanges(soda, weekFrom, ymd(now)),
    Promise.all(Object.entries(INS_SOURCES).map(async ([k, d]) => [k, await datasetUpdated(d.id)])),
    fetchGrants(soda, ymd(now)), // first grant date per authority (broker check), stored with the insurance rows
  ]);
  // After the others: the insurance pulls are the biggest (about 28 pages) and keep their own order.
  const insRows = await fetchInsurance(soda, WINDOW.start);
  insRows.grants = grants;
  const oos = new Map();
  for (const r of oosRows) {
    const dot = num(r.dot_number);
    if (!dot) continue;
    const date = clean(r.oos_date).slice(0, 10).replace(/-/g, '');
    const prev = oos.get(dot);
    if (!prev || date > prev.date) oos.set(dot, { date, reason: clean(r.oos_reason) });
  }
  const fetch = { start, end: new Date().toISOString() };
  // What every insurance file repeats in its head: the data date, the start of its 24 months, the sources.
  const insUpd = Object.fromEntries(insUpdated);
  const ins = {
    asOf: ymd(now), since: monthsBefore(ymd(now)), fetchedSince: insRows.since,
    re: 1, // the grant dates carry reinstatements (fetchGrants, since 2026-12-18): written into every insurance file's head
    src: Object.fromEntries(Object.entries(INS_SOURCES).map(([k, d]) => [k, { id: d.id, name: d.name, url: `${PORTAL}/d/${d.id}`, updated: insUpd[k] || null }])),
    rows: { cur: insRows.cur.length, hist: insRows.hist.length, insurers: insRows.insurers.length, duplicatesDropped: insRows.dropped, grants: grants.length },
  };
  await writePart('global', async (dir) => {
    await writeFile(path.join(dir, 'global.json'),
      JSON.stringify({ v: 3, anchor: now.toISOString(), window: WINDOW, fetch, national, updated, susp, rev, ins, oos: [...oos] }));
    await writeFile(path.join(dir, 'insurance.json'), JSON.stringify(insRows));
  });
  log(`Global part: ${oos.size.toLocaleString()} OOS orders, ${susp.length.toLocaleString()} pending suspension notices, ${ins.rows.cur.toLocaleString()} insurance filings on file and ${ins.rows.hist.toLocaleString()} ended since ${insRows.since}, ${grants.length.toLocaleString()} authority grant dates, ${rev.rows.length.toLocaleString()} authorities inactive this week (${rev.stats.sameDay} left out: another status the same day)`);
}

async function loadGlobal() {
  const g = JSON.parse(await readFile(path.join(partDir('global'), 'global.json'), 'utf8'));
  checkAnchor('global', g);
  if (g.v !== 3) throw new Error('global: part is from an older build (no Motus insurance files); fetch it again');
  return { ...g, oos: new Map(g.oos) };
}

/** The global part's insurance rows, indexed once per process (state phase only). */
let insIndex = null;
async function loadInsurance() {
  insIndex ||= insuranceIndex(JSON.parse(await readFile(path.join(partDir('global'), 'insurance.json'), 'utf8')));
  return insIndex;
}

/**
 * One place as a part: its own files (cities/<ST>/, rankings/<ST>/, states/<ST>*.json), its lines of the
 * cross-state spool (.tmp/), its national-list candidates (pool.ndjson, after its state ranks are set)
 * and part.json (summary, search head, scrub counts, fetch times).
 */
async function buildStatePart(st, g) {
  const start = new Date().toISOString();
  await writePart(`data-${st}`, async (dir) => {
    useOut(dir);
    try {
      Object.assign(scrubbed, ZERO_SCRUB());
      writers.search.top = [];
      const ctx = { layoutMeta: newLayoutMeta(), suspensions: g.susp, revoked: g.rev || null, insurance: await loadInsurance(), insHead: g.ins, nationalPool: [], nationalStats: { sized: 0 } };
      const result = await buildState(st, g.national, g.oos, ctx);
      const top = writers.search.top;
      top.sort((a, b) => b[5] - a[5] || a[0] - b[0]);
      top.length = Math.min(top.length, SEARCH_TOP);
      await writeFile(path.join(dir, 'pool.ndjson'), ctx.nationalPool.map((c) => `${JSON.stringify(c)}\n`).join(''));
      await writeFile(path.join(dir, 'part.json'), JSON.stringify({
        v: 1, st, anchor: now.toISOString(), window: WINDOW, fetch: { start, end: new Date().toISOString() },
        result, sized: ctx.nationalStats.sized, scrubbed: { ...scrubbed }, searchTop: top,
      }));
    } finally {
      useOut(FINAL_OUT);
    }
  });
}

/** Move (one-shot) or copy (staged: the downloaded parts stay usable) a part's files into OUT. */
async function mergePart(dir, move) {
  for (const top of await readdir(dir, { withFileTypes: true })) {
    if (!top.isDirectory() || top.name === '.tmp') continue;
    await mkdir(path.join(OUT, top.name), { recursive: true });
    for (const e of await readdir(path.join(dir, top.name))) {
      const from = path.join(dir, top.name, e), to = path.join(OUT, top.name, e);
      if (await stat(to).then(() => true, () => false)) throw new Error(`Two parts write ${top.name}/${e}`);
      if (move) await rename(from, to); else await cp(from, to, { recursive: true });
    }
  }
  // Spool lines are appended place by place, in STATES order, exactly as a one-shot build appends them.
  for (const folder of await readdir(path.join(dir, '.tmp')).catch(() => [])) {
    await mkdir(path.join(TMP, folder), { recursive: true });
    for (const f of await readdir(path.join(dir, '.tmp', folder))) {
      await appendFile(path.join(TMP, folder, f), await readFile(path.join(dir, '.tmp', folder, f)));
    }
  }
}

/**
 * The national "new this week" files (usNewWeekPath in datalayout.js): every place's registrations of
 * the last 7 days, read back from the states/<ST>-new.json files the place parts wrote, newest first
 * (then place order, then each place's own order). Assembly only, so staged and one-shot builds match.
 */
async function writeUsNewWeek() {
  const rows = [];
  let head = null;
  for (const st of STATES) {
    const n = JSON.parse(await readFile(path.join(OUT, 'states', `${st}-new.json`), 'utf8'));
    if (!head) head = { asOf: n.asOf, from: n.from, days: n.days, cols: ['st', ...n.cols] };
    const added = n.cols.indexOf('added');
    for (const r of n.rows) if (r[added] > n.from.week) rows.push([st, ...r]);
    if (n.latestAdded > (head.latestAdded || '')) head.latestAdded = n.latestAdded;
  }
  if (!head) return;
  const a = head.cols.indexOf('added');
  rows.sort((x, y) => y[a].localeCompare(x[a])); // stable: place order, then the place's own order
  const parts = Math.max(1, Math.ceil(rows.length / NEW_WEEK_PART_ROWS));
  const rel = (i) => usNewWeekPath(i).slice('data/'.length);
  await writeJSON(rel(1), { st: 'US', ...head, total: rows.length, parts, rows: rows.slice(0, NEW_WEEK_PART_ROWS) });
  for (let i = 2; i <= parts; i++) await writeJSON(rel(i), { part: i, rows: rows.slice((i - 1) * NEW_WEEK_PART_ROWS, i * NEW_WEEK_PART_ROWS) });
  log(`New this week (US): ${rows.length.toLocaleString()} carriers in ${parts} file${parts === 1 ? '' : 's'}`);
}

/**
 * The national "authority inactive this week" files (usRevokedWeekPath in datalayout.js): every place's
 * rows from states/<ST>-revoked.json, newest first (then place order, then each place's own order), split
 * like the new-this-week files. Every count covers only companies in a place's active census (owner
 * decision 2026-12-16): companies in no active census are neither listed nor counted, so `total` and
 * `sameDay` (authorities left out because they were active again the same day, see authority.mjs) are sums
 * of the places' files. The log line still says how many were left out, for the follow-up in TODO.md.
 * Assembly only, so staged and one-shot builds match. Returns the counts for build.json.
 */
async function writeUsRevokedWeek(rev) {
  const rows = [], placed = new Set();
  let head = null, sameDay = 0, auths = 0;
  for (const st of STATES) {
    const f = path.join(OUT, 'states', `${st}-revoked.json`);
    if (!(await stat(f).then(() => true, () => false))) return null; // a part from before #21: no national files
    const n = JSON.parse(await readFile(f, 'utf8'));
    if (!head) head = { asOf: n.asOf, from: n.from, days: n.days, reasons: n.reasons, cols: ['st', ...n.cols], authCols: n.authCols };
    sameDay = sameDay == null || n.sameDay == null ? null : sameDay + n.sameDay;
    const ai = n.cols.indexOf('auth');
    for (const r of n.rows) { rows.push([st, ...r]); placed.add(r[0]); auths += r[ai].length; }
  }
  if (!head) return null;
  const d = head.cols.indexOf('date');
  rows.sort((x, y) => (x[d] < y[d] ? 1 : x[d] > y[d] ? -1 : 0)); // stable: place order, then the place's own order
  const parts = Math.max(1, Math.ceil(rows.length / NEW_WEEK_PART_ROWS));
  const rel = (i) => usRevokedWeekPath(i).slice('data/'.length);
  const notInCensus = new Set(rev.rows.map((r) => r[0])).size - placed.size;
  await writeJSON(rel(1), { st: 'US', ...head, total: rows.length, ...(sameDay != null ? { sameDay } : {}), parts, rows: rows.slice(0, NEW_WEEK_PART_ROWS) });
  for (let i = 2; i <= parts; i++) await writeJSON(rel(i), { part: i, rows: rows.slice((i - 1) * NEW_WEEK_PART_ROWS, i * NEW_WEEK_PART_ROWS) });
  log(`Authority inactive this week (US): ${rows.length.toLocaleString()} companies in ${parts} file${parts === 1 ? '' : 's'} (${notInCensus.toLocaleString()} more in no active census, not counted)`);
  return { authorities: auths, companies: placed.size, ...(sameDay != null ? { sameDay } : {}), changes: rev.stats.changes };
}

async function main() {
  const t0 = Date.now();
  log(`Building ${STATES.join(', ')} | layout ${LAYOUT} | window ${WINDOW.start}–${WINDOW.end} | anchor ${now.toISOString()}${PHASE ? ` | phase ${PHASE}, parts in ${PARTS_DIR}` : ''}${APP_TOKEN ? '' : ' | no app token'}`);

  if (PHASE === 'global') { await fetchGlobal(); return; }
  if (PHASE === 'state') {
    const g = await loadGlobal();
    for (const st of STATES) await buildStatePart(st, g);
    return;
  }
  if (!PHASE) {
    await rm(PARTS_DIR, { recursive: true, force: true });
    await fetchGlobal();
    const g = await loadGlobal();
    for (const st of STATES) await buildStatePart(st, g);
  }
  const g = await loadGlobal();
  const { national } = g;
  const updated = g.updated;

  // Build into a fresh temporary directory; data/ is only touched by swapIn() at the end.
  useOut(FINAL_OUT);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const layoutMeta = newLayoutMeta();
  const cargoMeta = layoutMeta.cargo;
  // National lists only when every state is in the build: a partial set must not be called "the US".
  const nationalLists = LAYOUT === 2 && (process.env.TEST_FORCE_NATIONAL === '1' || US_CODES.every((c) => STATES.includes(c)));

  const states = [], pool = [], fetchTimes = { global: g.fetch };
  let sized = 0;
  Object.assign(scrubbed, ZERO_SCRUB());
  writers.search.top = [];
  for (const st of STATES) {
    const dir = partDir(`data-${st}`);
    const part = JSON.parse(await readFile(path.join(dir, 'part.json'), 'utf8').catch(() => { throw new Error(`data-${st}: part missing in ${PARTS_DIR}`); }));
    checkAnchor(`data-${st}`, part);
    if (part.st !== st) throw new Error(`data-${st}: part is for ${part.st}`);
    if (nationalLists) {
      for (const line of (await readFile(path.join(dir, 'pool.ndjson'), 'utf8')).split('\n')) if (line) pool.push(JSON.parse(line));
    }
    await mergePart(dir, !PHASE);
    states.push(part.result);
    sized += part.sized;
    for (const k of ['n', 'handles', 'digits', 'short', 'addrName', 'addrDba', 'addrCity']) scrubbed[k] += part.scrubbed[k] || 0;
    for (const x of part.scrubbed.samples) if (scrubbed.samples.length < 400) scrubbed.samples.push(x);
    for (const r of part.searchTop) writers.search.top.push(r);
    fetchTimes[`data-${st}`] = part.fetch;
  }
  if (process.env.BUILD_FETCH_LOG) Object.assign(fetchTimes, JSON.parse(await readFile(process.env.BUILD_FETCH_LOG, 'utf8')));
  const times = Object.values(fetchTimes);
  // When the data was actually fetched (first part started, last part finished). builtAt stays the anchor,
  // which is never later than the first fetch.
  const fetched = { from: times.map((x) => x.start).sort()[0], to: times.map((x) => x.end).sort().pop() };
  if (fetched.from < now.toISOString()) throw new Error(`A part started fetching (${fetched.from}) before the anchor ${now.toISOString()}`);

  // National lists (same rules and minimums as the states).
  const patches = new Map();
  let nationalIndex = null;
  if (nationalLists) {
    log(`National lists from ${pool.length.toLocaleString()} candidates`);
    const before = new Map(pool.map((c) => [c, (c.rank || []).length]));
    const { index, files } = buildRankings('US', pool, { national: true, biggestPool: pool, biggestCount: sized });
    await Promise.all((LAYOUT === 2 ? packRankings('US', index, files) : files).map(([rel, json]) => writeJSON(rel, json)));
    for (const c of pool) if ((c.rank || []).length > before.get(c)) patches.set(c.dot, c);
    nationalIndex = index;
    await writeJSON('states/US.json', { st: 'US', name: 'United States', national: true, states: STATES, rankings: index });
  }
  if (nationalLists) await writeUsNewWeek();
  const revokedUs = nationalLists && g.rev ? await writeUsRevokedWeek(g.rev) : null;
  const fin = await finalize(layoutMeta, patches, g.ins);
  log(`Finalized: ${fin.shards.toLocaleString()} carrier shards (largest ${Math.round(fin.biggestShard / 1024)} KB raw${fin.gzMax ? `, ${(fin.gzMax / 1024).toFixed(1)} KB gz; median ${(fin.gzMedian / 1024).toFixed(1)} KB gz` : ''}), ${fin.mc.files} MC files, ${fin.insurance.files} insurance files (${fin.insurance.carriers.toLocaleString()} carriers, largest ${(fin.insurance.gzMax / 1024).toFixed(1)} KB gz), ${fin.search.files} search files${fin.search.biggest ? ` (largest ${Math.round(fin.search.biggest / 1024)} KB)` : ''}, ${patches.size} carriers with national ranks`);
  const fileCap = LAYOUT === 2 ? await checkFileCap() : null;
  log(`Privacy scrub: cut a phone number, email or ID-like number from ${scrubbed.n.toLocaleString()} names/DBAs; dropped ${scrubbed.digits.toLocaleString()} with no letters, ${scrubbed.short.toLocaleString()} left with under 3 letters after a cut, and ${scrubbed.handles.toLocaleString()} that were only a social handle; cut a street address or PO box from ${scrubbed.addrName.toLocaleString()} names and ${scrubbed.addrDba.toLocaleString()} DBAs, and from ${scrubbed.addrCity.toLocaleString()} cities (a ZIP cut, or no city when the box held an address)`);
  if (process.env.SCRUB_SAMPLES) await writeFile(process.env.SCRUB_SAMPLES, `${scrubbed.samples.map(([a, b]) => `${a}  ->  ${b || '(dropped)'}`).join('\n')}\n`);

  const statesMeta = states.map(({ authCoverage, seconds, ...rest }) => rest);
  const updatedMap = Object.fromEntries(updated);
  await writeJSON('meta.json', {
    builtAt: now.toISOString(),
    fetched,
    window: WINDOW,
    national,
    states: statesMeta,
    ...(LAYOUT === 2 ? {
      layout: 2,
      carrierShards: layoutMeta.carrierShards,
      mcShards: layoutMeta.mcShards,
      ...(layoutMeta.insShards ? { insShards: layoutMeta.insShards } : {}),
      maxFileGzKb: MAX_FILE_GZ / 1024, // default; build.json has the per-folder caps
      search: { index: 'data/search/index.json', tree: 'data/search/ix.json' },
      nationalRankings: nationalIndex ? 'US' : null,
      details: 'data/build.json',
    } : {}),
    thresholds: {
      minInspForRate: MIN_INSP_FOR_RATE, minInspForTrend: MIN_INSP_FOR_TREND, trendDeadband: TREND_DEADBAND, safest: SAFEST,
      improved: IMPROVED, miles: MILES, cityCargo: CITY_CARGO, newCompanies: NEW_DAYS,
      sizeGroups: SIZE_GROUPS.map((g) => ({ slug: g.slug, label: g.label, min: g.min, max: Number.isFinite(g.max) ? g.max : null })),
    },
    cargo: cargoMeta,
    // Authority comes from Motus for every carrier (no coverage gap since 2026-12-16; pages read
    // coverage.authority.throughAdded only for older releases). The per-state counts are in build.json.
    coverage: { authority: { source: 'motus' } },
    sources: Object.fromEntries(Object.entries(DATASETS).map(([k, d]) => [k, {
      ...d, url: `${PORTAL}/d/${d.id}`, updated: updatedMap[k],
    }])),
  });
  // build.json: what the build and the tests need but no page loads on first view. It grows with
  // every state (Motus authority counts per state), so it stays out of meta.json, which every page loads.
  await writeJSON('build.json', {
    builtAt: now.toISOString(),
    ...(LAYOUT === 2 ? {
      maxFileGzKb: MAX_FILE_GZ / 1024,
      maxFileGzKbByFolder: Object.fromEntries(Object.entries(FOLDER_CAP_GZ).map(([k, v]) => [k, v / 1024])),
      fileCap,
      carrierSchema: { v: 2, fields: CARRIER_FIELDS, decoder: 'assets/js/datalayout.js' },
      cityOwnMin: CITY_OWN_MIN || null,
    } : {}),
    coverage: {
      authority: {
        sources: Object.fromEntries(Object.entries(AUTH_SOURCES).map(([k, d]) => [k, d.id])),
        rule: 'one entry per docket; for each docket and authority type the official Motus row wins, the complete file fills the rest; susp = an involuntary suspension notice effective after the data date on an active authority',
        suspensionNotices: g.susp.length,
        ...(revokedUs ? { inactiveThisWeek: { from: g.rev.from, asOf: g.rev.asOf, ...revokedUs } } : {}),
        perState: Object.fromEntries(states.map((x) => [x.st, x.authCoverage])),
      },
      insurance: {
        sources: Object.fromEntries(Object.entries(INS_SOURCES).map(([k, d]) => [k, d.id])),
        rule: 'joined by USDOT number, and by authority docket for rows without one; every filing on file; ended filings newest first, INS_SHOW per docket plus any ending after the data date; counts of every filing that ended between since and asOf, by reason',
        asOf: g.ins.asOf, since: g.ins.since, fetchedSince: g.ins.fetchedSince, rows: g.ins.rows,
        files: fin.insurance.files, carriers: fin.insurance.carriers, gzMaxKb: +(fin.insurance.gzMax / 1024).toFixed(1),
      },
    },
    build: { seconds: Math.round((Date.now() - t0) / 1000), perState: Object.fromEntries(states.map((x) => [x.st, x.seconds])) },
    // When each part was fetched (a staged build spreads them over hours; meta.json has the overall span).
    fetch: fetchTimes,
  });
  const files = await countFiles(OUT);
  if (files > MAX_FILES) throw new Error(`Build wrote ${files} files, over the ${MAX_FILES} budget. Nothing was published.`);
  if (OUT_ONLY) {
    if (!PHASE) await rm(PARTS_DIR, { recursive: true, force: true });
    log(`BUILD_OUT_DIR: ${files.toLocaleString()} files left in ${OUT_ONLY}; data/ not touched (${Math.round((Date.now() - t0) / 1000)}s)`);
    return;
  }
  await swapIn();
  await rm(OUT, { recursive: true, force: true });
  if (!PHASE) await rm(PARTS_DIR, { recursive: true, force: true });
  log(`Done in ${Math.round((Date.now() - t0) / 1000)}s: ${files.toLocaleString()} files swapped into data/ (${OWNED.join(', ')}, meta.json, build.json)`);
}

main().catch(async (err) => {
  console.error(err);
  if (partTmp) await rm(partTmp, { recursive: true, force: true }).catch(() => {});
  if (PHASE !== 'global' && PHASE !== 'state') await rm(FINAL_OUT, { recursive: true, force: true }).catch(() => {});
  if (!PHASE) await rm(PARTS_DIR, { recursive: true, force: true }).catch(() => {});
  console.error('Build failed: data/ was left as it was.');
  process.exit(1);
});
