// Inspection calendar alert, the part every page with the bar loads (core.js imports this file only on a page
// that has the bar): the date helpers and mountBlitz(), which updates the countdown and wires Dismiss and the two
// events. The rest (the bar's markup for the build, the line for other strips) is in blitz.js, which re-exports
// all of this, so callers keep importing blitz.js; only core.js asks for this file, to keep 0.9 KB gz off a first
// visit (CLAUDE.md "Page weight"). Dates are calendar days ('YYYY-MM-DD'); "today" is the visitor's own day.

export const SHOW_BEFORE = 30; // days before the start the line shows
export const SHOW_AFTER = 7; // days after the end it still says "Ended ..."
export const BLITZ_PATH = '/us/inspection-calendar/';
export const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
/** A Date (the visitor's clock) or 'YYYY-MM-DD' -> that calendar day at UTC midnight. */
export const dayOf = (now) => (typeof now === 'string' ? utc(now) : Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));

/** 'May 11-13, 2027', 'April 28 to May 2, 2027', 'December 30, 2026 to January 3, 2027'; one day: 'April 14, 2026'. */
export function rangeText(start, end) {
  const [y1, m1, d1] = [+start.slice(0, 4), +start.slice(5, 7), +start.slice(8, 10)];
  const [y2, m2, d2] = end ? [+end.slice(0, 4), +end.slice(5, 7), +end.slice(8, 10)] : [y1, m1, d1];
  if (y1 === y2 && m1 === m2) return d1 === d2 ? `${MONTHS[m1 - 1]} ${d1}, ${y1}` : `${MONTHS[m1 - 1]} ${d1}-${d2}, ${y1}`;
  if (y1 === y2) return `${MONTHS[m1 - 1]} ${d1} to ${MONTHS[m2 - 1]} ${d2}, ${y1}`;
  return `${MONTHS[m1 - 1]} ${d1}, ${y1} to ${MONTHS[m2 - 1]} ${d2}, ${y2}`;
}

/** Where an event stands on a day: { phase: 'soon'|'now'|'ended'|null, days } (days to the start, or since the end). */
export function phaseOf(start, end, now) {
  if (!start) return { phase: null, days: null };
  const t = dayOf(now), s = utc(start), e = utc(end || start);
  if (t < s) { const days = Math.round((s - t) / DAY); return { phase: days <= SHOW_BEFORE ? 'soon' : null, days }; }
  if (t <= e) return { phase: 'now', days: 0 };
  const days = Math.round((t - e) / DAY);
  return { phase: days <= SHOW_AFTER ? 'ended' : null, days };
}

/** The countdown part of the line: 'Starts in 23 days.', 'Starts tomorrow.', 'Happening now, until Thursday.', 'Ended Friday: results when CVSA publishes them.' */
export function whenText(start, end, now) {
  const { phase, days } = phaseOf(start, end, now);
  const wd = (d) => WEEKDAYS[new Date(utc(d)).getUTCDay()];
  if (phase === 'soon') return days === 1 ? 'Starts tomorrow.' : `Starts in ${days} days.`;
  if (phase === 'now') return end && end !== start ? (dayOf(now) === utc(end) ? 'Happening now, last day today.' : `Happening now, until ${wd(end)}.`) : 'Happening today.';
  if (phase === 'ended') return days === 1 ? 'Ended yesterday: results when CVSA publishes them.' : `Ended ${days < 7 ? wd(end || start) : `on ${rangeText(end || start)}`}: results when CVSA publishes them.`;
  return '';
}

/** Browser: refresh the countdown, wire Dismiss (localStorage 'dd-blitz-off' = event id) and the two GA4 events. */
export function mountBlitz(track = () => {}, now = new Date()) {
  const b = document.getElementById('blitz');
  if (!b || b.dataset.on) return;
  b.dataset.on = '1';
  const { id, start, end } = b.dataset;
  const w = b.querySelector('.blitz-when'), txt = whenText(start, end, now);
  if (w && txt && w.textContent !== txt) w.textContent = txt;
  const phase = phaseOf(start, end, now).phase || 'none';
  b.querySelector('.blitz-msg')?.addEventListener('click', () => track('blitz_alert_click', { event_id: id, phase }));
  b.querySelector('.blitz-x')?.addEventListener('click', () => {
    try { localStorage.setItem('dd-blitz-off', id); } catch { /* private mode: hidden for this page only */ }
    b.hidden = true;
    track('blitz_alert_dismiss', { event_id: id, phase });
  });
}
