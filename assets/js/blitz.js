// Inspection calendar alert ("breaking news" line under the header, owner 2026-12-16). The browser half: core.js
// imports this file only on a page that has the bar (mountBlitz() updates the countdowns, wires Dismiss and the two
// events). The build half (picking the events and writing the bar, blitzHtml) is scripts/blitz-html.mjs, kept out
// of here so a first visit does not download it; both share the date helpers and windows below.
// Pure helpers first; nothing here touches the DOM until mountBlitz/blitzItem/blitzLines.
// Since 2026-12-18 (owner: "why only one alert") the bar lists every event in its window, nearest first, one line
// each; the right drawer (edge-act.js) lists them too and brings a dismissed bar back.
// Dates are calendar days ('YYYY-MM-DD'); "today" is the visitor's own calendar day.

export const SHOW_BEFORE = 150; // days before the start an event joins the line (about five months)
export const SHOW_AFTER = 7; // days after the end it still says "Ended ..."
export const BLITZ_PATH = '/us/inspection-calendar/';
export const BLITZ_OFF = 'dd-blitz-off'; // localStorage: the ids (space separated) showing when the visitor dismissed the line
const DAY = 86400000;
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

/**
 * The countdown part of the line: 'Starts in 23 days.', 'Starts tomorrow.', 'Happening now, until Thursday.',
 * 'Ended Friday: results when CVSA publishes them.'; `by` names who publishes results ('' for none: 'Ended Friday.').
 */
export function whenText(start, end, now, by = 'CVSA') {
  const { phase, days } = phaseOf(start, end, now);
  const wd = (d) => WEEKDAYS[new Date(utc(d)).getUTCDay()];
  if (phase === 'soon') return days === 1 ? 'Starts tomorrow.' : `Starts in ${days} days.`;
  if (phase === 'now') return end && end !== start ? (dayOf(now) === utc(end) ? 'Happening now, last day today.' : `Happening now, until ${wd(end)}.`) : 'Happening today.';
  if (phase === 'ended') return `Ended ${days === 1 ? 'yesterday' : days < 7 ? wd(end || start) : `on ${rangeText(end || start)}`}${by ? `: results when ${by} publishes them` : ''}.`;
  return '';
}

/** The lines of the bar on this page still in their window (the inline script hid the others): [{ id, name, start, end, by, phase, el }]. */
export function blitzLines(now = new Date(), root = document) {
  const b = root.getElementById('blitz');
  return b ? [...b.querySelectorAll('li')].map((el) => {
    const { id, start, end, by = 'CVSA' } = el.dataset;
    // The name is the link text before its ': <dates>.' (no data-name attribute, to keep every page's bar small).
    const name = el.querySelector('a').firstChild.textContent.split(': ')[0];
    return { id, name, start, end, by, phase: phaseOf(start, end, now).phase, el };
  }).filter((x) => x.phase) : [];
}

/**
 * A compact item for other strips (the bottom "moving numbers" bar): { id, text, href, phase } of the nearest
 * event on this page's bar, or null when the page has none or no event is in its window. Works when the visitor
 * dismissed the bar (the data stays in the page). text: 'International Roadcheck May 11-13: starts in 23 days'.
 */
export function blitzItem(now = new Date(), root = document) {
  const x = blitzLines(now, root)[0];
  if (!x) return null;
  const when = whenText(x.start, x.end, now, x.by).replace(/\.$/, '');
  const short = rangeText(x.start, x.end).replace(/, \d{4}$/, '');
  return { id: x.id, phase: x.phase, href: `${BLITZ_PATH}#ev-${x.id}`, text: `${x.name} ${short}: ${when[0].toLowerCase()}${when.slice(1)}` };
}

/** Browser: refresh the countdowns, wire Dismiss (localStorage BLITZ_OFF = the ids showing) and the two GA4 events. */
export function mountBlitz(track = () => {}, now = new Date()) {
  const b = document.getElementById('blitz');
  if (!b || b.dataset.on) return;
  b.dataset.on = '1';
  const lines = blitzLines(now);
  for (const { el, id, start, end, by, phase } of lines) {
    const w = el.querySelector('.blitz-when'), txt = whenText(start, end, now, by);
    if (w && txt && w.textContent !== txt) w.textContent = txt;
    el.querySelector('a')?.addEventListener('click', () => track('blitz_alert_click', { event_id: id, phase }));
  }
  b.querySelector('.blitz-x')?.addEventListener('click', () => {
    try { localStorage.setItem(BLITZ_OFF, lines.map((x) => x.id).join(' ')); } catch { /* private mode: hidden for this page only */ }
    b.hidden = true;
    track('blitz_alert_dismiss', { event_id: lines[0]?.id || '', phase: lines[0]?.phase || 'none' });
  });
}
