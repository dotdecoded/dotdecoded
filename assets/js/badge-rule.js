// The safety badge rule (owner decision 2026-12-16), in one place for the browser and the build.
// Pure: no imports, no DOM, so scripts/build-pages.mjs (list markers) and the tests import it as well.
// Used by the company view, the company pop-up and quick lookup (company-modal.js), the job-offer check and
// build-pages' list tables. Explained on /about/#badge; change both together.

/** Minimums, the same as the "safest" lists (meta.thresholds.safest when the release has it). */
export const BADGE_MIN = { minPowerUnits: 10, minDriverInsp: 20, minVehicleInsp: 20 };

/** The visible name of the badge. Facts only: never an endorsement, never "safe". */
export const BADGE_TITLE = 'Safety badge: better than national out-of-service rates';

/** The badge itself, one markup everywhere (tables, legend, pop-up, company view, check): a green pill whose
 *  shield icon is a CSS mask in site.css (no SVG in the HTML), the words as text, the rule summary as a title.
 *  Short on purpose: it appears about 25,000 times across the generated posts. */
export const BADGE_PILL = `<b class="sb" title="${BADGE_TITLE}">Safety badge</b>`;

/** The sentence beside the pill (pop-up, company view): what it means and the rule's link. */
export const BADGE_LINE = `${BADGE_PILL} Better than national out-of-service rates. <a href="/about/#badge">The rule</a> (not an FMCSA endorsement).`;

/**
 * Self-reported fleet sizes contain typos (e.g. 100,001 trucks and 4 drivers).
 * Sizes that cannot be real are never ranked, summed or badged.
 */
export function suspectSize(pu, drivers, inspections) {
  if (pu >= 100 && pu > 20 * Math.max(drivers, 1)) return true;
  if (pu >= 1000 && !inspections) return true;
  return false;
}

/**
 * Does a company qualify? f: { pu, drv, di, do, vi, vo, oos (truthy when an out-of-service order is in
 * effect), rating ('S'|'C'|'U'|'' or null) }; national: { vehicleOosRate, driverOosRate } (meta.national).
 * All of: 10+ trucks (a plausible size), 20+ driver and 20+ vehicle inspections in the 24-month window, driver
 * and vehicle out-of-service rates each at or below the national rate, no out-of-service order, not rated
 * Unsatisfactory.
 */
export function badgeQualifies(f, national, min = BADGE_MIN) {
  if (!f || !national) return false;
  const pu = f.pu || 0, drv = f.drv || 0, di = f.di || 0, vi = f.vi || 0;
  if (f.oos || f.rating === 'U') return false;
  if (pu < min.minPowerUnits || di < min.minDriverInsp || vi < min.minVehicleInsp) return false;
  if (suspectSize(pu, drv, di + vi)) return false;
  return (f.do || 0) / di <= national.driverOosRate && (f.vo || 0) / vi <= national.vehicleOosRate;
}

/** The rule for a decoded carrier record (carriercodec.js decodeCarrier) and meta.json. */
export function carrierBadge(c, meta) {
  const i = c?.insp;
  if (!i) return false;
  return badgeQualifies({ pu: c.pu, drv: c.drv, di: i.di, do: i.do, vi: i.vi, vo: i.vo, oos: !!c.oos, rating: c.rating },
    meta.national, meta.thresholds?.safest || BADGE_MIN);
}
