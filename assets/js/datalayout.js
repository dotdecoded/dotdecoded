// DOTDecoded data layout: where every data file lives and how carrier records are packed.
// Pure module (no DOM, no fetch). Used by the pages (through core.js), by city/ranking pages,
// and by scripts/build-data.mjs, so the build and the site can never disagree.
//
// Backward compatible: with a meta.json that has no `layout: 2` (the GA-only layout), every
// function returns the old paths and passes old objects through unchanged.

export const LAYOUT_VERSION = 2;

const pad = (n, len) => String(n).padStart(len, '0');
const isV2 = (meta) => !!meta && meta.layout === 2 && Number.isInteger(meta.carrierShards);

/** "SOUTH  FULTON" -> "south-fulton"; same rule the build uses for citySlug. */
export const slugify = (s) => (s || '').toString().replace(/\s+/g, ' ').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Normalized search key: "B&H Heavy-Haul, LLC" -> "b and h heavy haul llc". Same as core.js norm(). */
export const normKey = (s) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------------------------------------------------------------- carriers

/** Path of the shard holding a USDOT number. */
export function carrierShardPath(dot, meta) {
  dot = Number(dot);
  if (isV2(meta)) {
    const n = meta.carrierShards;
    return `data/carriers/${pad(dot % n, String(n - 1).length)}.json`;
  }
  return `data/carriers/${pad(dot % 1000, 3)}.json`;
}

/** Path of the MC -> USDOT file holding an MC number ({ "mc": dot, ... }). v2 sizes the count to the cap (meta.mcShards). */
export function mcShardPath(mc, meta) {
  mc = Number(mc);
  const n = isV2(meta) && Number.isInteger(meta.mcShards) ? meta.mcShards : 100;
  return `data/mc/${pad(mc % n, Math.max(2, String(n - 1).length))}.json`;
}

// v2 record: positional array, trailing zeros trimmed. 0 stands for null/false/absent.
export const CARRIER_FIELDS = ['name', 'dba', 'city', 'st', 'op', 'cls', 'org', 'hm', 'pu', 'drv', 'cdl', 'mcs150',
  'miles', 'milesYear', 'added', 'rating', 'ratingDate', 'cargo', 'insp', 'crash', 'auth', 'oos', 'trend', 'rank', 'authUnknown', 'noCity'];
const NULLABLE = ['dba', 'op', 'cls', 'org', 'mcs150', 'miles', 'milesYear', 'added', 'rating', 'ratingDate'];
const TREND = { none: 0, better: 'b', worse: 'w', same: 's' };
const TREND_BACK = { b: 'better', w: 'worse', s: 'same' };
// Bit flags shared by both kinds of authority entry.
const AUTH_BITS = ['appPend', 'revPend', 'property', 'passenger', 'hhg', 'cargoReq', 'cargoFile', 'bondReq', 'bondFile'];
const LIC_KEYS = new Set(['docket', 'common', 'contract', 'broker', ...AUTH_BITS, 'bipdReq', 'bipdFile']);
const MOTUS_KEYS = new Set(['docket', 'carrier', 'broker', 'forwarder', 'appPend', 'property', 'passenger', 'hhg', 'cargoReq', 'cargoFile', 'bondReq', 'bondFile', 'bipdReq', 'bipdFile', 'revUnknown', 'src', 'type', 'status']);
const MOTUS_KINDS = ['carrier', 'broker', 'forwarder'];

// Motus authority entries, one per docket ('M', since 2026-12-16). Every operating authority (op) on
// the docket is [type, status]; the kinds, hauls and pending flag are derived from them, so the
// file stores only the ops. Known types are stored as their index here: append new ones, never
// reorder (old files would decode to the wrong type). An unknown type is stored as its text.
export const MOTUS_TYPES = [
  'Motor Carrier of Property (Except Household Goods)',
  'Motor Carrier of Household Goods',
  'Motor Carrier of Passengers',
  'Broker of Property (Except Household Goods)',
  'Broker of Household Goods',
  'Freight Forwarder of Property (Except Household Goods)',
  'Freight Forwarder of Household Goods',
  'Mexico Domiciled Motor Carrier of Property (Except Household Goods)',
  'Mexico Domiciled Private Motor Carrier of Property (Except Household Goods)',
  'Mexico Domiciled Motor Carrier of Household Goods',
  'Enterprise Motor Carrier of Property (Except Household Goods)',
  'Enterprise Motor Carrier of Household Goods',
  'Emergency Temporary Authority',
];
export const MOTUS_STATUSES = { A: 'Active', I: 'Inactive', P: 'Pending', W: 'Withdrawn' };
const STATUS_LETTER = Object.fromEntries(Object.entries(MOTUS_STATUSES).map(([k, v]) => [v, k]));
/** 'carrier' | 'broker' | 'forwarder' for a Motus authority type. */
export const motusKind = (type) => (/^Broker/i.test(type) ? 'broker' : /^Freight Forwarder/i.test(type) ? 'forwarder' : 'carrier');

/**
 * Fields derived from a docket's ops ([{ type, status }], status a word from MOTUS_STATUSES):
 * carrier/broker/forwarder letters ('A' any active, else 'I' any inactive, else 'N'; a kind with no
 * op is left out), appPend (any op pending), and what the active or pending ops haul.
 */
export function motusDerived(ops) {
  const out = {};
  for (const k of MOTUS_KINDS) {
    const st = ops.filter((o) => motusKind(o.type) === k).map((o) => o.status);
    if (st.length) out[k] = st.includes('Active') ? 'A' : st.includes('Inactive') ? 'I' : 'N';
  }
  const live = ops.filter((o) => o.status === 'Active' || o.status === 'Pending');
  out.appPend = ops.some((o) => o.status === 'Pending');
  out.property = live.some((o) => /of Property/i.test(o.type));
  out.passenger = live.some((o) => /Passengers/i.test(o.type));
  out.hhg = live.some((o) => /of Household Goods/i.test(o.type));
  return out;
}

/** A Motus docket entry in the shape pages read (the build writes this; decodeAuth returns it). */
export function motusAuthEntry({ docket, ops, bipdReq, bipdFile, cargoReq, cargoFile, bondReq, bondFile, susp }) {
  const e = { docket, ...motusDerived(ops), cargoReq: !!cargoReq, cargoFile: !!cargoFile, bondReq: !!bondReq, bondFile: !!bondFile,
    bipdReq, bipdFile, src: 'motus', ops };
  if (susp) e.susp = susp; // pending involuntary suspension notice: { served, effective } (YYYYMMDD)
  return e;
}

const bits = (a) => AUTH_BITS.reduce((m, k, i) => (a[k] ? m | (1 << i) : m), 0);
const unbits = (m, keys) => Object.fromEntries(keys.map((k) => [k, !!(m & (1 << AUTH_BITS.indexOf(k)))]));
const trimZeros = (arr) => { let n = arr.length; while (n && arr[n - 1] === 0) n--; return arr.slice(0, n); };

function encodeAuth(a) {
  const keys = Object.keys(a);
  if (a.src === 'motus' && Array.isArray(a.ops)) {
    const ops = a.ops.map((o) => { const i = MOTUS_TYPES.indexOf(o.type); return [i >= 0 ? i : o.type, STATUS_LETTER[o.status] || o.status]; });
    const out = ['M', a.docket, bits(a), a.bipdReq, a.bipdFile, ops];
    if (a.susp) out.push([a.susp.served, a.susp.effective]);
    return out;
  }
  if (a.src === 'motus' && keys.every((k) => MOTUS_KEYS.has(k))) {
    const kind = MOTUS_KINDS.find((k) => k in a);
    if (kind && MOTUS_KINDS.filter((k) => k in a).length === 1 && a.revUnknown === 1 && !('revPend' in a)) {
      return ['m', a.docket, kind, a[kind], bits(a), a.bipdReq, a.bipdFile, a.type, a.status];
    }
  }
  if (keys.every((k) => LIC_KEYS.has(k)) && AUTH_BITS.every((k) => typeof a[k] === 'boolean')
    && typeof a.bipdReq === 'number' && typeof a.bipdFile === 'number') {
    return [a.docket, a.common ?? 0, a.contract ?? 0, a.broker ?? 0, bits(a), a.bipdReq, a.bipdFile];
  }
  return a; // unknown shape: stored as is
}

function decodeAuth(e) {
  if (!Array.isArray(e)) return e;
  if (e[0] === 'M') {
    const [, docket, m, bipdReq, bipdFile, ops, susp] = e;
    return motusAuthEntry({
      docket, bipdReq, bipdFile, ...unbits(m, ['cargoReq', 'cargoFile', 'bondReq', 'bondFile']),
      ops: ops.map(([t, s]) => ({ type: typeof t === 'number' ? MOTUS_TYPES[t] : t, status: MOTUS_STATUSES[s] || s })),
      susp: susp ? { served: susp[0], effective: susp[1] } : null,
    });
  }
  if (e[0] === 'm') { // one Motus row per entry (releases before 2026-12-16)
    const [, docket, kind, letter, m, bipdReq, bipdFile, type, status] = e;
    return { docket, [kind]: letter, ...unbits(m, ['appPend', 'property', 'passenger', 'hhg', 'cargoReq', 'cargoFile', 'bondReq', 'bondFile']), bipdReq, bipdFile, revUnknown: 1, src: 'motus', type, status };
  }
  const [docket, common, contract, broker, m, bipdReq, bipdFile] = e;
  const out = { docket };
  if (common !== 0) out.common = common;
  if (contract !== 0) out.contract = contract;
  if (broker !== 0) out.broker = broker;
  return { ...out, ...unbits(m, AUTH_BITS), bipdReq, bipdFile };
}

/** Carrier object (the shape pages read) -> v2 array. meta supplies the cargo order. */
export function encodeCarrier(c, meta) {
  const cargoOrder = meta.cargo.map((k) => k.slug);
  const v = {
    ...c,
    hm: c.hm ? 1 : 0,
    cargo: c.cargo.reduce((m, s) => m | (1 << cargoOrder.indexOf(s)), 0),
    insp: c.insp ? [c.insp.n, c.insp.clean, c.insp.di, c.insp.do, c.insp.vi, c.insp.vo, c.insp.viol, c.insp.last ?? 0, ...c.insp.r, ...c.insp.p, ...c.insp.m.flat()] : 0,
    crash: c.crash ? [c.crash.n, c.crash.fatal, c.crash.killed, c.crash.injured, c.crash.tow, c.crash.last ?? 0, c.crash.r, c.crash.p, ...c.crash.m] : 0,
    auth: c.auth.length ? c.auth.map(encodeAuth) : 0,
    oos: c.oos ? [c.oos.date, c.oos.reason] : 0,
    trend: TREND[c.trend?.dir || 'none'] ?? 0,
    rank: c.rank && c.rank.length ? c.rank.map((r) => [r.n, r.of, r.group, r.slug, r.st]) : 0,
    authUnknown: c.authUnknown ? 1 : 0,
    noCity: c.noCity ? 1 : 0, // 1 = the carrier's city has no city page (fewer than 3 carriers)
  };
  for (const k of NULLABLE) if (v[k] == null) v[k] = 0;
  if (c.cargo.some((s) => !cargoOrder.includes(s))) throw new Error(`encodeCarrier: unknown cargo slug on ${c.dot}`);
  return trimZeros(CARRIER_FIELDS.map((k) => v[k]));
}

/** v2 array -> the carrier object shape pages read. Old (object) records pass through. */
export function decodeCarrier(record, meta, dot) {
  if (!Array.isArray(record)) return record;
  const v = Object.fromEntries(CARRIER_FIELDS.map((k, i) => [k, i < record.length ? record[i] : 0]));
  const cargoOrder = meta.cargo.map((k) => k.slug);
  let insp = null;
  if (v.insp) {
    const a = v.insp;
    const m = [];
    for (let i = 0; i < 24; i++) m.push([a[16 + 2 * i] || 0, a[17 + 2 * i] || 0]);
    insp = { n: a[0], clean: a[1], di: a[2], do: a[3], vi: a[4], vo: a[5], viol: a[6], last: a[7] || null, r: a.slice(8, 12), p: a.slice(12, 16), m };
  }
  let crash = null;
  if (v.crash) {
    const a = v.crash;
    crash = { n: a[0], fatal: a[1], killed: a[2], injured: a[3], tow: a[4], last: a[5] || null, r: a[6], p: a[7], m: Array.from({ length: 24 }, (_, i) => a[8 + i] || 0) };
  }
  let trend = { dir: 'none' };
  if (v.trend && insp) {
    const [rdi, rdo, rvi, rvo] = insp.r, [pdi, pdo, pvi, pvo] = insp.p;
    trend = { dir: TREND_BACK[v.trend], recent: (rdo + rvo) / (rdi + rvi), prior: (pdo + pvo) / (pdi + pvi) };
  }
  const out = {
    dot: Number(dot),
    name: v.name,
    dba: v.dba || null,
    city: v.city,
    citySlug: slugify(v.city),
    st: v.st,
    op: v.op || null,
    cls: v.cls || null,
    org: v.org || null,
    hm: !!v.hm,
    pu: v.pu, drv: v.drv, cdl: v.cdl,
    mcs150: v.mcs150 || null,
    miles: v.miles || null,
    milesYear: v.milesYear || null,
    added: v.added || null,
    rating: v.rating || null,
    ratingDate: v.ratingDate || null,
    cargo: cargoOrder.filter((_, i) => v.cargo & (1 << i)),
    insp,
    crash,
    auth: v.auth ? v.auth.map(decodeAuth) : [],
    oos: v.oos ? { date: v.oos[0], reason: v.oos[1] } : null,
    trend,
  };
  if (v.rank) out.rank = v.rank.map(([n, of, group, slug, st]) => ({ n, of, group, slug, st }));
  if (v.authUnknown) out.authUnknown = 1;
  out.hasCityPage = !v.noCity && !!out.citySlug;
  return out;
}

// ---------------------------------------------------------------- search

const legacyLetter = (s) => { const ch = (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')[0] || '0'; return /[0-9]/.test(ch) ? '0' : ch; };

/**
 * Which search files to fetch for a query. index: data/search/index.json, or null/undefined for
 * the old layout. Returns { files, partial, prefix }.
 *
 * v2 files hold rows sorted by normalized name (every carrier has a row under its legal name and
 * one under its DBA). The plan uses the shortest run of whole leading words of the query
 * ("b and h" for "B&H Heavy") whose rows fit in at most 2 files: those rows are every carrier
 * whose name or DBA starts with that prefix. Callers then match every query word anywhere in
 * name or DBA, as before. If even the whole query spans more than 2 files, partial is true and
 * the plan returns the first of those files plus top.json (the biggest fleets nationally).
 */
export function searchPlan(query, index) {
  if (!index || index.v !== 2) return { files: [`data/search/${legacyLetter(query)}.json`], partial: false, prefix: null };
  const words = normKey(query).split(' ').filter(Boolean);
  if (!words.length) return { files: [], partial: false, prefix: '' };
  // files: [[name, firstKey], ...], or compact: [sepKey, ...] with names `${index.name}${i padded to index.digits}`.
  // Either way file i holds the keys from its key up to the next file's key, sorted.
  const f = index.files.map((x, i) => (Array.isArray(x) ? x : [`${index.name || 'r'}${String(i).padStart(index.digits || 4, '0')}`, x]));
  const file = (name) => `data/search/${name}.json`;
  const range = (p) => {
    const hi = `${p}~`; // '~' sorts after every key character [a-z0-9 ]
    let s = 0;
    for (let i = 0; i < f.length && f[i][1] < p; i++) s = i; // rows starting with p can begin in the file before
    let e = s;
    for (let i = s; i < f.length && f[i][1] < hi; i++) e = i;
    return f.slice(s, e + 1).map((x) => file(x[0]));
  };
  let p = '', files = [];
  for (const w of words) {
    p = p ? `${p} ${w}` : w;
    files = range(p);
    if (files.length <= 2) return { files, partial: false, prefix: p };
  }
  // A partial plan adds the big-fleet list. With index.quick (top-s, ~7 KB) that list is always the
  // quick one, never top.json (~31 KB): "J B" must not cost r0238 + top.json. Builds without quick
  // keep top.json. Under 3 characters ("s", "sw") the list answers on its own.
  const big = file(index.quick || index.top || 'top');
  return { files: p.length < 3 ? [big] : [files[0], big], partial: true, prefix: p };
}

/** The 1 or 2 search files to fetch for a query. */
export const searchFilesFor = (query, index) => searchPlan(query, index).files;

/** A search row as an object. Old rows: [dot, name, dba, city, pu]; v2: [dot, name, dba, city, st, pu]. */
export function searchRow(row) {
  if (row.length >= 6) return { dot: row[0], name: row[1], dba: row[2], city: row[3], st: row[4], pu: row[5] };
  return { dot: row[0], name: row[1], dba: row[2], city: row[3], st: null, pu: row[4] };
}

/** Path of the search index (v2 only). */
export const searchIndexPath = (meta) => (meta && meta.search && meta.search.index) || null;

// ---------------------------------------------------------------- states

/** The small state file every page can afford: summary, ratings, rankings list, top 10 cities. */
export const statePath = (st) => `data/states/${st}.json`;

/**
 * Every city of a state ({ st, cities: [{ slug, name, carriers, powerUnits, cargo }] }), for the
 * state page's full list. v2 only: with the old layout the list is in the state file itself.
 */
export const stateCitiesPath = (st) => `data/states/${st}-cities.json`;

/** Trucking by category for one place (scripts/categories.mjs). Read by build-pages only, never by the browser. */
export const stateCategoriesPath = (st) => `data/states/${st}-categories.json`;

/**
 * Every carrier registered in the last 7 days across all 56 places, for the national post
 * /us/new-this-week/ (written by build-data.mjs in the assembly, only when every place is built).
 * Part 1 is the head ({ asOf, from, latestAdded, cols (with "st" first), total, parts, rows }); parts 2..n
 * carry { part, rows }. NEW_WEEK_PART_ROWS rows per file keeps each far under the 35 KB gz cap.
 * Older releases have no such file: the page then reads the states' own -new.json files.
 */
export const NEW_WEEK_PART_ROWS = 500;
export const usNewWeekPath = (part = 1) => (part === 1 ? 'data/states/US-new-week.json' : `data/states/US-new-week-${part}.json`);

/**
 * Every company in the 56 places with an operating authority that went Inactive in the 7 days to the data
 * date (FMCSA Motus AuthHist), for the national post /us/revoked-this-week/ (build-data.mjs assembly, only
 * when every place is built). Same split as usNewWeekPath: part 1 is the head ({ asOf, from, days, reasons,
 * cols (with "st" first), authCols, total, unplaced, parts, rows }), parts 2..n carry { part, rows }.
 * Per place: states/<ST>-revoked.json (read by the page build only). Releases before 2026-12 have neither.
 */
export const usRevokedWeekPath = (part = 1) => (part === 1 ? 'data/states/US-revoked-week.json' : `data/states/US-revoked-week-${part}.json`);

/**
 * Crashes that happened in a place (any carrier), by county, month and condition, for the crash posts
 * (scripts/crash-place.mjs writes it in the state phase; build-pages.mjs reads it). Releases before
 * 2026-12-16 have none: the posts are then skipped.
 */
export const crashPlacePath = (st) => `data/crashes/${st}.json`;

/** True when this state file is the small v2 head (full city list in stateCitiesPath). */
export const stateIsHead = (stateJson) => !!stateJson && Number.isInteger(stateJson.cityCount);

// ---------------------------------------------------------------- cities

/** 32-bit FNV-1a of a city slug: picks the bundle a small city lives in. */
export function cityHash(slug) {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Old layout: a city's own file. */
export const cityDirectPath = (st, slug) => `data/cities/${st}/${slug}.json`;

/**
 * Path of the file holding a city's first screen. stateJson: the state file (v2 head). Big cities
 * are packed into cities/<ST>/_p<k>.json (head.cityPacked maps slug -> k; head.cityOwn lists any with
 * their own file); the rest share cities/<ST>/_b<hash % cityBundles>.json.
 * Also accepts an old cities[] entry ({ slug, file? }) in place of the slug, with no state file.
 */
export function cityFilePath(st, slug, stateJson) {
  if (slug && typeof slug === 'object') return `data/cities/${st}/${slug.file || slug.slug}.json`;
  if (!stateIsHead(stateJson)) return cityDirectPath(st, slug);
  if ((stateJson.cityOwn || []).includes(slug)) return `data/cities/${st}/${slug}.json`;
  if (stateJson.cityPacked && slug in stateJson.cityPacked) return `data/cities/${st}/_p${stateJson.cityPacked[slug]}.json`;
  return `data/cities/${st}/_b${cityHash(slug) % stateJson.cityBundles}.json`;
}

/**
 * Cargo lists live outside the first-screen file in v2: city.cargoFile names a shared bundle
 * ({ st, cities: { slug: { rows, idx: { cargoSlug: [poolIndex...] } } } }). null when the city
 * file already carries them (old layout) or has none.
 */
export const cityCargoPath = (st, city) => (city && city.cargoFile ? `data/cities/${st}/${city.cargoFile}.json` : null);

/** Merge a fetched cargo bundle into a city object: sets city.cargoRows and each city.cargo[].idx. */
export function cityWithCargo(city, json) {
  const part = json && json.cities ? json.cities[city.slug] : null;
  if (!part) return city;
  return { ...city, cargoRows: part.rows, cargo: (city.cargo || []).map((k) => ({ ...k, idx: part.idx[k.slug] || [] })) };
}

/** Rows from a fetched "more" file ({ items: { key: rows } }); used once lists split first rows from the rest. */
export const moreRows = (json, key) => (json && json.items && json.items[key]) || [];

/** Pull one city (or city/cargo view) out of a fetched file: a bundle ({ cities: { key: city } }) or a city file. */
export function cityFromFile(json, slug) {
  if (!json) return null;
  if (json.cities && !json.summary) return json.cities[slug] || null;
  return json;
}

// ---------------------------------------------------------------- rankings

/**
 * Path of a ranking's first view. v2: rankings/<ST>/_l<k>.json named by the state file's entry
 * (entry.file), holding { title, description, cols, rows: first rows, count, more }. Old layout:
 * rankings/<ST>/<slug>.json with every row.
 */
export function rankingPath(st, slug, stateJson) {
  const entry = stateJson && stateJson.rankings ? stateJson.rankings.find((r) => r.slug === slug) : null;
  return `data/rankings/${st}/${(entry && entry.file) || slug}.json`;
}

/** Path of the rest of a ranking's rows (lead.more), or null when the first view holds them all. */
export const rankingMorePath = (st, lead) => (lead && lead.more ? `data/rankings/${st}/${lead.more}.json` : null);

/** Pull one ranking out of a fetched file: a bundle ({ lists: { slug: ranking } }) or a ranking file. */
export function rankingFromFile(json, slug) {
  if (!json) return null;
  if (json.lists && !json.rows) return json.lists[slug] || null;
  return json;
}
