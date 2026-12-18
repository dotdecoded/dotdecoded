// The inspection calendar alert bar, build half (assets/js/blitz.js is the browser half and holds the shared date
// helpers and windows): which events the bar lists on a day, and its markup with the inline hide script, written by
// scripts/build-pages.mjs into every page (through scripts/inspection-calendar.mjs). Not shipped to the browser.
import { SHOW_BEFORE, SHOW_AFTER, BLITZ_PATH, BLITZ_OFF, dayOf, rangeText, whenText } from '../assets/js/blitz.js';

export const BLITZ_MAX = 4; // events on the line at most
const DAY = 86400000;

/** Who publishes an event's results in the 'Ended' line: '' for an awareness week. */
export const resultsBy = (ev) => (ev.kind === 'awareness' ? '' : ev.lead || 'CVSA');
const titleOf = (ev) => `${ev.lead === 'FMCSA' ? 'FMCSA ' : ''}${ev.name}${ev.region === 'United States' ? ' (U.S.)' : ''}`;
const focusOf = (ev) => (ev.focus?.length ? ` Inspectors focus on ${ev.focus.length < 2 ? ev.focus[0] : `${ev.focus.slice(0, -1).join(', ')} and ${ev.focus[ev.focus.length - 1]}`}.`
  : ev.kind === 'awareness' ? '' : ' Focus areas not announced yet.');

/** The fixed part of the line: 'International Roadcheck: May 11-13, 2027. Inspectors focus on cargo securement.' */
export function leadText(ev) {
  return `${titleOf(ev)}: ${rangeText(ev.start, ev.end)}.${focusOf(ev)}`;
}

/** The events to show on a day, nearest first (at most BLITZ_MAX): dated ones whose line is showing (soon, now or just ended). */
export function pickEvents(events, now, slack = 0) {
  const t = dayOf(now);
  return events.filter((e) => e.start).sort((a, b) => a.start.localeCompare(b.start)).filter((e) => {
    const s = dayOf(e.start), x = dayOf(e.end || e.start);
    return t >= s - (SHOW_BEFORE + slack) * DAY && t <= x + SHOW_AFTER * DAY;
  }).slice(0, BLITZ_MAX);
}

/** The first of pickEvents, or null. */
export const pickEvent = (events, now, slack = 0) => pickEvents(events, now, slack)[0] || null;

const escA = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/**
 * The bar's markup (written by the build, so it costs no layout shift): one `<li>` per event, nearest first (an
 * event or a list from pickEvents). The inline script right after it, before the first paint, hides each line whose
 * event is outside its window on the visitor's day, marks the ones happening now (`li.now`), and hides the bar when
 * no line is left or the visitor dismissed every line still showing (localStorage BLITZ_OFF holds the ids showing
 * at the dismissal, so a newer event brings the bar back). A page built days earlier never shows a stale line.
 * `now` is the build's data date: the countdown texts it writes are replaced on load by mountBlitz(). The lines
 * after the first show no focus text (CSS), so the bar stays short.
 */
export function blitzHtml(evs, now) {
  const li = (ev) => {
    const by = resultsBy(ev);
    return `<li data-id="${escA(ev.id)}" data-start="${ev.start}" data-end="${ev.end || ev.start}"${by === 'CVSA' ? '' : ` data-by="${by}"`}><a href="${BLITZ_PATH}#ev-${escA(ev.id)}">${escA(`${titleOf(ev)}: ${rangeText(ev.start, ev.end)}.`)}<span class="blitz-f">${escA(focusOf(ev))}</span> <b class="blitz-when">${escA(whenText(ev.start, ev.end, now, by))}</b></a></li>`;
  };
  return `<aside id="blitz" class="blitz" aria-label="Inspection calendar"><div class="wrap"><span class="blitz-tag"><i class="pulse" aria-hidden="true"></i>Inspection calendar</span><ul class="blitz-l">${[].concat(evs).map(li).join('')}</ul><button class="blitz-x" type="button" aria-label="Dismiss these alerts">&times;</button></div></aside>
<script>(function(b){try{var t=new Date(),d=Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()),D=864e5,o=' '+localStorage.getItem('${BLITZ_OFF}')+' ',n=0;b.querySelectorAll('li').forEach(function(l){var s=l.dataset,a=Date.parse(s.start),e=Date.parse(s.end);if(d<a-${SHOW_BEFORE}*D||d>e+${SHOW_AFTER}*D)l.hidden=true;else{l.classList.toggle('now',d>=a&&d<=e);if(o.indexOf(' '+s.id+' ')<0)n++}});if(!n)b.hidden=true}catch(x){}})(document.getElementById('blitz'))</script>`;
}
