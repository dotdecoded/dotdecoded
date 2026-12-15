// How to name the set of places DOTDecoded covers, from meta.states. Shared by the
// method page, the explainers and the violations pages so all say it the same way, today
// (one state) and after the national switch (every state, DC and territories).
// The names themselves live in states.js (WS1), the one list for the whole site.
import { STATES_50, DC, TERRITORIES, STATE_NAMES, placeName as bareName } from './states.js';

export { STATES_50, DC, TERRITORIES, STATE_NAMES };

// Places whose name takes "the" inside a sentence ("…Wyoming and the U.S. Virgin Islands").
const WITH_THE = new Set(['DC', 'VI', 'MP']);

/**
 * Name for a code. placeName('VI') -> "U.S. Virgin Islands" (labels, breadcrumbs);
 * placeName('VI', { inSentence: true }) -> "the U.S. Virgin Islands" (running text).
 */
export function placeName(st, { inSentence = false } = {}) {
  const name = bareName(st);
  return inSentence && WITH_THE.has(st) ? `the ${name}` : name;
}

const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/** For running text: "Georgia"; "Georgia, Florida and the District of Columbia"; "all 50 states, DC and 5 U.S. territories". */
export function coveragePhrase(codes) {
  const list = [...new Set(codes)];
  if (list.length <= 6) return andList(list.map((c) => placeName(c, { inSentence: true })));
  const states = list.filter((c) => STATES_50[c]).length;
  const parts = [states === 50 ? 'all 50 states' : n(states, 'state', 'states')];
  if (list.includes('DC')) parts.push('DC');
  const terr = list.filter((c) => TERRITORIES[c]).length;
  if (terr) parts.push(n(terr, 'U.S. territory', 'U.S. territories'));
  return andList(parts);
}

/** Full alphabetical list of bare place names, for a "show all" detail. */
export const fullList = (codes) => [...new Set(codes)].map((c) => placeName(c)).sort().join(', ');
