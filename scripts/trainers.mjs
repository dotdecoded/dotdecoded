// Companies with their own entry-level driver training (ROADMAP #22), shared by build-schools.mjs (writes the
// provider keys) and build-pages.mjs (matches them to carriers). Pure: no file or network access.
//
// FMCSA's Training Provider Registry list has no USDOT number, so a provider is tied to a carrier only by
// name: the provider's name, cut to its words without company suffixes, must equal a carrier's legal name
// or DBA cut the same way, and exactly one active carrier may have that name (an ambiguous name ties no one).
// The provider file holds a hash of that key, never the name itself: provider names can be a person's name
// (sole proprietors, private-enrollment programs are not listed anywhere on the site), and the pages show only
// the carrier's own census name, which the site already publishes.
import { createHash } from 'node:crypto';
import { normKey } from '../assets/js/datalayout.js';

const SUFFIX = /\b(llc|l l c|inc|incorporated|corp|corporation|co|company|ltd|limited|the|dba|lp|llp|pllc|pc)\b/g;
/** Name -> comparison words ("XPO Logistics Freight, Inc." -> "xpo logistics freight"). */
export const bareName = (s) => normKey(s).replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
/** Name -> key stored in data/schools/providers.json (12 hex of a sha1), or null for a name too short to tie. */
export function trainerKey(s) {
  const b = bareName(s);
  if ((b.match(/[a-z]/g) || []).length < 3) return null;
  return createHash('sha1').update(b).digest('hex').slice(0, 12);
}
/** "Jane Doe DBA Doe Trucking" -> the part after DBA (the business name). */
export const afterDba = (s) => { const parts = String(s || '').split(/\bd\s*\/?\s*b\s*\/?\s*a\b[\s:.,-]*/i); return parts[parts.length - 1].trim() || String(s || ''); };

// Rules for a tie (TRAINER_RULES): a plausible fleet with power units; a carrier under bigFleet power units
// must be based in a state where the provider has a registered in-person or traveling location (or the
// provider trains online only); a big fleet may train in other states than the one it is registered in.
// A one-word name ("Prime", "Calleva") always needs a location in the carrier's own state.
export const TRAINER_RULES = { bigFleet: 100 };

/**
 * providers: { cols, rows } from data/schools/providers.json. carriers: iterable of decoded carriers
 * ({ dot, name, dba, st, pu, drv, insp, ... }). suspect(c): true for a fleet size that cannot be real.
 * Returns { matched: [{ c, p }], stats } where p = { states: [...], pub, priv, f }.
 */
export function matchTrainers(providers, carriers, suspect) {
  const ix = Object.fromEntries(providers.cols.map((c, i) => [c, i]));
  const prov = new Map(providers.rows.map((r) => [r[ix.key], { states: r[ix.states] ? r[ix.states].split(',') : [], pub: r[ix.pub], priv: r[ix.priv], f: r[ix.f] }]));
  const byKey = new Map();
  const words = new Map(); // key -> words in the name (one-word names are the easiest to tie wrongly)
  for (const c of carriers) {
    for (const nm of [c.name, c.dba]) {
      const k = nm && trainerKey(nm);
      if (!k || !prov.has(k)) continue;
      const a = byKey.get(k);
      if (!a) byKey.set(k, [c]); else if (!a.includes(c)) a.push(c);
      words.set(k, bareName(nm).split(' ').length);
    }
  }
  const stats = { providers: prov.size, names: byKey.size, ambiguous: 0, noTrucks: 0, suspect: 0, otherState: 0, matched: 0, twice: 0 };
  const best = new Map(); // dot -> { c, p } (a carrier tied to two providers keeps the one with more locations)
  for (const [k, list] of byKey) {
    if (list.length > 1) { stats.ambiguous++; continue; }
    const c = list[0], p = prov.get(k);
    if (!(c.pu > 0)) { stats.noTrucks++; continue; }
    if (suspect(c)) { stats.suspect++; continue; }
    const near = p.states.includes(c.st);
    if (words.get(k) < 2 ? !near : c.pu < TRAINER_RULES.bigFleet && p.states.length && !near) { stats.otherState++; continue; }
    const had = best.get(c.dot);
    if (had) { stats.twice++; if (had.p.pub + had.p.priv >= p.pub + p.priv) continue; }
    best.set(c.dot, { c, p });
  }
  const matched = [...best.values()];
  stats.matched = matched.length;
  return { matched, stats };
}
