// Authority that went inactive this week (ROADMAP #21): labels and one table row, the same on the
// pre-rendered posts (scripts/revoked-pages.mjs: /state/<st>/revoked-this-week/, /us/revoked-this-week/)
// and on the rows the national post loads on demand (assets/js/revoked-us.js). Pure module: the caller
// passes esc, nice and int, so the build and the browser cannot drift apart.
// Rows are the data release's states/<ST>-revoked.json rows (cols named in the file: dot, name, city, date,
// powerUnits, auth = [[docket, type, date, reasonIndex], ...]), optionally with the place code in an "st"
// column (the national files states/US-revoked-week*.json). Reasons are FMCSA's text, indexed in the file.
import { MOTUS_TYPES } from './carriercodec.js';

// Short names for MOTUS_TYPES, in the same order (carriercodec.js appends new types, never reorders).
const TYPE_SHORT = ['Property carrier', 'Household goods carrier', 'Passenger carrier', 'Property broker', 'Household goods broker',
  'Freight forwarder', 'Household goods freight forwarder', 'Mexico domiciled property carrier', 'Mexico domiciled private carrier',
  'Mexico domiciled household goods carrier', 'Enterprise property carrier', 'Enterprise household goods carrier', 'Emergency temporary authority'];
export const typeShort = (t) => (typeof t === 'number' ? TYPE_SHORT[t] || MOTUS_TYPES[t] || 'Other authority' : String(t || 'Other authority'));
/** Full FMCSA name of an authority type (index or text). */
export const typeFull = (t) => (typeof t === 'number' ? MOTUS_TYPES[t] || 'Other authority' : String(t || 'Other authority'));
/** True for broker and freight forwarder authorities (not a carrier's authority to haul). */
export const isBrokerType = (t) => /^(Broker|Freight Forwarder)/i.test(typeFull(t));

const cause = (t) => (/insurance|BIPD/i.test(t) && /BOC-3|process agent|filing cancellation/i.test(t) ? 'insurance and process agent'
  : /insurance|BIPD/i.test(t) ? 'insurance' : /BOC-3|process agent/i.test(t) ? 'process agent' : /bond|trust fund/i.test(t) ? 'bond or trust fund' : '');

/** A short label in FMCSA's own words for a reason text: "Involuntary suspension: insurance", "Voluntary suspension", "Revoked". */
export function reasonShort(text) {
  const t = String(text || ''), c = cause(t), with_ = (s) => (c ? `${s}: ${c}` : s);
  if (/^Involuntary Suspension/i.test(t)) return with_('Involuntary suspension');
  if (/^Voluntary Suspension/i.test(t)) return 'Voluntary suspension';
  if (/^Revoked/i.test(t)) return with_('Revoked');
  if (/^Inactivated/i.test(t)) return with_('Inactivated');
  if (/^Out of Service/i.test(t)) return 'Out of service';
  if (/^Bond\/Trust Fund Below Minimum/i.test(t)) return 'Bond or trust fund below minimum';
  if (/^Administrative Correction/i.test(t)) return 'Administrative correction';
  if (/^Transferred/i.test(t)) return 'Transferred';
  if (/^Reinstatement application withdrawn/i.test(t)) return 'Reinstatement application withdrawn';
  return t || 'No reason given';
}

/** Groups for the counts on the posts: involuntary (FMCSA acted: suspension, revocation, inactivation, out of service), voluntary, other. */
export function reasonKind(text) {
  const t = String(text || '');
  if (/^Voluntary Suspension/i.test(t)) return 'voluntary';
  if (/^(Involuntary Suspension|Revoked|Inactivated|Out of Service|Bond\/Trust Fund Below Minimum)/i.test(t)) return 'involuntary';
  return 'other';
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "20261212" -> "Dec 12" */
export const shortDay = (d) => { const s = String(d); return `${MON[Number(s.slice(4, 6)) - 1]} ${Number(s.slice(6, 8))}`; };

/** Header cells; state: add the State column (national post). */
export const revokedHead = (state) => `<th class="l" data-type="num">Effective</th><th class="l">Company</th>${state ? '<th class="l">State</th>' : ''}<th class="l">Authority</th><th class="l">What changed</th><th>Trucks</th>`;

/**
 * r: a row; ix: column name -> index; st: the row's place code; reasons: the file's reason texts;
 * h: { esc, nice, int }; state: write the State column.
 */
export function revokedRow(r, ix, st, reasons, h, state) {
  const { esc, nice, int } = h;
  const auth = r[ix.auth] || [];
  const types = [...new Set(auth.map((a) => typeShort(a[1])))];
  const what = [...new Set(auth.map((a) => reasonShort(reasons[a[3]])))];
  const pu = r[ix.powerUnits];
  return `<tr><td class="l nw" data-sort-value="${r[ix.date]}">${shortDay(r[ix.date])}</td>`
    + `<td class="name"><a rel="nofollow" href="/carrier/?dot=${r[ix.dot]}">${esc(nice(r[ix.name]))}</a><br><small>USDOT ${r[ix.dot]}${r[ix.city] ? `, ${esc(nice(r[ix.city]))}` : ''}</small></td>`
    + (state ? `<td class="l">${esc(st)}</td>` : '')
    + `<td class="l"><small>${types.map(esc).join('<br>')}</small></td>`
    + `<td class="l"><small>${what.map(esc).join('<br>')}</small></td>`
    + `<td>${pu == null ? 'Unclear' : int(pu)}</td></tr>`;
}
