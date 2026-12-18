// DOTDecoded data layout, insurance part (ROADMAP #18, since 2026-12-16): where a carrier's insurance
// file lives and how it is packed. Pure module (no DOM, no fetch), shared by scripts/build-data.mjs
// (through scripts/insurance.mjs) and the pages. It sits beside datalayout.js, not in it, because the
// company view loads carriercodec.js (through core.js) on its first screen and the insurance card loads later.
//
// Files: data/insurance/<k>.json, k = USDOT % meta.insShards (padded like the MC files), each
//   { v: 1, asOf, since, src: { insurance, insHistory }, ins: [insurer names], c: { "<dot>": packed } }
// A release without meta.insShards has no insurance files: insurancePath() returns null.

import { MOTUS_TYPES } from './carriercodec.js';

const pad = (n, len) => String(n).padStart(len, '0');
const trimZeros = (arr) => { let n = arr.length; while (n && arr[n - 1] === 0) n--; return arr.slice(0, n); };

// Codes are indexes: append new ones, never reorder (old files would decode to the wrong word).
export const INS_TYPES = ['liability', 'cargo', 'bond', 'trust', 'other'];
export const INS_REASONS = ['cancel', 'replaced', 'namechange', 'other'];
/** Ended filings listed per docket (plus every one whose end date is still ahead); counts cover the rest. */
export const INS_SHOW = 5;

/** Path of the insurance file holding a USDOT number, or null for a release without them. */
export function insurancePath(dot, meta) {
  const n = meta && Number.isInteger(meta.insShards) && meta.insShards > 0 ? meta.insShards : 0;
  return n ? `data/insurance/${pad(Number(dot) % n, Math.max(2, String(n - 1).length))}.json` : null;
}

const insType = (p) => Math.max(0, INS_TYPES.indexOf(p.type)) * 2 + (p.excess ? 1 : 0);
const day = (s) => Number(s) || 0; // YYYYMMDD packed as a number (no quotes); 0 = not given
const unday = (n) => (n ? String(n) : '');

/**
 * One carrier's insurance record -> packed. rec: { dockets: [{ docket, cur, ev, counts }] } with
 * cur [{ type, excess, insurer, amount, eff }] (filings on file), ev [{ reason, type, excess, insurer,
 * amount, eff, end }] (ended filings, newest first) and counts { cancel, replaced, namechange, other }
 * (every filing that ended in the 24 months up to the data date, listed or not).
 * intern(name) returns the insurer's index in the file's own name table.
 * Packed docket: [docket, cur?, ev?, counts?] with trailing empties dropped; cur item [t, insurer,
 * amount, eff], ev item [reason, t, insurer, amount, eff, end], t = type index * 2 + excess, dates as
 * YYYYMMDD numbers (0 = not given).
 * Since 2026-12-16 a docket may carry a fifth item, granted: [[authority type, date]] (type an index into
 * MOTUS_TYPES or the text of a new type), when AuthHist has the date each authority was first granted.
 * Readers that predate it ignore it, so the file version stays 1.
 * Since 2026-12-18 a granted item may carry two more numbers, [type, first, again, reinstated]: the latest
 * date the authority became active again after its first grant (a new grant or a reinstatement; reinstated 1)
 * and the file head says `"re":1` (the build fetched reinstatements, so an item without them was not
 * reinstated). Older readers ignore both.
 */
export function encodeInsurance(rec, intern) {
  return rec.dockets.map((d) => {
    const counts = trimZeros(INS_REASONS.map((r) => d.counts?.[r] || 0));
    return trimZeros([
      d.docket,
      d.cur.length ? d.cur.map((p) => [insType(p), intern(p.insurer), p.amount, day(p.eff)]) : 0,
      d.ev.length ? d.ev.map((e) => [Math.max(0, INS_REASONS.indexOf(e.reason)), insType(e), intern(e.insurer), e.amount, day(e.eff), day(e.end)]) : 0,
      counts.length ? counts : 0,
      d.granted?.length ? d.granted.map((g) => { const t = MOTUS_TYPES.indexOf(g.type); return [t >= 0 ? t : g.type, day(g.date), ...(g.again ? [day(g.again), g.reinstated ? 1 : 0] : [])]; }) : 0,
    ]);
  });
}

/**
 * A fetched insurance file + USDOT number -> { asOf, since, src, dockets } (dockets [] when the file
 * lists nothing for that number), or null for a file version this code does not know.
 */
export function insuranceFromFile(json, dot) {
  if (!json || json.v !== 1 || !json.c) return null;
  const name = (i) => json.ins?.[i] ?? '';
  const type = (t) => ({ type: INS_TYPES[t >> 1] || 'other', excess: !!(t & 1) });
  const dockets = (json.c[dot] || []).map(([docket, cur, ev, counts, granted]) => ({
    docket,
    cur: (cur || []).map(([t, i, amount, eff]) => ({ ...type(t), insurer: name(i), amount, eff: unday(eff) })),
    ev: (ev || []).map(([r, t, i, amount, eff, end]) => ({ reason: INS_REASONS[r] || 'other', ...type(t), insurer: name(i), amount, eff: unday(eff), end: unday(end) })),
    counts: Object.fromEntries(INS_REASONS.map((r, k) => [r, (counts || [])[k] || 0])),
    ...(Array.isArray(granted) && granted.length ? { granted: granted.map(([t, d, again, re]) => ({ type: typeof t === 'number' ? MOTUS_TYPES[t] || String(t) : t, date: unday(d), ...(again ? { again: unday(again), reinstated: !!re } : {}) })) } : {}),
  }));
  // re: the file's grants carry reinstatements (since 2026-12-18), so a grant without `again` was active
  // since its first date. Older files only know the first grant.
  return { asOf: json.asOf, since: json.since, src: json.src || {}, dockets, ...(json.re ? { re: 1 } : {}) };
}

/** A record packed with the insurer names in place (the build's spool form; insuranceFileText swaps them for indexes). */
export const packInsurance = (rec) => encodeInsurance(rec, (n) => n);

/**
 * The text of one insurance file from [dot, packInsurance(rec)] pairs: a name table of only the insurers
 * they use, sorted, and the records pointing into it, sorted by USDOT number, so the same records always
 * give the same bytes.
 */
export function insuranceFileText(entries, head) {
  const list = [...entries].sort((a, b) => a[0] - b[0]);
  const names = new Set();
  for (const [, docks] of list) for (const [, cur, ev] of docks) { for (const p of cur || []) names.add(p[1]); for (const e of ev || []) names.add(e[2]); }
  const ins = [...names].sort();
  const at = new Map(ins.map((n, i) => [n, i]));
  // Packed docket [docket, cur, ev, counts] (0 or missing when empty): the insurer is cur item [1], ev item [2].
  const swap = (d) => d.map((x, k) => (k === 1 && x ? x.map((p) => [p[0], at.get(p[1]), ...p.slice(2)])
    : k === 2 && x ? x.map((e) => [e[0], e[1], at.get(e[2]), ...e.slice(3)]) : x));
  const body = list.map(([dot, docks]) => `"${dot}":${JSON.stringify(docks.map(swap))}`).join(',');
  return `{"v":1,"asOf":${JSON.stringify(head.asOf)},"since":${JSON.stringify(head.since)},"src":${JSON.stringify(head.src)},${head.re ? '"re":1,' : ''}"ins":${JSON.stringify(ins)},"c":{${body}}}`;
}
