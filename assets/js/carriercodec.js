// DOTDecoded carrier files: where a carrier and an MC number live, and how carrier records are packed.
// Pure module (no DOM, no fetch). Pages load it through core.js on the first company lookup (company view,
// check, broker check, compare, saved), without datapaths.js: those pages never read a search, state, city
// or ranking path, so they skip its bytes (about 1.9 KB gz, 2026-12-16). Scripts import datalayout.js,
// which re-exports this module and datapaths.js.
//
// Backward compatible: with a meta.json that has no `layout: 2` (the GA-only layout), every
// function returns the old paths and passes old objects through unchanged.

import { slugify } from './slug.js';

export const LAYOUT_VERSION = 2;

const pad = (n, len) => String(n).padStart(len, '0');
const isV2 = (meta) => !!meta && meta.layout === 2 && Number.isInteger(meta.carrierShards);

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

/** The live SAFER snapshot for an MC/MX/FF number. */
export const saferMcUrl = (mc) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=MC_MX&query_string=${mc}`;
/**
 * The one wording for an MC number that is not in our data (owner batch 1, 2026-12-18), in every lookup box
 * (quick lookup, search, company view, job-offer check, broker check, compare). asOf: the formatted data date.
 * Here because every one of them has just loaded this module to look the number up.
 */
export const mcMissingHtml = (mc, asOf) => `No active authority found for MC ${mc} in our data (as of ${asOf}). <a href="${saferMcUrl(mc)}">Check live on FMCSA</a>.`;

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

