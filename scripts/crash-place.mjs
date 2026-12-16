// Crashes by where they happened (ROADMAP #14 crash posts, #31 crash conditions). Pure module, no I/O:
// build-data.mjs pulls the rows (one query per place, state phase) and writes aggregate()'s result to
// data/crashes/<ST>.json (crashPlacePath in assets/js/datalayout.js); build-pages.mjs reads those files and
// the labels below. Only counts per place, county, month and condition: no company, no USDOT number, no
// street, no plate or VIN ever leaves this module.
//
// The FMCSA Crash File (aayw-vxb3) has one record per commercial vehicle in a crash: a crash with two
// trucks is two records with the same report_number, and each carries the crash's own fatality and injury
// totals (checked 2026-12-16, GA: 19,667 records, 18,071 report numbers). So a crash is a report_number,
// its deaths and injuries are the largest figure on any of its records (not the sum), and its conditions
// (weather, light, road surface, county, date, time) are those of its first record (lowest report_seq_no).
// Codes: the Crash File data dictionary (Rev 05, 2025-11-04, attached to the dataset).

export const CRASH_PLACE_COLS = ['crash_id', 'report_number', 'report_seq_no', 'report_date', 'report_time', 'county_code',
  'truck_bus_ind', 'weather_condition_id', 'light_condition_id', 'road_surface_condition_id', 'vehicles_in_accident',
  'fatalities', 'injuries', 'tow_away', 'hazmat_released', 'crash_carrier_state'];

/** SoQL $where for the crashes that happened in a place (column `state`, where the crash occurred). */
export const crashPlaceWhere = (st, start, endExclusive) => `state='${st}' AND report_date >= '${start}' AND report_date < '${endExclusive}'`;

// Condition codes -> labels, in the dictionary's order. Unknown, blank and "other" are kept apart from the
// named conditions so shares are of crashes where the report says what the condition was.
export const WEATHER = { 1: 'No adverse weather', 2: 'Rain', 3: 'Sleet or hail', 4: 'Snow', 5: 'Fog', 6: 'Blowing sand, dirt or snow', 7: 'Severe crosswinds', 8: 'Other' };
export const LIGHT = { 1: 'Daylight', 2: 'Dark, no street lights', 3: 'Dark, lighted road', 4: 'Dark, lighting unknown', 5: 'Dawn', 6: 'Dusk', 8: 'Other' };
export const SURFACE = { 1: 'Dry', 2: 'Wet', 3: 'Standing or moving water', 4: 'Snow', 5: 'Slush', 6: 'Ice', 7: 'Sand, mud, dirt, oil or gravel', 8: 'Other' };
/** Code slots in the condition arrays: index = code, 0 and 9 (unknown or blank) = not given. */
export const COND_SLOTS = 10;

/** Counties with at least this many crashes get a detail block (monthly, conditions) in the file. */
export const COUNTY_DETAIL_MIN = 100;

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const code = (v) => { const n = parseInt(v, 10); return n >= 1 && n <= 8 ? n : 0; };

function emptyBlock() {
  return {
    n: 0, fatal: 0, killed: 0, injury: 0, injured: 0, tow: 0, hazmat: 0, bus: 0, single: 0, multiCmv: 0, out: 0, outKnown: 0,
    m: Array.from({ length: 24 }, () => [0, 0, 0, 0]),                 // per month: crashes, fatal crashes, killed, injured
    w: Array.from({ length: COND_SLOTS }, () => [0, 0]),                // weather code: crashes, fatal crashes
    l: Array.from({ length: COND_SLOTS }, () => [0, 0]),                // light
    s: Array.from({ length: COND_SLOTS }, () => [0, 0]),                // road surface
    h: Array(24).fill(0), hNone: 0,                                     // hour of day (report_time HHMM)
    d: Array(7).fill(0),                                                // day of week, 0 = Sunday
  };
}

function add(b, c) {
  b.n++;
  const fatal = c.killed > 0 ? 1 : 0;
  b.fatal += fatal; b.killed += c.killed;
  if (c.injured > 0) b.injury++;
  b.injured += c.injured;
  if (c.tow) b.tow++;
  if (c.hazmat) b.hazmat++;
  if (c.bus) b.bus++;
  if (c.vehicles === 1) b.single++;
  if (c.cmv > 1) b.multiCmv++;
  if (c.carrierStates.size) { b.outKnown++; if (c.out) b.out++; }
  const m = b.m[c.mi]; m[0]++; m[1] += fatal; m[2] += c.killed; m[3] += c.injured;
  b.w[c.w][0]++; b.w[c.w][1] += fatal;
  b.l[c.l][0]++; b.l[c.l][1] += fatal;
  b.s[c.s][0]++; b.s[c.s][1] += fatal;
  if (c.hour == null) b.hNone++; else b.h[c.hour]++;
  b.d[c.dow]++;
}

/**
 * rows: Crash File records of one place (CRASH_PLACE_COLS). monthOf(YYYYMMDD) -> 0..23 inside the build's
 * 24-month window (anything else is dropped). counties: { "<3-digit code>": name } for this place
 * (scripts/crash-counties.json). Returns the data/crashes/<ST>.json object.
 */
export function aggregate(st, rows, { monthOf, counties = {}, window, asOf }) {
  const byReport = new Map();
  for (const r of rows) {
    const key = r.report_number ? `r${r.report_number}` : `c${r.crash_id}`;
    let g = byReport.get(key);
    if (!g) byReport.set(key, (g = []));
    g.push(r);
  }
  const total = emptyBlock();
  const cty = new Map(); // code -> block
  let dropped = 0;
  // Only sums and counts below, and a sorted county list, so the output never depends on row order.
  const crashes = [];
  for (const recs of byReport.values()) {
    recs.sort((a, b) => num(a.report_seq_no) - num(b.report_seq_no) || String(a.crash_id).localeCompare(String(b.crash_id)));
    const f = recs[0];
    const date = String(f.report_date || '').slice(0, 8);
    const mi = /^\d{8}$/.test(date) ? monthOf(date) : -1;
    if (!(mi >= 0 && mi <= 23)) { dropped++; continue; }
    const t = /^\d{3,4}$/.test(String(f.report_time || '')) ? Math.floor(num(f.report_time) / 100) : null;
    const carrierStates = new Set(recs.map((r) => String(r.crash_carrier_state || '').trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x)));
    crashes.push({
      mi, date,
      county: /^\d{1,3}$/.test(String(f.county_code || '').trim()) ? String(f.county_code).trim().padStart(3, '0') : '',
      killed: Math.max(...recs.map((r) => num(r.fatalities))),
      injured: Math.max(...recs.map((r) => num(r.injuries))),
      tow: recs.some((r) => r.tow_away === 'Y'),
      hazmat: recs.some((r) => r.hazmat_released === 'Y'),
      bus: recs.some((r) => r.truck_bus_ind === 'B'),
      vehicles: Math.max(...recs.map((r) => num(r.vehicles_in_accident))),
      cmv: recs.length,
      carrierStates, out: [...carrierStates].some((x) => x !== st),
      w: code(f.weather_condition_id), l: code(f.light_condition_id), s: code(f.road_surface_condition_id),
      hour: t != null && t >= 0 && t <= 23 ? t : null,
      dow: new Date(Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8))).getUTCDay(),
    });
  }
  let unknownCounty = 0;
  for (const c of crashes) {
    add(total, c);
    const name = c.county && counties[c.county];
    if (!name) { unknownCounty++; continue; }
    if (!cty.has(c.county)) cty.set(c.county, emptyBlock());
    add(cty.get(c.county), c);
  }
  const list = [...cty].map(([k, b]) => [k, counties[k], b.n, b.fatal, b.killed, b.injured])
    .sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1));
  const detail = Object.fromEntries(list.filter((r) => r[2] >= COUNTY_DETAIL_MIN).map(([k]) => [k, cty.get(k)]));
  return {
    v: 1, st, asOf, window,
    records: rows.length, dropped, unknownCounty,
    total,
    countyCols: ['code', 'name', 'crashes', 'fatal', 'killed', 'injured'],
    counties: list,
    detail,
  };
}
