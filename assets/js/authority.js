// Operating-authority facts shared by check.js and compare.js.
// Two shapes of c.auth entries:
//   Licensing file (L&I):  { docket, common, contract, broker: 'A'|'I'|'N', appPend, revPend, ... }
//     MC dockets: common/contract = motor-carrier authority. FF dockets: common/contract = freight-forwarder authority.
//   Motus, one row (src 'motus', releases before 2026-12-16): { docket, carrier|broker|forwarder: 'A'|'I'|'N', appPend, revUnknown: 1, src, type, status, ... }
//   Motus, one docket (src 'motus', ops, since 2026-12-16): { docket, carrier?, broker?, forwarder?, appPend, ops: [{ type, status }],
//     susp?: { served, effective } (an involuntary suspension notice not yet in effect), ... } (carriercodec.js motusAuthEntry)
// Motus entries have no common/contract/revPend. revUnknown (old rows) means "we can't say", never "no revocation".

const rank = { A: 2, I: 1 };
const best = (...xs) => xs.reduce((m, s) => ((rank[s] || 0) > (rank[m] || 0) ? s : m), 'N');

/** Normalised kinds of authority on one entry: { carrier, broker, forwarder }, each 'A' | 'I' | 'N'. */
export function kinds(a) {
  if (a.src === 'motus') return { carrier: best(a.carrier), broker: best(a.broker), forwarder: best(a.forwarder) };
  const cc = best(a.common, a.contract);
  const ff = /^FF/i.test(a.docket || '');
  return { carrier: ff ? 'N' : cc, broker: best(a.broker), forwarder: ff ? cc : best(a.forwarder) };
}

/** Any kind of authority on this entry is active. */
export const isActive = (a) => Object.values(kinds(a)).includes('A');

/**
 * Status of one entry:
 *   'active'    any authority active
 *   'pending'   application pending, nothing active
 *   'withdrawn' Motus status 'N' with no application pending: an application that was withdrawn
 *   'inactive'  granted before, not active now (or nothing active for another reason)
 */
export function entryStatus(a) {
  if (isActive(a)) return 'active';
  if (a.appPend) return 'pending';
  const ever = Object.values(kinds(a)).some((s) => s === 'I');
  if (a.src === 'motus' && (a.status === 'N' || !ever)) return 'withdrawn';
  return 'inactive';
}

export const STATUS_BADGE = {
  active: ['good', 'Active'],
  pending: ['warn', 'Application pending'],
  withdrawn: ['neutral', 'Application withdrawn'],
  inactive: ['neutral', 'Not active'],
};

/** "Broker" / "Freight forwarder" when that is all the entry is active for; '' for carriers or nothing active. */
export function nonCarrierKind(a) {
  const k = kinds(a);
  if (k.carrier === 'A') return '';
  if (k.broker === 'A' && k.forwarder === 'A') return 'Broker and freight forwarder';
  if (k.broker === 'A') return 'Broker';
  if (k.forwarder === 'A') return 'Freight forwarder';
  return '';
}

/**
 * Company-level picture from all entries.
 * brokerOnly: active broker and/or forwarder authority, and no motor-carrier authority active or pending
 * (a pending application on an MC docket that isn't itself an active broker counts as pending carrier authority).
 * warnNoActive: the one answer for the "No active operating authority" warning (check, compare, carrier pages):
 *   for-hire company, at least one motor-carrier docket (an MC docket, or a Motus carrier entry),
 *   and no authority of any kind active, pending, or (Motus) withdrawn — withdrawn has its own info note.
 *   Inactive FF-only dockets or no docket at all: no warning.
 */
export function authoritySummary(c) {
  const list = c.auth || [];
  const statuses = list.map(entryStatus);
  const ks = list.map(kinds);
  const carrierActive = ks.some((k) => k.carrier === 'A');
  const carrierPending = list.some((a, i) => a.appPend && ks[i].carrier !== 'A' && ks[i].broker !== 'A' && ks[i].forwarder !== 'A' && !/^FF/i.test(a.docket || ''));
  const brokerActive = ks.some((k) => k.broker === 'A');
  const fwdActive = ks.some((k) => k.forwarder === 'A');
  const carrierDocket = list.some((a) => (a.src === 'motus'
    ? a.carrier === 'A' || a.carrier === 'I' || /carrier/i.test(a.type || '') || (a.ops || []).some((o) => !/^(Broker|Freight Forwarder)/i.test(o.type))
    : /^MC/i.test(a.docket || '')));
  const active = statuses.includes('active'), pending = statuses.includes('pending');
  const withdrawn = statuses.length > 0 && statuses.every((s) => s === 'withdrawn');
  return {
    any: list.length > 0,
    active,
    pending,
    withdrawn,
    carrierDocket,
    warnNoActive: /AUTHORIZED FOR HIRE/.test(c.cls || '') && carrierDocket && !active && !pending && !withdrawn,
    brokerOnly: (brokerActive || fwdActive) && !carrierActive && !carrierPending
      ? (brokerActive && fwdActive ? 'a broker and freight forwarder' : brokerActive ? 'a broker' : 'a freight forwarder')
      : '',
    motus: list.some((a) => a.src === 'motus'),
    // Dockets with an involuntary suspension notice served but not yet in effect (Motus, since 2026-12-16).
    suspended: list.filter((a) => a.susp && isActive(a)),
  };
}

/** One sentence for a pending suspension notice; dates are YYYYMMDD, fmt formats one. Facts only. */
export const suspText = (a, fmt) => `In our data, FMCSA served a notice on ${fmt(a.susp.served)} that this authority will be suspended on ${fmt(a.susp.effective)}. A common cause is cancelled insurance; the company can still file new insurance before that date. Check the live SAFER record for the current status.`;
