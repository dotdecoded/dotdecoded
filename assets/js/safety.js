// Safety logic shared by the company, check, compare, lookup and list pages: fleet-size typo rule,
// out-of-service verdict, rating and operation labels, and the badge markup. Moved out of core.js so
// pages that never show a carrier (learn, tools, about) don't download it. Code unchanged.
import { esc, pct, plural } from './core.js';

/**
 * Self-reported fleet sizes contain typos (e.g. 100,001 trucks and 4 drivers).
 * Flag sizes that cannot be real so they are not ranked as "biggest". Same rule as badge-rule.js
 * suspectSize (kept here so the many pages that import safety.js do not download badge-rule.js too).
 */
export function suspectSize(pu, drivers, inspections) {
  if (pu >= 100 && pu > 20 * Math.max(drivers, 1)) return true;
  if (pu >= 1000 && !inspections) return true;
  return false;
}

/** Compare an out-of-service rate with the national average. */
export function oosVerdict(oos, insp, national, minInsp = 5) {
  if (!insp || insp < minInsp) {
    return { cls: 'neutral', word: 'Not enough data', text: insp ? `Only ${plural(insp, 'inspection')}, too few to compare.` : 'No inspections in the last 24 months.', rate: null };
  }
  const rate = oos / insp;
  const ratio = national ? rate / national : 1;
  const few = insp < 20 ? ` Based on only ${plural(insp, 'inspection')}, so treat it as a rough signal.` : '';
  if (ratio <= 1) return { cls: 'good', word: 'Better than average', text: `${pct(rate)} put out of service vs ${pct(national)} nationally.${few}`, rate };
  if (ratio <= 1.5) return { cls: 'warn', word: 'Above average', text: `${pct(rate)} put out of service vs ${pct(national)} nationally.${few}`, rate };
  return { cls: 'bad', word: 'Well above average', text: `${pct(rate)} put out of service, ${ratio.toFixed(1)}× the national ${pct(national)}.${few}`, rate };
}

export const RATING = {
  S: { word: 'Satisfactory', cls: 'good' },
  C: { word: 'Conditional', cls: 'warn' },
  U: { word: 'Unsatisfactory', cls: 'bad' },
};
export const OPERATION = { A: 'Interstate', B: 'Intrastate (hazmat)', C: 'Intrastate (non-hazmat)' };

export function badge(cls, text) { return `<span class="badge ${cls}">${esc(text)}</span>`; }
