// DOTDecoded data paths: search, state, city and ranking files (re-exported by datalayout.js, which adds
// the carrier and MC files and the carrier record codec). Pure module (no DOM, no fetch), shared with
// scripts/build-data.mjs. Backward compatible with the old one-state layout, like datalayout.js.

import { slugify } from './slug.js';
export { slugify };

/** Normalized search key: "B&H Heavy-Haul, LLC" -> "b and h heavy haul llc". Same as core.js norm(). */
export const normKey = (s) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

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
  const range = (p) => { const [s, e] = rangeIn(f, p); return f.slice(s, e + 1).map((x) => file(x[0])); };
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

/**
 * [s, e]: the first and last of the sorted entries f ([[id, firstKey], ...], file i holds the keys from its
 * key up to the next one's) that can hold keys starting with p.
 */
function rangeIn(f, p) {
  const hi = `${p}~`; // '~' sorts after every key character [a-z0-9 ]
  let s = 0;
  for (let i = 0; i < f.length && f[i][1] < p; i++) s = i; // rows starting with p can begin in the file before
  let e = s;
  for (let i = s; i < f.length && f[i][1] < hi; i++) e = i;
  return [s, e];
}

/**
 * The same plan as searchPlan(), from the two-level search index (meta.search.tree, builds since 2026-12-16):
 * tree = data/search/ix.json { v: 3, name, digits, group, files, groups: [first key of each group of `group`
 * files], top, quick }, and data/search/ix/<g>.json holds the first keys of group g's files. A query reads the
 * top file (about 1 KB) and at most two group files (about 0.5 KB each) instead of every file's key.
 * loadGroup(g) resolves to that group's key list. Async: it may read group files.
 */
export async function searchPlanTree(query, tree, loadGroup) {
  const words = normKey(query).split(' ').filter(Boolean);
  if (!words.length) return { files: [], partial: false, prefix: '' };
  const file = (i) => `data/search/${tree.name || 'r'}${String(i).padStart(tree.digits || 4, '0')}.json`;
  const groups = tree.groups.map((k, g) => [g, k]);
  const filesOf = async (a, b) => {
    const out = [];
    for (let g = a; g <= b; g++) (await loadGroup(g)).forEach((k, j) => out.push([g * tree.group + j, k]));
    return out;
  };
  let p = '', first = 0;
  for (const w of words) {
    p = p ? `${p} ${w}` : w;
    const [ga, gb] = rangeIn(groups, p);
    first = ga;
    if (gb - ga > 1) continue; // the range covers a whole group: more than 2 files
    const f = await filesOf(ga, gb);
    const [s, e] = rangeIn(f, p);
    if (e - s <= 1) return { files: f.slice(s, e + 1).map((x) => file(x[0])), partial: false, prefix: p };
  }
  const big = `data/search/${tree.quick || tree.top || 'top'}.json`;
  if (p.length < 3) return { files: [big], partial: true, prefix: p };
  const f = await filesOf(first, first);
  return { files: [file(f[rangeIn(f, p)[0]][0]), big], partial: true, prefix: p };
}

/** Path of a group file of the two-level search index. */
export const searchGroupPath = (g) => `data/search/ix/${g}.json`;

/** Path of the two-level search index (builds since 2026-12-16), or null: then use searchIndexPath. */
export const searchTreePath = (meta) => (meta && meta.search && meta.search.tree) || null;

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
/** Inspections per day for one place (scripts/inspection-days.mjs; build time only, read by scripts/inspection-calendar.mjs). */
export const stateDaysPath = (st) => `data/states/${st}-days.json`;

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
 * cols (with "st" first), authCols, total, sameDay, parts, rows }), parts 2..n carry { part, rows }.
 * Counts cover only companies in FMCSA's census of active carriers (owner 2026-12-16); releases built
 * before that decision also carry `unplaced`, which nothing reads any more.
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
