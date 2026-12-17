#!/usr/bin/env node
// CDL school finder data (ROADMAP #13): FMCSA's Training Provider Registry list of every registered
// entry-level driver training (ELDT) location, cut to the columns the posts need.
// Usage: node scripts/build-schools.mjs <dataDir> [file.xlsx]
//   dataDir:   the data folder (data/); writes <dataDir>/schools/<ST>.json and <dataDir>/schools/meta.json
//   file.xlsx: a downloaded copy of the list (otherwise the script finds today's file on the registry's
//              search page, https://tpr.fmcsa.dot.gov/Search, button "Download all Training Locations",
//              and downloads it; CACHE_DIR keeps a copy, outside the site folder)
// Source and terms: the registry publishes the whole list as one public Excel file (a US government work,
// public domain); no login, no scraping of search pages. Run it after build-data.mjs, before packing a
// data release (build-data only replaces its own folders, so data/schools survives).
// Privacy: the list carries phone numbers, emails, websites and street addresses. Phone, email, street and
// ZIP are never read: only location name, provider name, city, state, the training-type flags and the
// website (owner decision 2026-12-16: linked only when the registry lists one, cleaned by webUrl() below)
// are kept, and any name shaped like a phone number, email or URL is dropped.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { STATE_NAMES } from '../assets/js/states.js';
import { slugify, normKey } from '../assets/js/datalayout.js';
import { trainerKey, afterDba as dbaPart } from './trainers.mjs';
import { cutAddress, cityNoAddress } from './no-address.mjs';

const DATA = path.resolve(process.argv[2] || 'data');
const GIVEN = process.argv[3];
const REG = 'https://tpr.fmcsa.dot.gov';
const SEARCH = `${REG}/Search`;
const UA = 'DOTDecoded data build (https://dotdecoded.com/about/)';
const MAX_FILE_GZ = 35 * 1024; // same cap as the other non-carrier data files
const log = (...a) => console.log('[schools]', ...a);

// ---------------------------------------------------------------- xlsx reading (zip + a few XML regexes)
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip file (no end of central directory)');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(start, start + csize);
    files[name] = () => (method === 0 ? raw : zlib.inflateRawSync(raw)).toString('utf8');
    p += 46 + nlen + xlen + clen;
  }
  return files;
}
const unxml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const texts = (x) => [...x.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (ref) => [...ref.match(/^[A-Z]+/)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function readSheet(files) {
  const shared = files['xl/sharedStrings.xml'] ? [...files['xl/sharedStrings.xml']().matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => texts(m[1])) : [];
  // The first sheet listed in the workbook is "Registered Locations"; find its file through the rels.
  const wb = files['xl/workbook.xml']();
  const rid = wb.match(/<(?:\w+:)?sheet [^>]*name="Registered Locations"[^>]*r:id="([^"]+)"/)?.[1];
  if (!rid) throw new Error('sheet "Registered Locations" not found: the registry changed its file');
  const target = files['xl/_rels/workbook.xml.rels']().match(new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1]
    || files['xl/_rels/workbook.xml.rels']().match(new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"`))?.[1];
  const sheet = files[`xl/${target.replace(/^\/?xl\//, '')}`]();
  const rows = [];
  for (const m of sheet.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row = [];
    for (const c of m[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = c[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      const t = c[1].match(/\bt="(\w+)"/)?.[1];
      const inner = c[2] || '';
      const v = inner.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      const val = t === 'inlineStr' ? texts(inner) : v == null ? null : t === 's' ? shared[Number(v)] : unxml(v);
      if (ref) row[colIndex(ref)] = val;
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- the list's layout (checked, not assumed)
const HEAD = ['Location Type', 'Private Enrollment Only', 'Training Conducted In', 'Last Updated', 'Training Location Name', 'Training Provider Name',
  'Provider Status', 'Phone Number', 'Email Address', 'Website', 'Street Address', 'City', 'ZIP Code'];
const GROUPS = ['Class A', 'Class B', 'Passenger', 'School Bus', 'Hazardous Materials'];
const PARTS = ['Theory', 'Behind-the-Wheel Range', 'Behind-the-Wheel Public Road'];
// Flags, one bit each, in this order (bit 0 first). Hazmat training is theory only by rule (49 CFR 380, Appendix E).
export const FLAGS = ['aT', 'aR', 'aP', 'bT', 'bR', 'bP', 'pT', 'pR', 'pP', 'sT', 'sR', 'sP', 'hT'];
const COL = { type: 0, priv: 1, where: 2, name: 4, provider: 5, status: 6, web: 9, city: 11 }; // never 7, 8, 10 or 12 (phone, email, street, ZIP)

function checkLayout(rows) {
  const h = rows.findIndex((r) => r && r[0] === 'Location Type');
  if (h < 1) throw new Error('header row "Location Type" not found: the registry changed its file');
  const head = rows[h], groups = rows[h - 1];
  HEAD.forEach((x, i) => { if (head[i] !== x) throw new Error(`column ${i + 1} is "${head[i]}", expected "${x}": the registry changed its file`); });
  const flagCols = [];
  GROUPS.forEach((g, gi) => {
    const at = groups.indexOf(g);
    if (at < 0) throw new Error(`column group "${g}" not found`);
    const parts = gi === 4 ? PARTS.slice(0, 1) : PARTS;
    parts.forEach((p, pi) => { if (head[at + pi] !== p) throw new Error(`"${g}" column ${pi + 1} is "${head[at + pi]}", expected "${p}"`); flagCols.push(at + pi); });
  });
  const asOf = rows.slice(0, h).flat().map((x) => /As of (\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(x || '')).find(Boolean);
  if (!asOf) throw new Error('"As of" date not found in the title rows');
  return { h, flagCols, asOf: `${asOf[3]}-${asOf[1].padStart(2, '0')}-${asOf[2].padStart(2, '0')}` };
}

// ---------------------------------------------------------------- privacy guard
const CONTACT = /@|https?:|www\.|\.(com|net|org|edu)\b|\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b|\d{9,}|\b\d{3}-\d{2}-\d{4}\b|\b\d{2}-\d{7}\b/i;
const JUNK = /^(do not use|don'?t use|test\b|duplicate\b|inactive\b|closed\b)/i;
// The provider's name is shown under the location's only when it adds something: not when the location name
// already holds it ("Coastal Bend College Pleasanton" / "Coastal Bend College"), or differs only by spaces or a
// company suffix ("1st Choice CDL" / "1stchoicecdl", "CDL Tutorial Center" / "CDL Tutorial Center LLC").
const bare = (s) => normKey(s).replace(/\b(llc|l l c|inc|incorporated|corp|corporation|co|company|ltd|the|dba)\b/g, '').replace(/ /g, '');
const sameProvider = (name, prov) => { const n = bare(name), p = bare(prov); return !p || n === p || n.includes(p); };
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// "Jane Doe DBA Doe Truck School": keep only the business name after DBA (a sole proprietor's legal name is a person's name).
const afterDba = (s) => { const parts = s.split(/\bd\s*\/?\s*b\s*\/?\s*a\b[\s:.,-]*/i); return clean(parts[parts.length - 1]) || s; };
// A street address or PO box typed after the name ("... School at 215 Simino Ln") is cut (scripts/no-address.mjs).
const scrub = (s) => { s = cutAddress(afterDba(clean(s))); return CONTACT.test(s) || (s.match(/[A-Za-z]/g) || []).length < 3 ? null : s; };

// ---------------------------------------------------------------- website (as the provider listed it)
// Only what the registry's Website column says, never a guessed or searched site. Kept: http(s) URLs with a
// real host name (letters, a dot, a 2+ letter top-level domain). Rejected: anything with "@" (emails typed
// into the field, "http://name@gmail.com"), IP addresses, localhost, ports, placeholders ("N/A", "none",
// "www", example.com), mail providers' home pages, anything shaped like a phone number, over 300 characters.
// A social-media or site-builder page (facebook.com/..., sites.google.com/...) is kept: it is what the
// provider listed as its website. Cleaned: trimmed, "https://" added when there is no scheme, host in lower
// case, a lone trailing "/" and the #fragment dropped, ad-tracking parameters (utm_*, gclid, fbclid, ...)
// removed. Returns [url, null] or [null, reason].
const TRACKING = /^(utm_\w+|gclid|gclsrc|dclid|gbraid|wbraid|gad_\w+|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl|yclid|igshid|srsltid)$/i;
const PLACEHOLDER = /^(n\/?a|none|no|nil|null|tbd|tba|pending|unknown|www|http|https|na|not ?applicable|no ?website|coming soon|-+|\.+)$/i;
const NOT_A_SITE = /^(www\.)?(example\.(com|org|net)|gmail\.com|yahoo\.com|hotmail\.com|outlook\.com|aol\.com|icloud\.com|live\.com|msn\.com|comcast\.net)$/;
export function webUrl(raw) {
  let s = clean(raw).replace(/^<|>$/g, '');
  if (!s) return [null, null];
  if (PLACEHOLDER.test(s)) return [null, 'placeholder'];
  if (s.includes('@')) return [null, 'email'];
  if (/\s/.test(s)) return [null, 'spaces'];
  if (/^\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(s)) return [null, 'phone'];
  if (/^\/\//.test(s)) s = `https:${s}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let u;
  try { u = new URL(s); } catch { return [null, 'not a URL']; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return [null, 'not http(s)'];
  if (u.username || u.password) return [null, 'email'];
  if (u.port) return [null, 'port'];
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (/^\[|^\d+(\.\d+){3}$/.test(host)) return [null, 'IP address'];
  if (!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59})$/.test(host)) return [null, 'no real host name'];
  if (/^www\d*\.[a-z]+$/.test(host)) return [null, 'no real host name']; // "www.com"
  if (NOT_A_SITE.test(host)) return [null, 'placeholder or mail host'];
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = '';
  let out = `${u.protocol}//${host}${u.pathname}${u.search}`;
  if (u.pathname === '/' && !u.search) out = out.slice(0, -1);
  let plain = out;
  try { plain = decodeURIComponent(out); } catch { /* keep the raw text */ }
  if (/(?:\(\d{3}\)\s?|\b\d{3}[-.\s])\d{3}[-.\s]\d{4}\b/.test(plain)) return [null, 'phone'];
  if (out.length > 300) return [null, 'too long'];
  return [out, null];
}

// ---------------------------------------------------------------- state names in the list -> our codes
const CODE = Object.fromEntries(Object.entries(STATE_NAMES).map(([k, v]) => [normKey(v), k]));
Object.assign(CODE, { 'virgin islands u s': 'VI', 'u s virgin islands': 'VI', 'district of columbia': 'DC' });

async function getList() {
  if (GIVEN) return { buf: fs.readFileSync(GIVEN), url: null, name: path.basename(GIVEN) };
  const html = await (await fetch(SEARCH, { headers: { 'user-agent': UA } })).text();
  const rel = html.match(/href="(\/content\/Locations\/Location-List-[\w-]+\.xlsx)"/)?.[1];
  if (!rel) throw new Error(`no "Download all Training Locations" link on ${SEARCH}`);
  const url = REG + rel;
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (process.env.CACHE_DIR) { fs.mkdirSync(process.env.CACHE_DIR, { recursive: true }); fs.writeFileSync(path.join(process.env.CACHE_DIR, path.basename(rel)), buf); }
  return { buf, url, name: path.basename(rel) };
}

async function main() {
  const { buf, url, name } = await getList();
  const rows = readSheet(unzip(buf));
  const { h, flagCols, asOf } = checkLayout(rows);
  const yes = (v) => v === 'Yes';
  const states = {};
  const count = { rows: 0, active: 0, notActive: 0, online: { public: 0, private: 0 }, other: 0, dropped: 0, junk: 0, dupes: 0, web: { listed: 0, kept: 0, rejected: {} } };
  const rejectedWeb = [];
  const seen = new Map(); // key -> row
  // Every active provider (public and private enrollment, online too), keyed by a hash of its name for the
  // "companies with their own CDL training" posts (scripts/trainers.mjs). No name is written.
  const providers = new Map(); // key -> { states: Set, pub, priv, f }
  const addProvider = (r, type, pub) => {
    const raw = clean(r[COL.provider]);
    const keys = new Set([trainerKey(raw), trainerKey(dbaPart(raw))].filter(Boolean));
    const st = type === 'Online' ? null : CODE[normKey(clean(r[COL.where]))];
    const f = flagCols.reduce((a, c, i) => a | (yes(r[c]) ? 1 << i : 0), 0);
    for (const k of keys) {
      const p = providers.get(k) || providers.set(k, { states: new Set(), pub: 0, priv: 0, f: 0 }).get(k);
      if (st) p.states.add(st);
      p[pub ? 'pub' : 'priv']++;
      p.f |= f;
    }
  };
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[COL.type]) continue;
    count.rows++;
    if (r[COL.status] !== 'Active') { count.notActive++; continue; }
    count.active++;
    const type = r[COL.type], pub = r[COL.priv] === 'No';
    addProvider(r, type, pub);
    if (type === 'Online') { count.online[pub ? 'public' : 'private']++; continue; }
    const st = CODE[normKey(clean(r[COL.where]))];
    if (!st) { count.other++; continue; }
    if (type !== 'Traveling' && type !== 'In-Person') { count.other++; continue; }
    const s = states[st] ||= { st, public: [], travel: [], counts: { public: 0, private: 0, travelPublic: 0, travelPrivate: 0 } };
    const kind = type === 'Traveling' ? 'travel' : 'public';
    s.counts[kind === 'travel' ? (pub ? 'travelPublic' : 'travelPrivate') : (pub ? 'public' : 'private')]++;
    if (!pub) continue; // private enrollment only: counted, never listed
    const nm = scrub(r[COL.name]), prov = scrub(r[COL.provider]);
    const city = kind === 'public' ? scrub(cityNoAddress(clean(r[COL.city]))) : '';
    if (!nm || (kind === 'public' && !city)) { count.dropped++; continue; }
    if (JUNK.test(nm)) { count.junk++; continue; } // provider's own placeholder rows ("Do NOT Use - ...")
    const f = flagCols.reduce((a, c, i) => a | (yes(r[c]) ? 1 << i : 0), 0);
    const pv = prov && !sameProvider(nm, prov) ? prov : '';
    const [web, why] = webUrl(r[COL.web]);
    if (web) count.web.kept++;
    if (why) { count.web.rejected[why] = (count.web.rejected[why] || 0) + 1; if (rejectedWeb.length < 12) rejectedWeb.push(`${why}: ${clean(r[COL.web])}`); }
    if (web || why) count.web.listed++;
    // The website is a last, optional column: left off when the registry lists none (keeps the files small).
    const row = kind === 'public' ? [nm, pv, city, f] : [nm, pv, f];
    if (web) row.push(web);
    const key = `${st}|${kind}|${normKey(nm)}|${slugify(city)}|${f}`;
    if (seen.has(key)) { const first = seen.get(key); count.dupes++; if (web && first.length === row.length - 1) first.push(web); continue; } // a duplicate's website fills a gap
    seen.set(key, row);
    s[kind].push(row);
  }
  // Write into a fresh folder, then swap it in.
  const out = path.join(DATA, `.schools-${process.pid}`), live = path.join(DATA, 'schools');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const byName = (a, b) => a[2].localeCompare(b[2]) || a[0].localeCompare(b[0]);
  const summary = {};
  let biggest = 0;
  for (const s of Object.values(states).sort((a, b) => a.st.localeCompare(b.st))) {
    s.public.sort(byName);
    s.travel.sort((a, b) => a[0].localeCompare(b[0]));
    const json = JSON.stringify({ st: s.st, asOf, flags: FLAGS, cols: ['name', 'provider', 'city', 'f', 'web'], rows: s.public, travelCols: ['name', 'provider', 'f', 'web'], travel: s.travel, counts: s.counts });
    const gz = zlib.gzipSync(json, { level: 6 }).length;
    if (gz > MAX_FILE_GZ) throw new Error(`schools/${s.st}.json is ${(gz / 1024).toFixed(1)} KB gzipped, over the ${MAX_FILE_GZ / 1024} KB cap`);
    biggest = Math.max(biggest, gz);
    fs.writeFileSync(path.join(out, `${s.st}.json`), json);
    summary[s.st] = { ...s.counts, listed: s.public.length, travelListed: s.travel.length };
  }
  const meta = {
    asOf, fetchedAt: new Date().toISOString(), file: name,
    source: { name: 'FMCSA Training Provider Registry', url: SEARCH, file: url || `${REG}/content/Locations/${name}` },
    counts: count, states: summary,
  };
  const provRows = [...providers].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, p]) => [k, [...p.states].sort().join(','), p.pub, p.priv, p.f]);
  fs.writeFileSync(path.join(out, 'providers.json'), JSON.stringify({ asOf, flags: FLAGS, cols: ['key', 'states', 'pub', 'priv', 'f'], rows: provRows }));
  meta.providers = provRows.length;
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta));
  const old = path.join(DATA, `.schools-old-${process.pid}`);
  if (fs.existsSync(live)) fs.renameSync(live, old);
  fs.renameSync(out, live);
  fs.rmSync(old, { recursive: true, force: true });
  log(`${name}, as of ${asOf}: ${count.rows} locations, ${count.active} active (${count.notActive} not active left out); online ${count.online.public} public + ${count.online.private} private; ${count.other} outside the 56 places; ${count.dropped} dropped (no usable name or city), ${count.junk} marked do not use; ${count.dupes} duplicates`);
  log(`websites: ${count.web.kept} of ${count.web.listed} listed kept${rejectedWeb.length ? `; rejected ${JSON.stringify(count.web.rejected)}, e.g. ${rejectedWeb.join(' | ')}` : ''}`);
  log(`wrote ${Object.keys(summary).length} state files + meta.json to ${live}; largest ${(biggest / 1024).toFixed(1)} KB gz`);
}

// Runs only as a script, so tests can import webUrl().
const isMain = () => { try { return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href; } catch { return false; } };
if (isMain()) main().catch((e) => { console.error('[schools] FAILED:', e.message); process.exit(1); });
