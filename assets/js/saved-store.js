// "Save this company" / the watchlist: DOT numbers kept in this browser only (localStorage), no account, no server.
// Every storage call is wrapped: private mode, blocked storage or a full quota must never break a page.
// Since 2026-12-18 (broker watchlist, ideas PDF section 36) each saved company also keeps two small snapshots of
// its key facts (snapOf): `s` what the visitor last marked as seen, `c` what the newest data we checked says. The
// saved page (watch.js) compares them and lists what changed. Imported by the company view, the company pop-up
// (company-modal.js, loaded on the first click) and the saved page; nothing here runs before a call.
import { isActive } from './authority.js';
import { carrierBadge } from './badge-rule.js';

const KEY = 'dd-saved';
const WKEY = 'dd-watch';
/** The list's cap: a check of the whole list downloads one data file per company, so it stays bounded. */
export const MAX = 300;

/** True if localStorage can be read and written here. */
export function storageWorks() {
  try {
    const k = '__dd_test';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

const clean = (v) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 1e9))];

/** Saved DOT numbers, most recently saved first. Bad or foreign data is dropped. */
export function getSaved() {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY) || '[]')).slice(0, MAX);
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    return true;
  } catch {
    return false;
  }
}

/** The snapshots: { s: { dot: seen }, c: { dot: current } }. */
export function getWatch() {
  try {
    const w = JSON.parse(localStorage.getItem(WKEY) || '{}');
    return { s: w && typeof w.s === 'object' && w.s ? w.s : {}, c: w && typeof w.c === 'object' && w.c ? w.c : {} };
  } catch {
    return { s: {}, c: {} };
  }
}

/** Saves the snapshots of saved companies only (a removed company's are dropped). */
export function setWatch(w) {
  const keep = new Set(getSaved().map(String));
  const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keep.has(k)));
  try {
    localStorage.setItem(WKEY, JSON.stringify({ s: pick(w.s), c: pick(w.c) }));
    return true;
  } catch {
    return false;
  }
}

export const isSaved = (dot) => getSaved().includes(Number(dot));
export const isFull = () => getSaved().length >= MAX;

/**
 * Add or remove; returns the new saved state (false when the list is full: check isFull() first).
 * snap (optional, from snapOf) is stored as both the seen and the current snapshot of a new company.
 */
export function toggleSaved(dot, snap) {
  dot = Number(dot);
  const list = getSaved();
  if (list.includes(dot)) { removeSaved(dot); return false; }
  if (list.length >= MAX) return false;
  write([dot, ...list]);
  if (snap) { const w = getWatch(); w.s[dot] = snap; w.c[dot] = snap; setWatch(w); }
  return isSaved(dot);
}

export function removeSaved(dot) {
  write(getSaved().filter((d) => d !== Number(dot)));
  setWatch(getWatch());
}

export function clearSaved() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(WKEY); } catch { /* nothing to do */ }
}

const ymd = (s) => Number(String(s || '').slice(0, 10).replace(/-/g, '')) || 0;

/**
 * The facts the watchlist follows, as a small object (about 150 bytes stored). c: a decoded carrier record or
 * null (not in this data); meta: meta.json; grant: activeSince() of company-modal.js when the insurance file was
 * read ({ since, reinstated }), else undefined (then `g` is left out and never compared).
 *   d data date, n name, st state, x 1 when not in our data
 *   a 1 when any operating authority is active, k its dockets, p the effective date of a suspension notice
 *   g the latest grant or reinstatement of the active authority, gr 1 when that was a reinstatement
 *   i 1 insurance (liability or bond) on file for an active authority that needs one, 0 none on file
 *   o date of an out-of-service order in effect, r safety rating letter and rd its date, b 1 safety badge
 *   n2 inspections, l last inspection, vi vo di do vehicle and driver inspections and out-of-service counts, pu trucks
 */
export function snapOf(c, meta, grant) {
  const d = ymd(meta.builtAt);
  if (!c) return { d, x: 1 };
  const act = (c.auth || []).filter(isActive);
  const need = act.filter((a) => a.bipdReq > 0 || a.bondReq);
  const susp = act.find((a) => a.susp);
  const i = c.insp || {};
  const s = {
    d, n: String(c.dba || c.name || '').slice(0, 80), st: c.st || '',
    a: act.length ? 1 : 0, k: act.map((a) => a.docket).join(' '),
    o: c.oos ? ymd(c.oos.date) : 0, r: c.rating || '', rd: ymd(c.ratingDate),
    b: carrierBadge(c, meta) ? 1 : 0,
    n2: i.n || 0, l: ymd(i.last), vi: i.vi || 0, vo: i.vo || 0, di: i.di || 0, do: i.do || 0, pu: c.pu || 0,
  };
  if (need.length) s.i = need.some((a) => a.bipdFile > 0 || a.bondFile) ? 1 : 0;
  if (susp) s.p = ymd(susp.susp.effective);
  if (grant?.since) { s.g = ymd(grant.since); if (grant.reinstated) s.gr = 1; }
  return s;
}

/** The list and its snapshots as one object for a JSON file (export). */
export function exportData(now = new Date()) {
  const w = getWatch();
  return { kind: 'dotdecoded-watchlist', v: 1, exported: now.toISOString().slice(0, 10), dots: getSaved(), seen: w.s, current: w.c };
}

// The fields snapOf writes. An imported file is untrusted: only these are kept, strings short, numbers finite.
const SNAP_TEXT = { n: 80, st: 2, k: 200, r: 1 };
const SNAP_NUM = ['d', 'x', 'a', 'p', 'g', 'gr', 'i', 'o', 'rd', 'b', 'n2', 'l', 'vi', 'vo', 'di', 'do', 'pu'];
/** A snapshot from an imported file, cut down to snapOf's fields, or null when it is not one. */
export function snapFromFile(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x) || !Number.isInteger(x.d)) return null;
  const s = {};
  for (const [k, max] of Object.entries(SNAP_TEXT)) if (typeof x[k] === 'string') s[k] = x[k].slice(0, max);
  for (const k of SNAP_NUM) if (Number.isFinite(x[k])) s[k] = x[k];
  return s;
}

/**
 * Merges a file made by exportData (or a plain array of USDOT numbers) into the list: companies already on it
 * keep their own snapshots, new ones come after them, up to MAX. Returns { added, already, over } or null when
 * the file is not a watchlist.
 */
export function importData(obj) {
  const raw = Array.isArray(obj) ? obj : obj && obj.kind === 'dotdecoded-watchlist' ? obj.dots : null;
  if (!Array.isArray(raw)) return null;
  const list = getSaved();
  const have = new Set(list);
  const incoming = clean(raw);
  const fresh = incoming.filter((d) => !have.has(d));
  const room = Math.max(0, MAX - list.length);
  const add = fresh.slice(0, room);
  if (!write([...list, ...add])) return null;
  const w = getWatch();
  for (const d of add) {
    const s = snapFromFile(obj.seen?.[d]), c = snapFromFile(obj.current?.[d]);
    if (s) w.s[d] = s;
    if (c) w.c[d] = c;
  }
  setWatch(w);
  return { added: add.length, already: incoming.length - fresh.length, over: fresh.length - add.length };
}
