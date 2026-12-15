// Hours of service for property-carrying drivers: a planning aid. Pure functions, no DOM.
// Rules: 49 CFR 395.3, read on ecfr.gov on 2026-12-15.
//   (a)(1)  May not drive without first taking 10 consecutive hours off duty.
//   (a)(2)  May not drive after 14 consecutive hours after coming on duty (following 10 hours off).
//   (a)(3)(i)  May drive a total of 11 hours within that 14-hour period.
//   (a)(3)(ii) Driving is not permitted if more than 8 hours of driving time have passed without at least
//              a consecutive 30-minute interruption in driving status. Off duty, sleeper berth or on-duty
//              not driving all count, alone or combined.
//   (b)(1)  60 hours on duty in 7 consecutive days if the carrier does not operate every day of the week.
//   (b)(2)  70 hours on duty in 8 consecutive days if the carrier operates every day of the week.
//   (c)     The 7 or 8 day period may end with an off-duty period of 34 or more consecutive hours.
// Definitions: 49 CFR 395.2 ("Driving time means all time spent at the driving controls";
// on-duty time includes all driving time).
// All times are whole minutes. Clock times are minutes after midnight (0 to 1439).

export const DRIVE_LIMIT = 11 * 60;   // 395.3(a)(3)(i)
export const WINDOW = 14 * 60;        // 395.3(a)(2)
export const BREAK_AFTER = 8 * 60;    // 395.3(a)(3)(ii)
export const BREAK_LEN = 30;          // 395.3(a)(3)(ii)
export const CYCLES = { 60: { hours: 60, days: 7 }, 70: { hours: 70, days: 8 } }; // 395.3(b)

/** "06:30" or "6:30" -> 390. Anything else -> null. */
export function parseClock(s) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s ?? '');
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Hours and minutes boxes -> minutes. Both empty -> null. Bad -> NaN. */
export function parseHM(h, m) {
  const hs = String(h ?? '').trim(), ms = String(m ?? '').trim();
  if (hs === '' && ms === '') return null;
  if (!/^\d*$/.test(hs) || !/^\d*$/.test(ms)) return NaN;
  const mm = Number(ms || 0);
  if (mm > 59) return NaN;
  return Number(hs || 0) * 60 + mm;
}

/** 390 -> "6:30 AM"; 1440 + 90 -> "1:30 AM" (the day is the caller's business). */
export function fmtClock(min) {
  const t = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(t / 60), m = t % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
/** 125 -> "2h 05m"; negatives use their absolute value. */
export const fmtDur = (min) => { const a = Math.abs(min); return `${Math.floor(a / 60)}h ${String(a % 60).padStart(2, '0')}m`; };

/**
 * start: clock time the driver came on duty after 10+ hours off.
 * now: clock time now. If now is earlier than start, the shift crossed midnight.
 * driven: driving minutes since start. sinceBreak: driving minutes since the last 30-minute
 * non-driving period (null = no break yet, so it equals driven).
 * cycle: 60 or 70. onDuty: on-duty minutes in the last 7 or 8 days, today included (null = skip).
 */
export function hos({ start, now, driven, sinceBreak = null, cycle = 70, onDuty = null }) {
  if (start == null || now == null || driven == null) return { ok: false, error: 'missing' };
  if (![start, now, driven].every(Number.isFinite) || (sinceBreak != null && !Number.isFinite(sinceBreak)) || (onDuty != null && !Number.isFinite(onDuty))) return { ok: false, error: 'invalid' };
  if (!CYCLES[cycle]) return { ok: false, error: 'invalid' };
  sinceBreak = sinceBreak ?? driven;
  const elapsed = (now - start + 1440) % 1440;
  const warnings = [];
  if (sinceBreak > driven) warnings.push('since-break');
  if (driven > elapsed) warnings.push('driven-vs-clock');
  if (onDuty != null && onDuty < driven) warnings.push('cycle-vs-driven');

  const driveLeft = DRIVE_LIMIT - driven;
  const windowLeft = WINDOW - elapsed;
  const untilBreak = BREAK_AFTER - sinceBreak;
  const cycleLeft = onDuty == null ? null : CYCLES[cycle].hours * 60 - onDuty;

  const limits = [
    ['drive', driveLeft],
    ['window', windowLeft],
    ...(cycleLeft == null ? [] : [['cycle', cycleLeft]]),
  ];
  // Driving still allowed today, ignoring the break (the break can be taken).
  const [dayReason, dayLeftRaw] = limits.reduce((a, b) => (b[1] < a[1] ? b : a));
  const dayLeft = Math.max(0, dayLeftRaw);
  // What stops the driver first if they keep driving from now.
  const nextStop = untilBreak < dayLeft ? { reason: 'break', left: Math.max(0, untilBreak) } : { reason: dayReason, left: dayLeft };
  // If a 30-minute break is needed first: driving left after an off-duty break, which uses 30 minutes
  // of the 14-hour window and none of the cycle (on-duty-not-driving would count toward the cycle).
  const withBreak = untilBreak < dayLeft
    ? Math.max(0, Math.min(driveLeft, windowLeft - BREAK_LEN, cycleLeft ?? Infinity))
    : null;

  return {
    ok: true, elapsed, warnings,
    driveLeft, windowLeft, untilBreak, cycleLeft,
    windowEnd: start + WINDOW,           // clock minutes, may be past 1440 (next day)
    windowEndsNextDay: start + WINDOW >= 1440,
    over: {
      drive: driveLeft < 0,
      window: windowLeft <= 0,           // "may not drive after" the 14th hour
      break: untilBreak < 0,             // more than 8 hours without a break
      cycle: cycleLeft != null && cycleLeft <= 0,
    },
    dayLeft, dayReason, nextStop, withBreak,
  };
}
