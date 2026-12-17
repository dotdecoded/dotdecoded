// Place-level out-of-service rates (owner 2026-12-17): a state, territory, city, county or category shows a rate,
// or is ranked or compared on one, only with at least PLACE_MIN inspections of that kind (vehicle inspections for
// the vehicle rate, driver inspections for the driver rate). Below that it says "Not enough data" and sorts last
// (sortable.js treats that text as empty). A single company keeps its own minimum (5, meta.thresholds.minInspForRate).
// "States" rankings hold the 50 states and DC; the five territories may sit in tables, labelled, never ranked.
// The national rate is always meta.national (never a sum of places or categories). Shared by build-pages and the
// browser views (state.js, city.js); tests: node scripts/tests/place-rate.test.mjs.
import { TERRITORIES } from './states.js';

export const PLACE_MIN = 100;
export const PLACE_FEW = 'Not enough data';

/** oos / n, or null below PLACE_MIN inspections. */
export const placeRate = (oos, n) => (n >= PLACE_MIN ? oos / n : null);

/** Vehicle and driver out-of-service combined, only when each side has PLACE_MIN inspections. */
export const placeCombined = (x) => (x.vi >= PLACE_MIN && x.di >= PLACE_MIN ? (x.vo + x.do) / (x.vi + x.di) : null);

export const isTerritory = (st) => Object.prototype.hasOwnProperty.call(TERRITORIES, st);

/** True for the 50 states and DC: the only places a "states" ranking ranks. */
export const rankedAsState = (st) => st !== 'US' && !isTerritory(st) && /^[A-Z]{2}$/.test(st);

/** "50 states and DC" (or "12 states") for a list of ranked codes. */
export const statesWord = (sts) => {
  const dc = sts.includes('DC'), n = sts.length - (dc ? 1 : 0);
  return `${n} ${n === 1 ? 'state' : 'states'}${dc ? ' and DC' : ''}`;
};

/** A place-ordered list for a ranked "states" table: states and DC numbered 1.., territories after them, unnumbered. */
export const rankStates = (sts) => {
  let k = 0;
  return [...sts.filter(rankedAsState).map((st) => ({ st, rank: ++k })), ...sts.filter((st) => !rankedAsState(st)).map((st) => ({ st, rank: null }))];
};
