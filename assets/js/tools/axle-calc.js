// Axle weights for a 5-axle tractor-trailer: a guide. Pure functions, no DOM.
// Federal limits: 23 CFR 658.17, read on ecfr.gov on 2026-12-15.
//   (b) 80,000 lb gross (lower where the bridge formula says so; the bridge formula is NOT checked here).
//   (c) 20,000 lb on any one axle.
//   (d) 34,000 lb on a tandem axle.
// The steer axle is a single axle, so the 20,000 lb limit in (c) applies to it. Tire and axle ratings
// and state rules usually set a lower steer limit; this tool does not know those.
// Sliding the trailer tandems: forward moves weight off the drives onto the trailer tandems,
// back moves weight off the trailer tandems onto the drives. Pounds per hole is a rule of thumb
// (plan: about 250 lb per hole, varies by trailer).

export const LIMITS = { single: 20000, tandem: 34000, gross: 80000 };
export const DEFAULT_PER_HOLE = 250;

/** "34,250" -> 34250. Empty -> null. Bad -> NaN. */
export function parseLbs(raw) {
  const s = String(raw ?? '').replace(/[,\s]/g, '').replace(/lbs?$/i, '');
  if (s === '') return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/**
 * steer, drives, trailer: pounds from the scale ticket (drives and trailer are tandem groups).
 * perHole: pounds moved per hole of slide.
 */
export function axles({ steer, drives, trailer, perHole = DEFAULT_PER_HOLE }) {
  if (steer == null || drives == null || trailer == null) return { ok: false, error: 'missing' };
  if (![steer, drives, trailer, perHole].every(Number.isFinite) || perHole <= 0) return { ok: false, error: 'invalid' };
  const gross = steer + drives + trailer;
  const over = {
    steer: Math.max(0, steer - LIMITS.single),     // 658.17(c): the steer is one axle
    drives: Math.max(0, drives - LIMITS.tandem),
    trailer: Math.max(0, trailer - LIMITS.tandem),
    gross: Math.max(0, gross - LIMITS.gross),
  };
  const room = { drives: LIMITS.tandem - drives, trailer: LIMITS.tandem - trailer, gross: LIMITS.gross - gross };

  let slide;
  if (!over.drives && !over.trailer) slide = { action: 'none' };
  else if (over.drives && over.trailer) slide = { action: 'cannot', why: 'both' };
  else {
    const forward = over.drives > 0;                // drives heavy: slide forward
    const need = forward ? over.drives : over.trailer;
    const holes = Math.ceil(need / perHole);
    const moved = holes * perHole;
    const after = forward
      ? { drives: drives - moved, trailer: trailer + moved }
      : { drives: drives + moved, trailer: trailer - moved };
    const fits = after.drives <= LIMITS.tandem && after.trailer <= LIMITS.tandem;
    slide = fits
      ? { action: 'slide', dir: forward ? 'forward' : 'back', holes, moved, after }
      : { action: 'cannot', why: 'no-room', dir: forward ? 'forward' : 'back', holes, moved, after };
  }
  return { ok: true, gross, over, room, slide, grossOver: over.gross > 0 };
}
