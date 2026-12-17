#!/usr/bin/env node
// DOTDecoded acceptance suite: run it against any build of the site.
//
//   node tests/acceptance.mjs --base http://127.0.0.1:8080 [--states GA,CA] [--json out.json]
//        [--only company,check] [--concurrency 4] [--max-shards 60] [--allow-404 data/viol/,…] [--quiet]
//        [--data-base https://data.dotdecoded.com/]
//
// Data files are served from the data site (assets/js/core.js DATA_BASE, read from the build under test unless
// --data-base is given); a data URL there is reported as 'data/<path>', the same as when data/ was same-origin.
//
// Needs Chrome and playwright (npm install in tests/, or PLAYWRIGHT_PATH=/abs/path/to/node_modules/playwright).
// Sample companies are picked from the data under test, through the build's own assets/js/datalayout.js.
// Exit code 1 on any failure.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { brokerFacts } from '../assets/js/broker.js'; // broker check samples: the page's own rule

// ------------------------------------------------------------------ options

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const flag = (name) => argv.includes(`--${name}`);
const BASE = (opt('base', 'http://127.0.0.1:8080')).replace(/\/+$/, '') + '/';
const ONLY = opt('only', '') ? new Set(opt('only').split(',')) : null;
const CONC = Number(opt('concurrency', 4));
const MAX_SHARDS = Number(opt('max-shards', 60));
const JSON_OUT = opt('json', '');
const QUIET = flag('quiet');
// 404s under these prefixes are expected for this build (e.g. a pilot without data/viol/); listed, not failed.
const ALLOW_404 = opt('allow-404', '') ? opt('allow-404').split(',').filter(Boolean) : [];
const KB = 1024;
// Set in main() from --data-base or the build's assets/js/core.js.
let DATA = null;
/** 'data/x' -> its URL on the data site; anything else under BASE. */
const urlOf = (rel) => (DATA && rel.startsWith('data/') ? DATA + rel.slice(5) : BASE + rel);
/** A URL from the site or the data site -> 'path' or 'data/path'; null for anything else. */
const relOfUrl = (u) => (DATA && u.startsWith(DATA) ? 'data/' + u.slice(DATA.length) : u.startsWith(BASE) ? u.slice(BASE.length) : null);
const ours = (u) => relOfUrl(u) !== null;
async function findDataBase() {
  const given = opt('data-base', '');
  if (given) return given.replace(/\/+$/, '') + '/';
  const src = await fetch(BASE + 'assets/js/core.js').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  const m = /DATA_BASE\s*=\s*'([^']+)'/.exec(src);
  return m ? m[1] : BASE + 'data/';
}

// Budgets, gzip level 6. Raised 2 KB on 2026-12-15 for the shared static footer (owner decision). (ii) Total first-visit bytes per page (HTML + CSS + JS + data), by page type:
const BUDGET = { company: 67, check: 47, brokerCheck: 47, compare: 77, city: 62, cargo: 77, ranking: 57, rankings: 48, state: 42.5, home: 37, search: 72, autocomplete: 77, new: 57, violations: 52 };
const BUDGET_OTHER = 47;
// The new layout (meta.layout 2) carries bigger carrier shards (cap 20 KB gz); check gets 55 there until that cap drops.
const BUDGET_V2 = { check: 57.5, brokerCheck: 57.5, company: 72 }; // company 70 on layout 2 (coordinator's decision); carrier files stay at the 20 KB cap
// (i) Data files: each file against its folder's cap + 10%. Caps come from meta.json when it states them
// (fileCap.folders.<folder>.capGzKb, then maxFileGzKb for the rest); otherwise 20 KB for carriers/mc and 35 KB for the rest.
const CAP_DEFAULT = { carriers: 20, mc: 20, other: 35 };
const CAP_TOLERANCE = 1.1;
function dataCaps(meta) {
  const folders = meta?.fileCap?.folders || {};
  const capOf = (f) => folders[f]?.capGzKb ?? (CAP_DEFAULT[f] ?? meta?.maxFileGzKb ?? CAP_DEFAULT.other);
  const exceptions = (meta?.fileCap?.exceptions || []).map((x) => { try { return new RegExp(x); } catch { return null; } }).filter(Boolean);
  return {
    limitKB: (rel) => { const f = rel.replace(/^data\//, '').split('/')[0]; return +(capOf(f) * CAP_TOLERANCE).toFixed(1); },
    exempt: (rel) => exceptions.some((re) => re.test(rel.replace(/^data\//, ''))),
    describe: () => `carriers ${(capOf('carriers') * CAP_TOLERANCE).toFixed(1)} KB, mc ${(capOf('mc') * CAP_TOLERANCE).toFixed(1)} KB, other data ${(capOf('other') * CAP_TOLERANCE).toFixed(1)} KB (cap × ${CAP_TOLERANCE}; ${meta?.fileCap || meta?.maxFileGzKb ? 'caps from meta.json where stated' : 'default caps'})${exceptions.length ? `; exempt by meta.fileCap.exceptions: ${exceptions.map((r) => r.source).join(', ')}` : ''}`,
  };
}
// A USDOT number no build can contain (USDOT 1 is a real record: FMCSA itself, in DC).
const NO_DOT = 99999999;

// Text rules. Banned wording: verdicts and advice about a company. Matched case-insensitively on rendered text.
const BANNED = [
  [/\bsafe to (work|drive|hire|use|book|sign)\b/i, '"safe to …"'],
  [/\bunsafe\b/i, '"unsafe"'],
  [/\bdo not use\b/i, '"do not use"'],
  [/\bdon[’']t use (this|these|that) compan/i, '"don\'t use this company"'],
  [/\bwalk away\b/i, '"walk away"'],
  [/\bred flags?\b/i, '"red flag"'],
  [/\b(is|are|looks?|seems?) (safe|unsafe|legit|legitimate|a scam|dangerous|trustworthy)\b/i, 'verdict ("is safe/legit/a scam")'],
  [/\b(avoid|stay away from) (this|these|that|the) (company|companies|carrier|carriers)\b/i, 'advice to avoid a company'],
  [/\bthis offer is (safe|real|legit)\b/i, '"this offer is safe"'],
];
// Phrases that contain a banned word but are not a verdict: FMCSA category names and statements of our own policy.
const ALLOW = [/\bUnsafe Driving\b/i, /\bsafe or unsafe\b/i, /\bnot (call|label|rate) (a |any )?compan(y|ies) (as )?(safe|unsafe)/i];
const allowed = (text, i, n) => ALLOW.some((re) => { const g = new RegExp(re.source, 'gi'); let m; while ((m = g.exec(text))) { if (m.index <= i && m.index + m[0].length >= i + n) return true; } return false; });
// A page shows crash figures when a number sits next to the word crash (or on the line after a "Crashes" label).
const SHOWS_CRASHES = [/\b\d[\d,]*\s+(?:\w+\s+){0,2}crash/i, /crash[^\n]{0,40}\n\s*[\d,]+\s*(\n|$)/i];
const PERSONAL = [
  [/(?<![\d,.$])\(?\b\d{3}\)?[-. ]\d{3}[-.]\d{4}\b/, 'phone number'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/, 'email address'],
  [/\b\d{1,6} (?:[NSEW]\.? )?(?:[A-Z][a-z]+ ){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Highway|Hwy|Parkway|Pkwy|Court|Ct|Circle|Cir)\b\.?/, 'street address'],
];
const DATE_RE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}\b/;
const SOURCE_RE = /\bsources?\b|data built|from our copy of fmcsa|fmcsa (data|records)/i;

// ------------------------------------------------------------------ helpers

const log = (...a) => { if (!QUIET) console.log(...a); };
const gz = (buf) => zlib.gzipSync(buf, { level: 6 }).length;
const kb = (n) => (n / KB).toFixed(1);

async function getJSON(rel) {
  const res = await fetch(urlOf(rel));
  if (!res.ok) { const e = new Error(`${rel}: HTTP ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* fall through */ }
  const p = process.env.PLAYWRIGHT_PATH;
  if (p) return createRequire(import.meta.url)(p);
  throw new Error('playwright not found: run `npm install` in tests/, or set PLAYWRIGHT_PATH to its folder.');
}

/** The build's own data-layout helpers (so samples are found the way its pages find them). */
async function loadLayout() {
  const res = await fetch(BASE + 'assets/js/datalayout.js');
  if (!res.ok) return { legacy: true };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-acc-'));
  // datalayout.js may re-export sibling modules (datapaths.js since 2026-12-16): fetch those beside it, as .mjs.
  const save = async (name, src) => {
    const deps = [...src.matchAll(/\bfrom\s*'\.\/([\w-]+)\.js'/g)].map((m) => m[1]);
    fs.writeFileSync(path.join(dir, `${name}.mjs`), src.replace(/(\bfrom\s*'\.\/[\w-]+)\.js'/g, "$1.mjs'"));
    for (const d of deps) if (!fs.existsSync(path.join(dir, `${d}.mjs`))) await save(d, await fetch(`${BASE}assets/js/${d}.js`).then((r) => r.text()));
  };
  await save('datalayout', await res.text());
  return import(pathToFileURL(path.join(dir, 'datalayout.mjs')).href);
}

const suspectSize = (pu, drv, insp) => (pu >= 100 && pu > 20 * Math.max(drv, 1)) || (pu >= 1000 && !insp); // same rule as suspectSize() in assets/js/safety.js

// ------------------------------------------------------------------ sample picking

async function pickSamples(states) {
  const meta = await getJSON('data/meta.json');
  const L = await loadLayout();
  const shardPath = (i) => (L.carrierShardPath ? L.carrierShardPath(i, meta) : `data/carriers/${String(i % 1000).padStart(3, '0')}.json`);
  const decode = (rec, dot) => (L.decodeCarrier ? L.decodeCarrier(rec, meta, dot) : rec);
  const shardCount = meta.layout === 2 && Number.isInteger(meta.carrierShards) ? meta.carrierShards : 1000;
  const out = { meta, layout: meta.layout === 2 ? 2 : 1, states: {}, notes: [] };

  for (const st of states) {
    const s = { st, companies: {}, skipped: [] };
    out.states[st] = s;
    let stateJson;
    try { stateJson = await getJSON(L.statePath ? L.statePath(st) : `data/states/${st}.json`); }
    catch (e) { s.skipped.push(`state file: ${e.message}`); continue; }
    s.stateJson = stateJson;
    // city: the biggest one listed; cargo: reefer if the city has it, else its first cargo
    const city = (stateJson.cities || [])[0];
    if (city) {
      s.city = city.slug;
      let cargos = (city.cargo || []).map((k) => (typeof k === 'string' ? k : k.slug));
      if (!cargos.length && L.cityFilePath) { // new layout: the cargo list is in the city's own file
        try {
          const cf = L.cityFromFile(await getJSON(L.cityFilePath(st, city.slug, stateJson)), city.slug);
          cargos = (cf?.cargo || []).map((k) => (typeof k === 'string' ? k : k.slug)).filter(Boolean);
        } catch (e) { s.skipped.push(`cargo: ${e.message}`); }
      }
      s.cargo = cargos.includes('reefer') ? 'reefer' : cargos[0] || null;
      if (!s.cargo) s.skipped.push(`cargo: no cargo lists for ${city.slug}`);
    } else s.skipped.push('city: state file lists no cities');
    // rankings
    const ranks = (stateJson.rankings || []).map((r) => r.slug);
    s.ranking = ranks.includes('safest') ? 'safest' : ranks[0] || null;
    if (ranks.includes('biggest')) {
      try {
        const raw = await getJSON(L.rankingPath ? L.rankingPath(st, 'biggest', stateJson) : `data/rankings/${st}/biggest.json`);
        const r = L.rankingFromFile ? L.rankingFromFile(raw, 'biggest') : raw;
        const di = Array.isArray(r.cols) && r.cols.includes('dot') ? r.cols.indexOf('dot') : 0;
        if (r.rows?.length) s.companies.large = { dot: r.rows[0][di], why: 'first row of the biggest-fleets ranking' };
      } catch (e) { s.skipped.push(`large fleet: ${e.message}`); }
    }
  }

  // Scan carrier shards (spread across the range) for the remaining kinds.
  const KINDS = {
    small: (c) => c.pu >= 1 && c.pu <= 5 && c.insp && c.insp.n >= 5 && !c.oos,
    oos: (c) => !!c.oos,
    authUnknown: (c) => !!c.authUnknown,
    motus: (c) => (c.auth || []).some((a) => a.src === 'motus'),
    suspension: (c) => (c.auth || []).some((a) => a.susp), // Motus suspension notice (since 2026-12-16)
    broker: (c) => brokerFacts(c).broker === 'Active' && !brokerFacts(c).carrier, // broker check (2026-12-16)
    brokerCarrier: (c) => brokerFacts(c).broker === 'Active' && brokerFacts(c).carrier === 'Active',
    typoSize: (c) => suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0),
    noInspections: (c) => !c.insp && c.pu >= 1,
  };
  const want = () => states.some((st) => out.states[st].stateJson && Object.keys(KINDS).some((k) => !out.states[st].companies[k]));
  const step = 37; let scanned = 0;
  for (let j = 0; j < shardCount && scanned < MAX_SHARDS && want(); j++) {
    const i = (j * step) % shardCount;
    let shard;
    try { shard = await getJSON(shardPath(i)); } catch { continue; }
    scanned++;
    for (const [dot, rec] of Object.entries(shard)) {
      const c = decode(rec, dot);
      const s = out.states[c.st];
      if (!s || !s.stateJson) continue;
      for (const [k, test] of Object.entries(KINDS)) if (!s.companies[k] && test(c)) s.companies[k] = { dot: Number(dot), why: k };
    }
  }
  out.notes.push(`scanned ${scanned} of ${shardCount} carrier shards for samples`);
  for (const st of states) {
    const s = out.states[st];
    if (!s.stateJson) continue;
    for (const k of ['large', ...Object.keys(KINDS)]) if (!s.companies[k]) s.skipped.push(`${k}: none found${k === 'large' ? '' : ` in ${scanned} shards`}`);
  }
  // Names for search and autocomplete queries come from the real records.
  for (const st of states) {
    const s = out.states[st];
    for (const k of ['large', 'small']) {
      const d = s.companies[k]?.dot;
      if (!d) continue;
      try {
        const shard = await getJSON(shardPath(d));
        const c = decode(shard[d], d);
        s.companies[k].name = c.dba || c.name;
      } catch { /* name optional */ }
    }
  }
  return out;
}

// ------------------------------------------------------------------ privacy scan over the data

const PRIV_MIN_FILES = Number(opt('privacy-files', 200));
// Key names are split into words (snake_case and camelCase), so 'ownerName' and 'mail_street' match but a city slug like 'fairfax' does not.
const PRIV_KEY_WORDS = /^(phones?|fax|e?mails?|street|zip|zipcode|officers?|owners?)$/;
const privKey = (k) => /^mail_/i.test(k) || k.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[_\s]+/).some((w) => PRIV_KEY_WORDS.test(w));
const PRIV_TEXT = [
  ['phone', /(?:\(\d{3}\)\s?|\b\d{3}[-.\s])\d{3}[-.\s]\d{4}\b/],
  ['email', /[\w.+-]+@[\w-]+\.[\w.-]+/],
  ['SSN format', /\b\d{3}-\d{2}-\d{4}\b/],
];
const PRIV_DIGITS = /\d{9,}/;

/** Read data files across carriers, mc, insurance, search, cities, rankings and states for the states under test; fail on personal data. */
async function privacyScan(samples) {
  const { meta } = samples;
  const L = await loadLayout();
  const decode = (rec, dot) => (L.decodeCarrier ? L.decodeCarrier(rec, meta, dot) : rec);
  const testedStates = new Set(Object.keys(samples.states));
  const lists = { carriers: [], mc: [], insurance: [], search: [], cities: [], rankings: [], states: [] };
  const push = (k, rel) => { if (rel && !lists[k].includes(rel)) lists[k].push(rel); };
  const spread = (n, take) => { const out = []; const step = Math.max(1, n / take); for (let x = 0; x < n && out.length < take; x += step) out.push(Math.floor(x)); return out; };
  const citySlugs = {}; // st -> Set of that state's city slugs, from the state's own city list

  // states, cities, rankings: every file the tested states point to
  for (const [st, s] of Object.entries(samples.states)) {
    if (!s.stateJson) continue;
    push('states', L.statePath ? L.statePath(st) : `data/states/${st}.json`);
    let cities = s.stateJson.cities || [];
    if (L.stateIsHead?.(s.stateJson) && L.stateCitiesPath) { push('states', L.stateCitiesPath(st)); try { cities = (await getJSON(L.stateCitiesPath(st))).cities || cities; } catch { /* head list only */ } }
    citySlugs[st] = new Set(cities.map((c) => c.slug));
    for (const c of cities) {
      push('cities', L.cityFilePath ? L.cityFilePath(st, c.slug, s.stateJson) : `data/cities/${st}/${c.file || c.slug}.json`);
      if (c.cargoFile && L.cityCargoPath) push('cities', L.cityCargoPath(st, c));
    }
    for (const r of (s.stateJson.rankings || []).filter((x) => x.file || x.count !== 0)) push('rankings', L.rankingPath ? L.rankingPath(st, r.slug, s.stateJson) : `data/rankings/${st}/${r.slug}.json`);
  }
  for (const r of meta.nationalRankings || []) if (r && (r.file || r.slug)) push('rankings', `data/rankings/US/${r.file || r.slug}.json`);
  // ranking first views (_l, since 2026-12-16) name the bundles holding the rest of their rows (_r): scan those too
  for (const rel of [...(lists.rankings || [])]) {
    try {
      const j = await getJSON(rel);
      for (const r of Object.values(j.lists || {})) if (r && r.more) push('rankings', rel.replace(/[^/]+\.json$/, `${r.more}.json`));
    } catch { /* reported as missing below */ }
  }
  // search: the index's files (v2) or the letter files (old)
  const idxPath = L.searchIndexPath ? L.searchIndexPath(meta) : null;
  if (idxPath) {
    try {
      const index = await getJSON(idxPath);
      push('search', idxPath);
      const names = index.files.map((x, i) => (Array.isArray(x) ? x[0] : `${index.name || 'r'}${String(i).padStart(index.digits || 4, '0')}`));
      push('search', `data/search/${index.top || 'top'}.json`);
      for (const i of spread(names.length, names.length)) push('search', `data/search/${names[i]}.json`);
    } catch { /* reported as missing below */ }
  } else for (const ch of '0abcdefghijklmnopqrstuvwxyz') push('search', `data/search/${ch}.json`);
  // mc shards
  const mcCount = Number.isInteger(meta.mcShards) ? meta.mcShards : 100; // old layout: 100 files
  if (mcCount && L.mcShardPath) for (const i of spread(mcCount, 12)) push('mc', L.mcShardPath(i, meta));
  // insurance files (releases since 2026-12-16, datalayout-insurance.js): insurer names and dates only
  if (Number.isInteger(meta.insShards) && meta.insShards > 0) {
    const w = Math.max(2, String(meta.insShards - 1).length);
    for (const i of spread(meta.insShards, 12)) push('insurance', `data/insurance/${String(i).padStart(w, '0')}.json`);
  }
  // carriers: fill to the minimum, spread across the range
  const shardCount = meta.layout === 2 && Number.isInteger(meta.carrierShards) ? meta.carrierShards : 1000;
  const shardPath = (i) => (L.carrierShardPath ? L.carrierShardPath(i, meta) : `data/carriers/${String(i % 1000).padStart(3, '0')}.json`);
  const others = Object.values(lists).reduce((n, l) => n + l.length, 0);
  for (const i of spread(shardCount, Math.max(80, PRIV_MIN_FILES - others))) push('carriers', shardPath(i));

  const hits = []; const read = {}; const missing = [];
  const hit = (rel, kind, where, text) => { if (hits.length < 200) hits.push({ file: rel, kind, where, text: String(text).slice(0, 80) }); };
  const nameCheck = (rel, where, v) => { if (typeof v === 'string' && PRIV_DIGITS.test(v)) hit(rel, '9+ digit run in name/dba', where, v); };
  // A town can be named like a contact field (Street MD, Vining MN). Such a key passes ONLY as a top-level key of a
  // city bundle's `cities` map (data/cities/<ST>/…) or of the state head's `cityPacked` map (data/states/<ST>.json),
  // and only when it is one of that state's city slugs. Any other key, including inside a city record, stays strict.
  const isCitySlugKey = (rel, at, k) => {
    const m = rel.match(/^data\/cities\/([A-Z]{2})\//) || (at === '.cityPacked' && rel.match(/^data\/states\/([A-Z]{2})\.json$/));
    return Boolean(m) && (at === '.cities' || at === '.cityPacked') && Boolean(citySlugs[m[1]]?.has(k));
  };
  const walk = (rel, v, at, inState) => {
    if (typeof v === 'string') { for (const [k, re] of PRIV_TEXT) if (re.test(v)) hit(rel, k, at, v); return; }
    if (Array.isArray(v)) {
      // search row: [dot, name, dba, ...]
      if (typeof v[0] === 'number' && v.length >= 5 && typeof v[1] === 'string') { nameCheck(rel, `${at}[1]`, v[1]); nameCheck(rel, `${at}[2]`, v[2]); }
      v.forEach((x, i) => walk(rel, x, `${at}[${i}]`)); return;
    }
    if (v && typeof v === 'object') {
      if (Array.isArray(v.cols) && Array.isArray(v.rows)) for (const col of ['name', 'dba']) {
        const ci = v.cols.indexOf(col);
        if (ci >= 0) v.rows.forEach((r, ri) => Array.isArray(r) && nameCheck(rel, `${at}.rows[${ri}].${col}`, r[ci]));
      }
      for (const [k, x] of Object.entries(v)) {
        if (privKey(k) && !isCitySlugKey(rel, at, k)) hit(rel, 'personal-data key', `${at}.${k}`, k);
        if (k === 'name' || k === 'dba') nameCheck(rel, `${at}.${k}`, x);
        walk(rel, x, `${at}.${k}`);
      }
    }
  };
  const all = Object.entries(lists).flatMap(([k, l]) => l.map((rel) => [k, rel]));
  await pool(all, 8, async ([k, rel]) => {
    let json;
    try { json = await getJSON(rel); } catch (e) { missing.push(`${rel} (${e.status || e.message})`); return; }
    read[k] = (read[k] || 0) + 1;
    walk(rel, json, '');
    if (k === 'carriers' || k === 'mc') for (const [dot, rec] of Object.entries(json)) {
      if (k === 'mc') continue; // mc shards map docket -> dot; strings in them are already walked
      let c; try { c = decode(rec, dot); } catch { continue; }
      if (c && testedStates.has(c.st)) { nameCheck(rel, `${dot}.name`, c.name); nameCheck(rel, `${dot}.dba`, c.dba); }
      if (c) for (const key of Object.keys(c)) if (privKey(key)) hit(rel, 'personal-data key (decoded)', `${dot}.${key}`, key);
    }
  });
  const total = Object.values(read).reduce((n, x) => n + x, 0);
  return { read, total, missing, hits, enough: total >= PRIV_MIN_FILES };
}

// ------------------------------------------------------------------ browser contexts, analytics, consent

// Google Tag Manager / Analytics never run in tests: no test counts as a visit, and weights stay first-party.
// The test browser cannot resolve Google's tag, analytics and ad hosts at all (blocked below the page, so the
// HTTP cache keeps working; Playwright's route() would switch the cache off and spoil repeat-visit bytes).
const TAG_HOSTS = ['googletagmanager.com', 'google-analytics.com', 'analytics.google.com', 'doubleclick.net', 'google.com', 'googleadservices.com', 'googlesyndication.com'];
const NO_TAGS_ARGS = [`--host-resolver-rules=${TAG_HOSTS.flatMap((h) => [`MAP ${h} ~NOTFOUND`, `MAP *.${h} ~NOTFOUND`]).join(', ')}`];
const TAG_URL = new RegExp(`^https?://([^/]+\\.)?(${TAG_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|')})/`);
const TAG_SCRIPT = /^https:\/\/www\.googletagmanager\.com\/(gtm\.js|gtag\/js)\b/;
/**
 * Every browser context the suite opens. consent: value seeded into localStorage 'dd-consent' before any page
 * script runs ('denied' by default; null = a true first visit, which shows the banner). seen: collects the tag
 * URLs pages ask for (they fail to resolve).
 */
async function newCtx(browser, opts = {}, { consent = 'denied', seen = null } = {}) {
  const ctx = await browser.newContext(opts);
  if (seen) ctx.on('request', (r) => { if (TAG_URL.test(r.url())) seen.push(r.url()); });
  if (consent) await ctx.addInitScript((c) => { try { localStorage.setItem('dd-consent', c); } catch { /* storage blocked */ } }, consent);
  return ctx;
}

/**
 * Third-party bytes, measured once on the home page in a separate browser: only the site and the GTM/gtag script
 * files may load; every other outside request (analytics hits included) is aborted, so nothing is counted as a visit.
 */
async function measureThirdParty(chromium) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('dd-consent', 'denied'); } catch { /* ignore */ } });
  let aborted = 0;
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (ours(u) || TAG_SCRIPT.test(u)) return route.continue();
    aborted++; return route.abort();
  });
  const page = await ctx.newPage();
  const files = []; const pending = [];
  page.on('response', (r) => {
    if (ours(r.url()) || r.status() >= 300) return;
    pending.push(r.body().then((b) => files.push({ url: r.url().split('?')[0], gz: gz(b) })).catch(() => {}));
  });
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await Promise.all(pending);
  await browser.close();
  return { gz: files.reduce((n, f) => n + f.gz, 0), files, aborted, reached: files.length > 0 };
}

/** First visit shows the cookie banner; both buttons store the choice and close it; "Cookie settings" reopens it. */
async function consentTest(browser) {
  const fails = []; const errors = [];
  const ctx = await newCtx(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { consent: null });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const stored = () => page.evaluate(() => localStorage.getItem('dd-consent'));
  const bannerUp = () => page.locator('#consent').waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
  try {
    await page.goto(BASE + 'about/', { waitUntil: 'networkidle', timeout: 30000 });
    if (!(await bannerUp())) fails.push('no banner on first visit');
    else {
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) fails.push('banner causes horizontal scroll at 390px');
      await page.locator('#consent button[data-choice="denied"]').click();
      if (await page.locator('#consent').count()) fails.push('Decline did not close the banner');
      if ((await stored()) !== 'denied') fails.push(`Decline stored ${await stored()}`);
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForTimeout(800);
      if (await page.locator('#consent').count()) fails.push('banner shown again after Decline');
      await page.locator('#cookie-settings').click();
      if (!(await bannerUp())) fails.push('footer "Cookie settings" did not reopen the banner');
      else {
        await page.locator('#consent button[data-choice="granted"]').click();
        if (await page.locator('#consent').count()) fails.push('Accept did not close the banner');
        if ((await stored()) !== 'granted') fails.push(`Accept stored ${await stored()}`);
      }
    }
  } catch (e) { fails.push(e.message.split('\n')[0]); }
  await ctx.close();
  if (errors.length) fails.push(`errors: ${errors.join(' | ')}`);
  return fails;
}

// ------------------------------------------------------------------ typing: search data per typed query

// What a person costs the site by typing into a suggestion box at a human pace (every debounced keystroke
// may read search files). Fresh browser per query; counts data/search/* bodies at gzip level 6.
const TYPING_QUERIES = ['TRUC', 'SWIFT', 'J B'];
const TYPING_MS = 180;
const TYPING_BUDGET_KB = 45;
const TYPING_BOXES = [
  { where: 'search page', url: 'search/', sel: '#q', vp: { width: 390, height: 844 } },
  { where: 'header search', url: 'about/', sel: '#cmd-q', vp: { width: 1200, height: 900 } },
];

async function typingRuns(browser) {
  const out = [];
  for (const box of TYPING_BOXES) for (const q of TYPING_QUERIES) {
    const ctx = await newCtx(browser, { viewport: box.vp });
    const page = await ctx.newPage();
    const files = []; const errors = []; const pending = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + box.url, { waitUntil: 'networkidle', timeout: 30000 }).catch((e) => errors.push(e.message));
    page.on('response', (r) => {
      const rel = relOfUrl(r.url());
      if (!rel || !rel.startsWith('data/search/') || r.status() !== 200) return;
      pending.push(r.body().then((b) => files.push({ rel, gz: gz(b) })).catch(() => {}));
    });
    let items = 0;
    try {
      await page.locator(box.sel).click({ timeout: 5000 });
      for (const ch of q) { await page.keyboard.type(ch); await page.waitForTimeout(TYPING_MS); }
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(600);
      await Promise.all(pending);
      items = await page.locator('.ac-list:not([hidden]) li[role="option"], .ac-list:not([hidden]) li[id]').count();
      if (!items) items = await page.locator('.ac-list:not([hidden]) li').count() > 0 ? -1 : 0; // -1: only a message row
    } catch (e) { errors.push(e.message.split('\n')[0]); }
    await ctx.close();
    const total = files.reduce((n, f) => n + f.gz, 0);
    const fails = [];
    if (total > TYPING_BUDGET_KB * KB) fails.push(`${kb(total)} KB of search data > ${TYPING_BUDGET_KB} KB`);
    if (items <= 0) fails.push(items < 0 ? 'only a message in the list, no suggestions' : 'no suggestion list shown');
    if (errors.length) fails.push(`errors: ${errors.join(' | ')}`);
    out.push({ where: box.where, url: box.url, q, gz: total, files: files.map((f) => `${f.rel.replace('data/search/', '')} ${kb(f.gz)}`), items, fails });
  }
  return out;
}

// ------------------------------------------------------------------ page list

async function pageList(samples, browser) {
  const P = [];
  const add = (type, url, o = {}) => { if (!ONLY || ONLY.has(type)) P.push({ type, url, data: !!o.data, notFound: !!o.notFound, label: o.label || '', crash: !!o.crash, act: o.act || null }); };
  add('home', '', { data: true, crash: true });
  add('states', 'states/', { data: true });
  for (const [st, s] of Object.entries(samples.states)) {
    if (!s.stateJson) continue;
    add('state', `state/?st=${st}`, { data: true, crash: true });
    if (s.city) add('city', `city/?st=${st}&city=${encodeURIComponent(s.city)}`, { data: true, crash: true });
    if (s.city && s.cargo) add('cargo', `city/?st=${st}&city=${encodeURIComponent(s.city)}&cargo=${encodeURIComponent(s.cargo)}`, { data: true, crash: true });
    add('rankings', `rankings/?st=${st}`, {});
    if (s.ranking) add('ranking', `rankings/?st=${st}&r=${s.ranking}`, { data: true, crash: true });
    // the live views behind those posts (live=1 keeps the view): what a list or city without a post shows
    if (s.ranking) add('ranking', `rankings/?st=${st}&r=${s.ranking}&live=1`, { data: true, crash: true, label: 'live' });
    if (s.city) add('city', `city/?st=${st}&city=${encodeURIComponent(s.city)}&live=1`, { data: true, crash: true, label: 'live' });
    add('new', `new/?st=${st}`, { data: true });
    add('violations', `violations/?st=${st}`, { data: true });
    for (const [k, c] of Object.entries(s.companies)) add('company', `carrier/?dot=${c.dot}`, { data: true, crash: true, label: `${st} ${k}` });
    const big = s.companies.large || s.companies.small;
    const word = big?.name ? big.name.split(/[^A-Za-z0-9&]+/).find((w) => w.length >= 3) : null;
    if (word) add('search', `search/?q=${encodeURIComponent(word)}`, { data: true, label: `${st} "${word}"` });
    const small = s.companies.small || s.companies.large;
    if (small?.name) {
      const word = small.name.split(/[^A-Za-z0-9]+/).find((w) => w.length >= 3) || small.name.replace(/[^A-Za-z0-9]/g, '');
      const typed = word.slice(0, 4);
      add('autocomplete', 'search/', { label: `${st} types "${typed}"`, act: { type: 'autocomplete', text: typed } });
    }
    const a = s.companies.large?.dot, b = s.companies.small?.dot;
    if (a || b) add('compare', `compare/?${a ? `a=${a}` : ''}${a && b ? '&' : ''}${b ? `b=${b}` : ''}`, { data: true, crash: true, label: st });
    add('compare', `compare/?${a ? `a=${a}` : `b=${b}`}`, { data: true, crash: true, label: `${st} one side empty` });
    const chk = s.companies.oos || s.companies.small || s.companies.large;
    if (chk) add('check', `check/?dot=${chk.dot}`, { data: true, label: `${st} ${s.companies.oos ? 'oos' : 'company'}` });
    if (s.companies.motus) add('check', `check/?dot=${s.companies.motus.dot}`, { data: true, label: `${st} motus` });
    if (s.companies.suspension) add('check', `check/?dot=${s.companies.suspension.dot}`, { data: true, label: `${st} suspension notice` });
    for (const k of ['broker', 'brokerCarrier', 'small']) if (s.companies[k]) add('brokerCheck', `broker-check/?dot=${s.companies[k].dot}`, { data: true, label: `${st} ${k}` });
    if (s.companies.authUnknown) add('check', `check/?dot=${s.companies.authUnknown.dot}`, { data: true, label: `${st} authUnknown` });
    // not-found cases
    add('company', `carrier/?dot=${NO_DOT}`, { notFound: true, label: 'not found' });
    add('city', `city/?st=${st}&city=no-such-city-zz`, { notFound: true, label: 'not found' });
    add('ranking', `rankings/?st=${st}&r=no-such-list`, { notFound: true, label: 'not found' });
    add('check', `check/?q=USDOT%20${NO_DOT}`, { notFound: true, label: 'not in data' });
    add('brokerCheck', `broker-check/?q=MC%20${NO_DOT}`, { notFound: true, label: 'not in data' });
  }
  // CDL school posts (pre-rendered, only when the build had data/schools/): the national hub and each tested state's post.
  for (const url of ['us/cdl-schools/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/cdl-schools/`)]) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('schools', url, { data: true, label: url.split('/')[1] });
  }
  // Towing posts (scripts/towing.mjs, built when the release has carrier shards): the national post and each tested state's post.
  for (const url of ['us/towing-companies/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/towing-companies/`)]) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('towing', url, { data: true, label: url.split('/')[1] });
  }
  // Truck crash posts (pre-rendered, only when the build had data/crashes/): the national post, each tested
  // state's post and its biggest county post (the first link in its "Truck crashes by county" list).
  for (const url of ['us/truck-crashes/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/truck-crashes/`)]) {
    const res = await fetch(BASE + url).catch(() => null);
    if (!res || !res.ok) continue;
    add('crash', url, { data: true, label: url.split('/')[1] });
    const county = url.startsWith('state/') && (await res.text()).match(new RegExp(`href="/(${url}[a-z0-9-]+/)"`));
    if (county) add('crash', county[1], { data: true, label: 'county' });
  }
  // Inspection calendar (pre-rendered, built when every place has monthly inspections), with the alert line when an event is near.
  if (await fetch(BASE + 'us/inspection-calendar/', { method: 'HEAD' }).then((r) => r.ok).catch(() => false)) add('calendar', 'us/inspection-calendar/', { data: true });
  // Fleets with their own CDL training (pre-rendered, only with data/schools/providers.json): the national post and each tested state's post.
  for (const url of ['us/company-cdl-training/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/company-cdl-training/`)]) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('training', url, { data: true, label: url.split('/')[1] });
  }
  // New companies this week (pre-rendered, built only when there are enough): the national post and each tested state's post.
  for (const url of ['us/new-this-week/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/new-this-week/`)]) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('newWeek', url, { data: true, label: url.split('/')[1] });
  }
  // Blog layer (scripts/blog.mjs): the index, its heaviest topic hub (cities) and the question posts. Default budget.
  for (const url of ['blog/', 'blog/cities/', 'blog/fleets/', 'blog/page/2/', 'blog/which-cities-have-the-most-trucking-companies/', 'blog/which-states-have-the-safest-trucking-companies/']) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('blog', url, { label: url.split('/').filter(Boolean).slice(1).join('/') || 'index' });
  }
  // Authority inactive this week (#21; pre-rendered only when the release has the files and a place has enough).
  for (const url of ['us/revoked-this-week/', ...Object.keys(samples.states).map((st) => `state/${st.toLowerCase()}/revoked-this-week/`)]) {
    const ok = await fetch(BASE + url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (ok) add('revoked', url, { data: true, label: url.split('/')[1] });
  }
  add('state', 'state/?st=ZZ', { notFound: true, label: 'unknown state' });
  add('compare', 'compare/', { label: 'empty' });
  add('check', 'check/', { label: 'empty' });
  add('brokerCheck', 'broker-check/', { label: 'empty' });
  add('saved', 'saved/', {});
  add('tools', 'tools/', {});
  add('learn', 'learn/', {});
  add('glossary', 'glossary/', {});
  add('about', 'about/', {});
  // tools and guides: whatever their index pages link to
  const ctx = await newCtx(browser);
  const page = await ctx.newPage();
  for (const [idx, re, type] of [['tools/', /^\/tools\/[\w-]+\/$/, 'tool'], ['learn/', /^\/learn\/[\w-]+\/$/, 'guide']]) {
    try {
      await page.goto(BASE + idx, { waitUntil: 'networkidle' });
      const links = await page.$$eval('main a[href]', (l) => l.map((a) => a.getAttribute('href')));
      for (const h of [...new Set(links.filter((x) => re.test(x)))]) add(type, h.slice(1), {});
    } catch (e) { samples.notes.push(`could not list ${idx}: ${e.message}`); }
  }
  await ctx.close();
  // de-dupe identical urls of the same type (the same not-found case repeats per state)
  const seen = new Set();
  return P.filter((p) => { const k = `${p.type} ${p.url} ${p.act ? p.act.text : ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// ------------------------------------------------------------------ checks

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForFunction(() => {
    const m = document.querySelector('main') || document.body;
    return m.innerText.trim().length > 40 && !m.querySelector('.loading');
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(150);
}

async function runAct(page, act) {
  if (act?.type !== 'autocomplete') return null;
  const input = (await page.$('#q')) || (await page.$('#cmd-q')) || (await page.$('#hero-q'));
  if (!input) return 'no search input on page';
  await input.click();
  await page.keyboard.type(act.text, { delay: 60 });
  try { await page.waitForSelector('.ac-opt', { timeout: 6000 }); } catch { return `no suggestions appeared for "${act.text}"`; }
  await page.waitForTimeout(150);
  return null;
}

/** Visual/text checks for one page at one viewport and scheme. */
async function checkPage(browser, p, vp, scheme) {
  const ctx = await newCtx(browser, { viewport: vp, colorScheme: scheme, isMobile: vp.width < 600, hasTouch: vp.width < 600 });
  const page = await ctx.newPage();
  const errors = [], missing = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${relOfUrl(r.url()) ?? r.url()}`); });
  const fails = [];
  let html = '';
  try {
    const resp = await page.goto(BASE + p.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    // A query URL that forwards to its pre-rendered post (paths.js goToPage) can leave before its body is read:
    // then the head checks run on the page it forwarded to.
    html = resp ? await resp.text().catch(() => null) : '';
    await settle(page);
    if (html === null) html = await page.content();
    const actErr = await runAct(page, p.act);
    if (actErr) fails.push(['autocomplete', actErr]);
  } catch (e) { fails.push(['load', e.message]); }

  for (const e of errors) fails.push(['errors', e]);
  const allowed404 = (m) => ALLOW_404.some((pre) => m.includes(` ${pre}`));
  const bad404 = missing.filter((m) => !(p.notFound && / data\//.test(m)) && !allowed404(m));
  for (const m of bad404) fails.push(['missing file', m]);
  // errors that only report an allowed 404 are allowed too
  for (let i = fails.length - 1; i >= 0; i--) if (fails[i][0] === 'errors' && ALLOW_404.some((pre) => fails[i][1].includes(pre))) fails.splice(i, 1);

  const r = await page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const main = document.querySelector('main');
    return {
      hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
      h1: [...document.querySelectorAll('h1')].filter(vis).map((h) => h.textContent.trim().slice(0, 60)),
      body: document.body.innerText,
      main: main ? main.innerText : '',
      // page content: everything but the shared header, footer, status strip and dialogs (home keeps its data in the hero)
      content: [...document.body.children].filter((el) => !el.matches('header, footer, .ticker, dialog, script, .skip, .edge-tab, .btm-bar')).map((el) => el.innerText || '').join('\n'),
      carrierLinks: [...document.querySelectorAll('main a[href*="/carrier/"]')].length,
    };
  }).catch((e) => { fails.push(['evaluate', e.message]); return null; });

  if (r) {
    if (r.hscroll) fails.push(['horizontal scroll', `scrollWidth ${r.scrollWidth} > ${r.clientWidth}`]);
    if (r.h1.length !== 1) fails.push(['one h1', `${r.h1.length} visible h1: ${JSON.stringify(r.h1)}`]);
    if (p.data && !p.notFound && !(SOURCE_RE.test(r.content) && DATE_RE.test(r.content))) fails.push(['source/date line', 'no source + date in the page content (header, footer and status strip excluded)']);
    if (p.crash && !p.notFound && SHOWS_CRASHES.some((re) => re.test(r.content)) && !/\bfault\b/i.test(r.content)) fails.push(['crash fault note', 'shows crash figures but never mentions fault']);
    for (const [re, what] of BANNED) {
      const g = new RegExp(re.source, 'gi'); let m;
      while ((m = g.exec(r.body))) { if (!allowed(r.body, m.index, m[0].length)) { fails.push(['banned wording', `${what}: “${snippet(r.body, m.index, m[0].length)}”`]); break; } }
    }
    for (const [re, what] of PERSONAL) { const m = r.body.match(re); if (m) fails.push(['personal data', `${what}: “${snippet(r.body, m.index, m[0].length)}”`]); }
    if (p.type === 'violations' && r.carrierLinks) fails.push(['violations company links', `${r.carrierLinks} links to /carrier/`]);
  }
  // theme head: color-scheme, both theme-colors, and the saved-theme script before the first stylesheet
  if (html) {
    const head = html.slice(0, html.indexOf('</head>') + 1 || 4000);
    const firstCss = head.search(/<link[^>]+rel="stylesheet"/);
    const scriptAt = head.search(/<script>[^<]*dd-theme/);
    const missingHead = [];
    if (!/<meta name="color-scheme" content="light dark">/.test(head)) missingHead.push('color-scheme light dark');
    if (!/<meta name="theme-color"[^>]+media="\(prefers-color-scheme: light\)"/.test(head)) missingHead.push('light theme-color');
    if (!/<meta name="theme-color"[^>]+media="\(prefers-color-scheme: dark\)"/.test(head)) missingHead.push('dark theme-color');
    if (scriptAt < 0) missingHead.push('dd-theme script');
    else if (firstCss >= 0 && scriptAt > firstCss) missingHead.push('dd-theme script after the stylesheet');
    if (missingHead.length) fails.push(['theme head', missingHead.join(', ')]);
  }
  await ctx.close();
  return fails;
}

const snippet = (s, i, n) => s.slice(Math.max(0, i - 30), i + n + 30).replace(/\s+/g, ' ').trim();

/** Bytes for one page: every response on a first visit, and what is fetched again on a repeat visit. */
async function weighPage(browser, p) {
  // A real first visit has no saved cookie choice, so it also downloads the banner (consent.js): not seeded here.
  const tags = [];
  const ctx = await newCtx(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { consent: null, seen: tags });
  const page = await ctx.newPage();
  const files = new Map();
  const pending = [];
  page.on('response', (r) => {
    if (r.status() >= 300) return; // redirects and 4xx/5xx bodies are not page weight
    pending.push(r.body().then((buf) => {
      const url = r.url();
      const rel0 = relOfUrl(url);
      if (rel0 === null) return;
      const rel = rel0 || 'index.html';
      if (!files.has(rel)) files.set(rel, { rel, raw: buf.length, gz: gz(buf), data: rel.startsWith('data/') });
    }).catch(() => {}));
  });
  await page.goto(BASE + p.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await settle(page);
  await runAct(page, p.act);
  await page.waitForLoadState('networkidle').catch(() => {});
  await Promise.all(pending);
  const first = [...files.values()];
  // Repeat visit with the same browser cache. A body that comes over the wire again counts at its gzip size;
  // a revalidation (304: transferSize smaller than the body) counts only its transferred header bytes.
  // Note: local test servers send only Last-Modified, so files edited minutes ago get revalidated; a real host's
  // Cache-Control decides this in production.
  await page.goto(BASE + p.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await settle(page);
  await runAct(page, p.act);
  await page.waitForLoadState('networkidle').catch(() => {});
  const entries = await page.evaluate(() => [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
    .filter((e) => e.transferSize > 0).map((e) => ({ name: e.name, transfer: e.transferSize, body: e.encodedBodySize }))).catch(() => []);
  await ctx.close();
  const relOf = (u) => { const r = relOfUrl(u.split('#')[0]); return r === null ? null : r || 'index.html'; };
  let repeatGz = 0, refetched = 0, revalidated = 0;
  const repeatFiles = [];
  for (const e of entries) {
    const f = files.get(relOf(e.name));
    if (!f) continue; // 4xx and cross-origin: not page weight
    if (e.transfer < e.body) { revalidated++; repeatGz += e.transfer; } else { refetched++; repeatGz += f.gz; repeatFiles.push(f.rel); }
  }
  const sum = (l, k) => l.reduce((n, f) => n + f[k], 0);
  const data = first.filter((f) => f.data);
  const heaviest = first.slice().sort((a, b) => b.gz - a.gz)[0] || null;
  const heaviestData = data.slice().sort((a, b) => b.gz - a.gz)[0] || null;
  return {
    requests: first.length, raw: sum(first, 'raw'), gz: sum(first, 'gz'),
    dataFiles: data.length, dataGz: sum(data, 'gz'),
    tagPage: tags.some((u) => TAG_SCRIPT.test(u)), // the page asks for Google Tag Manager (blocked; reported apart)
    repeatGz, repeatRefetched: refetched, repeatRevalidated: revalidated, repeatFiles,
    heaviest, heaviestData, files: first.sort((a, b) => b.gz - a.gz),
  };
}

// ------------------------------------------------------------------ run

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

async function main() {
  const t0 = Date.now();
  const { chromium } = await loadPlaywright();
  DATA = await findDataBase();
  const meta = await getJSON('data/meta.json').catch((e) => { console.error(`Cannot read ${urlOf('data/meta.json')}: ${e.message}`); process.exit(2); });
  const states = (opt('states', '') || meta.states.map((s) => s.st).join(',')).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  log(`DOTDecoded acceptance · ${BASE} · data ${DATA} · states ${states.join(', ')} · built ${meta.builtAt}`);

  const samples = await pickSamples(states);
  for (const [st, s] of Object.entries(samples.states)) {
    log(`  ${st} samples: ${Object.entries(s.companies).map(([k, c]) => `${k}=${c.dot}`).join(' ') || 'none'}${s.city ? ` · city=${s.city}${s.cargo ? `/${s.cargo}` : ''}` : ''}${s.ranking ? ` · ranking=${s.ranking}` : ''}`);
    for (const k of s.skipped) log(`  ${st} skipped: ${k}`);
  }
  for (const n of samples.notes) log(`  note: ${n}`);

  const privacy = await privacyScan(samples);
  log(`  privacy scan: ${privacy.total} data files read (${Object.entries(privacy.read).map(([k, n]) => `${k} ${n}`).join(', ')}), ${privacy.hits.length} hits${privacy.missing.length ? `, ${privacy.missing.length} missing` : ''}`);

  const browser = await chromium.launch({ channel: 'chrome', args: NO_TAGS_ARGS }); // Google tag hosts unresolvable
  const pages = await pageList(samples, browser);
  const VARIANTS = [[{ width: 390, height: 844 }, 'light'], [{ width: 390, height: 844 }, 'dark'], [{ width: 1200, height: 900 }, 'light'], [{ width: 1200, height: 900 }, 'dark']];
  log(`  ${pages.length} pages × ${VARIANTS.length} views + weight, concurrency ${CONC}`);

  const typing = !ONLY || ONLY.has('typing') ? await typingRuns(browser) : [];
  const consentFails = !ONLY || ONLY.has('consent') ? await consentTest(browser) : null;
  const third = flag('no-third-party') ? null : await measureThirdParty(chromium);
  const jobs = pages.flatMap((p, pi) => [...VARIANTS.map(([vp, sc]) => ({ pi, kind: 'view', vp, sc })), { pi, kind: 'weight' }]);
  let done = 0;
  const results = await pool(jobs, CONC, async (j) => {
    const p = pages[j.pi];
    const r = j.kind === 'view' ? { fails: await checkPage(browser, p, j.vp, j.sc) } : { weight: await weighPage(browser, p) };
    if (!QUIET && ++done % 20 === 0) process.stdout.write(`  … ${done}/${jobs.length}\n`);
    return { ...j, ...r };
  });
  await browser.close();

  // ---------------- assemble per page
  // Lean meta.json (WS1): the per-folder caps moved to data/build.json; read them there when meta lacks them.
  const caps = dataCaps(meta.fileCap ? meta : { ...meta, ...(await getJSON('data/build.json').catch(() => ({}))) });
  const budgets = meta.layout === 2 ? { ...BUDGET, ...BUDGET_V2 } : BUDGET;
  // Violations data not served on this build: the violations page can only show its error state, so its source/date check is skipped.
  const violMissing = await fetch(urlOf('data/viol/meta.json')).then((r) => r.status === 404).catch(() => false);
  const skipped = [];
  const report = pages.map((p, pi) => {
    const views = results.filter((r) => r.pi === pi && r.kind === 'view');
    const w = results.find((r) => r.pi === pi && r.kind === 'weight').weight;
    const fails = [];
    const seen = new Map();
    for (const v of views) for (const [check, detail] of v.fails) {
      const key = `${check}|${detail}`;
      if (!seen.has(key)) { seen.set(key, []); fails.push({ check, detail, views: seen.get(key) }); }
      seen.get(key).push(`${v.vp.width}${v.sc === 'dark' ? 'd' : 'l'}`);
    }
    if (violMissing && p.type === 'violations') {
      const n = fails.length;
      fails.splice(0, fails.length, ...fails.filter((f) => f.check !== 'source/date line'));
      if (fails.length < n) skipped.push(`source/date line on ${p.url}`);
    }
    const budget = budgets[p.type] ?? BUDGET_OTHER;
    if (w.gz > budget * KB) fails.push({ check: 'total weight', detail: `${kb(w.gz)} KB gz first visit > ${budget} KB (${w.dataFiles} data files, ${kb(w.dataGz)} KB of it data)`, views: ['390'] });
    // Analytics is the light sender assets/js/ga.js since 2026-12-16: a page asking for gtm.js or gtag.js again is a regression.
    if (w.tagPage) fails.push({ check: 'google tag script', detail: 'the page requests www.googletagmanager.com (gtm.js or gtag/js), about 180 KB gz; analytics goes through assets/js/ga.js', views: ['390'] });
    for (const f of w.files.filter((x) => x.data && !caps.exempt(x.rel) && x.gz > caps.limitKB(x.rel) * KB)) fails.push({ check: 'data file cap', detail: `${f.rel} ${kb(f.gz)} KB gz > ${caps.limitKB(f.rel)} KB`, views: ['390'] });
    return { ...p, budgetKB: budget, weight: { ...w, files: w.files.map(({ rel, raw, gz: g }) => ({ rel, raw, gz: g })) }, fails };
  });

  // ---------------- print
  const name = (p) => `${p.type}${p.label ? ` (${p.label})` : ''}`;
  const failing = report.filter((p) => p.fails.length);
  console.log(`\nWEIGHT per page (gzip level 6 computed by the suite; first visit at 390px). Data file caps: ${caps.describe()}`);
  const rows = report.slice().sort((a, b) => b.weight.gz - a.weight.gz);
  const table = (head, body, numeric) => {
    const wid = head.map((h, i) => Math.min(60, Math.max(h.length, ...body.map((r) => String(r[i]).length))));
    const fmt = (r) => r.map((c, i) => { const v = String(c).slice(0, wid[i]); return numeric.includes(i) ? v.padStart(wid[i]) : v.padEnd(wid[i]); }).join('  ');
    console.log(fmt(head)); console.log(wid.map((w) => '-'.repeat(w)).join('  ')); for (const r of body) console.log(fmt(r));
  };
  const tp = (w) => (w.tagPage ? (third?.reached ? kb(third.gz) : 'yes') : '–');
  table(['page', 'url', 'req', 'data files', 'data gz KB', 'total gz KB', 'budget', 'repeat KB', '3rd-party KB', 'heaviest data file (gz KB)', ''],
    rows.map((p) => [name(p).slice(0, 34), (p.url || '/').slice(0, 44), p.weight.requests, p.weight.dataFiles, kb(p.weight.dataGz), kb(p.weight.gz), p.budgetKB, kb(p.weight.repeatGz), tp(p.weight),
      p.weight.heaviestData ? `${p.weight.heaviestData.rel} (${kb(p.weight.heaviestData.gz)})` : '–',
      [p.weight.gz > p.budgetKB * KB ? 'OVER' : '', p.fails.some((f) => f.check === 'data file cap') ? 'CAP' : ''].filter(Boolean).join(' ')]),
    [2, 3, 4, 5, 6, 7, 8]);

  console.log(`\nWEIGHT per page type (max over its pages; repeat = what a second visit costs with a warm cache)`);
  const types = [...new Set(report.map((p) => p.type))];
  const byType = types.map((t) => {
    const l = report.filter((p) => p.type === t);
    const mx = (k) => Math.max(...l.map((p) => p.weight[k]));
    const top = l.slice().sort((a, b) => b.weight.gz - a.weight.gz)[0];
    return { t, n: l.length, gz: mx('gz'), budget: top.budgetKB, over: l.filter((p) => p.weight.gz > p.budgetKB * KB).length, files: mx('dataFiles'), dataGz: mx('dataGz'), repeat: mx('repeatGz'),
      tag: l.some((p) => p.weight.tagPage), capped: l.filter((p) => p.fails.some((f) => f.check === 'data file cap')).length, heaviest: top.weight.heaviestData ? `${top.weight.heaviestData.rel} (${kb(top.weight.heaviestData.gz)})` : '–' };
  }).sort((a, b) => b.gz - a.gz);
  table(['type', 'pages', 'total gz KB', 'budget', 'over', 'data files', 'data gz KB', 'over cap', 'repeat KB', '3rd-party KB', 'heaviest data file on heaviest page'],
    byType.map((x) => [x.t, x.n, kb(x.gz), x.budget, x.over, x.files, kb(x.dataGz), x.capped, kb(x.repeat), x.tag ? (third?.reached ? kb(third.gz) : 'yes') : '–', x.heaviest]), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  console.log(third
    ? third.reached
      ? `3rd-party KB: Google Tag Manager scripts measured once on the home page (${third.files.map((f) => `${f.url.replace(/^https:\/\//, '')} ${kb(f.gz)}`).join(', ')}); not counted in any budget. Blocked in every other test; ${third.aborted} analytics hit(s) aborted during the measurement.`
      : '3rd-party KB: no Google tag script requested (analytics is the first-party assets/js/ga.js, counted in the page weight).'
    : '3rd-party KB: not measured (--no-third-party).');

  console.log(`\nPRIVACY SCAN of the data: ${privacy.total} files (${Object.entries(privacy.read).map(([k, n]) => `${k} ${n}`).join(', ')}); minimum ${PRIV_MIN_FILES}. ${privacy.hits.length ? `${privacy.hits.length} HITS` : 'no hits'}${privacy.enough ? '' : ' · TOO FEW FILES READ'}`);
  for (const h of privacy.hits.slice(0, 40)) console.log(`    [${h.kind}] ${h.file} ${h.where}: ${h.text}`);
  if (privacy.missing.length) console.log(`    missing (not counted as a failure): ${privacy.missing.slice(0, 10).join(', ')}${privacy.missing.length > 10 ? ` … +${privacy.missing.length - 10}` : ''}`);
  const privacyFail = privacy.hits.length > 0 || !privacy.enough;

  if (typing.length) {
    console.log(`\nTYPING (search data read while typing at ${TYPING_MS} ms per key; gzip level 6; budget ${TYPING_BUDGET_KB} KB per query)`);
    table(['box', 'typed', 'search gz KB', 'suggestions', 'files', ''],
      typing.map((t) => [t.where, t.q, kb(t.gz), t.items < 0 ? 'message only' : t.items, t.files.join(', ') || '–', t.fails.length ? 'FAIL' : '']), [2, 3]);
    for (const t of typing.filter((x) => x.fails.length)) console.log(`    ✗ ${t.where} "${t.q}": ${t.fails.join('; ')}`);
  }
  const typingFail = typing.filter((t) => t.fails.length).length;
  if (consentFails) console.log(`\nCOOKIE BANNER (/about/, 390px, no saved choice): ${consentFails.length ? `FAIL\n${consentFails.map((f) => `    ✗ ${f}`).join('\n')}` : 'banner on first visit, Decline and Accept store the choice and close it, footer "Cookie settings" reopens it. PASS'}`);
  const consentFail = consentFails?.length ? 1 : 0;

  console.log(`\nFAILURES: ${failing.length} of ${report.length} pages`);
  for (const p of failing) {
    console.log(`\n✗ ${name(p)}  ${p.url || '/'}`);
    for (const f of p.fails) console.log(`    [${f.check}] ${f.detail}${f.views.length < 4 ? `  (${f.views.join(' ')})` : ''}`);
  }
  const byCheck = {};
  for (const p of failing) for (const f of p.fails) byCheck[f.check] = (byCheck[f.check] || 0) + 1;
  if (privacyFail) byCheck['data privacy'] = privacy.hits.length || 1;
  if (typingFail) byCheck['typing'] = typingFail;
  if (consentFail) byCheck['cookie banner'] = consentFails.length;
  if (skipped.length) console.log(`\nSKIPPED: data/viol/meta.json is 404 on this build, so the violations pages' source/date check was not judged (${skipped.length} pages: ${skipped.join(', ')}).`);
  console.log(`\nSUMMARY by check: ${Object.entries(byCheck).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none'}`);
  console.log(`Done in ${((Date.now() - t0) / 1000).toFixed(0)}s. ${failing.length || privacyFail || typingFail || consentFail ? 'FAIL' : 'PASS'}`);

  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify({ base: BASE, states, builtAt: meta.builtAt, ranAt: new Date().toISOString(), typing, consent: consentFails, thirdParty: third, skipped, budgets: { pageKB: budgets, otherKB: BUDGET_OTHER, dataFileCaps: caps.describe() }, privacy, samples: Object.fromEntries(Object.entries(samples.states).map(([st, s]) => [st, { companies: s.companies, city: s.city, cargo: s.cargo, ranking: s.ranking, skipped: s.skipped }])), notes: samples.notes, pages: report }, null, 1));
  process.exit(failing.length || privacyFail || typingFail || consentFail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
