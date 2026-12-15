// Rate per mile. Pure functions, no DOM: the page and the tests both import this.
// Formula from the site plan: real rate = pay / (loaded miles + deadhead miles).

/** "$1,250.50" -> 1250.5. Empty -> null. Not a number -> NaN. */
export function parseNum(raw) {
  const s = String(raw ?? '').replace(/[$,\s]/g, '');
  if (s === '') return null;
  return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : NaN;
}

/**
 * pay: dollars for the load. loaded, deadhead: miles. fuelPrice: dollars per gallon. mpg: miles per gallon.
 * Returns { ok: false, error } or the numbers, unrounded. fuel is null unless both fuel inputs are given.
 */
export function ratePerMile({ pay, loaded, deadhead = 0, fuelPrice = null, mpg = null }) {
  deadhead = deadhead ?? 0;
  if (pay == null || loaded == null) return { ok: false, error: 'missing' };
  if (![pay, loaded, deadhead].every(Number.isFinite) || pay < 0 || deadhead < 0) return { ok: false, error: 'invalid' };
  if (loaded <= 0) return { ok: false, error: 'loaded' };
  const totalMiles = loaded + deadhead;
  const advertised = pay / loaded;
  const real = pay / totalMiles;
  const out = { ok: true, totalMiles, advertised, real, lostPerMile: advertised - real, deadheadShare: deadhead / totalMiles, fuel: null, fuelError: null };
  const anyFuel = fuelPrice != null || mpg != null;
  if (anyFuel) {
    if (fuelPrice == null || mpg == null) out.fuelError = 'missing';
    else if (!Number.isFinite(fuelPrice) || !Number.isFinite(mpg) || fuelPrice < 0 || mpg <= 0) out.fuelError = 'invalid';
    else {
      const perMile = fuelPrice / mpg;
      const total = perMile * totalMiles;
      out.fuel = { perMile, total, gallons: totalMiles / mpg, left: pay - total, leftPerMile: real - perMile };
    }
  }
  return out;
}

export const usd = (n, digits = 2) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
