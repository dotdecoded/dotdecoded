// Broker facts for the broker check (/broker-check/). Pure module (no DOM, no fetch): reads the same
// c.auth entries as authority.js, in both shapes (Motus 'M' entries since 2026-12-16, legacy licensing
// entries in older releases). Facts only: what is on file, never a verdict about the company.
// kinds() is the same rule as authority.js kinds(), kept here so the broker check page does not load
// authority.js (page weight); scripts/tests/broker.test.mjs checks the two agree.

const rank = { A: 2, I: 1 };
const best2 = (...xs) => xs.reduce((m, s) => ((rank[s] || 0) > (rank[m] || 0) ? s : m), 'N');
/** { carrier, broker, forwarder }, each 'A' | 'I' | 'N' (FF dockets: common/contract mean forwarder). */
export function kinds(a) {
  if (a.src === 'motus') return { carrier: best2(a.carrier), broker: best2(a.broker), forwarder: best2(a.forwarder) };
  const cc = best2(a.common, a.contract), ff = /^FF/i.test(a.docket || '');
  return { carrier: ff ? 'N' : cc, broker: best2(a.broker), forwarder: ff ? cc : best2(a.forwarder) };
}

const BROKER_OP = /^Broker/i;
const STATUS_ORDER = ['Active', 'Pending', 'Inactive', 'Withdrawn'];

/** Status of the broker authority on one docket: 'Active' | 'Pending' | 'Inactive' | 'Withdrawn' | null (no broker authority on it). */
export function brokerStatus(a) {
  if (Array.isArray(a.ops)) {
    const st = a.ops.filter((o) => BROKER_OP.test(o.type)).map((o) => o.status);
    return STATUS_ORDER.find((s) => st.includes(s)) || (st.length ? 'Inactive' : null);
  }
  const k = kinds(a).broker; // legacy licensing file: 'A' | 'I' | 'N'; its pending flag does not say which kind
  return k === 'A' ? 'Active' : k === 'I' ? 'Inactive' : null;
}

/** Status of motor-carrier authority on one docket, same words; FF dockets and broker-only dockets: null. */
function carrierStatus(a) {
  if (Array.isArray(a.ops)) {
    const st = a.ops.filter((o) => !BROKER_OP.test(o.type) && !/^Freight Forwarder/i.test(o.type)).map((o) => o.status);
    return STATUS_ORDER.find((s) => st.includes(s)) || (st.length ? 'Inactive' : null);
  }
  const k = kinds(a).carrier;
  return k === 'A' ? 'Active' : k === 'I' ? 'Inactive' : null;
}

const best = (list) => STATUS_ORDER.find((s) => list.includes(s)) || null;

/**
 * Everything the broker check shows about one company record.
 *   brokers: dockets with broker authority [{ docket, status, bond: 'filed'|'missing'|'notReq', susp?, revPend }]
 *   broker:  the company's best broker status (Active > Pending > Inactive > Withdrawn) or null for none
 *   carrier: the same for motor-carrier authority (on any docket), carrierDockets lists them
 *   bondMissing: active broker dockets whose bond or trust fund is required but not on file
 *   suspended: broker dockets with a pending involuntary suspension notice ({ served, effective })
 */
export function brokerFacts(c) {
  const auth = c.auth || [];
  const brokers = [], carrierDockets = [];
  for (const a of auth) {
    const bs = brokerStatus(a), cs = carrierStatus(a);
    if (bs) brokers.push({ docket: a.docket, status: bs, bond: a.bondReq ? (a.bondFile ? 'filed' : 'missing') : 'notReq', susp: a.susp || null, revPend: !!a.revPend && !a.revUnknown, entry: a });
    if (cs) carrierDockets.push({ docket: a.docket, status: cs, bipdReq: a.bipdReq || 0, bipdFile: a.bipdFile || 0, entry: a });
  }
  const broker = best(brokers.map((b) => b.status));
  const carrier = best(carrierDockets.map((d) => d.status));
  return {
    brokers,
    broker,
    carrier,
    carrierDockets,
    forwarder: auth.some((a) => kinds(a).forwarder === 'A'),
    bondMissing: brokers.filter((b) => b.status === 'Active' && b.bond === 'missing'),
    suspended: brokers.filter((b) => b.status === 'Active' && b.susp),
    revPend: brokers.filter((b) => b.status === 'Active' && b.revPend),
  };
}

/** One word for analytics and tests: active | pending | inactive | withdrawn | none. */
export const brokerOutcome = (f) => (f.broker ? f.broker.toLowerCase() : 'none');
