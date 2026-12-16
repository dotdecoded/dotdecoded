#!/usr/bin/env node
// Writes scripts/crash-counties.json: { ST: { "<3-digit county code>": "<county name>" } }, the names of the
// county codes in FMCSA's Crash File (`county_code`, ROADMAP #14). build-data.mjs reads it to name the
// counties on the state crash posts.
// Sources: the "MCMIS County Codes" table at the end of the Crash File data dictionary (the PDF attached to
// https://data.transportation.gov/d/aayw-vxb3, "MCMIS Crash File Data Dictionary(Rev05)2025-11-04.pdf"), as
// plain text lines "ST NAME CODE" (extract the PDF text with any tool), and the US Census Bureau county
// Gazetteer (public domain) for the proper spelling ("DeKalb County", "St. Clair County", "Orleans Parish").
// The codes are FIPS county codes (GA FULTON 121 = 13121). A code whose Gazetteer name does not match the
// dictionary's (a renamed or merged county) keeps the dictionary name, title-cased, so a crash is never
// filed under another county's name. Rerun when FMCSA publishes a new dictionary; commit the output.
// Usage: node scripts/build-county-names.mjs <dictionary.txt> [gazetteerDir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DICT = process.argv[2];
if (!DICT) { console.error('Usage: node scripts/build-county-names.mjs <dictionary.txt> [gazetteerDir]'); process.exit(1); }
const GAZ = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'dd-gazetteer'));
const YEAR = 2024;
fs.mkdirSync(GAZ, { recursive: true });
const txt = path.join(GAZ, `${YEAR}_Gaz_counties_national.txt`);
if (!fs.existsSync(txt)) {
  const zip = path.join(GAZ, 'counties.zip');
  execFileSync('curl', ['-sSfL', '-o', zip, `https://www2.census.gov/geo/docs/maps-data/data/gazetteer/${YEAR}_Gazetteer/${YEAR}_Gaz_counties_national.zip`]);
  execFileSync('unzip', ['-o', '-q', zip, '-d', GAZ]);
}
const [head, ...rows] = fs.readFileSync(txt, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t').map((x) => x.trim()));
const col = (n) => head.indexOf(n);
const gaz = new Map(); // GEOID -> name
const fips = {};       // ST -> 2-digit state FIPS
for (const r of rows) { gaz.set(r[col('GEOID')], r[col('NAME')]); fips[r[col('USPS')]] = r[col('GEOID')].slice(0, 2); }

const SUFFIX = / (county|parish|borough|census area|city and borough|municipality|municipio|planning region|city)$/i;
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(SUFFIX, '').toUpperCase().replace(/\bSAINT\b/g, 'ST').replace(/\bSAINTE\b/g, 'STE').replace(/[^A-Z]/g, '');
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bMc([a-z])/g, (m, c) => `Mc${c.toUpperCase()}`);
const NOUN = { LA: 'Parish', AK: 'Borough', PR: 'Municipio', VI: 'Island' };
const own = (st, name) => (/ CITY$/.test(name) ? `${title(name.replace(/ CITY$/, ''))} city` : `${title(name)} ${NOUN[st] || 'County'}`);

const out = {};
let matched = 0, kept = 0;
const lines = fs.readFileSync(DICT, 'utf8').split('\n');
const start = lines.findIndex((l) => /MCMIS County Codes/.test(l));
if (start < 0) throw new Error('No "MCMIS County Codes" table in the dictionary text');
for (const l of lines.slice(start)) {
  const m = /^([A-Z]{2}) (.+) (\d{1,3})$/.exec(l.trim());
  if (!m) continue;
  const [, st, name, n] = m;
  const code = n.padStart(3, '0');
  const g = fips[st] && gaz.get(fips[st] + code);
  let label;
  if (g && norm(g) === norm(name)) { label = g; matched++; } else { label = own(st, name); kept++; }
  (out[st] ||= {})[code] = label;
}
// Counties the dictionary's table lacks (created since, e.g. Broomfield County, CO, 08014): the Gazetteer name.
let added = 0;
for (const [geoid, name] of gaz) {
  const st = Object.keys(fips).find((k) => fips[k] === geoid.slice(0, 2));
  if (out[st] && !out[st][geoid.slice(2)]) { out[st][geoid.slice(2)] = name; added++; }
}
const file = path.join(ROOT, 'scripts', 'crash-counties.json');
const sorted = Object.fromEntries(Object.keys(out).sort().map((st) => [st, Object.fromEntries(Object.keys(out[st]).sort().map((c) => [c, out[st][c]]))]));
fs.writeFileSync(file, `${JSON.stringify(sorted)}\n`);
console.log(`crash-counties.json: ${matched + kept} codes in ${Object.keys(out).length} places; ${matched} named from the Gazetteer, ${kept} kept from the dictionary; ${added} added from the Gazetteer alone`);
