// Inspection calendar alert ("breaking news" line under the header, owner 2026-12-16). Shared by the build
// (scripts/build-pages.mjs writes the bar into every page with blitzHtml(), from scripts/enforcement-events.json)
// and the browser (edge-act.js blitzItem). The date helpers and mountBlitz() live in blitz-time.js (the part core.js
// loads on every page with the bar) and are re-exported here. Nothing here touches the DOM until blitzItem.
// Dates are calendar days ('YYYY-MM-DD'); "today" is the visitor's own calendar day.

import { SHOW_BEFORE, SHOW_AFTER, BLITZ_PATH, DAY, dayOf, rangeText, phaseOf, whenText } from './blitz-time.js';

export * from './blitz-time.js';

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
    const s = dayOf(e.start), x = dayOf(e.end || e.start);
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

