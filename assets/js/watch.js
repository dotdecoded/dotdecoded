// Broker watchlist (since 2026-12-18, ideas PDF section 36): what changed between two snapshots of a saved company
// (saved-store.js snapOf), and which data files a check needs. Pure (no DOM, no fetch, no core.js), so
// scripts/tests/watch.test.mjs imports it; only the saved page (saved.js) loads it.
// Wording rule: dated facts from our copy of FMCSA data, never a reason or a verdict ("no longer on file", never
// "lost", "dropped", "unsafe").
import { carrierShardPath } from './carriercodec.js';
import { insurancePath } from './datalayout-insurance.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 20261119 -> "Nov 19, 2026" (same form as core.js date()). */
export const day = (n) => { const s = String(n || ''); return s.length === 8 ? `${MONTHS[+s.slice(4, 6) - 1]} ${+s.slice(6, 8)}, ${s.slice(0, 4)}` : 'n/a'; };
const RATING = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };
const rate = (o, n) => (n >= 5 ? o / n : null);
const pct = (r) => `${(r * 100).toFixed(1)}%`;
const int = (n) => Number(n || 0).toLocaleString('en-US');
/** Rate moves smaller than this (points) are left out: one more inspection moves a small fleet's rate a lot. */
export const RATE_STEP = 0.05;

/**
 * Changes from a (seen) to b (current), most important first: [{ k, t }], t plain text (no HTML, no names).
 * Facts missing on either side (an older snapshot, a release without insurance files) are not compared.
 */
export function diffSnaps(a, b) {
  const out = [];
  if (!a || !b || a.d === b.d && JSON.stringify(a) === JSON.stringify(b)) return out;
  const add = (k, t) => out.push({ k, t });
  if (a.x && b.x) return out;
  if (!a.x && b.x) { add('gone', `No longer in our data as of ${day(b.d)} (the company may have become inactive)`); return out; }
  if (a.x && !b.x) { add('back', `Back in our data as of ${day(b.d)}`); return out; }
  if (!a.o && b.o) add('oos', `New out-of-service order dated ${day(b.o)}`);
  else if (a.o && !b.o) add('oos', 'Out-of-service order no longer in effect in our data');
  else if (a.o && b.o && a.o !== b.o) add('oos', `New out-of-service order dated ${day(b.o)}`);
  if (a.a && !b.a) add('auth', 'Operating authority no longer active');
  else if (!a.a && b.a) add('auth', `Operating authority now active (${b.k})`);
  else if (a.a && b.a) {
    const was = new Set(String(a.k || '').split(' ').filter(Boolean)), now = new Set(String(b.k || '').split(' ').filter(Boolean));
    const gone = [...was].filter((x) => !now.has(x)), fresh = [...now].filter((x) => !was.has(x));
    if (fresh.length) add('auth', `New active authority: ${fresh.join(', ')}`);
    if (gone.length) add('auth', `Authority no longer active: ${gone.join(', ')}`);
  }
  if (b.p && b.p !== a.p) add('susp', `FMCSA served a suspension notice: the authority is to be suspended on ${day(b.p)}`);
  if (a.g && b.g && b.g > a.g) add('grant', `${b.gr ? 'Authority reinstated' : 'Authority granted again'} ${day(b.g)}`);
  if (a.i === 1 && b.i === 0) add('ins', 'Insurance no longer on file for its active authority');
  else if (a.i === 0 && b.i === 1) add('ins', 'Insurance now on file');
  if ((a.r || '') !== (b.r || '')) {
    const w = RATING[b.r], on = b.rd ? ` (rated ${day(b.rd)})` : '';
    add('rating', !b.r ? `Safety rating no longer in our data (was ${RATING[a.r] || a.r})`
      : a.r ? `Safety rating changed from ${RATING[a.r] || a.r} to ${w || b.r}${on}` : `Safety rating now ${w || b.r}${on}, was not rated`);
  }
  if (!a.b && b.b) add('badge', 'Now meets the safety badge rule');
  else if (a.b && !b.b) add('badge', 'No longer meets the safety badge rule');
  if (b.l && b.l > (a.l || 0)) {
    const more = (b.n2 || 0) - (a.n2 || 0);
    add('insp', more > 1 ? `${more} new roadside inspections, latest ${day(b.l)}` : `New roadside inspection ${day(b.l)}`);
  }
  for (const [kind, o, n] of [['vehicle', 'vo', 'vi'], ['driver', 'do', 'di']]) {
    const r0 = rate(a[o] || 0, a[n] || 0), r1 = rate(b[o] || 0, b[n] || 0);
    if (r0 != null && r1 != null && Math.abs(r1 - r0) >= RATE_STEP - 1e-9) {
      add('rate', `Out-of-service rate ${r1 > r0 ? 'rose' : 'fell'} from ${pct(r0)} to ${pct(r1)} (${kind})`);
    }
  }
  const p0 = a.pu || 0, p1 = b.pu || 0;
  if (Math.abs(p1 - p0) >= Math.max(2, 0.2 * Math.max(p0, p1))) add('trucks', `Trucks (self-reported) went from ${int(p0)} to ${int(p1)}`);
  return out;
}

/** Earliest and latest data date over a set of snapshots: { from, to } as YYYYMMDD numbers. */
export function span(snaps) {
  const ds = snaps.filter(Boolean).map((s) => s.d).filter(Boolean);
  return ds.length ? { from: Math.min(...ds), to: Math.max(...ds) } : null;
}

/**
 * Which files a check of these USDOT numbers reads: the carrier files, grouped (several companies often share a
 * file, and each file is read once), and the insurance files (grant dates) for the companies whose last snapshot
 * had active authority or that have none yet. { carriers: [path], insurance: [path] }.
 */
export function planFiles(dots, meta, last = {}) {
  const carriers = new Set(), insurance = new Set();
  for (const d of dots) {
    carriers.add(carrierShardPath(d, meta));
    const p = insurancePath(d, meta);
    if (p && (!last[d] || last[d].a)) insurance.add(p);
  }
  return { carriers: [...carriers], insurance: [...insurance] };
}

/** Runs fn over items with at most n at a time (phones: a few requests in flight, not 300). */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const run = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  return out;
}
