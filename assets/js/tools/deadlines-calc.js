// Deadline dates for owner-operators: a reminder aid. Pure functions, no DOM. Dates are { y, m, d } (m 1 to 12).
// Sources, all opened on 2026-12-15:
//   Form 2290: IRS Instructions for Form 2290 (irs.gov/instructions/i2290), "When To File": file by the last day
//     of the month following the month of first use; the period runs July 1 to June 30; "If any due date falls
//     on a Saturday, Sunday, or legal holiday, file by the next business day."
//   IFTA: IFTA Articles of Agreement (rev. 08-26-26), R254 calendar quarters and R960.100: due "on the last day of
//     the month following the close of the reporting period"; "If the last day of the month falls on a Saturday,
//     Sunday, or legal holiday, the next business day shall be considered the due date."
//   Holidays: 5 U.S.C. 6103(a), the 11 legal public holidays, used on their actual dates. Friday/Monday
//     observance (6103(b)) and state holidays are NOT applied, so we never show a date later than the rule allows
//     because of an observance that may not count.
//   MCS-150: see mcs150-calc.js (49 CFR 390.19T); that rule has no next-business-day clause, so no shift.
//   UCR: plan.ucr.gov announcement, not a computed rule (see UCR below).

import { lastDayOfMonth, key, daysBetween } from './mcs150-calc.js';

const dow = (dt) => new Date(Date.UTC(dt.y, dt.m - 1, dt.d)).getUTCDay(); // 0 Sunday
const addDays = (dt, n) => { const t = new Date(Date.UTC(dt.y, dt.m - 1, dt.d + n)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
/** n-th weekday (0 Sun..6 Sat) of a month; n = -1 for the last one. */
function nthWeekday(y, m, wd, n) {
  if (n > 0) { const first = dow({ y, m, d: 1 }); return { y, m, d: 1 + ((wd - first + 7) % 7) + 7 * (n - 1) }; }
  const ld = lastDayOfMonth(y, m), last = dow({ y, m, d: ld });
  return { y, m, d: ld - ((last - wd + 7) % 7) };
}

/** 5 U.S.C. 6103(a), actual dates. Returns [{ y, m, d, name }]. */
export function federalHolidays(y) {
  return [
    { ...{ y, m: 1, d: 1 }, name: 'New Year’s Day' },
    { ...nthWeekday(y, 1, 1, 3), name: 'Martin Luther King Jr. Day' },
    { ...nthWeekday(y, 2, 1, 3), name: 'Washington’s Birthday' },
    { ...nthWeekday(y, 5, 1, -1), name: 'Memorial Day' },
    { ...{ y, m: 6, d: 19 }, name: 'Juneteenth' },
    { ...{ y, m: 7, d: 4 }, name: 'Independence Day' },
    { ...nthWeekday(y, 9, 1, 1), name: 'Labor Day' },
    { ...nthWeekday(y, 10, 1, 2), name: 'Columbus Day' },
    { ...{ y, m: 11, d: 11 }, name: 'Veterans Day' },
    { ...nthWeekday(y, 11, 4, 4), name: 'Thanksgiving Day' },
    { ...{ y, m: 12, d: 25 }, name: 'Christmas Day' },
  ];
}
const holidayName = (dt) => federalHolidays(dt.y).find((h) => h.m === dt.m && h.d === dt.d)?.name || null;

/** Move a due date off weekends and federal holidays. Returns { due, rule, moved, why }. */
export function businessDue(rule) {
  let due = rule; const why = [];
  for (;;) {
    const w = dow(due), h = holidayName(due);
    if (w === 6 || w === 0) why.push(w === 6 ? 'Saturday' : 'Sunday');
    else if (h) why.push(h);
    else break;
    due = addDays(due, 1);
  }
  return { rule, due, moved: key(due) !== key(rule), why: why[0] || null };
}

export const endOfMonth = (y, m) => ({ y, m, d: lastDayOfMonth(y, m) });
const nextMonth = (y, m) => (m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 });

/** Form 2290 due date for a vehicle first used in month m of year y. */
export function form2290Due(y, m) {
  const n = nextMonth(y, m);
  return businessDue(endOfMonth(n.y, n.m));
}
/** The tax period (July 1 to June 30) that contains a given month: returns its starting year. */
export const taxPeriodStart = (y, m) => (m >= 7 ? y : y - 1);
/** Next annual filing for trucks on the road in July: the first July-use due date not yet passed. */
export function next2290Annual(today) {
  for (let y = today.y - 1; ; y++) {
    const r = form2290Due(y, 7);
    if (key(r.due) >= key(today)) return { ...r, periodStart: y };
  }
}

/** IFTA quarter q (1 to 4) of year y. */
export function iftaDue(y, q) {
  const endM = q * 3;
  const n = nextMonth(y, endM);
  return { y, q, ...businessDue(endOfMonth(n.y, n.m)) };
}
/** The next `count` IFTA returns not yet past due. */
export function nextIfta(today, count = 4) {
  const out = [];
  for (let y = today.y - 1; out.length < count; y++) {
    for (let q = 1; q <= 4 && out.length < count; q++) {
      const r = iftaDue(y, q);
      if (key(r.due) >= key(today)) out.push(r);
    }
  }
  return out;
}

/**
 * UCR is set by the UCR Plan each year, not by a fixed rule we can compute. This is what plan.ucr.gov said
 * when checked: 2027 registration opened October 1, 2026; the UCR Board recommends states begin 2027
 * enforcement on January 1, 2027. After that year we show "check ucr.gov" instead of guessing.
 */
export const UCR = { year: 2027, opens: { y: 2026, m: 10, d: 1 }, enforcement: { y: 2027, m: 1, d: 1 }, checked: '2026-12-15' };

export const QUARTER_MONTHS = { 1: 'Jan to Mar', 2: 'Apr to Jun', 3: 'Jul to Sep', 4: 'Oct to Dec' };
export { daysBetween, key };
