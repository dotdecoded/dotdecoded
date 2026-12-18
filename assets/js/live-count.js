// Live estimates ("moving numbers"): counters that start at the latest actual count in FMCSA data and tick
// forward at the recent rate (scripts/estimates.mjs computes the spec at build time; valueAt here is the
// same math as there). Loaded lazily: the home band imports it on idle; any page can mount the compact
// one-line version with mountLiveCounters(el, { compact: true }), which reads assets/live/estimates.json.
// Reduced motion: no ticking every second, the value updates once a minute. Nothing is sent to analytics.
import { asset } from './core.js';

let specP = null;
// Also read by edge-act.js barExtras for the bar's facts (`f`, written in the same file by build-pages).
export const getSpec = () => (specP ||= fetch(asset('/assets/live/estimates.json')).then((r) => {
  if (!r.ok) throw new Error(`estimates ${r.status}`);
  return r.json();
}).catch((e) => { specP = null; throw e; }));

/** Year-to-date value of one counter at a moment (ms). m: { b, y, t, e, r: [[startMs, perDay], ...] }. */
export function valueAt(m, now) {
  const y = new Date(now).getUTCFullYear();
  if (y < m.y || now <= m.t) return m.b;
  const from = Math.max(m.t, Date.UTC(y, 0, 1)), stop = Math.min(now, m.e);
  let v = y === m.y ? m.b : 0;
  m.r.forEach(([s0, perDay], i) => {
    const s = Math.max(s0, from), e = Math.min(i + 1 < m.r.length ? m.r[i + 1][0] : Infinity, stop);
    if (e > s) v += (e - s) / 864e5 * perDay;
  });
  return Math.floor(v);
}

/**
 * Writes the current estimate into el: every [data-id] value, the year label, and the "Estimate now" tag.
 * build-pages also inlines this function and valueAt (copied from this file as text) right after the home
 * band, so the first paint already shows the estimate and a refresh never drops back to the actual.
 */
export function paint(el, spec, now) {
  const nf = new Intl.NumberFormat('en-US'), y = new Date(now).getUTCFullYear();
  for (const m of spec.m) {
    const c = el.querySelector(`[data-id="${m.id}"]`);
    if (!c) continue;
    const v = nf.format(valueAt(m, now));
    if (c.textContent !== v) c.textContent = v;
    const yr = c.parentElement.querySelector('.lc-y');
    if (yr && y > m.y && now > m.t) yr.textContent = String(y);
  }
  for (const b of el.querySelectorAll('.lc-s b')) b.textContent = 'Estimate now';
}

/**
 * Starts the counters in el. Home band: el holds the tiles (values with data-id) and data-spec; the inline
 * copy of paint() has already written the estimate, so this only keeps it moving.
 * compact: el is emptied and gets one line, "<short label> <value>" per counter and a source line, already
 * at the current estimate (never the actual) when it is first shown.
 * Returns a stop function.
 */
export async function mountLiveCounters(el, { compact = false, spec = null } = {}) {
  spec ||= el.dataset.spec ? JSON.parse(el.dataset.spec) : await getSpec();
  if (compact) {
    const frag = document.createDocumentFragment();
    for (const m of spec.m) {
      const s = document.createElement('span'), y = document.createElement('span'), b = document.createElement('b');
      s.className = 'lc1'; y.className = 'lc-y'; y.textContent = m.y; b.dataset.id = m.id;
      // "New trucking companies so far in 2026: 158,237" (crashes: then the fault note).
      s.append(`${m.l} so far in `, y, ': ', b, m.q ? ` (${m.q})` : ''); frag.append(s);
    }
    const a = document.createElement('a');
    a.className = 'lc1 lc-src'; a.href = '/about/#estimates'; a.textContent = `Estimates, ticking at the recent rate. ${spec.src}`;
    frag.append(a);
    paint(frag, spec, Date.now());
    el.replaceChildren(frag);
  }
  const update = () => { if (!document.hidden) paint(el, spec, Date.now()); };
  update();
  const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const id = setInterval(update, slow ? 60000 : 1000);
  return () => clearInterval(id);
}
