// Inspection calendar alert ("breaking news" line under the header, owner 2026-12-16). Shared by the build
// (scripts/build-pages.mjs writes the bar into every page with blitzHtml(), from scripts/enforcement-events.json)
// and the browser (core.js imports this file only on a page that has the bar: mountBlitz() updates the countdown,
// wires Dismiss and the two events). Pure helpers first; nothing here touches the DOM until mountBlitz/blitzItem.
// Dates are calendar days ('YYYY-MM-DD'); "today" is the visitor's own calendar day.

export const SHOW_BEFORE = 30; // days before the start the line shows
export const SHOW_AFTER = 7; // days after the end it still says "Ended ..."
export const BLITZ_PATH = '/us/inspection-calendar/';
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

/** The countdown part of the line: 'Starts in 23 days.', 'Starts tomorrow.', 'Happening now, until Thursday.', 'Ended Friday: results when CVSA publishes them.' */
export function whenText(start, end, now) {
  const { phase, days } = phaseOf(start, end, now);
  const wd = (d) => WEEKDAYS[new Date(utc(d)).getUTCDay()];
  if (phase === 'soon') return days === 1 ? 'Starts tomorrow.' : `Starts in ${days} days.`;
  if (phase === 'now') return end && end !== start ? (dayOf(now) === utc(end) ? 'Happening now, last day today.' : `Happening now, until ${wd(end)}.`) : 'Happening today.';
  if (phase === 'ended') return days === 1 ? 'Ended yesterday: results when CVSA publishes them.' : `Ended ${days < 7 ? wd(end || start) : `on ${rangeText(end || start)}`}: results when CVSA publishes them.`;
  return '';
}

/** The fixed part of the line: 'International Roadcheck: May 11-13, 2027. Inspectors focus on cargo securement.' */
export function leadText(ev) {
  const focus = ev.focus?.length ? ` Inspectors focus on ${ev.focus.length < 2 ? ev.focus[0] : `${ev.focus.slice(0, -1).join(', ')} and ${ev.focus[ev.focus.length - 1]}`}.`
    : ev.kind === 'awareness' ? '' : ' Focus areas not announced yet.';
  return `${ev.name}${ev.region === 'United States' ? ' (U.S.)' : ''}: ${rangeText(ev.start, ev.end)}.${focus}`;
}

/** The event to show on a day: the earliest dated one whose line is showing (soon, now or just ended), or null. */
export function pickEvent(events, now, slack = 0) {
  const t = dayOf(now);
  return events.filter((e) => e.start).sort((a, b) => a.start.localeCompare(b.start)).find((e) => {
    const s = utc(e.start), x = utc(e.end || e.start);
    return t >= s - (SHOW_BEFORE + slack) * DAY && t <= x + SHOW_AFTER * DAY;
  }) || null;
}

const escA = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * The bar's markup (written by the build, so it costs no layout shift). The inline script right after it hides it
 * before the first paint when the visitor dismissed this event or the day is outside the showing window, so a page
 * built days earlier never shows a stale line. `now` is the build's data date: the countdown text it writes is
 * replaced on load by mountBlitz().
 */
export function blitzHtml(ev, now) {
  const href = `${BLITZ_PATH}#ev-${ev.id}`;
  return `<aside id="blitz" class="blitz" aria-label="Inspection calendar" data-id="${escA(ev.id)}" data-start="${ev.start}" data-end="${ev.end || ev.start}" data-name="${escA(ev.name)}"><div class="wrap"><span class="blitz-tag"><i class="pulse" aria-hidden="true"></i>Inspection calendar</span><a class="blitz-msg" href="${href}">${escA(leadText(ev))} <b class="blitz-when">${escA(whenText(ev.start, ev.end, now))}</b></a><button class="blitz-x" type="button" aria-label="Dismiss this alert">&times;</button></div></aside>
<script>(function(b){try{var t=new Date(),d=Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()),D=864e5;if(d<Date.parse(b.dataset.start)-${SHOW_BEFORE}*D||d>Date.parse(b.dataset.end)+${SHOW_AFTER}*D||localStorage.getItem('dd-blitz-off')===b.dataset.id)b.hidden=true}catch(x){}})(document.getElementById('blitz'))</script>`;
}

/**
 * A compact item for other strips (the bottom "moving numbers" bar): { id, text, href, phase } from the bar on this
 * page, or null when the page has none or the event is outside its window. Works when the visitor dismissed the bar
 * (the data stays in the page). text: 'International Roadcheck May 11-13: starts in 23 days'.
 */
export function blitzItem(now = new Date(), root = document) {
  const b = root.getElementById('blitz');
  if (!b) return null;
  const { id, start, end, name } = b.dataset;
  const { phase } = phaseOf(start, end, now);
  if (!phase) return null;
  const when = whenText(start, end, now).replace(/\.$/, '');
  const short = rangeText(start, end).replace(/, \d{4}$/, '');
  return { id, phase, href: `${BLITZ_PATH}#ev-${id}`, text: `${name} ${short}: ${when[0].toLowerCase()}${when.slice(1)}` };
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
