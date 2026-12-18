/**
 * Operating authority and insurance from FMCSA's Motus files (data.transportation.gov), since 2026-12-16.
 * Replaces the legacy licensing file `6eyk-hxee` ("Carrier - All With History"), which FMCSA stopped
 * updating on 2026-05-14 when registration moved to Motus.
 *
 * Sources (same columns and values; checked 2026-12-16 on VT, GA and TX, see docs/ROADMAP.md):
 *   authority    inys-ebih  Motus Carrier - All With History: FMCSA's official production file. It
 *                           holds only part of the registry so far (VT: 181 of about 1,900 USDOT numbers),
 *                           so it is preferred where it has a row and never used alone.
 *   motus        b7hi-urve  Motus Complete Carrier - All With History: every carrier, broker and freight
 *                           forwarder, migrated legacy records included, updated daily. FMCSA labels it a
 *                           validation copy, not an official production publication; where both files have
 *                           a USDOT number they agree on 99.7% of them (the rest: one day apart).
 *   suspensions  nnvr-vhtn  Motus Complete RevokeSuspend - All With History: suspension notices since
 *                           2026-05-18. Only notices still pending (effective after the data date) are kept.
 *   authHist     p9yb-q9bt  Motus Complete AuthHist - All With History: every status change of every
 *                           authority (status, FMCSA's reason, status_change_date), no state column. Only
 *                           the changes of the 7 days to the data date are read, for the "went inactive
 *                           this week" posts (ROADMAP #21; fetchAuthChanges / revokedForPlace below).
 *
 * Phases (build-data.mjs BUILD_PHASE): fetchSuspensions() and fetchAuthChanges() run once in `global` (no
 * state column in those files); revokedForPlace() joins the week's changes to each place's census by USDOT
 * number in `state`; fetchStateAuthority() and buildAuthority() run per place in `state`. A one-shot build runs the
 * same calls in the same order, so staged and one-shot output stay identical.
 *
 * Privacy: only the columns in SELECT are ever requested (no names, addresses, phones or policy numbers);
 * build-data's soda() also checks every response against its forbidden-column list.
 */
import { motusAuthEntry, MOTUS_TYPES } from '../assets/js/datalayout.js';

export const AUTH_SOURCES = {
  authority: { id: 'inys-ebih', name: 'FMCSA Motus Carrier (all with history)' },
  motus: { id: 'b7hi-urve', name: 'FMCSA Motus Complete Carrier (all with history)' },
  suspensions: { id: 'nnvr-vhtn', name: 'FMCSA Motus Complete RevokeSuspend (all with history)' },
  authHist: { id: 'p9yb-q9bt', name: 'FMCSA Motus Complete AuthHist (all with history)' },
};

const SELECT = ['docket_number', 'usdot_number', 'op_auth_type', 'op_auth_status',
  'min_cov_amount', 'bipd_file', 'cargo_req', 'cargo_file', 'bond_req', 'bond_file'];
const SUSP_SELECT = ['docket_number', 'usdot_number', 'op_auth_type', 'order1_serve_date', 'order1_effective_date'];
const SUSP_TYPE = 'Operating Authority Involuntary Suspension Notice';
const STATUSES = new Set(['Active', 'Inactive', 'Pending', 'Withdrawn']);

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const yes = (v) => { const s = String(v ?? '').toLowerCase(); return s === 'true' || s === 'y'; };
/** "MC-001221486" and "MC1221486" are the same docket (the suspension file writes a hyphen). */
export const normDocket = (d) => String(d || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z]+)0+(?=\d)/, '$1');
const ymd8 = (s) => String(s || '').replace(/\D/g, '').slice(0, 8);

/**
 * Global phase: involuntary suspension notices whose effective date is after the data date (asOf,
 * YYYYMMDD). Returns compact rows [docket, usdot, type, served, effective], sorted so the output does not
 * depend on the order Socrata returns them in.
 */
export async function fetchSuspensions(soda, asOf) {
  const rows = await soda(AUTH_SOURCES.suspensions.id, {
    $select: SUSP_SELECT.join(','),
    $where: `order1_type_desc='${SUSP_TYPE}' AND order1_effective_date > '${asOf}'`,
  }, 'Motus suspension notices (pending)');
  return rows.map((r) => [normDocket(r.docket_number), num(r.usdot_number), r.op_auth_type || '', ymd8(r.order1_serve_date), ymd8(r.order1_effective_date)])
    .filter((r) => r[0] && r[4] > asOf)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || (a[3] < b[3] ? -1 : 1));
}

/** State phase: every Motus row whose business address is in the place, from both carrier files. */
export async function fetchStateAuthority(soda, st) {
  const where = `bus_state_code='${st}'`;
  const official = await soda(AUTH_SOURCES.authority.id, { $select: SELECT.join(','), $where: where }, `${st} Motus carrier (official)`);
  const complete = await soda(AUTH_SOURCES.motus.id, { $select: SELECT.join(','), $where: where }, `${st} Motus carrier (complete)`);
  return { official, complete };
}

/**
 * Rows -> Map(usdot -> [auth entries]), one entry per docket, plus counts for build.json.
 * For each docket and authority type the official file's row wins; the complete file fills the rest.
 * suspensions: the global part's rows; a notice is attached to a docket while one of its authorities of
 * that type is active.
 */
export function buildAuthority({ official, complete }, suspensions = []) {
  const stats = { officialRows: official.length, completeRows: complete.length, fromOfficial: 0, fromComplete: 0, unknownStatus: {}, suspended: 0 };
  const byKey = new Map(); // `${dot}|${docket}|${type}` -> [row, src]
  for (const [rows, src] of [[official, 'official'], [complete, 'complete']]) {
    for (const r of rows) {
      const dot = num(r.usdot_number), docket = normDocket(r.docket_number);
      if (!dot || !docket || !r.op_auth_type) continue;
      const key = `${dot}|${docket}|${r.op_auth_type}`;
      if (!byKey.has(key)) byKey.set(key, [r, src]);
    }
  }
  const pend = new Map(); // docket -> notices
  for (const s of suspensions) { if (!pend.has(s[0])) pend.set(s[0], []); pend.get(s[0]).push(s); }

  const dockets = new Map(); // `${dot}|${docket}` -> { dot, docket, rows }
  for (const [key, [r, src]] of [...byKey].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (src === 'official') stats.fromOfficial++; else stats.fromComplete++;
    if (!STATUSES.has(r.op_auth_status)) stats.unknownStatus[r.op_auth_status || '(blank)'] = (stats.unknownStatus[r.op_auth_status || '(blank)'] || 0) + 1;
    const k = key.split('|').slice(0, 2).join('|');
    if (!dockets.has(k)) dockets.set(k, { dot: num(r.usdot_number), docket: normDocket(r.docket_number), rows: [] });
    dockets.get(k).rows.push(r);
  }

  const byDot = new Map();
  for (const { dot, docket, rows } of dockets.values()) {
    const ops = rows.map((r) => ({ type: r.op_auth_type, status: r.op_auth_status || 'Unknown' }));
    // Amounts are whole dollars in these files (the data dictionary says thousands; the values are not).
    const notice = (pend.get(docket) || [])
      .filter((s) => (!s[1] || s[1] === dot) && ops.some((o) => o.status === 'Active' && (!s[2] || o.type === s[2])))
      .sort((a, b) => (a[3] < b[3] ? 1 : -1))[0];
    if (notice) stats.suspended++;
    const e = motusAuthEntry({
      docket, ops,
      bipdReq: Math.max(0, ...rows.map((r) => num(r.min_cov_amount))),
      bipdFile: Math.max(0, ...rows.map((r) => num(r.bipd_file))),
      cargoReq: rows.some((r) => yes(r.cargo_req)), cargoFile: rows.some((r) => yes(r.cargo_file)),
      bondReq: rows.some((r) => yes(r.bond_req)), bondFile: rows.some((r) => yes(r.bond_file)),
      susp: notice ? { served: notice[3], effective: notice[4] } : null,
    });
    if (!byDot.has(dot)) byDot.set(dot, []);
    byDot.get(dot).push(e);
  }
  // Active dockets first, then by docket, so a company's main authority leads its list.
  for (const list of byDot.values()) list.sort((a, b) => rankOf(b) - rankOf(a) || (a.docket < b.docket ? -1 : 1));
  return { byDot, stats };
}

const rankOf = (e) => (e.ops.some((o) => o.status === 'Active') ? 3 : e.ops.some((o) => o.status === 'Pending') ? 2 : e.ops.some((o) => o.status === 'Inactive') ? 1 : 0);

// ---------------------------------------------------------------- authority that went inactive this week (#21)

const HIST_SELECT = ['docket_number', 'usdot_number', 'op_auth_type', 'op_auth_status', 'reason', 'status_change_date'];
const EMAIL = /[^\s;,()]*@[^\s;,()]*/g;

/**
 * FMCSA's reason text as published, made safe to show: some reasons name the person who filed
 * ("Withdrawn by name@example.com", "Reinstatement application withdrawn by ...; authority restored to its
 * prior status"), so every email-like token is cut with the word "by" before it; internal ticket references
 * ("(MOTUS Issue #220)", "(RP-06)") are dropped; " - " becomes ": " (no dash-like separators on the pages).
 * Nothing else is reworded.
 */
export function cleanReason(s) {
  let t = String(s ?? '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*\((?:MOTUS Issue[^)]*|RP-\d+[^)]*)\)/gi, '');
  t = t.replace(new RegExp(`\\s+by\\s+${EMAIL.source}`, 'gi'), '').replace(EMAIL, '');
  t = t.replace(/\s+[-\u2013\u2014]\s+/g, ': ').replace(/\s+([;,.])/g, '$1').replace(/\s+/g, ' ').trim();
  t = t.replace(/^[;:,.\s]+|[;:,\s]+$/g, '');
  return t ? t[0].toUpperCase() + t.slice(1) : 'No reason given';
}

/**
 * Global phase: every authority status change dated in (from, asOf] (YYYYMMDD, the "new this week" window),
 * reduced to the authorities whose latest change in the window made them Inactive. One authority =
 * USDOT + docket + authority type. When the latest day holds both an Inactive and another status, the order
 * within the day is unknown, so the authority is left out (counted in stats.sameDay, and its USDOT number
 * kept in sameDayDots, one per authority, so each place counts only its own: sameDayForPlace).
 * Returns { from, asOf, reasons: [clean reason text, sorted], sameDayDots, rows: [[usdot, docket, type, date,
 * reasonIndex]] sorted by USDOT, docket, type }, where type is an index into MOTUS_TYPES or the text of a new type.
 */
export async function fetchAuthChanges(soda, from, asOf) {
  const rows = await soda(AUTH_SOURCES.authHist.id, {
    $select: HIST_SELECT.join(','),
    $where: `status_change_date > '${from}' AND status_change_date <= '${asOf}'`,
  }, 'Motus authority history (status changes this week)');
  return inactiveThisWeek(rows, from, asOf);
}

export function inactiveThisWeek(rows, from, asOf) {
  const byKey = new Map();
  for (const r of rows) {
    const dot = num(r.usdot_number), docket = normDocket(r.docket_number), date = ymd8(r.status_change_date);
    if (!dot || !docket || !r.op_auth_type || !(date > from && date <= asOf)) continue;
    const key = `${String(dot).padStart(10, '0')}|${docket}|${r.op_auth_type}`;
    const cur = byKey.get(key);
    if (!cur || date > cur.date) byKey.set(key, { dot, docket, type: r.op_auth_type, date, list: [r] });
    else if (date === cur.date) cur.list.push(r);
  }
  const stats = { changes: rows.length, authorities: byKey.size, inactive: 0, sameDay: 0 };
  const picked = [], sameDayDots = [];
  for (const key of [...byKey.keys()].sort()) {
    const x = byKey.get(key);
    const statuses = new Set(x.list.map((r) => r.op_auth_status));
    if (!statuses.has('Inactive')) continue;
    if (statuses.size > 1) { stats.sameDay++; sameDayDots.push(x.dot); continue; }
    // Several Inactive rows on one day: the first reason in text order, so the pick never depends on row order.
    const reason = x.list.map((r) => cleanReason(r.reason)).sort()[0];
    picked.push([x.dot, x.docket, x.type, x.date, reason]);
  }
  const reasons = [...new Set(picked.map((p) => p[4]))].sort();
  const ri = new Map(reasons.map((t, i) => [t, i]));
  stats.inactive = picked.length;
  return {
    from, asOf, reasons, stats, sameDayDots: sameDayDots.sort((a, b) => a - b),
    rows: picked.map(([dot, docket, type, date, reason]) => { const t = MOTUS_TYPES.indexOf(type); return [dot, docket, t >= 0 ? t : type, date, ri.get(reason)]; }),
  };
}

/**
 * State phase: the week's inactive authorities of the carriers in this place's census (by USDOT number),
 * one row per company: [dot, name, city, latest date, trucks or null, [[docket, type, date, reasonIndex], ...]],
 * newest first, then the most trucks, then USDOT. byDot: USDOT -> { name, city, pu } (pu null when unclear).
 */
export function revokedForPlace(rev, byDot) {
  const per = new Map();
  for (const [dot, docket, type, date, reason] of rev.rows) {
    const c = byDot.get(dot);
    if (!c) continue;
    if (!per.has(dot)) per.set(dot, []);
    per.get(dot).push([docket, type, date, reason]);
  }
  const rows = [...per].map(([dot, auth]) => {
    const c = byDot.get(dot);
    return [dot, c.name, c.city, auth.reduce((m, a) => (a[2] > m ? a[2] : m), ''), c.pu, auth];
  });
  rows.sort((a, b) => (a[3] < b[3] ? 1 : a[3] > b[3] ? -1 : 0) || (b[4] ?? -1) - (a[4] ?? -1) || a[0] - b[0]);
  return rows;
}

/**
 * State phase: how many of the week's same-day authorities (inactive and active again the same day, left
 * out) belong to carriers in this place's census. Owner decision 2026-12-16: companies in no active census
 * are not counted anywhere, so the national figure is the sum of the places'. null for a global part
 * written before sameDayDots existed (the posts then leave the sentence out).
 */
export function sameDayForPlace(rev, byDot) {
  if (!Array.isArray(rev.sameDayDots)) return null;
  return rev.sameDayDots.filter((dot) => byDot.has(dot)).length;
}

// ---------------------------------------------------------------- when each authority was granted (broker check, company pop-up)

const GRANT_SELECT = ['docket_number', 'usdot_number', 'op_auth_type', 'reason', 'status_change_date'];
// Rows that make an authority active: a grant, or a reinstatement after a suspension or revocation. The
// "Reinstated - legacy common/contract authority consolidation corrected (MOTUS Issue #220)" rows are
// FMCSA's own migration fix, not a change for the company, so they do not count.
const GRANT_WHERE = "op_auth_status='Active' AND (upper(reason)='GRANTED' OR (upper(reason) like 'REINSTATED%' AND upper(reason) not like '%CONSOLIDATION%'))";
const grantKind = (reason) => (/^granted$/i.test(reason) ? 'G' : /^reinstated/i.test(reason) && !/consolidation/i.test(reason) ? 'R' : '');

/**
 * Global phase: per authority (USDOT + docket + authority type) in AuthHist `p9yb-q9bt`, the first "Granted"
 * date and, since 2026-12-18, the latest date it became active again (rows with status Active and reason
 * GRANTED/Granted or REINSTATED/Reinstated...: about 440,000, eight pages, one pull a week). Not every
 * authority has a Granted row: migrated legacy histories are incomplete, so a missing date means "not in the
 * record", never "never granted" (an authority with only reinstatements is left out). Returns
 * [[docket, usdot, type, first, again?, reinstated?]] sorted, type an index into MOTUS_TYPES or the text of a
 * new type; `again` (the latest grant or reinstatement after the first grant) and `reinstated` (1 when that
 * row was a reinstatement) only when there is one.
 */
export async function fetchGrants(soda, asOf) {
  const rows = await soda(AUTH_SOURCES.authHist.id, {
    $select: GRANT_SELECT.join(','),
    $where: GRANT_WHERE,
  }, 'Motus authority history (grants)', (r) => [normDocket(r.docket_number), num(r.usdot_number), r.op_auth_type || '', ymd8(r.status_change_date), grantKind(r.reason || '')]);
  return firstGrants(rows, asOf);
}

/**
 * Rows [docket, usdot, type text, date, kind ('G' grant, 'R' reinstatement; missing = 'G')] -> per authority
 * the earliest plausible grant (1935 to asOf) and the latest grant or reinstatement after it, sorted.
 */
export function firstGrants(rows, asOf) {
  const first = new Map(), last = new Map();
  for (const [docket, dot, type, date, kind = 'G'] of rows) {
    if (!docket || !type || !/^\d{8}$/.test(date) || date < '19350101' || date > asOf || (kind !== 'G' && kind !== 'R')) continue;
    const key = `${docket}|${String(dot).padStart(10, '0')}|${type}`;
    if (kind === 'G') { const cur = first.get(key); if (!cur || date < cur[3]) first.set(key, [docket, dot, type, date]); }
    const l = last.get(key);
    // Latest wins; on the same day a reinstatement outranks a grant (a stable, order-free tie break).
    if (!l || date > l[0] || (date === l[0] && kind === 'R')) last.set(key, [date, kind]);
  }
  return [...first.keys()].sort().map((k) => {
    const [docket, dot, type, date] = first.get(k);
    const t = MOTUS_TYPES.indexOf(type);
    const out = [docket, dot, t >= 0 ? t : type, date];
    const [again, kind] = last.get(k);
    if (again > date) out.push(again, kind === 'R' ? 1 : 0);
    return out;
  });
}
