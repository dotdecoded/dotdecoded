// Inspections per calendar day (pure; no I/O). build-data.mjs counts them per place in the state phase
// (states/<ST>-days.json, stateDaysPath; build time only, no browser reads it) and scripts/inspection-calendar.mjs
// reads them for the weekday and blitz-week sections of /us/inspection-calendar/. Days are counted by the
// inspection's date in FMCSA's Vehicle Inspection File, for companies based in the place (insp_carrier_state).
// Tests: node scripts/tests/inspection-calendar.test.mjs.

const DAY = 86400000;
const utc8 = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)); // 'YYYYMMDD'
const utcIso = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); // 'YYYY-MM-DD'

/** Counter over [start, endExclusive) ('YYYYMMDD'): add(date, oos) per inspection, then out() -> { start, n: [...], oos: [...] }. */
export function dayCounter(start, endExclusive) {
  const s = utc8(start), len = Math.round((utc8(endExclusive) - s) / DAY);
  const n = new Array(len).fill(0), oos = new Array(len).fill(0);
  return {
    add(date, out) {
      const i = Math.round((utc8(String(date).slice(0, 8)) - s) / DAY);
      if (i < 0 || i >= len) return;
      n[i]++;
      if (out) oos[i]++;
    },
    out: () => ({ start, n, oos }),
  };
}

/** Sum place files ({ start, n, oos }) that share one start and length; null when none or they differ. */
export function sumDays(files) {
  const ok = files.filter(Boolean);
  if (!ok.length) return null;
  const { start } = ok[0], len = ok[0].n.length;
  if (ok.some((f) => f.start !== start || f.n.length !== len)) return null;
  const n = new Array(len).fill(0), oos = new Array(len).fill(0);
  for (const f of ok) for (let i = 0; i < len; i++) { n[i] += f.n[i]; oos[i] += f.oos[i]; }
  return { start, n, oos };
}

/** Date of day i: 'YYYY-MM-DD'. */
export const dayDate = (d, i) => new Date(utc8(d.start) + i * DAY).toISOString().slice(0, 10);
/** Index of 'YYYY-MM-DD' in the file, or -1 outside it. */
export const dayIndex = (d, iso) => { const i = Math.round((utcIso(iso) - utc8(d.start)) / DAY); return i >= 0 && i < d.n.length ? i : -1; };

/** Weekdays (0 Sunday .. 6 Saturday): { n, oos, days, perDay } over whole weeks only, so every weekday counts the same number of days. */
export function byWeekday(d) {
  const first = new Date(utc8(d.start)).getUTCDay();
  const skip = (7 - first) % 7; // start on the first Sunday
  const weeks = Math.floor((d.n.length - skip) / 7);
  const out = Array.from({ length: 7 }, () => ({ n: 0, oos: 0, days: 0 }));
  for (let i = skip; i < skip + weeks * 7; i++) { const w = out[(first + i) % 7]; w.n += d.n[i]; w.oos += d.oos[i]; w.days++; }
  for (const w of out) w.perDay = w.days ? w.n / w.days : 0;
  return { days: out, from: dayDate(d, skip), to: dayDate(d, skip + weeks * 7 - 1) };
}

/**
 * An event's days against the same weekdays in the 4 weeks before and the 4 weeks after it (the baseline).
 * { n, oos, perDay, base: { n, oos, perDay, days }, lift } or null when the event is not fully inside the file or a
 * baseline week falls outside it. lift = perDay / base.perDay - 1.
 */
export function eventVsBaseline(d, start, end, weeks = 4) {
  const a = dayIndex(d, start), b = dayIndex(d, end || start);
  if (a < 0 || b < 0 || a - 7 * weeks < 0 || b + 7 * weeks >= d.n.length) return null;
  let n = 0, oos = 0, bn = 0, boos = 0, bdays = 0;
  for (let i = a; i <= b; i++) { n += d.n[i]; oos += d.oos[i]; }
  for (let w = 1; w <= weeks; w++) for (const k of [-7 * w, 7 * w]) for (let i = a; i <= b; i++) { bn += d.n[i + k]; boos += d.oos[i + k]; bdays++; }
  const days = b - a + 1;
  if (!bn) return null;
  return { days, n, oos, perDay: n / days, base: { n: bn, oos: boos, perDay: bn / bdays, days: bdays }, lift: n / days / (bn / bdays) - 1 };
}

/** Weeks Sunday to Saturday (whole weeks only): [{ from, to, n, oos }]. */
export function byWeek(d) {
  const first = new Date(utc8(d.start)).getUTCDay();
  const out = [];
  for (let i = (7 - first) % 7; i + 7 <= d.n.length; i += 7) {
    let n = 0, oos = 0;
    for (let k = i; k < i + 7; k++) { n += d.n[k]; oos += d.oos[k]; }
    out.push({ from: dayDate(d, i), to: dayDate(d, i + 6), n, oos });
  }
  return out;
}
