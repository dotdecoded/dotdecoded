#!/usr/bin/env node
// The inspection calendar: the alert bar's wording and timing (assets/js/blitz.js), inspections per day
// (scripts/inspection-days.mjs) and the calendar-month figures (scripts/inspection-calendar.mjs). No data needed.
// Usage: node scripts/tests/inspection-calendar.test.mjs
import assert from 'node:assert/strict';
import { rangeText, phaseOf, whenText, blitzItem, blitzLines, SHOW_BEFORE, SHOW_AFTER } from '../../assets/js/blitz.js';
import { leadText, pickEvent, pickEvents, blitzHtml, resultsBy, BLITZ_MAX } from '../blitz-html.mjs';
import { dayCounter, sumDays, byWeekday, eventVsBaseline, byWeek, dayIndex, dayDate } from '../inspection-days.mjs';
import { calendarMonths } from '../inspection-calendar.mjs';

// ---- dates and wording
assert.equal(rangeText('2027-05-11', '2027-05-13'), 'May 11-13, 2027');
assert.equal(rangeText('2026-04-28', '2026-05-02'), 'April 28 to May 2, 2026');
assert.equal(rangeText('2026-12-30', '2027-01-03'), 'December 30, 2026 to January 3, 2027');
assert.equal(rangeText('2026-04-14', '2026-04-14'), 'April 14, 2026');
const rc = { id: 'roadcheck-2027', name: 'International Roadcheck', kind: 'inspection', region: 'North America', start: '2027-05-11', end: '2027-05-13', focus: null };
assert.equal(leadText(rc), 'International Roadcheck: May 11-13, 2027. Focus areas not announced yet.');
assert.equal(leadText({ ...rc, focus: ['tires', 'brakes', 'logs'] }), 'International Roadcheck: May 11-13, 2027. Inspectors focus on tires, brakes and logs.');
assert.equal(leadText({ ...rc, kind: 'awareness', region: 'United States', name: 'X' }), 'X (U.S.): May 11-13, 2027.');
assert.equal(whenText(rc.start, rc.end, '2027-04-18'), 'Starts in 23 days.');
assert.equal(whenText(rc.start, rc.end, '2027-05-10'), 'Starts tomorrow.');
assert.equal(whenText(rc.start, rc.end, '2027-05-11'), 'Happening now, until Thursday.');
assert.equal(whenText(rc.start, rc.end, '2027-05-13'), 'Happening now, last day today.');
assert.equal(whenText(rc.start, rc.end, '2027-05-14'), 'Ended yesterday: results when CVSA publishes them.');
assert.equal(whenText(rc.start, rc.end, '2027-05-15'), 'Ended Thursday: results when CVSA publishes them.');
assert.equal(whenText(rc.start, rc.end, '2027-05-20'), 'Ended on May 13, 2027: results when CVSA publishes them.');
assert.equal(whenText(rc.start, rc.end, '2027-05-21'), ''); // past the showing window
assert.equal(SHOW_BEFORE, 150);
assert.equal(whenText(rc.start, rc.end, '2026-12-11'), ''); // more than 150 days ahead
assert.equal(whenText(rc.start, rc.end, '2026-12-18'), 'Starts in 144 days.');
assert.equal(phaseOf(rc.start, rc.end, '2026-12-12').phase, 'soon');
assert.equal(phaseOf(rc.start, rc.end, '2026-12-11').phase, null);
assert.equal(phaseOf(rc.start, rc.end, `2027-05-${13 + SHOW_AFTER}`).phase, 'ended');
assert.equal(phaseOf(null, null, '2027-05-01').phase, null); // undated: never shown
// A Date is read as the visitor's own calendar day.
assert.equal(phaseOf(rc.start, rc.end, new Date(2027, 4, 12, 23, 59)).phase, 'now');
// FMCSA events: named as FMCSA's, their results are FMCSA's; an awareness week has no results line.
const fm = { id: 'oros-2027', lead: 'FMCSA', name: 'Our Roads, Our Safety Week', kind: 'awareness', region: 'United States', start: '2027-06-01', end: '2027-06-05', focus: null };
assert.equal(leadText(fm), 'FMCSA Our Roads, Our Safety Week (U.S.): June 1-5, 2027.');
assert.equal(resultsBy(fm), '');
assert.equal(resultsBy({ ...fm, kind: 'enforcement' }), 'FMCSA');
assert.equal(resultsBy(rc), 'CVSA');
assert.equal(whenText(fm.start, fm.end, '2027-06-08', ''), 'Ended Saturday.');
assert.equal(whenText(fm.start, fm.end, '2027-06-06', 'FMCSA'), 'Ended yesterday: results when FMCSA publishes them.');

// ---- which events the bar shows (nearest first, at most BLITZ_MAX)
const evs = [{ ...rc }, { id: 'bsw-2027', name: 'Brake Safety Week', kind: 'inspection', start: '2027-04-18', end: '2027-04-24' }, { id: 'bsd-2027', start: null, end: null }];
assert.equal(pickEvent(evs, '2027-03-30')?.id, 'bsw-2027');
assert.deepEqual(pickEvents(evs, '2027-03-30').map((e) => e.id), ['bsw-2027', 'roadcheck-2027']);
assert.equal(pickEvent(evs, '2027-04-28')?.id, 'bsw-2027'); // ended 4 days ago, still the first showing
assert.equal(pickEvent(evs, '2027-05-02')?.id, 'roadcheck-2027'); // BSW ended 8 days ago
assert.equal(pickEvent(evs, '2026-11-01'), null);
assert.deepEqual(pickEvents(evs, '2026-11-12').map((e) => e.id), []); // 157 days before BSW: in with a week of build slack only
assert.equal(pickEvent(evs, '2026-11-12', 7)?.id, 'bsw-2027');
assert.equal(pickEvent(evs, '2026-11-11', 7), null);
assert.equal(pickEvent(evs, '2027-06-01'), null);
const many = Array.from({ length: 6 }, (_, i) => ({ ...rc, id: `x${i}-2027`, start: `2027-05-1${i}`, end: `2027-05-1${i}` }));
assert.equal(pickEvents(many, '2027-05-01').length, BLITZ_MAX);

// ---- the bar markup, the inline script and the compact item for other strips
const html = blitzHtml(pickEvents(evs, '2027-03-30'), '2027-03-30');
assert.ok(html.startsWith('<aside id="blitz" class="blitz"') && html.includes('data-start="2027-05-11"') && html.includes('href="/us/inspection-calendar/#ev-roadcheck-2027"'));
assert.ok(html.indexOf('bsw-2027') < html.indexOf('roadcheck-2027'), 'nearest first');
assert.ok(html.includes('Starts in 19 days.') && html.includes('Starts in 42 days.') && html.includes("localStorage.getItem('dd-blitz-off')") && !/[–—]/.test(html));
assert.ok(blitzHtml(fm, '2027-05-01').includes('data-by=""') && !html.includes('data-by'));
// A fake bar: li elements with dataset, hidden and classList, as the browser has them.
const fakeBar = (h) => {
  const lis = [...h.matchAll(/<li data-id="([^"]+)" data-start="([^"]+)" data-end="([^"]+)"(?: data-by="([^"]*)")?><a href="[^"]+">([^<]+)</g)].map((m) => {
    const ds = { id: m[1], start: m[2], end: m[3] };
    if (m[4] !== undefined) ds.by = m[4];
    const cls = new Set(), a = { firstChild: { textContent: m[5] } };
    return { dataset: ds, hidden: false, cls, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, querySelector: () => a };
  });
  const el = { hidden: false, lis, querySelectorAll: () => lis };
  return { el, doc: { getElementById: (id) => (id === 'blitz' ? el : null) } };
};
const bar = fakeBar(html);
assert.deepEqual(blitzItem('2027-03-30', bar.doc), { id: 'bsw-2027', phase: 'soon', href: '/us/inspection-calendar/#ev-bsw-2027', text: 'Brake Safety Week April 18-24: starts in 19 days' });
assert.equal(blitzItem('2027-04-28', bar.doc).text, 'Brake Safety Week April 18-24: ended Saturday: results when CVSA publishes them');
assert.equal(blitzItem('2027-05-02', bar.doc).id, 'roadcheck-2027');
assert.equal(blitzItem('2027-06-30', bar.doc), null);
assert.equal(blitzItem('2027-04-18', { getElementById: () => null }), null);
assert.deepEqual(blitzLines('2027-04-20', bar.doc).map((x) => [x.id, x.phase]), [['bsw-2027', 'now'], ['roadcheck-2027', 'soon']]);
// The inline hide script agrees with phaseOf at the window edges (run it against the fake bar).
const runInline = (today, dismissed = null) => {
  const js = html.match(/<script>([\s\S]*)<\/script>/)[1].replace("document.getElementById('blitz')", 'el');
  const { el } = fakeBar(html);
  const RealDate = Date;
  const Fake = class extends RealDate { constructor(...a) { super(...(a.length ? a : [`${today}T12:00:00`])); } };
  Fake.UTC = RealDate.UTC; Fake.parse = RealDate.parse;
  new Function('el', 'Date', 'localStorage', js)(el, Fake, { getItem: () => dismissed });
  return { bar: el.hidden, lines: el.lis.map((l) => (l.hidden ? '-' : l.cls.has('now') ? 'now' : 'on')).join(' ') };
};
assert.deepEqual(runInline('2026-11-18'), { bar: true, lines: '- -' }); // BSW 151 days out
assert.deepEqual(runInline('2026-11-19'), { bar: false, lines: 'on -' }); // BSW 150 days out, Roadcheck 173
assert.deepEqual(runInline('2027-04-20'), { bar: false, lines: 'now on' });
assert.deepEqual(runInline('2027-05-01'), { bar: false, lines: 'on on' }); // BSW ended 7 days ago
assert.deepEqual(runInline('2027-05-02'), { bar: false, lines: '- on' });
assert.deepEqual(runInline('2027-05-20'), { bar: false, lines: '- on' });
assert.deepEqual(runInline('2027-05-21'), { bar: true, lines: '- -' });
// Dismissed: hidden while every line showing was dismissed; a newer event brings the bar back (old single-id values too).
assert.equal(runInline('2027-03-30', 'bsw-2027 roadcheck-2027').bar, true);
assert.equal(runInline('2027-03-30', 'bsw-2027').bar, false);
assert.equal(runInline('2026-11-20', 'bsw-2027').bar, true);
assert.equal(runInline('2027-05-05', 'bsw-2027').bar, false);

// ---- inspections per day
const c = dayCounter('20241201', '20241215');
c.add('20241201', true); c.add('20241201', false); c.add('20241214', false); c.add('20241215', true); c.add('20241130', true);
const d = c.out();
assert.equal(d.n.length, 14);
assert.deepEqual([d.n[0], d.oos[0], d.n[13], d.n.reduce((a, b) => a + b)], [2, 1, 1, 3]); // out-of-window days dropped
assert.equal(dayDate(d, 13), '2024-12-14');
assert.equal(dayIndex(d, '2024-12-15'), -1);
assert.deepEqual(sumDays([d, d]).n.slice(0, 1), [4]);
assert.equal(sumDays([d, { ...d, start: '20241202' }]), null);
assert.equal(sumDays([null]), null);
// 10 weeks starting on a Sunday, weekdays 100 a day, Sundays 10, Saturdays 20; the event week doubles on Tue-Thu.
const W = { start: '20250105', n: [], oos: [] };
for (let i = 0; i < 70; i++) { const wd = i % 7; W.n.push(wd === 0 ? 10 : wd === 6 ? 20 : 100); W.oos.push(wd === 0 ? 1 : 20); }
for (const i of [37, 38, 39]) { W.n[i] = 200; W.oos[i] = 50; } // 2025-02-11 to 02-13
const wk = byWeekday(W);
assert.equal(wk.days[0].perDay, 10);
assert.equal(wk.days[6].perDay, 20);
assert.equal(wk.from, '2025-01-05');
const ev = eventVsBaseline(W, '2025-02-11', '2025-02-13');
assert.equal(ev.perDay, 200);
assert.equal(ev.base.perDay, 100);
assert.equal(ev.lift, 1);
assert.equal(ev.oos / ev.n, 0.25);
assert.equal(eventVsBaseline(W, '2025-01-07', '2025-01-09'), null); // 4 weeks before fall outside the file
assert.equal(byWeek(W).length, 10);
assert.equal(byWeek(W)[5].n, 10 + 5 * 100 + 20 + 3 * 100);

// ---- calendar months: per day, both years pooled
const months = Array.from({ length: 24 }, (_, i) => { const t = new Date(Date.UTC(2024, 11 + i, 1)); return t.toISOString().slice(0, 7); });
const monthly = months.map((ym) => ({ n: ym.endsWith('-02') ? 280 : 310, oos: 31 }));
const cal = calendarMonths(months, monthly);
assert.equal(cal[0].days, 62); // January 2025 + 2026
assert.equal(cal[1].perDay, 10); // February: 280 a month over 28 days
assert.equal(cal[0].perDay, 10);
assert.equal(cal[3].perDay, 310 / 30);
console.log('inspection-calendar: bar wording, timing, inline hide, day counts and calendar months ok');
