// MCS-150 biennial update schedule. Pure functions, no DOM: the page and the tests both import this.
// Rule: 49 CFR 390.19T(b)(2) and (b)(3), read on ecfr.gov on 2026-12-15.
//   Last digit of the USDOT number sets the month: 1 = January ... 9 = September, 0 = October.
//   The update is due by the last day of that month.
//   Next-to-last digit odd = file in odd-numbered years, even = even-numbered years.
// Dates are plain { y, m, d } objects (m is 1 to 12) so time zones cannot shift a day.

export const RULES_CHECKED = '2026-12-15';
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "1234521", "USDOT 1234521", "DOT#1234521" -> 1234521. Anything else -> null. */
export function parseDot(raw) {
  const m = /^\s*(?:US\s*)?(?:DOT)?[\s#:.-]*(\d{1,8})\s*$/i.exec(raw ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}

/** Filing month (1 to 12) and year parity for a USDOT number. parity is null for one-digit numbers. */
export function schedule(dot) {
  if (!Number.isInteger(dot) || dot <= 0) return null;
  const last = dot % 10;
  const month = last === 0 ? 10 : last;
  const parity = dot < 10 ? null : (Math.floor(dot / 10) % 10) % 2 === 1 ? 'odd' : 'even';
  return { month, monthName: MONTH_NAMES[month - 1], parity };
}

export const lastDayOfMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const key = (dt) => dt.y * 10000 + dt.m * 100 + dt.d;
export const fromYmd = (s) => {
  const t = String(s ?? '').replace(/-/g, '');
  if (!/^\d{8}$/.test(t)) return null;
  return { y: Number(t.slice(0, 4)), m: Number(t.slice(4, 6)), d: Number(t.slice(6, 8)) };
};
export const daysBetween = (a, b) => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
export const fmtDate = (dt) => `${MONTH_NAMES[dt.m - 1]} ${dt.d}, ${dt.y}`;

/**
 * Next deadline on or after `today`, and the one before it.
 * A deadline that falls today still counts as the next one (it is due "by the last day").
 */
export function dueDates(dot, today) {
  const s = schedule(dot);
  if (!s || !s.parity) return null;
  const want = s.parity === 'odd' ? 1 : 0;
  let y = today.y % 2 === want ? today.y : today.y + 1;
  let next = { y, m: s.month, d: lastDayOfMonth(y, s.month) };
  if (key(today) > key(next)) { y += 2; next = { y, m: s.month, d: lastDayOfMonth(y, s.month) }; }
  const previous = { y: y - 2, m: s.month, d: lastDayOfMonth(y - 2, s.month) };
  return { ...s, next, previous, daysLeft: daysBetween(today, next) };
}

/**
 * Compare a carrier's last recorded MCS-150 date with its schedule.
 *   'may-be-overdue': no update on record during the whole two-year cycle that ended at the previous deadline.
 *   'check':          an update is on record in that cycle, but it is more than 24 months old today.
 *   'on-record':      an update is on record in the current or the previous cycle and is under 24 months old.
 *   'unknown':        no usable date.
 * This reads one date from a public file. It is a hint, never a finding.
 */
export function updateStatus(dot, lastUpdate, today) {
  const due = dueDates(dot, today);
  const last = typeof lastUpdate === 'string' || typeof lastUpdate === 'number' ? fromYmd(lastUpdate) : lastUpdate;
  if (!due || !last || key(last) > key(today)) return 'unknown';
  const cycleStart = { y: due.previous.y - 2, m: due.previous.m, d: lastDayOfMonth(due.previous.y - 2, due.previous.m) };
  if (key(last) <= key(cycleStart)) return 'may-be-overdue';
  // 24 months after the last update, clamped to the end of a shorter month.
  const y2 = last.y + 2;
  const plus24 = { y: y2, m: last.m, d: Math.min(last.d, lastDayOfMonth(y2, last.m)) };
  if (key(last) <= key(due.previous) && key(today) > key(plus24)) return 'check';
  return 'on-record';
}
