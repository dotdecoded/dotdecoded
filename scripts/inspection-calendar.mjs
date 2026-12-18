// The inspection calendar post /us/inspection-calendar/ (kind `calendar`, owner request 2026-12-16: "important inspection
// dates and the month where most inspections are performed, like some breaking news") and the site-wide alert bar.
// Called by build-pages.mjs with its helpers (createCalendar(h)); event dates come from scripts/enforcement-events.json
// (CVSA and FMCSA, official pages only), figures from the release: each place's `monthly` inspections (states/<ST>.json) and,
// when the release has them, inspections per day (states/<ST>-days.json, scripts/inspection-days.mjs).
// Inspections are counted by the carrier's home state (insp_carrier_state), like every inspection figure on the site.
import fs from 'node:fs';
import path from 'node:path';
import { stateDaysPath } from '../assets/js/datalayout.js';
import { sumDays, byWeekday, eventVsBaseline, byWeek, dayIndex } from './inspection-days.mjs';
import { rangeText, BLITZ_PATH } from '../assets/js/blitz.js';
import { pickEvents, blitzHtml } from './blitz-html.mjs';

export const CAL_PATH = BLITZ_PATH;
export const CAL_STATE_MIN = 1200; // inspections in the 24 months for a place's row in the state table (about 50 a month)
export const EVENTS_FILE = 'scripts/enforcement-events.json';
export const CVSA_NEWS = 'https://cvsa.org/news/';
export const FMCSA_NEWS = 'https://www.fmcsa.dot.gov/newsroom';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const daysIn = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();

export const loadEvents = (root) => JSON.parse(fs.readFileSync(path.join(root, EVENTS_FILE), 'utf8')).events;

/** Calendar months over the window: [{ m (0..11), n, oos, days, perDay, share }], from 24 monthly rows. */
export function calendarMonths(months, monthly) {
  const out = Array.from({ length: 12 }, (_, m) => ({ m, n: 0, oos: 0, days: 0 }));
  months.forEach((ym, i) => { const c = out[+ym.slice(5, 7) - 1]; c.n += monthly[i].n; c.oos += monthly[i].oos; c.days += daysIn(ym); });
  for (const c of out) { c.perDay = c.days ? c.n / c.days : 0; c.share = c.n ? c.oos / c.n : null; }
  return out;
}

export function createCalendar(h) {
  const { ROOT, DATA, meta, heads, states, BUILT, YEAR, ORIGIN, statePagesBuilt, statePagePath, placeName, page, section, prose, advice, article,
    esc, int, pct, list3, noDash, longDate, sourceText, STATES_HUB, LINK } = h;
  const months = meta.window.months;
  const events = loadEvents(ROOT);
  // A national post needs every place (like the blog's question posts); TEST_FORCE_NATIONAL=1 lets a few-state test build write it.
  const national = states.length >= 56 || process.env.TEST_FORCE_NATIONAL === '1';
  const ok = national && months?.length === 24 && states.every((st) => heads[st]?.monthly?.length === 24);
  if (!ok) return { ok: false, bar: '', natLi: () => '', hubLinks: () => '', pages: () => [] };

  const monthly = months.map((_, i) => states.reduce((a, st) => ({ n: a.n + heads[st].monthly[i].n, oos: a.oos + heads[st].monthly[i].oos }), { n: 0, oos: 0 }));
  const total = monthly.reduce((s, x) => s + x.n, 0);
  const cal = calendarMonths(months, monthly);
  const byPerDay = [...cal].sort((a, b) => b.perDay - a.perDay);
  const busiest = byPerDay[0], quietest = byPerDay[11];
  // Inspections per day, only when every place has its file with the same window (a release from 2026-12-17 on).
  const dayFiles = states.map((st) => { const f = path.join(DATA, stateDaysPath(st).slice('data/'.length)); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; });
  const days = dayFiles.every(Boolean) ? sumDays(dayFiles) : null;
  const winStart = `${months[0]}-01`, winEnd = `${months[23]}-${String(daysIn(months[23])).padStart(2, '0')}`;
  const inWin = (e) => e.start && e.start >= winStart && (e.end || e.start) <= winEnd;
  // The blitz comparisons stay on CVSA's North American events (FMCSA's operations cover some states only).
  const blitzes = events.filter((e) => inWin(e) && e.kind !== 'awareness' && !e.lead);
  const monthOfEv = (e) => months.indexOf(e.start.slice(0, 7));
  // The alert bar: the events showing on the data date, or within a week of showing (the next build comes about a week later).
  const barEvs = pickEvents(events, BUILT, 7);
  const bar = barEvs.length ? blitzHtml(barEvs, BUILT) : '';

  // Per place: busiest and quietest calendar month (per day, both years pooled).
  const placeRows = states.map((st) => {
    const m = heads[st].monthly, n = m.reduce((s, x) => s + x.n, 0);
    if (n < CAL_STATE_MIN) return null;
    const c = calendarMonths(months, m).sort((a, b) => b.perDay - a.perDay);
    return { st, n, hi: c[0], lo: c[11], spread: c[11].perDay ? c[0].perDay / c[11].perDay - 1 : null };
  }).filter(Boolean);
  const placeOf = Object.fromEntries(placeRows.map((r) => [r.st, r]));

  const tbl = (caption, head, rows) => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${head}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div></div>`;
  const bar1 = (v, max) => `<br><span class="hbar" style="width:${Math.max(2, Math.round(v / max * 100))}%" aria-hidden="true"></span>`;
  const sign = (x, d = 1) => `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(d)}%`;
  const pts = (x) => `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(1)} pts`;
  const ymd = (d) => d.replace(/-/g, '');
  const SRC = `<p class="src">${esc(sourceText(longDate(BUILT)))} Inspections of companies based in each state and territory, by the date of the inspection, ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}. Dates: <a href="${CVSA_NEWS}">CVSA</a> (Commercial Vehicle Safety Alliance) and <a href="${FMCSA_NEWS}">FMCSA</a>, checked ${esc(longDate(events.map((e) => e.checked).sort().pop()))}.</p>`;
  const datesSrc = `<p class="src">Dates: <a href="${CVSA_NEWS}">CVSA</a> and <a href="${FMCSA_NEWS}">FMCSA</a> (each event links to its page). Event dates and focus areas come from their announcements, not from FMCSA inspection data; a date not announced is never guessed.</p>`;

  function pages() {
    const p = CAL_PATH;
    const ahead = events.filter((e) => e.start && (e.end || e.start) >= BUILT).sort((a, b) => a.start.localeCompare(b.start));
    const next = ahead[0], nextInsp = ahead.find((e) => e.kind === 'inspection');
    const statusOf = (e) => {
      if (!e.start) return e.unannounced ? 'Not announced in advance' : 'Dates not announced yet';
      return (e.end || e.start) < BUILT ? 'Done' : e.start <= BUILT ? `Under way on ${longDate(BUILT)}` : 'Upcoming';
    };
    // 1. The dates
    const shown = events.filter((e) => !e.start || e.year >= +YEAR).sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
    const evRows = shown.map((e) => `<tr id="ev-${esc(e.id)}"><td class="l"><a href="${esc(e.source)}">${esc(e.name)}</a>${e.lead || e.region !== 'North America' ? `<br><small>${esc([e.lead && 'FMCSA (federal)', e.region !== 'North America' && e.region].filter(Boolean).join(', '))}</small>` : ''}</td><td class="l" data-sort-value="${e.start ? ymd(e.start) : '99999999'}">${e.start ? esc(rangeText(e.start, e.end)) : esc(e.unannounced ? 'Unannounced, one day' : `Usually ${e.usual || MONTHS[e.usualMonth - 1]}, dates not announced yet`)}</td><td class="l">${e.focus?.length ? esc(e.focus.join('; ')) : e.kind === 'awareness' ? 'Awareness' : 'Not announced yet'}</td><td class="l">${esc(statusOf(e))}</td></tr>`);
    // What each program is, once (the newest entry's wording), under the table.
    const progs = [...new Map(shown.map((e) => [e.program, e])).values()];
    const whatList = `<div class="prose"><ul>${progs.map((e) => `<li><b>${esc(e.name)}</b>: ${esc(e.what)}</li>`).join('')}</ul></div>`;
    const res = events.filter((e) => e.results && e.year >= +YEAR - 1);
    const resLine = res.length ? `<p>${res.map((e) => `${esc(e.name)} ${e.year}: ${int(e.results.inspections)} ${e.program === 'bsw' ? 'brake ' : ''}inspections across North America; ${e.results.vehicleNoOosPct}% of vehicles had no ${e.program === 'bsw' ? 'brake-related ' : ''}out-of-service violation${e.results.driverNoOosPct ? ` and ${e.results.driverNoOosPct}% of drivers had none` : ''} (<a href="${esc(e.source)}">CVSA</a>).`).join(' ')}</p>` : '';
    const moved = events.find((e) => e.program === 'bsw' && e.start && e.year === +YEAR + 1 && e.usualMonth !== events.find((x) => x.program === 'bsw' && x.year === +YEAR)?.usualMonth);
    const datesSec = section('What are the important inspection dates?', `<p>CVSA, the group of US, Canadian and Mexican inspection agencies, runs a few dated events each year. Inspections go on every day; these weeks add a burst with a declared focus. FMCSA, the federal agency, adds its own: Our Roads, Our Safety Week each May or June and enforcement operations with state police, such as Operation SafeDRIVE.${moved ? ` In ${moved.year}, Brake Safety Week moves to ${esc(rangeText(moved.start, moved.end).replace(/, \d{4}$/, ''))} (it was in ${MONTHS[events.find((x) => x.program === 'bsw' && x.year === +YEAR).usualMonth - 1]} in ${YEAR}).` : ''} Brake Safety Day is a one-day brake blitz that is not announced in advance.</p>`
      + tbl('Inspection and enforcement dates', '<th class="l">Event</th><th class="l">Dates</th><th class="l">Focus</th><th class="l">Status</th>', evRows) + whatList + resLine + datesSrc, 'dates');

    // 2. Calendar months
    const maxPD = busiest.perDay;
    const progAt = (m) => [...new Set(events.filter((e) => e.start && e.kind !== 'awareness' && +e.start.slice(5, 7) - 1 === m && inWin(e)).map((e) => e.name))];
    const calRows = cal.map((c) => `<tr><td class="l" data-sort-value="${c.m}">${MONTHS[c.m]}</td><td>${int(Math.round(c.perDay))}${bar1(c.perDay, maxPD)}</td><td>${int(c.n)}</td><td>${c.share == null ? 'n/a' : pct(c.share)}</td><td class="l">${progAt(c.m).length ? esc(progAt(c.m).join(', ')) : 'None'}</td></tr>`);
    const spread = busiest.perDay / quietest.perDay - 1;
    const calSec = section('Which month has the most truck inspections?', prose([
      `${MONTHS[busiest.m]} is the busiest month: about ${int(Math.round(busiest.perDay))} roadside inspections a day, ${sign(spread, 0)} against ${MONTHS[quietest.m]}, the quietest (${int(Math.round(quietest.perDay))} a day). ${MONTHS[byPerDay[1].m]} and ${MONTHS[byPerDay[2].m]} come next.`,
      `Months are compared per day, so a 31-day month does not win by length, and each month counts both of its years in the window (${esc(months[0].slice(0, 4))} to ${esc(months[23].slice(0, 4))}).`,
    ]) + tbl('Truck inspections by calendar month', '<th class="l">Month</th><th>Per day</th><th>Inspections</th><th>Out of service</th><th class="l">CVSA event that month</th>', calRows)
      + `<p class="muted">Out of service: share of inspections where the driver or the vehicle was taken off the road.</p>`, 'months');

    // 3. Month by month, with the blitz months marked
    const max24 = Math.max(...monthly.map((x, i) => x.n / daysIn(months[i])));
    const evAt = (i) => blitzes.filter((e) => monthOfEv(e) === i).map((e) => `${e.name} (${rangeText(e.start, e.end).replace(/, \d{4}$/, '')})`);
    const mRows = monthly.map((x, i) => `<tr><td class="l" data-sort-value="${i}">${MONTHS[+months[i].slice(5, 7) - 1]} ${months[i].slice(0, 4)}</td><td>${int(Math.round(x.n / daysIn(months[i])))}${bar1(x.n / daysIn(months[i]), max24)}</td><td>${int(x.n)}</td><td>${pct(x.oos / x.n)}</td><td class="l">${evAt(i).length ? esc(evAt(i).join(', ')) : 'None'}</td></tr>`);
    const first12 = monthly.slice(0, 12), last12 = monthly.slice(12);
    const r1 = first12.reduce((s, x) => s + x.oos, 0) / first12.reduce((s, x) => s + x.n, 0), r2 = last12.reduce((s, x) => s + x.oos, 0) / last12.reduce((s, x) => s + x.n, 0);
    // Does the out-of-service share rise in a blitz month? Against the month before and after (pooled), since the share drifts over the window.
    const cmpRows = blitzes.map((e) => {
      const i = monthOfEv(e);
      if (i < 1 || i > 22) return null;
      const nb = [monthly[i - 1], monthly[i + 1]], nbN = nb[0].n + nb[1].n, nbO = nb[0].oos + nb[1].oos;
      const nbDays = daysIn(months[i - 1]) + daysIn(months[i + 1]);
      return { e, i, perDay: monthly[i].n / daysIn(months[i]), nbPerDay: nbN / nbDays, share: monthly[i].oos / monthly[i].n, nbShare: nbO / nbN };
    }).filter(Boolean);
    const upShare = cmpRows.filter((r) => r.share > r.nbShare).length, moreDays = cmpRows.filter((r) => r.perDay > r.nbPerDay).length;
    const trendSec = section('How have inspections changed month by month?', prose([
      `The share of inspections ending out of service rose over the window, from ${pct(r1)} in the first 12 months to ${pct(r2)} in the last 12, so a month is best compared with the months around it rather than with the same month a year earlier.`,
    ]) + tbl('Truck inspections by month, last 24 months', '<th class="l">Month</th><th>Per day</th><th>Inspections</th><th>Out of service</th><th class="l">Inspection event</th>', mRows), 'by-month')
      + (cmpRows.length ? section('Does the out-of-service rate rise in blitz months?', prose([
        `In ${upShare} of ${cmpRows.length} months with a CVSA inspection or enforcement week, the share of inspections ending out of service was higher than in the month before and the month after taken together${upShare * 2 > cmpRows.length ? `, by at most ${(Math.max(...cmpRows.map((r) => r.share - r.nbShare)) * 100).toFixed(1)} points, a small rise` : ', so the monthly figures show no steady rise'}. Inspections per day were higher than in the months around them in ${moreDays} of ${cmpRows.length}. A three-day or one-week event is a small part of a month, so monthly counts can only show a large effect.`,
      ]) + tbl('Blitz months against the months around them', '<th class="l">Event</th><th class="l">Month</th><th>Per day</th><th>Months around</th><th>Out of service</th><th>Months around</th>',
        cmpRows.map((r) => `<tr><td class="l"><a href="${esc(r.e.source)}">${esc(r.e.name)}</a></td><td class="l" data-sort-value="${r.i}">${MONTHS[+months[r.i].slice(5, 7) - 1]} ${months[r.i].slice(0, 4)}</td><td>${int(Math.round(r.perDay))}</td><td>${int(Math.round(r.nbPerDay))}</td><td>${pct(r.share)}<br><small>${pts(r.share - r.nbShare)}</small></td><td>${pct(r.nbShare)}</td></tr>`)), 'blitz-months') : '');

    // 4. Days (releases with states/<ST>-days.json): weekdays, the event days against the same weekdays around them, weeks.
    let daySec = '', dayFaq = null, wkBusy = null;
    if (days) {
      const wk = byWeekday(days);
      const order = wk.days.map((w, i) => ({ ...w, i })).sort((a, b) => b.perDay - a.perDay);
      wkBusy = order[0];
      const ev = blitzes.map((e) => ({ e, r: eventVsBaseline(days, e.start, e.end) })).filter((x) => x.r);
      const weeks = byWeek(days).slice(-52);
      const maxW = Math.max(...weeks.map((w) => w.n));
      const evWeek = (w) => blitzes.filter((e) => e.start <= w.to && (e.end || e.start) >= w.from).map((e) => e.name);
      dayFaq = ['Which day of the week are trucks inspected most?', `${WEEKDAYS[order[0].i]}: about ${int(Math.round(order[0].perDay))} inspections on an average ${WEEKDAYS[order[0].i]}, against ${int(Math.round(order[6].perDay))} on ${WEEKDAYS[order[6].i]}s.`];
      daySec = section('Which day of the week are trucks inspected?', prose([
        `${WEEKDAYS[order[0].i]} is the busiest day (about ${int(Math.round(order[0].perDay))} inspections), ${WEEKDAYS[order[6].i]} the quietest (${int(Math.round(order[6].perDay))}). Whole weeks from ${esc(longDate(wk.from))} to ${esc(longDate(wk.to))}.`,
      ]) + tbl('Truck inspections by day of the week', '<th class="l">Day</th><th>Per day</th><th>Inspections</th><th>Out of service</th>',
        wk.days.map((w, i) => `<tr><td class="l" data-sort-value="${i}">${WEEKDAYS[i]}</td><td>${int(Math.round(w.perDay))}${bar1(w.perDay, order[0].perDay)}</td><td>${int(w.n)}</td><td>${w.n ? pct(w.oos / w.n) : 'n/a'}</td></tr>`)), 'weekdays')
        + (ev.length ? section('Do blitz weeks bring more inspections?', prose([
          `Inspections per day were higher than on the same weekdays in the four weeks before and the four weeks after in ${ev.filter((x) => x.r.lift > 0).length} of ${ev.length} events, and the share ending out of service was higher in ${ev.filter((x) => x.r.oos / x.r.n > x.r.base.oos / x.r.base.n).length}. The biggest rise in inspections was ${esc(ev.reduce((a, b) => (b.r.lift > a.r.lift ? b : a)).e.name)} ${ev.reduce((a, b) => (b.r.lift > a.r.lift ? b : a)).e.year} (${sign(ev.reduce((a, b) => (b.r.lift > a.r.lift ? b : a)).r.lift)}).`,
        ]) + tbl('Blitz days against the weeks around them', '<th class="l">Event</th><th class="l">Dates</th><th>Per day</th><th>Weeks around</th><th>Change</th><th>Out of service</th><th>Weeks around</th>',
          ev.map(({ e, r }) => `<tr><td class="l"><a href="${esc(e.source)}">${esc(e.name)}</a></td><td class="l" data-sort-value="${ymd(e.start)}">${esc(rangeText(e.start, e.end))}</td><td>${int(Math.round(r.perDay))}</td><td>${int(Math.round(r.base.perDay))}</td><td>${sign(r.lift)}</td><td>${pct(r.oos / r.n)}</td><td>${pct(r.base.oos / r.base.n)}</td></tr>`)), 'blitz-days') : '')
        + section('How many trucks were inspected each week?', tbl('Truck inspections by week, last 52 weeks', '<th class="l">Week (Sunday to Saturday)</th><th>Inspections</th><th>Out of service</th><th class="l">Inspection event</th>',
          weeks.map((w) => `<tr><td class="l" data-sort-value="${ymd(w.from)}">${esc(rangeText(w.from, w.to))}</td><td>${int(w.n)}${bar1(w.n, maxW)}</td><td>${pct(w.oos / w.n)}</td><td class="l">${evWeek(w).length ? esc(evWeek(w).join(', ')) : 'None'}</td></tr>`)), 'weeks');
    }

    // 5. By state
    const stRows = placeRows.map((r) => `<tr id="st-${r.st.toLowerCase()}"><td class="l">${statePagesBuilt.has(r.st) ? `<a href="${statePagePath(r.st)}">${esc(placeName(r.st))}</a>` : esc(placeName(r.st))}</td><td>${int(r.n)}</td><td class="l" data-sort-value="${r.hi.m}">${MONTHS[r.hi.m]}<br><small>${int(Math.round(r.hi.perDay))} a day</small></td><td class="l" data-sort-value="${r.lo.m}">${MONTHS[r.lo.m]}<br><small>${int(Math.round(r.lo.perDay))} a day</small></td><td>${r.spread == null ? 'n/a' : sign(r.spread, 0)}</td></tr>`);
    const peakCount = {};
    for (const r of placeRows) peakCount[r.hi.m] = (peakCount[r.hi.m] || 0) + 1;
    const topPeak = Object.entries(peakCount).sort((a, b) => b[1] - a[1])[0];
    const small = states.filter((st) => !placeOf[st]);
    const stSec = section('Which month is busiest in each state?', prose([
      `${MONTHS[+topPeak[0]]} is the busiest month for companies based in ${int(topPeak[1])} of the ${int(placeRows.length)} places in the table. Busy and quiet months follow the weather and the freight seasons as much as enforcement: compare a state's peak with its quiet month in the last column.`,
    ]) + tbl('Busiest and quietest inspection month by state', '<th class="l">State</th><th>Inspections</th><th class="l">Busiest month</th><th class="l">Quietest month</th><th>Busiest vs quietest</th>', stRows)
      + `<p class="muted">Inspections of companies based in each place, wherever the inspection happened.${small.length ? ` Left out with fewer than ${int(CAL_STATE_MIN)} inspections in the 24 months: ${esc(list3(small.map(placeName)))}.` : ''}</p>`, 'states');

    const adv = advice([
      'Roadside inspections happen every day of the year; the dated events add a burst of them with a declared focus, and CVSA publishes the results a few months later. Busy and quiet months also follow the weather and the freight seasons.',
    ], [
      `Before a blitz, do a full pre-trip on the parts inspectors look at: brakes (adjustment, drums and rotors, air leaks), tires, lights and cargo securement, and keep your medical card, license and records of duty status ready.${nextInsp ? ` The next inspection event is ${esc(nextInsp.name)}, ${esc(rangeText(nextInsp.start, nextInsp.end))}.` : ''} See ${LINK.levels} and ${LINK.oos}.`,
    ], [
      'Trucks moving during International Roadcheck and Brake Safety Week may be stopped for a full inspection, so allow extra time on loads those days. A carrier\'s own inspection record matters more than any single week: look it up before you book.',
    ]);
    const roadNext = events.find((e) => e.program === 'roadcheck' && e.year === +YEAR + 1) || events.find((e) => e.program === 'roadcheck' && e.year === +YEAR);
    const bswNext = events.find((e) => e.program === 'bsw' && e.year === +YEAR + 1) || events.find((e) => e.program === 'bsw' && e.year === +YEAR);
    const when = (e) => (e.start ? `${rangeText(e.start, e.end)}` : `usually ${MONTHS[e.usualMonth - 1]}; CVSA has not announced the dates yet`);
    const faq = [
      roadNext ? [`When is International Roadcheck ${roadNext.year}?`, `${esc(when(roadNext))}, across North America (CVSA).${roadNext.focus?.length ? ` Focus: ${esc(roadNext.focus.join('; '))}.` : ' CVSA has not announced the focus areas yet.'}`] : null,
      bswNext ? [`When is Brake Safety Week ${bswNext.year}?`, `${esc(when(bswNext))} (CVSA).${bswNext.focus?.length ? ` Focus: ${esc(bswNext.focus.join('; '))}.` : ''}`] : null,
      ['Which month has the most truck inspections?', `${MONTHS[busiest.m]}, with about ${int(Math.round(busiest.perDay))} roadside inspections a day; ${MONTHS[quietest.m]} is the quietest with about ${int(Math.round(quietest.perDay))}. FMCSA data, ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}.`],
      dayFaq,
      ['How are these inspections counted?', `Every roadside inspection in FMCSA's inspection file for a company based in one of the ${int(states.length)} states and territories, by the date it happened, counted in the company's home state. Event dates come from CVSA and FMCSA announcements, not from FMCSA inspection data.`],
    ].filter(Boolean);
    const t = 'When are trucks inspected the most?';
    const answer = `${MONTHS[busiest.m]} is the busiest month for truck inspections, with about ${int(Math.round(busiest.perDay))} a day against ${int(Math.round(quietest.perDay))} in ${MONTHS[quietest.m]}.${next ? ` Next dated event: ${esc(next.name)}, ${esc(rangeText(next.start, next.end))}.` : ''}`;
    const desc = noDash(`Truck inspection calendar (${YEAR}): ${MONTHS[busiest.m]} is the busiest month (${int(Math.round(busiest.perDay))} inspections a day) from FMCSA data, plus the CVSA dates for Roadcheck, Brake Safety Week and Operation Safe Driver Week.`);
    const body = `${datesSec}\n${calSec}\n${trendSec}\n${daySec}\n${stSec}\n${adv}`;
    const listLd = {
      '@context': 'https://schema.org', '@type': 'ItemList', name: 'Truck inspection and enforcement dates',
      numberOfItems: shown.length, itemListElement: shown.map((e, i) => ({ '@type': 'ListItem', position: i + 1, name: `${e.name} ${e.year}`, url: `${ORIGIN}${p}#ev-${e.id}` })),
    };
    const html = page({ path: p, title: `Truck inspection calendar (${YEAR}): busiest months and blitz dates | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer,
      intro: `<p class="src">${esc(sourceText(longDate(BUILT)))} ${int(total)} inspections, ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}. Dates: <a href="${CVSA_NEWS}">CVSA</a>.</p>`,
      crumbs: [['Home', '/'], ['States', STATES_HUB], ['Inspection calendar']], body, faq, src: SRC,
      jsonld: [article(`${t} (${YEAR})`, desc, p), listLd] });
    return [[p, html, 'calendar']];
  }

  return {
    ok: true, bar, event: barEvs[0] || null, events: barEvs, busiest, quietest, days: !!days, placeOf,
    natLi: () => `<li><a href="${CAL_PATH}">Inspection calendar: busiest months and blitz dates <span>${MONTHS[busiest.m]}</span></a></li>`,
    hubLinks: (st) => (placeOf[st] ? `<h3>Inspections</h3><ul class="linklist lists-one-col"><li><a href="${CAL_PATH}#st-${st.toLowerCase()}">Busiest inspection month <span>${MONTHS[placeOf[st].hi.m]}</span></a></li></ul>` : ''),
    pages,
  };
}
