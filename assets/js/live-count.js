// Live estimates ("moving numbers"): counters that start at the latest actual count in FMCSA data and tick
// forward at the recent rate (scripts/estimates.mjs computes the spec at build time; valueAt here is the
// same math as there). Loaded lazily: the home band imports it on idle; any page can mount the compact
// one-line version with mountLiveCounters(el, { compact: true }), which reads assets/live/estimates.json.
// Reduced motion: no ticking every second, the value updates once a minute. Nothing is sent to analytics.
import { asset } from './core.js';

const nf = new Intl.NumberFormat('en-US');
let specP = null;
const getSpec = () => (specP ||= fetch(asset('/assets/live/estimates.json')).then((r) => {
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
 * Starts the counters in el. Home band: el holds the tiles (values with data-id) and data-spec.
 * compact: el is emptied and gets one line, "<short label> <value>" per counter and a source line.
 * Returns a stop function.
 */
export async function mountLiveCounters(el, { compact = false, spec = null } = {}) {
  spec ||= el.dataset.spec ? JSON.parse(el.dataset.spec) : await getSpec();
  if (compact) {
    el.textContent = '';
    for (const m of spec.m) {
      const s = document.createElement('span'), y = document.createElement('span'), b = document.createElement('b');
      s.className = 'lc1'; y.className = 'lc-y'; y.textContent = m.y; b.dataset.id = m.id;
      s.append(`${m.s} `, y, ' ', b); el.append(s);
    }
    const a = document.createElement('a');
    a.className = 'lc1 lc-src'; a.href = '/about/#estimates'; a.textContent = `Estimates, ticking at the recent rate. ${spec.src}`;
    el.append(a);
  } else {
    for (const s of el.querySelectorAll('.lc-s b')) s.textContent = 'Estimate now';
  }
  const cells = spec.m.map((m) => [m, el.querySelector(`[data-id="${m.id}"]`), el.querySelector(`[data-id="${m.id}"]`)?.parentElement.querySelector('.lc-y')]).filter((x) => x[1]);
  const update = () => {
    if (document.hidden) return;
    const now = Date.now(), y = new Date(now).getUTCFullYear();
    for (const [m, c, yr] of cells) {
      const v = nf.format(valueAt(m, now));
      if (c.textContent !== v) c.textContent = v;
      if (yr && y > m.y && now > m.t) yr.textContent = String(y);
    }
  };
  update();
  const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const id = setInterval(update, slow ? 60000 : 1000);
  return () => clearInterval(id);
}
