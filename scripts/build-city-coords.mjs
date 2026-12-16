#!/usr/bin/env node
// Writes scripts/city-coords.json: a latitude and longitude for every city that has, or nearly has, a
// city page (paths.js CITY_PAGE_MIN at half the thresholds, so small data changes stay covered). The
// "Near me" tool (assets/js/nearme.js) uses it to find the closest city page, entirely in the browser.
// Source: US Census Bureau Gazetteer files (public domain), places first, then county subdivisions
// (New England towns, townships). Run after a data release when new cities get pages; commit the output.
// Usage: node scripts/build-city-coords.mjs <dataDir> [gazetteerDir]
//   gazetteerDir: where the two Gazetteer zips are downloaded and unpacked (default: the OS temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CITY_PAGE_MIN } from '../assets/js/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.argv[2] || path.join(ROOT, 'data'));
const GAZ = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'dd-gazetteer'));
const YEAR = 2024;
fs.mkdirSync(GAZ, { recursive: true });

function gazetteer(kind) {
  const txt = path.join(GAZ, `${YEAR}_Gaz_${kind}_national.txt`);
  if (!fs.existsSync(txt)) {
    const zip = path.join(GAZ, `${kind}.zip`);
    execFileSync('curl', ['-sSfL', '-o', zip, `https://www2.census.gov/geo/docs/maps-data/data/gazetteer/${YEAR}_Gazetteer/${YEAR}_Gaz_${kind}_national.zip`]);
    execFileSync('unzip', ['-o', '-q', zip, '-d', GAZ]);
  }
  const [head, ...rows] = fs.readFileSync(txt, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t').map((x) => x.trim()));
  const col = (n) => head.indexOf(n);
  return rows.map((r) => ({ st: r[col('USPS')], name: r[col('NAME')], active: r[col('FUNCSTAT')] === 'A', land: Number(r[col('ALAND')]), lat: Number(r[col('INTPTLAT')]), lon: Number(r[col('INTPTLONG')]) }));
}

// "Saint Louis city" / "ST LOUIS" -> "stlouis". Lowercase descriptor words ("city", "town", "CDP",
// "(balance)") are dropped; "Nashville-Davidson" also answers to "nashville".
const key = (s) => s.toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bsainte\b/g, 'ste').replace(/\bfort\b/g, 'ft').replace(/\bmount\b/g, 'mt').replace(/[^a-z0-9]/g, '');
function names(gazName) {
  const words = gazName.replace(/\(.*?\)/g, ' ').trim().split(/\s+/);
  while (words.length > 1 && !/[A-Z]/.test(words[words.length - 1][0])) words.pop();
  if (words[words.length - 1] === 'CDP' || words[words.length - 1] === 'CCD') words.pop();
  const base = words.join(' ');
  const extra = / Town$/.test(base) ? [base.replace(/ Town$/, '')] : [];
  return [...new Set([base, ...extra, ...base.split(/[-/]/)].map(key).filter(Boolean))];
}

// Carrier addresses abbreviate ("N LAS VEGAS", "STERLING HTS", "CLINTON TWP"): spell them out first.
const ABBR = { n: 'north', s: 'south', e: 'east', w: 'west', hts: 'heights', hghts: 'heights', spgs: 'springs', bch: 'beach', mtn: 'mountain', vlg: 'village', cty: 'city', pk: 'park', rch: 'rancho', rncho: 'rancho', sn: 'san', bernrdno: 'bernardino' };
const spell = (n) => n.toLowerCase().split(/[\s-]+/).map((w) => ABBR[w] || w).join(' ');
// Neighbourhoods and postal names with no Census place of their own: the city or borough they sit in.
const ALIAS = {
  CA: { 'van nuys': 'los angeles', sylmar: 'los angeles', chatsworth: 'los angeles', 'sun valley': 'los angeles', 'canoga park': 'los angeles', 'north hollywood': 'los angeles', northridge: 'los angeles', pacoima: 'los angeles', reseda: 'los angeles', 'panorama city': 'los angeles', 'north hills': 'los angeles', 'granada hills': 'los angeles', 'san pedro': 'los angeles', arleta: 'los angeles', 'sherman oaks': 'los angeles', tujunga: 'los angeles', sunland: 'los angeles', 'harbor city': 'los angeles', 'west hills': 'los angeles', 'porter ranch': 'los angeles', 'san ysidro': 'san diego', 'la jolla': 'san diego', valencia: 'santa clarita', 'mira loma': 'jurupa valley', 'newbury park': 'thousand oaks', 'alta loma': 'rancho cucamonga', 'city industry': 'industry', 'city of industry': 'industry' },
  NY: { ridgewood: 'queens', flushing: 'queens', woodside: 'queens', 'richmond hill': 'queens', 'college point': 'queens', maspeth: 'queens', 'long island city': 'queens', jamaica: 'queens' },
  MA: { 'hyde park': 'boston', dorchester: 'boston', middleboro: 'middleborough', 'south easton': 'easton' },
  TN: { madison: 'nashville', antioch: 'nashville', cordova: 'memphis' },
  TX: { kingwood: 'houston' },
  UT: { 'west valley': 'west valley city' },
};

const better = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
const index = new Map(); // "GA:atlanta" -> best record (places beat county subdivisions; active, then larger)
for (const [rank, kind] of [[0, 'place'], [1, 'cousubs']]) {
  for (const r of gazetteer(kind)) {
    for (const n of names(r.name)) {
      const k = `${r.st}:${n}`, cur = index.get(k);
      const score = [rank, r.active ? 0 : 1, -r.land];
      if (!cur || better(score, cur.score)) index.set(k, { ...r, score });
      // "CLINTON TWP": several states have many townships of one name; the charter township is the big one.
      const cs = [/charter/.test(r.name) ? 0 : 1, -r.land], cc = index.get(`cousub:${k}`);
      if (rank === 1 && (!cc || better(cs, cc.cs))) index.set(`cousub:${k}`, { ...r, cs });
    }
  }
}

const half = { carriers: CITY_PAGE_MIN.carriers / 2, inspected: CITY_PAGE_MIN.inspected / 2, insp: CITY_PAGE_MIN.insp / 2 };
const out = {};
let found = 0;
const missing = [];
for (const f of fs.readdirSync(path.join(DATA, 'cities')).sort()) {
  const st = f;
  const dir = path.join(DATA, 'cities', st);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const b of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, b), 'utf8'));
    for (const c of j.cities && !j.summary ? Object.values(j.cities) : j.slug ? [j] : []) {
      const s = c && c.summary;
      if (!s || s.carriers < half.carriers || s.inspected < half.inspected || s.insp < half.insp) continue;
      const raw = spell(c.name || c.slug);
      const twp = / (twp|township)$/.test(raw) && raw.replace(/ (twp|township)$/, '');
      const hit = (twp && index.get(`cousub:${st}:${key(twp)}`)) || index.get(`${st}:${key(ALIAS[st]?.[raw] || raw)}`);
      if (!hit) { missing.push(`${st}:${c.slug}`); continue; }
      if (out[st]?.[c.slug]) continue;
      (out[st] ||= {})[c.slug] = [Math.round(hit.lat * 100) / 100, Math.round(hit.lon * 100) / 100];
      found++;
    }
  }
}
const file = path.join(ROOT, 'scripts', 'city-coords.json');
const sorted = Object.fromEntries(Object.keys(out).sort().map((st) => [st, Object.fromEntries(Object.keys(out[st]).sort().map((s) => [s, out[st][s]]))]));
fs.writeFileSync(file, `${JSON.stringify({ source: `US Census Bureau ${YEAR} Gazetteer (places, county subdivisions), public domain`, cities: sorted })}\n`);
console.log(`city-coords: ${found} cities with coordinates, ${missing.length} without (${missing.slice(0, 30).join(', ')}${missing.length > 30 ? ', ...' : ''}); ${fs.statSync(file).size} bytes`);
