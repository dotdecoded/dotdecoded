/**
 * Insurance on file and insurance history (ROADMAP #18, since 2026-12-16), from FMCSA's Motus files on
 * data.transportation.gov:
 *   insurance   6w58-hmdi  Motus Complete Insur - All With History: every active or pending insurance
 *                          filing (about 489,000), with insurer, type, coverage and effective date.
 *   insHistory  8smm-x75n  Motus Complete InsHist - All With History: every earlier filing (7.8 million
 *                          rows) with how it ended (CANCEL, TERM/REPL = replaced by a new filing, NAMECHG =
 *                          name change) and the date it ended. Only rows that ended on or after the start
 *                          of the 24-month window are fetched (about 880,000 on 2026-12-16).
 * Both carry a USDOT number and a docket, no state, so they are pulled whole in the `global` phase
 * (fetchInsurance) and mapped to each place's carriers in the `state` phase (insuranceIndex +
 * buildInsurance), by USDOT number, and by docket for rows without one. A one-shot build runs the same
 * calls, so staged and one-shot output stay identical. FMCSA labels both "Complete" files a validation
 * copy, not an official production publication (the source line on the pages says so); the official
 * Insur/InsHist twins (c5y8-a4uz, 3uet-3z4i) hold only the Motus-era subset so far.
 *
 * What is kept per carrier (scripts write it, assets/js/datalayout-insurance.js packs it): every filing on
 * file; ended filings newest first, INS_SHOW per docket plus any whose end date is still ahead; counts of
 * every filing that ended in the 24 months up to the data date, by how it ended. Facts only: the files do
 * not say who ended a filing or why, and the pages do not guess.
 *
 * Privacy: only the columns in the SELECT lists are requested (never policy numbers); build-data's soda()
 * checks every response against its forbidden-column list. Insurer names are companies, shown as
 * published.
 */
import { normDocket } from './authority.mjs';
import { INS_SHOW } from '../assets/js/datalayout-insurance.js';
import { MOTUS_TYPES } from '../assets/js/datalayout.js';

export const INS_SOURCES = {
  insurance: { id: '6w58-hmdi', name: 'FMCSA Motus Complete Insur (all with history)' },
  insHistory: { id: '8smm-x75n', name: 'FMCSA Motus Complete InsHist (all with history)' },
};

const CUR_SELECT = ['docket_number', 'usdot_number', 'ins_type_code', 'ins_class_code', 'max_cov_amount', 'effective_date', 'insurance_company_name'];
const HIST_SELECT = ['docket_number', 'usdot_number', 'filing_status_reason', 'ins_type_code', 'ins_type_desc', 'ins_class_code',
  'max_cov_amount', 'effective_date', 'cancl_effective_date', 'insurance_company_name'];

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const ymd8 = (s) => { const d = String(s || '').replace(/\D/g, '').slice(0, 8); return d.length === 8 ? d : ''; };
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const TYPES = ['liability', 'cargo', 'bond', 'trust', 'other'];
const REASONS = ['cancel', 'replaced', 'namechange', 'other'];

/** Type index (TYPES) from the type code, or from the description where the code is blank ("BIPD CANCELLATION"). */
export function insTypeOf(code, desc) {
  const c = clean(code);
  if (c === '1') return 0;
  if (c === '2') return 1;
  if (c === '3') return 2;
  if (c === '4') return 3;
  const d = clean(desc).toUpperCase();
  return /^BIPD/.test(d) ? 0 : /^CARGO/.test(d) ? 1 : /^SURETY/.test(d) ? 2 : /^TRUST/.test(d) ? 3 : 4;
}
/** Reason index (REASONS) from filing_status_reason. */
export function insReasonOf(s) {
  const r = clean(s).toUpperCase();
  return r === 'CANCEL' || r === 'TERM/CANCL' ? 0 : r === 'TERM/REPL' ? 1 : r === 'NAMECHG' ? 2 : 3;
}

const cmp = (a, b) => {
  for (let i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; }
  return 0;
};

/**
 * Global phase. Both files as compact rows, with insurer names in one sorted table (so the output does
 * not depend on the order Socrata returns rows in), exact duplicate rows dropped (counted in `dropped`):
 *   cur  [docket, usdot, type, excess, insurer, amount, eff]
 *   hist [docket, usdot, reason, type, excess, insurer, amount, eff, end]
 * soda(id, params, label, map) applies map to every row as pages arrive (null drops it), so the
 * 880,000 history rows are never all held as full objects.
 */
export async function fetchInsurance(soda, since) {
  const names = new Map();
  const nameIx = (s) => { const n = clean(s); if (!names.has(n)) names.set(n, names.size); return names.get(n); };
  const excess = (c) => (clean(c).toUpperCase() === 'E' ? 1 : 0);
  const cur = await soda(INS_SOURCES.insurance.id, { $select: CUR_SELECT.join(',') }, 'Motus insurance on file', (r) => {
    const docket = normDocket(r.docket_number), dot = num(r.usdot_number);
    if (!docket && !dot) return null;
    return [docket, dot, insTypeOf(r.ins_type_code), excess(r.ins_class_code), nameIx(r.insurance_company_name), Math.round(num(r.max_cov_amount)), ymd8(r.effective_date)];
  });
  const hist = await soda(INS_SOURCES.insHistory.id, {
    $select: HIST_SELECT.join(','), $where: `cancl_effective_date >= '${since}'`,
  }, 'Motus insurance history', (r) => {
    const docket = normDocket(r.docket_number), dot = num(r.usdot_number), end = ymd8(r.cancl_effective_date);
    if ((!docket && !dot) || !end || end < since) return null;
    return [docket, dot, insReasonOf(r.filing_status_reason), insTypeOf(r.ins_type_code, r.ins_type_desc), excess(r.ins_class_code),
      nameIx(r.insurance_company_name), Math.round(num(r.max_cov_amount)), ymd8(r.effective_date), end];
  });
  const insurers = [...names.keys()].sort();
  const to = new Map(insurers.map((n, i) => [names.get(n), i]));
  for (const r of cur) r[4] = to.get(r[4]);
  for (const r of hist) r[5] = to.get(r[5]);
  // Both files list some filings twice, word for word (other row id, same policy: about 4% on 2026-12-16).
  // Identical rows are one filing; counting them twice would double a company's cancellations.
  const uniq = (rows) => rows.sort(cmp).filter((r, i) => i === 0 || cmp(r, rows[i - 1]) !== 0);
  const dup = { cur: cur.length, hist: hist.length };
  const curU = uniq(cur), histU = uniq(hist);
  return { since, insurers, cur: curU, hist: histU, dropped: { cur: dup.cur - curU.length, hist: dup.hist - histU.length } };
}

/** State phase, once per process: rows by USDOT number, and by docket for rows that have no USDOT number. */
export function insuranceIndex(ins) {
  const byDot = new Map(), byDocket = new Map();
  const add = (r, k) => {
    const [map, key] = r[1] ? [byDot, r[1]] : [byDocket, r[0]];
    let e = map.get(key);
    if (!e) map.set(key, (e = { cur: [], hist: [] }));
    e[k].push(r);
  };
  for (const r of ins.cur) add(r, 'cur');
  for (const r of ins.hist) add(r, 'hist');
  // Authority grant dates (authority.mjs fetchGrants, stored beside the insurance rows since 2026-12-16;
  // an older global part has none): docket -> [[usdot, type, date]].
  const grants = new Map();
  // Since 2026-12-18 a grant may also carry the latest date it became active again and whether that was a
  // reinstatement ([docket, dot, type, first, again, reinstated]).
  for (const [docket, dot, type, date, again, re] of ins.grants || []) { if (!grants.has(docket)) grants.set(docket, []); grants.get(docket).push([dot, type, date, again, re]); }
  return { insurers: ins.insurers, byDot, byDocket, grants };
}

/**
 * One carrier's record ({ dockets }) or null when no filing is on file and none ended since `since`.
 * dot: the carrier's USDOT number; dockets: its authority dockets (normalized), in the order the page
 * lists them; asOf: the data date and since: the start of the 24 months before it (YYYYMMDD).
 * Filings ended after asOf (an announced end date) are kept apart from the counts, which cover the 24
 * months up to the data date.
 */
export function buildInsurance(index, dot, dockets, asOf, since) {
  const cur = [], hist = [];
  const take = (e) => { if (e) { cur.push(...e.cur); hist.push(...e.hist); } };
  take(index.byDot.get(dot));
  for (const d of new Set(dockets)) take(index.byDocket.get(d));
  const ended = hist.filter((r) => r[8] >= since);
  if (!cur.length && !ended.length) return null;
  const name = (i) => index.insurers[i] ?? '';
  const by = new Map();
  const slot = (d) => { let s = by.get(d); if (!s) by.set(d, (s = { docket: d, cur: [], ev: [], counts: {} })); return s; };
  for (const r of cur) slot(r[0]).cur.push({ type: TYPES[r[2]], excess: !!r[3], insurer: name(r[4]), amount: r[5], eff: r[6] });
  for (const r of ended) slot(r[0]).ev.push({ reason: REASONS[r[2]], type: TYPES[r[3]], excess: !!r[4], insurer: name(r[5]), amount: r[6], eff: r[7], end: r[8] });
  const order = [...new Set(dockets)];
  const rank = (d) => { const i = order.indexOf(d); return i < 0 ? order.length : i; };
  const out = [...by.values()].sort((a, b) => rank(a.docket) - rank(b.docket) || (a.docket < b.docket ? -1 : a.docket > b.docket ? 1 : 0));
  for (const d of out) {
    d.cur.sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || cmp([b.eff], [a.eff]) || cmp([a.insurer, a.amount], [b.insurer, b.amount]));
    d.ev.sort((a, b) => cmp([b.end, b.eff], [a.end, a.eff]) || TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || REASONS.indexOf(a.reason) - REASONS.indexOf(b.reason) || cmp([a.insurer, a.amount], [b.insurer, b.amount]));
    const ahead = d.ev.filter((e) => e.end > asOf), past = d.ev.filter((e) => e.end <= asOf);
    for (const e of past) d.counts[e.reason] = (d.counts[e.reason] || 0) + 1;
    d.ev = [...ahead, ...past.slice(0, INS_SHOW)];
    // When each authority on this docket was first granted, where AuthHist has it (only on dockets that
    // already have a filing here, so no carrier gets a record for its grant dates alone).
    const g = (index.grants?.get(d.docket) || []).filter(([gd]) => !gd || gd === dot)
      .map(([, t, date, again, re]) => ({ type: typeof t === 'number' ? MOTUS_TYPES[t] || String(t) : t, date, ...(again ? { again, reinstated: !!re } : {}) }))
      .sort((a, b) => typeRank(a.type) - typeRank(b.type) || cmp([a.type, a.date], [b.type, b.date]));
    if (g.length) d.granted = g;
  }
  return { dockets: out };
}

const typeRank = (t) => { const i = MOTUS_TYPES.indexOf(t); return i < 0 ? MOTUS_TYPES.length : i; };

/** YYYYMMDD of the same day 24 months before (Feb 29 -> Feb 28). */
export function monthsBefore(asOf, months = 24) {
  const y = Number(asOf.slice(0, 4)), m = Number(asOf.slice(4, 6)) - 1, d = Number(asOf.slice(6, 8));
  const t = new Date(Date.UTC(y, m - months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10).replace(/-/g, '');
}
