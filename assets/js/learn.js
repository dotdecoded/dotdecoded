// Shared script for the explainer pages (/learn/ and its guides) and the glossary.
// Prose stays in the HTML; live numbers are filled in from data/meta.json (and the state
// files when a page needs rating counts) through data-fill attributes, so no rate is ever
// typed into the text. Elements with data-if stay hidden until their data exists.
import { $$, layout, getMeta, getState, int, pct, date } from './core.js';
import { coveragePhrase } from './coverage.js';

layout('learn');

const fills = $$('[data-fill]');
const show = (key) => $$(`[data-if="${key}"]`).forEach((el) => { el.hidden = false; });

/**
 * Rating counts over every state we cover. Uses meta.states[].ratings when the build puts
 * them there; otherwise reads the state files, but only for a handful of states so phones
 * never download dozens of files for one sentence. Returns null when neither is possible.
 */
async function ratingTotals(m) {
  let list = m.states.map((s) => s.ratings);
  if (list.some((r) => !r)) {
    if (m.states.length > 6) return null;
    list = (await Promise.all(m.states.map((s) => getState(s.st)))).map((s) => s.ratings);
  }
  return list.reduce((t, r) => ({ S: t.S + r.S, C: t.C + r.C, U: t.U + r.U, none: t.none + r.none }), { S: 0, C: 0, U: 0, none: 0 });
}

if (fills.length) {
  (async () => {
    const m = await getMeta();
    const t = m.thresholds;
    const fill = {
      start: date(m.window.start),
      end: date(m.window.end),
      vnat: pct(m.national.vehicleOosRate),
      dnat: pct(m.national.driverOosRate),
      minrate: String(t.minInspForRate),
      mintrend: String(t.minInspForTrend),
      deadband: String(Math.round(t.trendDeadband * 100)),
      scope: coveragePhrase(m.states.map((s) => s.st)),
    };
    const through = m.coverage?.authority?.throughAdded;
    if (through) fill.auththrough = date(String(through).slice(0, 6)); // "May 2026"; HTML keeps "mid-2026" otherwise

    if (fills.some((el) => el.dataset.fill.startsWith('r-'))) {
      const r = await ratingTotals(m).catch(() => null);
      if (r) {
        const total = r.S + r.C + r.U + r.none;
        Object.assign(fill, {
          'r-carriers': int(total), 'r-unrated': int(r.none), 'r-unrated-pct': pct(r.none / total),
          'r-rated': int(r.S + r.C + r.U), 'r-s': int(r.S), 'r-c': int(r.C), 'r-u': int(r.U),
        });
        show('ratings');
      }
    }
    fills.forEach((el) => { if (fill[el.dataset.fill] != null) el.textContent = fill[el.dataset.fill]; });
  })().catch(console.error);
}
