// Truck crash posts (ROADMAP #14 crash pages by state and county, #31 crash conditions), for build-pages.mjs.
// Data: data/crashes/<ST>.json (crashPlacePath, written by build-data.mjs through scripts/crash-place.mjs):
// crashes that HAPPENED in a place, by any carrier, counted once per crash, with counties, months and the
// weather, light and road surface on the police report. Releases without that folder build no crash posts.
//
// Pages: /state/<st>/truck-crashes/ (kind crash), /state/<st>/truck-crashes/<county>/ (crashCounty) and
// /us/truck-crashes/ (crashUs, only when all 56 places have a file). No company is named anywhere on them,
// and every number sits next to the fault note: a crash report does not show who caused the crash.
// Quality bar: a state post needs CRASH_STATE_MIN crashes in the 24 months, a county post CRASH_COUNTY_MIN.
// Reporting: states send reports to FMCSA weeks to months after a crash, so the last LAG_MONTHS months are
// marked "still being reported" and left out of every trend; a month far below the place's usual count
// (GAP_SHARE of its median, for places with GAP_MEDIAN_MIN+ a month) is a reporting gap: marked in the table,
// and the place gets no trend at all.
import fs from 'node:fs';
import path from 'node:path';
import { STATE_NAMES } from '../assets/js/states.js';
import { slugify } from '../assets/js/datalayout.js';
import { crashPagePath, crashCountyPath, statePagePath, STATES_HUB } from '../assets/js/paths.js';
import { WEATHER, LIGHT, SURFACE } from './crash-place.mjs';
import { sourceText } from '../assets/js/source.js';

export const CRASH_STATE_MIN = 100;   // crashes in 24 months for a state post
export const CRASH_COUNTY_MIN = 300;  // crashes in 24 months for a county post (needs the county's detail block)
const LAG_MONTHS = 2;
const GAP_SHARE = 0.5;
const GAP_MEDIAN_MIN = 20;
const TOP_COUNTIES = 3;

const countySlug = (name) => slugify(name.normalize('NFD').replace(/[̀-ͯ]/g, ''));
const sum = (a, from = 0, to = a.length) => a.slice(from, to).reduce((x, y) => x + y, 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };

/**
 * Reads every place's crash file. Returns { data: { st: json }, posts: Set of st with a post, counties:
 * { st: [{ code, name, slug }] } with a post, us: true when all 56 places have a file, cut }.
 * hasHub(st): the state's hub post exists (the crash post sits under it in the breadcrumb).
 */
export function loadCrashes(dataDir, hasHub) {
  const dir = path.join(dataDir, 'crashes');
  const cut = { crashThin: 0, crashCountyThin: 0 };
  const data = {}, posts = new Set(), counties = {};
  if (!fs.existsSync(dir)) return { data, posts, counties, us: false, cut };
  for (const st of Object.keys(STATE_NAMES)) {
    const f = path.join(dir, `${st}.json`);
    if (!fs.existsSync(f)) continue;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (j.v !== 1) continue;
    data[st] = j;
    if (j.total.n < CRASH_STATE_MIN || !hasHub(st)) { cut.crashThin++; continue; }
    posts.add(st);
    const seen = new Set();
    counties[st] = [];
    for (const [code, name, n] of j.counties) {
      if (n < CRASH_COUNTY_MIN || !j.detail[code]) { if (n >= COUNTY_CUT_REPORT) cut.crashCountyThin++; continue; }
      const slug = countySlug(name);
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      counties[st].push({ code, name, slug });
    }
  }
  const us = Object.keys(STATE_NAMES).every((st) => data[st]);
  return { data, posts, counties, us, cut };
}
const COUNTY_CUT_REPORT = 100; // counties with a detail block but under the post minimum, for the build report

/**
 * Builds the posts. H: helpers from build-pages.mjs ({ page, section, prose, advice, article, esc, int, pct,
 * plural, longDate, list3, noDash, ORIGIN, YEAR, BUILT, meta, ORG, isoDay, LINK, hubHref, hubName }).
 * Returns [{ p, html, kind }].
 */
export function crashPages(H, C) {
  const { page, section, prose, advice, article, esc, int, pct, plural, longDate, list3, ORIGIN, YEAR, meta } = H;
  const months = meta.window.months; // 'YYYY-MM' x 24
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mShort = (i) => `${MON[+months[i].slice(5, 7) - 1]} ${months[i].slice(0, 4)}`;
  const WIN = `${longDate(meta.window.start)} to ${longDate(meta.window.end)}`;
  const crashSrc = meta.sources?.crashes;
  const FAULT = 'Crash reports do not show who caused a crash: a truck or bus counted here may have been hit by another vehicle.';
  const faultP = `<p class="muted">${FAULT}</p>`;
  const share = (a, b) => (b ? a / b : null);
  const ps = (r) => (r == null ? 'n/a' : pct(r));
  const name = (st) => STATE_NAMES[st] || st;

  // ---- facts from one block (a place or a county)
  const given = (arr) => sum(arr.slice(1).map((x) => x[0]));
  const facts = (b) => {
    const mn = b.m.map((x) => x[0]);
    const usual = median(mn.slice(0, 24 - LAG_MONTHS));
    const gaps = usual >= GAP_MEDIAN_MIN ? mn.map((n, i) => (i < 24 - LAG_MONTHS && n < usual * GAP_SHARE ? i : -1)).filter((i) => i >= 0) : [];
    // Year over year on the same calendar months, leaving out the months still being reported.
    const span = 12 - LAG_MONTHS, cur = sum(mn, 12, 12 + span), prev = sum(mn, 0, span);
    const trend = !gaps.length && prev >= 20 ? { from: 12, to: 11 + span, cur, prev, chg: (cur - prev) / prev } : null;
    const light = given(b.l), dark = b.l[2][0] + b.l[3][0] + b.l[4][0];
    const surf = given(b.s), slick = sum([2, 3, 4, 5, 6, 7].map((k) => b.s[k][0]));
    const wx = given(b.w), bad = sum([2, 3, 4, 5, 6, 7].map((k) => b.w[k][0]));
    return {
      n: b.n, gaps, trend, usual,
      fatalShare: share(b.fatal, b.n), injuryShare: share(b.injury, b.n),
      darkShare: share(dark, light), dark, light,
      darkNoLightFatal: share(b.l[2][1], b.l[2][0]), dayFatal: share(b.l[1][1], b.l[1][0]), darkNoLight: b.l[2][0], day: b.l[1][0],
      slickShare: share(slick, surf), slick, surf, badWxShare: share(bad, wx),
      outShare: share(b.out, b.outKnown), singleShare: share(b.single, b.n),
      peak: peakBand(b.h),
    };
  };
  // 4-hour bands of the day, busiest first
  const BANDS = [[0, '12 am to 4 am'], [4, '4 am to 8 am'], [8, '8 am to noon'], [12, 'noon to 4 pm'], [16, '4 pm to 8 pm'], [20, '8 pm to midnight']];
  function peakBand(h) {
    const rows = BANDS.map(([s, l]) => [l, sum(h, s, s + 4)]);
    return rows.sort((a, b) => b[1] - a[1])[0];
  }
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  // ---- national yardsticks (only when every place has a file)
  let US = null;
  if (C.us) {
    const all = Object.values(C.data).map((j) => j.total);
    const add = (k) => sum(all.map((t) => t[k]));
    const t = { n: add('n'), fatal: add('fatal'), killed: add('killed'), injury: add('injury'), injured: add('injured'), out: add('out'), outKnown: add('outKnown'), single: add('single'), bus: add('bus'), hazmat: add('hazmat'), tow: add('tow') };
    const arr = (k, len, w) => Array.from({ length: len }, (_, i) => (w ? [sum(all.map((x) => x[k][i][0])), sum(all.map((x) => x[k][i][1]))] : null));
    t.w = arr('w', 10, true); t.l = arr('l', 10, true); t.s = arr('s', 10, true);
    t.m = Array.from({ length: 24 }, (_, i) => [0, 1, 2, 3].map((k) => sum(all.map((x) => x.m[i][k]))));
    t.h = Array.from({ length: 24 }, (_, i) => sum(all.map((x) => x.h[i])));
    t.hNone = add('hNone');
    t.d = Array.from({ length: 7 }, (_, i) => sum(all.map((x) => x.d[i])));
    US = { t, f: facts(t) };
    // States with a reporting gap would drag a national year-over-year comparison down: compare the rest.
    const full = Object.keys(C.data).filter((st) => C.data[st].total.n && !facts(C.data[st].total).gaps.length);
    const fm = Array.from({ length: 24 }, (_, i) => [sum(full.map((st) => C.data[st].total.m[i][0])), 0, 0, 0]);
    const ft = facts({ ...t, m: fm });
    US.trend = ft.trend && { ...ft.trend, states: full.length };
  }

  // ---- tables (plain <table class="t"> with a caption: sortableTables() in build-pages adds the sort markup)
  const tbl = (caption, head, rows) => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${head}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div></div>`;
  function monthTable(b, caption, f) {
    const gap = new Set(f.gaps);
    const rows = b.m.map((x, i) => [x, i]).reverse().map(([x, i]) => {
      const tag = i >= 24 - LAG_MONTHS ? '<br><small>still being reported</small>' : gap.has(i) ? '<br><small>few reports sent</small>' : '';
      return `<tr><td class="l nw" data-sort-value="${i}">${mShort(i)}${tag}</td><td>${int(x[0])}</td><td>${int(x[1])}</td><td>${int(x[2])}</td><td>${int(x[3])}</td></tr>`;
    });
    return tbl(caption, '<th class="l">Month</th><th>Crashes</th><th>Fatal crashes</th><th>Killed</th><th>Injured</th>', rows);
  }
  function condTable(arr, labels, caption, head) {
    const g = given(arr);
    const rows = Object.entries(labels).filter(([k]) => arr[k][0]).sort((a, b) => arr[b[0]][0] - arr[a[0]][0])
      .map(([k, l]) => `<tr><td class="l">${esc(l)}</td><td>${int(arr[k][0])}</td><td>${ps(share(arr[k][0], g))}</td><td>${int(arr[k][1])}</td><td>${ps(share(arr[k][1], arr[k][0]))}</td></tr>`);
    if (arr[0][0]) rows.push(`<tr data-pin><td class="l">Not given</td><td>${int(arr[0][0])}</td><td></td><td>${int(arr[0][1])}</td><td>${ps(share(arr[0][1], arr[0][0]))}</td></tr>`);
    return tbl(caption, `<th class="l">${head}</th><th>Crashes</th><th>Share</th><th>Fatal crashes</th><th>Share fatal</th>`, rows);
  }
  function whenTables(b, where) {
    const bands = BANDS.map(([s, l]) => `<tr><td class="l" data-sort-value="${s}">${l}</td><td>${int(sum(b.h, s, s + 4))}</td><td>${ps(share(sum(b.h, s, s + 4), b.n - b.hNone))}</td></tr>`);
    const days = DAYS.map((d, i) => `<tr><td class="l" data-sort-value="${i}">${d}</td><td>${int(b.d[i])}</td><td>${ps(share(b.d[i], b.n))}</td></tr>`);
    return tbl(`${where} truck crashes by time of day`, '<th class="l">Time of day</th><th>Crashes</th><th>Share</th>', bands)
      + tbl(`${where} truck crashes by day of the week`, '<th class="l">Day</th><th>Crashes</th><th>Share</th>', days);
  }
  const conditions = (b, where) => `<p class="muted">As written on the police report. Shares are of the crashes where the report gives the condition. "Share fatal" is the share of those crashes in which someone died.</p>`
    + condTable(b.l, LIGHT, `${where} truck crashes by light`, 'Light')
    + condTable(b.s, SURFACE, `${where} truck crashes by road surface`, 'Road surface')
    + condTable(b.w, WEATHER, `${where} truck crashes by weather`, 'Weather') + faultP;
  const tiles = (b, f) => `<div class="tiles">${[
    ['Crashes', int(b.n), '24 months, any company'],
    ['Fatal crashes', int(b.fatal), `${plural(b.killed, 'person', 'people')} killed`],
    ['Injury crashes', int(b.injury), `${plural(b.injured, 'person', 'people')} hurt`],
    f.outShare != null && ['Out-of-state carriers', ps(f.outShare), 'of crashes involved one'],
  ].filter(Boolean).map(([l, v, n]) => `<div class="tile"><div class="label">${l}</div><div class="value">${v}</div><div class="note">${n}</div></div>`).join('')}</div>${faultP}`;
  const trendLine = (W, f) => {
    if (f.gaps.length) return `${W} sent few or no crash reports to FMCSA for ${plural(f.gaps.length, 'month')} in this window (${list3(f.gaps.map(mShort))}), so its figures for those months are incomplete and we do not compare years.`;
    if (!f.trend) return '';
    const { from, to, cur, prev, chg } = f.trend;
    const dir = Math.abs(chg) < 0.03 ? 'about the same as' : chg > 0 ? `up ${pct(chg)} from` : `down ${pct(-chg)} from`;
    return `From ${mShort(from)} to ${mShort(to)}, ${int(cur)} crashes were reported, ${dir} the same months a year earlier (${int(prev)}). The last ${LAG_MONTHS} months are left out: states are still sending in those reports.`;
  };
  const asOfLine = `<p class="src">${esc(sourceText(longDate(H.BUILT)))} Crashes from ${esc(WIN)}. <a href="/about/#crashes">How we count crashes</a>.</p>`;
  const src = `<p class="src">${esc(sourceText(longDate(H.BUILT)))} Crashes from ${esc(WIN)}, from state police crash reports. A crash is counted when a large truck or bus was involved and someone died, someone was hurt and taken for treatment, or a vehicle was towed away. Each crash is counted once, however many trucks and buses were in it, and placed where it happened. ${FAULT} County names come from FMCSA's own county codes. States send reports weeks to months after a crash, so the latest months still grow.</p>`;
  const dataset = (nameTxt, desc, place, p) => ({
    '@context': 'https://schema.org', '@type': 'Dataset', name: nameTxt, description: desc, url: `${ORIGIN}${p}`,
    temporalCoverage: `${H.isoDay(meta.window.start)}/${H.isoDay(meta.window.end)}`,
    spatialCoverage: { '@type': 'Place', name: place },
    creator: { '@type': 'Organization', name: 'Federal Motor Carrier Safety Administration (FMCSA)', url: 'https://www.fmcsa.dot.gov/' },
    publisher: H.ORG, isBasedOn: crashSrc ? [crashSrc.url] : [], dateModified: H.BUILT, isAccessibleForFree: true, license: `${ORIGIN}/about/#license`,
    keywords: ['truck crashes', 'bus crashes', 'FMCSA Crash File', place],
    variableMeasured: ['Reportable crashes', 'Fatal crashes', 'People killed', 'People injured'],
  });
  const listLd = (nameTxt, items) => ({
    '@context': 'https://schema.org', '@type': 'ItemList', name: nameTxt, numberOfItems: Math.min(items.length, 10),
    itemListElement: items.slice(0, 10).map(([n, url], i) => ({ '@type': 'ListItem', position: i + 1, name: n, ...(url ? { url: `${ORIGIN}${url}` } : {}) })),
  });
  const ROADS = '<a href="https://www.fmcsa.dot.gov/ourroads">FMCSA\'s Our Roads, Our Safety</a>';

  // ---- advice, picked by the page's own numbers
  function crashAdvice(W, f, ref, refName, top, national = false) {
    const g = [], d = [], c = [];
    if (national) f = { ...f, trend: US.trend };
    if (f.trend && Math.abs(f.trend.chg) >= 0.03) g.push(`Reported truck and bus crashes in ${national ? `the ${f.trend.states} states and territories with complete reports` : W} are ${f.trend.chg > 0 ? 'up' : 'down'} ${pct(Math.abs(f.trend.chg))} on a year earlier. Part of a change like that can come from how many reports police send in, not only from the roads.`);
    else if (f.trend) g.push(`Reported truck and bus crashes in ${national ? `the ${f.trend.states} states and territories with complete reports` : W} held about level with a year earlier.`);
    else g.push(`Read the month-by-month figures for ${W} with care: they follow the reports police send in, and some months are incomplete.`);
    if (f.darkNoLight >= 50 && f.darkNoLightFatal != null && f.dayFatal && f.darkNoLightFatal >= 2 * f.dayFatal) {
      g.push(`On dark roads without street lights, ${pct(f.darkNoLightFatal)} of crashes killed someone, against ${pct(f.dayFatal)} in daylight: speed and how far ahead a driver can see matter more at night.`);
    } else if (ref && f.fatalShare != null && ref.fatalShare != null) {
      g.push(`${pct(f.fatalShare)} of these crashes killed someone, ${f.fatalShare > ref.fatalShare + 0.003 ? 'more than' : f.fatalShare < ref.fatalShare - 0.003 ? 'fewer than' : 'about the same as'} ${refName} (${pct(ref.fatalShare)}).`);
    }
    if (top) g.push(top);
    if (f.slickShare != null && f.slickShare >= 0.1) d.push(`${pct(f.slickShare)} of these crashes happened on a road that was not dry (wet, icy, snowy, slushy or covered in sand, mud or oil). Federal rules (49 CFR 392.14) require extreme caution and a lower speed in those conditions, and stopping if it is not safe to go on.`);
    else d.push(`Most of these crashes (${ps(f.slickShare == null ? null : 1 - f.slickShare)}) happened on dry roads, so the weather is not the main story here: following distance, speed and fatigue are.`);
    if (f.peak) d.push(`The busiest hours for crashes were ${f.peak[0]}. Our ${H.LINK.hos} helps plan driving time and breaks around them.`);
    if (f.outShare != null) c.push(national ? `${pct(f.outShare)} of these crashes involved a company based outside the state where it happened: long-distance freight is a big part of the picture.` : `${pct(f.outShare)} of these crashes involved a company based in another state, so the trucks on ${W}'s roads are not only local fleets.`);
    c.push(`Stay out of a truck's blind spots (if you cannot see the driver in its mirrors, the driver cannot see you), do not cut in close in front of one, and pass on the left. More from ${ROADS}.`);
    if (f.singleShare != null) c.push(`${pct(1 - f.singleShare)} of these crashes involved more than one vehicle.`);
    return advice(g, d, c, ['If you drive a truck or bus', 'If you share the road']);
  }

  const out = [];
  const crumbsOf = (st, extra = []) => [['Home', '/'], ['States', STATES_HUB], [name(st), statePagePath(st)], ...extra];

  // ---- state posts
  for (const st of C.posts) {
    const j = C.data[st], b = j.total, f = facts(b), W = esc(name(st)), where = name(st);
    const p = crashPagePath(st);
    const cps = new Map(C.counties[st].map((x) => [x.code, x]));
    const cLink = (code, n) => (cps.has(code) ? `<a href="${crashCountyPath(st, cps.get(code).slug)}">${esc(n)}</a>` : esc(n));
    const top = j.counties.slice(0, TOP_COUNTIES);
    const topShare = share(sum(top.map((r) => r[2])), b.n);
    const t = `Truck crashes in ${where}`;
    const answer = `Large trucks and buses were in ${int(b.n)} reportable crashes in ${W} from ${esc(WIN)}; ${int(b.fatal)} of them killed someone (${plural(b.killed, 'death')}).${top[0] ? ` ${cLink(top[0][0], top[0][1])} had the most (${int(top[0][2])}).` : ''} Crash reports do not show who was at fault.`;
    const p1 = [];
    p1.push(`This post counts crashes that happened in ${W}, whatever state the trucking or bus company is from. ${f.outShare != null ? `${pct(f.outShare)} of them involved a company based outside ${W}.` : ''}`);
    p1.push(trendLine(W, f));
    if (US) p1.push(`Nationally, ${pct(US.f.fatalShare)} of truck and bus crashes killed someone; in ${W} it was ${pct(f.fatalShare)}. ${f.darkShare != null ? `${pct(f.darkShare)} of ${W}'s crashes happened in the dark (national ${ps(US.f.darkShare)}).` : ''}`);
    const ctyRows = j.counties.map(([code, n, c, fatal, killed, injured], i) => `<tr><td>${i + 1}</td><td class="name">${cLink(code, n)}</td><td>${int(c)}</td><td>${ps(share(c, b.n))}</td><td>${int(fatal)}</td><td>${int(killed)}</td><td>${int(injured)}</td></tr>`);
    if (j.unknownCounty) ctyRows.push(`<tr data-pin><td></td><td class="name">County not given</td><td>${int(j.unknownCounty)}</td><td>${ps(share(j.unknownCounty, b.n))}</td><td></td><td></td><td></td></tr>`);
    const topTxt = top.length >= 2 ? `${list3(top.map((r) => esc(r[1])))} had ${pct(topShare)} of ${W}'s truck crashes. Busy metro and interstate counties see the most truck traffic, so a high count is not a rate.` : '';
    const ctyNote = `<p class="muted">Ranked by crashes. We do not divide by the trucking companies based in a county: most trucks in a county's crashes come from elsewhere${f.outShare != null ? ` (${pct(f.outShare)} of ${W}'s crashes involved an out-of-state company)` : ''}, and FMCSA publishes no truck traffic by county.${j.unknownCounty >= 0.05 * b.n ? ` The report gives no county for ${pct(share(j.unknownCounty, b.n))} of ${W}'s crashes.` : ''} ${cps.size ? `Counties with ${int(CRASH_COUNTY_MIN)} or more crashes have a post of their own.` : ''}</p>`;
    const body = `${tiles(b, f)}
${prose(p1)}
${section(`Which ${W} counties have the most truck crashes?`, ctyNote + tbl(`${where} truck crashes by county`, '<th>#</th><th class="l">County</th><th>Crashes</th><th>Share</th><th>Fatal crashes</th><th>Killed</th><th>Injured</th>', ctyRows) + faultP, 'counties')}
${section(`How have truck crashes in ${W} changed month by month?`, `<p class="muted">By the month the crash happened, newest first. The last ${LAG_MONTHS} months are still being reported.</p>` + monthTable(b, `${where} truck crashes by month`, f) + faultP, 'months')}
${section(`What were the road, light and weather conditions?`, prose([condLine(W, f)]) + conditions(b, where), 'conditions')}
${section(`When do truck crashes happen in ${W}?`, `<p class="muted">By the time and day on the police report. Busiest: ${f.peak ? esc(f.peak[0]) : 'n/a'}.</p>` + whenTables(b, where) + faultP, 'when')}
${crashAdvice(W, f, US?.f, 'nationally', topTxt)}
${cps.size ? section(`Truck crashes by county in ${W}`, `<ul class="linklist">${C.counties[st].map((x) => `<li><a href="${crashCountyPath(st, x.slug)}">${esc(x.name)} <span>${int(j.counties.find((r) => r[0] === x.code)[2])}</span></a></li>`).join('')}</ul>`, 'county-posts') : ''}
<p><a href="${statePagePath(st)}">${esc(H.hubName(st))}</a>${C.us ? ` · <a href="${crashPagePath('US')}">Truck crashes in every state</a>` : ''}</p>`;
    const faq = [
      [`How many truck crashes were there in ${where}?`, `${int(b.n)} crashes involving a large truck or bus were reported in ${W} from ${esc(WIN)}: ${int(b.fatal)} fatal crashes (${plural(b.killed, 'person', 'people')} killed) and ${int(b.injury)} injury crashes (${plural(b.injured, 'person', 'people')} hurt).`],
      top[0] ? [`Which ${where} county has the most truck crashes?`, `${esc(top[0][1])}, with ${int(top[0][2])} crashes (${pct(share(top[0][2], b.n))} of the state's)${top[1] ? `, then ${esc(top[1][1])} (${int(top[1][2])})` : ''}.`] : null,
      [`Are truck crashes in ${where} going up or down?`, f.trend ? trendLine(W, f) : f.gaps.length ? `We cannot tell from this data: ${W} sent few or no reports for ${plural(f.gaps.length, 'month')} of the window.` : `There are too few crashes in the comparable months to call a trend.`],
      f.darkShare != null ? [`How many truck crashes in ${where} happen at night?`, `${pct(f.darkShare)} of the crashes whose report gives the light happened in the dark${f.darkNoLightFatal != null && f.darkNoLight >= 20 ? `; on dark roads without street lights ${pct(f.darkNoLightFatal)} of them killed someone` : ''}.`] : null,
      ['Do these numbers show who caused the crashes?', `No. ${FAULT} The crash file records that a truck or bus was involved, not who was at fault.`],
    ].filter(Boolean);
    const desc = H.noDash(`${t} (${YEAR}): ${int(b.n)} reportable crashes, ${int(b.fatal)} fatal, from FMCSA data. Counties${top[0] ? ` (most: ${top[0][1]})` : ''}, month-by-month trend and road, light and weather conditions. Reports do not show fault.`);
    const h1 = `${t} (${YEAR}): counties, trends and conditions`;
    const html = page({ path: p, title: `${t} (${YEAR}): counties and trends | DOTDecoded`, description: desc, h1, answer, intro: asOfLine,
      crumbs: crumbsOf(st, [['Truck crashes']]), body, faq, src,
      jsonld: [article(h1, desc, p), dataset(`Truck and bus crashes in ${where}`, `Reportable crashes involving large trucks and buses that happened in ${where}, by county, month, light, road surface and weather, from ${WIN}, built from the FMCSA Crash File.`, where, p),
        listLd(`${where} counties by truck crashes`, top.length ? j.counties.slice(0, 10).map(([code, n]) => [n, cps.has(code) ? crashCountyPath(st, cps.get(code).slug) : null]) : [])] });
    out.push({ p, html, kind: 'crash' });

    // ---- county posts
    for (const x of C.counties[st]) {
      const cb = j.detail[x.code], cf = facts(cb), CN = esc(x.name), cp = crashCountyPath(st, x.slug);
      const rank = j.counties.findIndex((r) => r[0] === x.code) + 1;
      const ct = `Truck crashes in ${x.name}, ${where}`;
      const cans = `Large trucks and buses were in ${int(cb.n)} reportable crashes in ${CN} from ${esc(WIN)}, ${pct(share(cb.n, b.n))} of ${W}'s total; ${int(cb.fatal)} of them killed someone (${plural(cb.killed, 'death')}). Crash reports do not show who was at fault.`;
      const cmpRow = (label, a, s2, n) => `<tr><td class="l">${label}</td><td>${ps(a)}</td><td>${ps(s2)}</td>${US ? `<td>${ps(n)}</td>` : ''}</tr>`;
      const cmpTbl = tbl(`${x.name} compared with ${where}`, `<th class="l">Share of crashes</th><th>${esc(x.name)}</th><th>${W}</th>${US ? '<th>United States</th>' : ''}`, [
        cmpRow('Someone killed', cf.fatalShare, f.fatalShare, US?.f.fatalShare),
        cmpRow('Someone hurt', cf.injuryShare, f.injuryShare, US?.f.injuryShare),
        cmpRow('In the dark', cf.darkShare, f.darkShare, US?.f.darkShare),
        cmpRow('Road not dry', cf.slickShare, f.slickShare, US?.f.slickShare),
        cmpRow('Out-of-state company involved', cf.outShare, f.outShare, US?.f.outShare),
        cmpRow('Only one vehicle', cf.singleShare, f.singleShare, US?.f.singleShare),
      ]);
      const others = C.counties[st].filter((o) => o.code !== x.code);
      const cp1 = [
        `${CN} ranks ${H.ordinal(rank)} of ${j.counties.length} ${W} counties for truck crashes. ${cf.outShare != null ? `${pct(cf.outShare)} of its crashes involved a company based outside ${W}.` : ''}`,
        trendLine(CN, cf),
      ];
      const cbody = `${tiles(cb, cf)}
${prose(cp1)}
${section(`How does ${CN} compare with ${W}?`, cmpTbl + faultP, 'compare')}
${section(`How have truck crashes in ${CN} changed month by month?`, monthTable(cb, `${x.name} truck crashes by month`, cf) + faultP, 'months')}
${section(`What were the road, light and weather conditions in ${CN}?`, prose([condLine(CN, cf)]) + conditions(cb, x.name), 'conditions')}
${section(`When do truck crashes happen in ${CN}?`, `<p class="muted">Busiest: ${cf.peak ? esc(cf.peak[0]) : 'n/a'}.</p>` + whenTables(cb, x.name) + faultP, 'when')}
${crashAdvice(CN, cf, f, W, '')}
${others.length ? section(`Other ${W} counties`, `<ul class="linklist">${others.map((o) => `<li><a href="${crashCountyPath(st, o.slug)}">${esc(o.name)} <span>${int(j.counties.find((r) => r[0] === o.code)[2])}</span></a></li>`).join('')}</ul>`, 'other-counties') : ''}
<p><a href="${p}">All truck crashes in ${W}</a> · <a href="${statePagePath(st)}">${esc(H.hubName(st))}</a></p>`;
      const cfaq = [
        [`How many truck crashes were there in ${x.name}?`, `${int(cb.n)} crashes involving a large truck or bus were reported in ${CN} from ${esc(WIN)}: ${int(cb.fatal)} fatal (${plural(cb.killed, 'person', 'people')} killed) and ${int(cb.injury)} with injuries (${plural(cb.injured, 'person', 'people')} hurt).`],
        [`How does ${x.name} rank in ${where}?`, `${H.ordinal(rank)} of ${j.counties.length} counties by the number of truck crashes, with ${pct(share(cb.n, b.n))} of the state's total. A count, not a rate: busy counties carry more trucks.`],
        [`Are truck crashes in ${x.name} going up or down?`, cf.trend ? trendLine(CN, cf) : cf.gaps.length ? `We cannot tell: few or no reports were sent for ${plural(cf.gaps.length, 'month')} of the window.` : 'There are too few crashes in the comparable months to call a trend.'],
        cf.darkShare != null ? [`How many truck crashes in ${x.name} happen at night?`, `${pct(cf.darkShare)} of the crashes whose report gives the light happened in the dark (${W}: ${ps(f.darkShare)}).`] : null,
        ['Do these numbers show who caused the crashes?', `No. ${FAULT}`],
      ].filter(Boolean);
      const cdesc = H.noDash(`${ct} (${YEAR}): ${int(cb.n)} reportable crashes, ${int(cb.fatal)} fatal, ranked ${H.ordinal(rank)} in ${where}. Month-by-month trend, conditions and how it compares with the state. Reports do not show fault.`);
      const ch1 = `${ct} (${YEAR}): trends and conditions`;
      out.push({ p: cp, kind: 'crashCounty', html: page({ path: cp, title: `${ct} (${YEAR}) | DOTDecoded`, description: cdesc, h1: ch1, answer: cans, intro: asOfLine,
        crumbs: crumbsOf(st, [['Truck crashes', p], [x.name]]), body: cbody, faq: cfaq, src,
        jsonld: [article(ch1, cdesc, cp), dataset(`Truck and bus crashes in ${x.name}, ${where}`, `Reportable crashes involving large trucks and buses that happened in ${x.name}, ${where}, by month, light, road surface and weather, from ${WIN}, built from the FMCSA Crash File.`, `${x.name}, ${where}`, cp)] }) });
    }
  }

  // ---- national post
  if (US && C.posts.size) {
    const p = crashPagePath('US'), b = US.t, f = US.f;
    const rows = Object.keys(C.data).sort((a, c) => name(a).localeCompare(name(c))).filter((st) => C.data[st].total.n);
    const byN = [...rows].sort((a, c) => C.data[c].total.n - C.data[a].total.n);
    const link = (st) => (C.posts.has(st) ? `<a href="${crashPagePath(st)}">${esc(name(st))}</a>` : esc(name(st)));
    const fatalBy = rows.filter((st) => C.data[st].total.n >= 1000).sort((a, c) => share(C.data[a].total.fatal, C.data[a].total.n) - share(C.data[c].total.fatal, C.data[c].total.n));
    const trs = rows.map((st) => {
      const t = C.data[st].total, top = C.data[st].counties[0];
      return `<tr><td class="name">${link(st)}</td><td>${int(t.n)}</td><td>${int(t.fatal)}</td><td>${int(t.killed)}</td><td>${int(t.injured)}</td><td>${ps(share(t.fatal, t.n))}</td><td class="l">${top ? esc(top[1]) : ''}</td></tr>`;
    });
    trs.push(`<tr data-pin><td class="name">United States</td><td>${int(b.n)}</td><td>${int(b.fatal)}</td><td>${int(b.killed)}</td><td>${int(b.injured)}</td><td>${ps(f.fatalShare)}</td><td></td></tr>`);
    const t = 'Truck crashes by state';
    const answer = `Large trucks and buses were in ${int(b.n)} reportable crashes in the US from ${esc(WIN)}; ${int(b.fatal)} of them killed someone (${plural(b.killed, 'death')}). ${link(byN[0])} had the most (${int(C.data[byN[0]].total.n)}). Crash reports do not show who was at fault.`;
    const ps1 = [
      `Each crash is counted in the state where it happened, whatever state the company is from. Counts follow how much truck traffic a state carries, so the table is sorted by state name: click a column header to rank it.`,
      US.trend ? `In the ${US.trend.states} states and territories with complete reports, ${trendLine('', { gaps: [], trend: US.trend }).replace(/^From/, 'from')}` : '',
      fatalBy.length >= 2 ? `Among states with 1,000 or more crashes, the share that killed someone ran from ${pct(share(C.data[fatalBy[0]].total.fatal, C.data[fatalBy[0]].total.n))} in ${link(fatalBy[0])} to ${pct(share(C.data[fatalBy[fatalBy.length - 1]].total.fatal, C.data[fatalBy[fatalBy.length - 1]].total.n))} in ${link(fatalBy[fatalBy.length - 1])}.` : '',
    ];
    const gapStates = rows.filter((st) => facts(C.data[st].total).gaps.length);
    const body = `${tiles(b, f)}
${prose(ps1)}
${section('How many truck crashes happened in each state?', `<p class="muted">Crashes involving a large truck or bus, ${esc(WIN)}. "Most crashes" is the county with the highest count.${gapStates.length ? ` ${list3(gapStates.map((st) => esc(name(st))))} sent few or no reports for some months, so their totals are low.` : ''}</p>` + tbl('Truck crashes by state', '<th class="l">State</th><th>Crashes</th><th>Fatal crashes</th><th>Killed</th><th>Injured</th><th>Share fatal</th><th class="l">Most crashes</th>', trs) + faultP, 'states')}
${section('How have US truck crashes changed month by month?', monthTable(b, 'US truck crashes by month', f) + faultP, 'months')}
${section('What were the road, light and weather conditions?', prose([condLine('the US', f)]) + conditions(b, 'US'), 'conditions')}
${section('When do truck crashes happen?', `<p class="muted">Busiest: ${f.peak ? esc(f.peak[0]) : 'n/a'}.</p>` + whenTables(b, 'US') + faultP, 'when')}
${crashAdvice('the US', f, null, '', '', true)}`;
    const top5 = byN.slice(0, 5);
    const faq = [
      ['Which state has the most truck crashes?', `${esc(name(byN[0]))}, with ${int(C.data[byN[0]].total.n)} crashes involving a large truck or bus from ${esc(WIN)}${byN[1] ? `, then ${esc(name(byN[1]))} (${int(C.data[byN[1]].total.n)})` : ''}.`],
      ['How many people die in truck crashes in the US?', `${int(b.killed)} people died in ${int(b.fatal)} crashes involving a large truck or bus reported from ${esc(WIN)}, in FMCSA data.`],
      ['What share of truck crashes kill someone?', `${pct(f.fatalShare)} nationally. On dark roads without street lights it was ${ps(f.darkNoLightFatal)}, in daylight ${ps(f.dayFatal)}.`],
      ['Do these numbers show who caused the crashes?', `No. ${FAULT}`],
    ];
    const desc = H.noDash(`${t} (${YEAR}): ${int(b.n)} reportable truck and bus crashes in the US, ${int(b.fatal)} fatal, from FMCSA data. Every state, its top county, monthly trend and conditions. Reports do not show fault.`);
    const h1 = `${t} (${YEAR}): where trucks and buses crash`;
    out.push({ p, kind: 'crashUs', html: page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1, answer, intro: asOfLine,
      crumbs: [['Home', '/'], ['States', STATES_HUB], ['Truck crashes']], body, faq, src,
      jsonld: [article(h1, desc, p), dataset('Truck and bus crashes by state', `Reportable crashes involving large trucks and buses in every US state and territory, by state, county, month, light, road surface and weather, from ${WIN}, built from the FMCSA Crash File.`, 'United States', p),
        listLd('States with the most truck crashes', top5.map((st) => [name(st), C.posts.has(st) ? crashPagePath(st) : null]))] }) });
  }

  function condLine(W, f) {
    const parts = [];
    if (f.darkShare != null) parts.push(`${pct(f.darkShare)} of crashes in ${W} happened in the dark`);
    if (f.slickShare != null) parts.push(`${pct(f.slickShare)} on a road that was not dry`);
    if (f.badWxShare != null) parts.push(`${pct(f.badWxShare)} in rain, snow, sleet, fog, blowing dust or strong wind`);
    let s = parts.length ? `${parts.join(', ')}.` : '';
    s = s.charAt(0).toUpperCase() + s.slice(1);
    if (f.darkNoLight >= 20 && f.darkNoLightFatal != null && f.dayFatal != null) s += ` Someone died in ${pct(f.darkNoLightFatal)} of the crashes on dark roads without street lights, against ${pct(f.dayFatal)} in daylight.`;
    return s;
  }
  return out;
}
