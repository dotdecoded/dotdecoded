// Live estimates ("moving numbers", owner 2026-12-16): counters on the home page that start from the latest
// actual count in the data and tick forward at a rate computed from recent real data, plus the check of each
// earlier estimate against the data that arrived later. CLAUDE.md "Live estimates" has the method.
//
// Used by build-pages.mjs (home band, /about/#estimates table, assets/live/estimates.json) and
// build-history.mjs (stores each build's estimate and the check of the previous one in history/<week>.json).
// Everything below the loader is pure (tests: scripts/tests/estimates.test.mjs).
//
// Metrics:
//   newCo   new registrations of companies still in the active census, by the census "added" date (carrier
//           shards). Rate: the last 13 weeks. The newest NEW_LAG_DAYS days are still being filled in by FMCSA,
//           so the actual stops before them.
//   insp    roadside inspections, oos inspections that put a driver or vehicle out of service, crash  reportable
//           crashes: the monthly series of states/<ST>.json (by the company's home state), summed over every
//           place. Complete months only (crashes: the last CRASH_LAG months are still being reported). Rate for
//           a month ahead: the same month a year earlier times the trend (last 3 complete months against the
//           same 3 months a year earlier).
import fs from 'node:fs';
import path from 'node:path';

export const DAY = 864e5;
export const RATE_DAYS = 91;      // newCo: 13 weeks
export const NEW_LAG_DAYS = 2;    // newCo: the census fills the newest days in late
export const TREND_MONTHS = 3;
export const CRASH_LAG = 2;       // same as LAG_MONTHS in crash-pages.mjs
export const HORIZON_DAYS = 60;   // after this long past the data date the counters stop ticking (stale data)
export const MONTHLY = [
  { id: 'insp', key: 'n', lag: 0 },
  { id: 'oos', key: 'oos', lag: 0 },
  { id: 'crash', key: 'crashes', lag: CRASH_LAG },
];
export const LABELS = {
  newCo: { label: 'New trucking companies', short: 'New companies', note: 'Still on FMCSA\u2019s active list, by registration date.' },
  insp: { label: 'Roadside inspections', short: 'Inspections', note: 'By the company\u2019s home state.' },
  oos: { label: 'Out-of-service inspections', short: 'Out of service', note: 'Inspections that put a driver or truck out of service.' },
  crash: { label: 'Truck and bus crashes', short: 'Crashes', note: 'Reported crashes. Crash reports do not show who was at fault.' },
};

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(`${String(d).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')}T00:00:00Z`);
const monthStart = (ym) => Date.parse(`${ym}-01T00:00:00Z`);
const addMonths = (ym, k) => { const d = new Date(monthStart(ym)); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const daysIn = (ym) => (monthStart(addMonths(ym, 1)) - monthStart(ym)) / DAY;

/**
 * Reads what the estimates need from a built data folder: { builtAt, months, monthly: { insp: [..24], ... },
 * added: { YYYYMMDD: count } (active carriers by added date, from the start of the year before the data date) }.
 */
export function estimateInputs(dataDir, CARRIER_FIELDS) {
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  const meta = read(path.join(dataDir, 'meta.json'));
  const months = meta.window.months;
  const monthly = Object.fromEntries(MONTHLY.map((m) => [m.id, months.map(() => 0)]));
  let withMonthly = 0;
  for (const { st } of meta.states) {
    const f = path.join(dataDir, 'states', `${st}.json`);
    if (!fs.existsSync(f)) continue;
    const s = read(f);
    if (!Array.isArray(s.monthly) || s.monthly.length !== months.length) continue;
    withMonthly++;
    s.monthly.forEach((x, i) => { for (const m of MONTHLY) monthly[m.id][i] += x[m.key] || 0; });
  }
  const added = {};
  const dir = path.join(dataDir, 'carriers');
  const ai = CARRIER_FIELDS.indexOf('added');
  const since = `${Number(meta.builtAt.slice(0, 4)) - 1}0101`;
  let shards = 0;
  if (meta.layout === 2 && ai >= 0 && fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
      shards++;
      for (const r of Object.values(read(path.join(dir, f)))) {
        const a = Array.isArray(r) && ai < r.length ? String(r[ai] || '') : '';
        if (a >= since && /^\d{8}$/.test(a)) added[a] = (added[a] || 0) + 1;
      }
    }
  }
  return { builtAt: meta.builtAt, months, monthly: withMonthly ? monthly : null, added: shards ? added : null };
}

/** Rate segments [[startMs, perDay], ...] -> count between two moments (linear inside each segment). */
export function integrate(seg, from, to, end = Infinity) {
  let v = 0;
  const stop = Math.min(to, end);
  for (let i = 0; i < seg.length; i++) {
    const s = Math.max(seg[i][0], from), e = Math.min(i + 1 < seg.length ? seg[i + 1][0] : Infinity, stop);
    if (e > s) v += (e - s) / DAY * seg[i][1];
  }
  return v;
}

/** The counter value at a moment: the year-to-date actual (its year only) plus the estimate since then. Same math as assets/js/live-count.js. */
export function valueAt(m, now) {
  const y = new Date(now).getUTCFullYear();
  if (y < m.y || now <= m.t) return m.b;
  return Math.floor((y === m.y ? m.b : 0) + integrate(m.r, Math.max(m.t, Date.UTC(y, 0, 1)), now, m.e));
}

/** New registrations: actual through the data date minus NEW_LAG_DAYS, rate over the RATE_DAYS before it. */
export function newCoEstimate(inp) {
  if (!inp.added) return null;
  const built = Date.parse(inp.builtAt);
  const anchor = dayMs(inp.builtAt.slice(0, 10)) - NEW_LAG_DAYS * DAY; // first day NOT counted
  const last = ymd(anchor - DAY).replace(/-/g, '');
  const year = last.slice(0, 4), first = ymd(anchor - RATE_DAYS * DAY).replace(/-/g, '');
  let b = 0, recent = 0;
  for (const [d, c] of Object.entries(inp.added)) {
    if (d > last) continue;
    if (d.startsWith(year)) b += c;
    if (d >= first) recent += c;
  }
  const perDay = recent / RATE_DAYS;
  const t = anchor, y = new Date(t).getUTCFullYear();
  if (String(y) !== year) b = 0; // anchor on January 1: nothing of the new year counted yet
  return { id: 'newCo', b, y, t, r: [[t, round2(perDay)]], e: built + HORIZON_DAYS * DAY, through: ymd(anchor - DAY), perDay: round2(perDay), method: `last ${RATE_DAYS / 7} weeks` };
}

/** A monthly metric: actual through the last complete month, then the same months a year earlier times the trend. */
export function monthlyEstimate(inp, { id, lag }) {
  if (!inp.monthly) return null;
  const series = inp.monthly[id], months = inp.months;
  const lastI = months.length - 1 - lag;
  if (lastI < 12 + TREND_MONTHS - 1) return null;
  const lastM = months[lastI];
  const sum = (a, b) => series.slice(a, b + 1).reduce((x, y) => x + y, 0);
  const prior = sum(lastI - TREND_MONTHS + 1 - 12, lastI - 12);
  const trend = prior > 0 ? sum(lastI - TREND_MONTHS + 1, lastI) / prior : 1;
  const t = monthStart(addMonths(lastM, 1)), y = new Date(t).getUTCFullYear();
  let b = 0;
  months.forEach((m, i) => { if (i <= lastI && m.startsWith(String(y))) b += series[i]; });
  const built = Date.parse(inp.builtAt), end = built + HORIZON_DAYS * DAY;
  const seg = [], pred = {};
  for (let k = 1; ; k++) {
    const m = addMonths(lastM, k);
    if (monthStart(m) > end) break;
    const j = months.indexOf(addMonths(m, -12));
    if (j < 0) break;
    const total = series[j] * trend;
    seg.push([monthStart(m), round2(total / daysIn(m))]);
    pred[m] = Math.round(total);
  }
  if (!seg.length) return null;
  return { id, b, y, t, r: seg, e: end, through: ymd(t - DAY), perDay: seg[0][1], trend: Math.round(trend * 1e4) / 1e4, pred, method: `same month a year earlier, adjusted by the last ${TREND_MONTHS} complete months` };
}

/** Every estimate this data can make, in display order. */
export function makeEstimates(inp) {
  return [newCoEstimate(inp), ...MONTHLY.map((m) => monthlyEstimate(inp, m))].filter(Boolean);
}

/**
 * Checks an earlier build's estimates (as saved in history: { made, metrics: [...] }) against this data.
 * newCo: the registrations between the two "through" dates. Monthly: every predicted month this data now
 * has complete. Returns [{ id, from, to, est, act, made }] (from and to inclusive days).
 */
export function checkEstimates(prev, inp) {
  if (!prev?.metrics) return [];
  const out = [];
  const cur = Object.fromEntries(makeEstimates(inp).map((m) => [m.id, m]));
  for (const p of prev.metrics) {
    const c = cur[p.id];
    if (!c) continue;
    if (p.id === 'newCo') {
      const from = Date.parse(`${p.through}T00:00:00Z`) + DAY, to = Date.parse(`${c.through}T00:00:00Z`) + DAY; // [from, to)
      if (to <= from || !inp.added) continue;
      const a = ymd(from).replace(/-/g, ''), z = ymd(to - DAY).replace(/-/g, '');
      const act = Object.entries(inp.added).reduce((s, [d, n]) => s + (d >= a && d <= z ? n : 0), 0);
      out.push({ id: 'newCo', from: ymd(from), to: ymd(to - DAY), est: Math.round(integrate(p.r, from, to)), act, made: prev.made });
    } else if (p.pred) {
      const lag = MONTHLY.find((m) => m.id === p.id)?.lag ?? 0;
      const lastI = inp.months.length - 1 - lag;
      for (const [m, est] of Object.entries(p.pred)) {
        const i = inp.months.indexOf(m);
        if (i < 0 || i > lastI) continue;
        out.push({ id: p.id, from: `${m}-01`, to: ymd(monthStart(addMonths(m, 1)) - DAY), est, act: inp.monthly[p.id][i], made: prev.made });
      }
    }
  }
  return out;
}

/** What history/<week>.json keeps: this build's estimates and the checks of the previous saved ones. */
export function historyEstimates(inp, prev) {
  const metrics = makeEstimates(inp);
  if (!metrics.length) return null;
  return { v: 1, made: inp.builtAt.slice(0, 10), metrics, checks: checkEstimates(prev, inp) };
}

/** Checks from several builds, one per counter and period: the one from the latest estimate wins. */
export function mergeChecks(list) {
  const by = new Map();
  for (const c of list) {
    const k = `${c.id} ${c.from} ${c.to}`, o = by.get(k);
    if (!o || c.made > o.made) by.set(k, c);
  }
  return [...by.values()];
}

/** Off by, as a signed share of the estimate (0.043 = 4.3% more than estimated). */
export const offBy = (c) => (c.est > 0 ? (c.act - c.est) / c.est : null);

/** The browser spec (assets/live/estimates.json and the home band's data-spec): only what ticking needs. */
export function browserSpec(metrics, asOf, src) {
  // q: a note after the figure in the bar's compact line (crashes: the fault note).
  return { asOf, src, m: metrics.map((m) => ({ id: m.id, l: LABELS[m.id].label, s: LABELS[m.id].short, ...(m.id === 'crash' ? { q: 'crash reports do not show fault' } : {}), b: m.b, y: m.y, t: m.t, e: m.e, r: m.r })) };
}

function round2(x) { return Math.round(x * 100) / 100; }
