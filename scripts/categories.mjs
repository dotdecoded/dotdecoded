// Trucking by category: carriers, self-reported trucks and drivers, and inspection results per
// cargo family (build-data's CARGO, which includes hazmat and passengers), per operation (interstate,
// intrastate) and per class (for-hire, private). Pure module, used by build-data.mjs (each place's
// `categories` in states/<ST>.json, state phase, so staged and one-shot builds write the same bytes)
// and by build-pages.mjs (sums the places; on a release without `categories` it computes the same
// figures from the carrier shards). A carrier can be in several categories.
//
// Self-reported fleet sizes (MCS-150) contain impossible values: summed as filed, Georgia's carriers
// report 6.1 million trucks and the US 81 million. A carrier's trucks and drivers are counted only when
// both look possible (countable below); the rest are still counted as carriers.

/** Row layout of one category: carriers, carriers whose size is counted, their trucks and drivers, every
 * carrier's trucks as filed, inspections (vehicle, vehicle OOS, driver, driver OOS), then a histogram of trucks per counted carrier (0..HIST_TOP, then more). */
export const HIST_TOP = 10;
export const CAT_COLS = ['carriers', 'counted', 'trucks', 'drivers', 'filed', 'vi', 'vo', 'di', 'do', ...Array.from({ length: HIST_TOP + 2 }, (_, i) => (i > HIST_TOP ? `h${HIST_TOP + 1}+` : `h${i}`))];
const H0 = CAT_COLS.indexOf('h0');

/** The rule for self-reported trucks (pu) and drivers (drv); insp = driver + vehicle inspections in 24 months. */
export const countable = (pu, drv, insp) => !(pu >= 100 && pu > 20 * Math.max(drv, 1)) && !(drv >= 100 && drv > 20 * Math.max(pu, 1))
  && !((pu >= 1000 || drv >= 1000) && !insp);

/** Category ids and labels, in table order: every cargo family, then operation and class. */
export const categoryDefs = (cargo) => [
  ...cargo.map((k) => ({ id: k.slug, label: k.label, group: 'cargo' })),
  { id: 'interstate', label: 'Interstate (crosses state lines)', group: 'op' },
  { id: 'intrastate', label: 'Intrastate only', group: 'op' },
  { id: 'for-hire', label: 'For-hire (hauls for others)', group: 'class' },
  { id: 'private', label: 'Private (own goods or people)', group: 'class' },
];

/** Category ids of a carrier: { op: 'A'|'B'|'C', cls: 'AUTHORIZED FOR HIRE;...', cargo: [slugs] }. */
export function categoriesOf(c) {
  const ids = [...c.cargo];
  if (c.op === 'A') ids.push('interstate'); else if (c.op === 'B' || c.op === 'C') ids.push('intrastate');
  const cls = (c.cls || '').split(';');
  if (cls.some((x) => /^(AUTHORIZED|EXEMPT) FOR HIRE$/.test(x.trim()))) ids.push('for-hire');
  if (cls.some((x) => /^PRIVATE (PROPERTY|PASSENGER)/.test(x.trim()))) ids.push('private');
  return ids;
}

const blank = () => Array(CAT_COLS.length).fill(0);

/** An accumulator: { ids, rows: { all: [...], <id>: [...] } }. */
export const newCategories = (cargo) => ({ ids: categoryDefs(cargo).map((d) => d.id), rows: {} });

/** Add one carrier: pu, drv, insp = { di, do, vi, vo } or null, plus the fields categoriesOf reads. */
export function addCarrier(acc, c) {
  const i = c.insp;
  const ok = countable(c.pu, c.drv, i ? i.di + i.vi : 0);
  for (const id of ['all', ...categoriesOf(c)]) {
    const r = (acc.rows[id] ||= blank());
    r[0]++; r[4] += c.pu;
    if (ok) { r[1]++; r[2] += c.pu; r[3] += c.drv; r[H0 + Math.min(c.pu, HIST_TOP + 1)]++; }
    if (i) { r[5] += i.vi; r[6] += i.vo; r[7] += i.di; r[8] += i.do; }
  }
}

/** The compact form written into states/<ST>.json: { cols, rows: { id: [...] } }, ids in table order. */
export const packCategories = (acc) => ({
  cols: CAT_COLS,
  rows: Object.fromEntries(['all', ...acc.ids].filter((id) => acc.rows[id]).map((id) => [id, acc.rows[id]])),
});

/** Sum packed blocks (one per place) into one. */
export function mergeCategories(blocks) {
  const rows = {};
  for (const b of blocks) {
    if (b.cols.join() !== CAT_COLS.join()) throw new Error('categories: unknown column layout');
    for (const [id, r] of Object.entries(b.rows)) { const t = (rows[id] ||= blank()); r.forEach((v, k) => { t[k] += v; }); }
  }
  return { cols: CAT_COLS, rows };
}

/** Median trucks per counted carrier from the histogram; `${HIST_TOP + 1}+` when it lies above it, null with none counted. */
export function medianTrucks(r) {
  const n = r[1];
  if (!n) return null;
  let seen = 0;
  for (let k = 0; k <= HIST_TOP; k++) { seen += r[H0 + k]; if (seen * 2 >= n) return k; }
  return `${HIST_TOP + 1}+`;
}

/** A packed row as an object. */
export const catRow = (r) => Object.fromEntries(CAT_COLS.slice(0, H0).map((k, i) => [k, r[i]]));

/**
 * The same block computed from the carrier shards (data/carriers/*.json, layout 2 arrays), for releases
 * whose state files have no `categories` yet. About 4 s for the whole country. fields = CARRIER_FIELDS.
 */
export async function categoriesFromShards(dir, cargo, fields) {
  const { readdirSync, readFileSync } = await import('node:fs');
  const at = Object.fromEntries(['op', 'cls', 'pu', 'drv', 'cargo', 'insp'].map((k) => [k, fields.indexOf(k)]));
  const slugs = cargo.map((k) => k.slug);
  const acc = newCategories(cargo);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    for (const r of Object.values(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')))) {
      if (!Array.isArray(r)) return null; // an older layout: not supported
      const m = r[at.cargo] || 0, a = r[at.insp];
      addCarrier(acc, {
        op: r[at.op] || null, cls: r[at.cls] || null, pu: r[at.pu] || 0, drv: r[at.drv] || 0,
        cargo: slugs.filter((_, i) => m & (1 << i)),
        insp: a ? { di: a[2] || 0, do: a[3] || 0, vi: a[4] || 0, vo: a[5] || 0 } : null,
      });
    }
  }
  return packCategories(acc);
}
