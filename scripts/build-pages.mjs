#!/usr/bin/env node
// Pre-renders the article pages Google can read: real HTML at clean path URLs, built from the data.
// Usage: node scripts/build-pages.mjs <siteDir> [origin]
//   siteDir: folder holding the pages and data/ (_site in the deploy workflow). Pages are written into it.
//   origin:  default https://dotdecoded.com
// Writes: states/index.html (hub), state/<st>/index.html (56), state/<st>/<ranking>/index.html (every
//   list with a count), us/<ranking>/index.html (national lists), city/<st>/<city>/index.html (cities
//   that pass CITY_PAGE_MIN in assets/js/paths.js), state/<st>/new-this-week/, us/new-this-week/, the home page index.html
//   (national facts; not when siteDir is the repo itself), the CDL school posts us/cdl-schools/, state/<st>/cdl-schools/
//   and city/<st>/<city>/cdl-schools/ (when data/schools/ exists, from scripts/build-schools.mjs), the city x cargo posts
//   city/<st>/<city>/cargo-<cargo>/ (scripts/city-cargo.mjs, above CITY_CARGO_MIN), the towing posts us/, state/<st>/ and
//   city/<st>/<city>/towing-companies/ (scripts/towing.mjs), us/revoked-this-week/ and state/<st>/revoked-this-week/
//   (when the release has states/*-revoked.json; scripts/revoked-pages.mjs), the truck crash posts us/truck-crashes/,
//   state/<st>/truck-crashes/ and state/<st>/truck-crashes/<county>/ (scripts/crash-pages.mjs, when data/crashes/ exists),
//   404.html, and pages.json (every path + lastmod,
//   read by build-sitemaps.mjs and check-pages.mjs). Add --record to save new pages' first-publish dates.
// Every number on a page comes from the data. A missing figure drops its sentence; nothing is padded.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATE_NAMES } from '../assets/js/states.js';
import { footerHtml, QB_CDL } from '../assets/js/footer.js';
import { SOURCE, sourceText, LOGO, MEANING } from '../assets/js/source.js';
import { stampSite } from './stamp.mjs';
import { writeStubs } from './legacy-stubs.mjs';
import { FIXED } from './routes.mjs';
import { sortableTables } from './table-markup.mjs';
import { cityHasPage, cityPagePath, statePagePath, rankingPagePath, schoolsPagePath, schoolsCityPath, CITY_PAGE_MIN, STATES_HUB } from '../assets/js/paths.js';
import { slugify, CARRIER_FIELDS, stateCategoriesPath } from '../assets/js/datalayout.js';
import { mergeCategories, categoriesFromShards, categoryDefs, catRow, medianTrucks } from './categories.mjs';
import { newHead, newRow } from '../assets/js/new-week.js';
import { buildBlog, BLOG, FEED } from './blog.mjs';
import { createCityCargo, CITY_CARGO_MIN } from './city-cargo.mjs';
import { createTowing } from './towing.mjs';
import { revokedPosts, REVOKED_US_PATH } from './revoked-pages.mjs';
import { loadCrashes, crashPages } from './crash-pages.mjs';
import { crashPagePath } from '../assets/js/paths.js';
import { createDriverLists, trainingPagePath } from './driver-lists.mjs';
import { createCalendar, CAL_PATH } from './inspection-calendar.mjs';
import { estimateInputs, makeEstimates, checkEstimates, mergeChecks, browserSpec } from './estimates.mjs';
import { liveBand, accuracyHtml } from './live-pages.mjs';
import { suspectSize, BADGE_PILL } from '../assets/js/badge-rule.js';
import { loadBadgeSet } from './badge-set.mjs';
import { parseNoAddress } from './no-address.mjs';
import { PLACE_MIN, PLACE_FEW, placeRate, placeCombined, isTerritory, rankedAsState, statesWord, rankStates } from '../assets/js/place-rate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.resolve(process.argv[2] || '.');
const ORIGIN = (process.argv[3] || 'https://dotdecoded.com').replace(/\/+$/, '');
const DATA = path.join(SITE, 'data');
const read = (p) => parseNoAddress(fs.readFileSync(p, 'utf8')); // addresses typed into name boxes cut (no-address.mjs)

const meta = read(path.join(DATA, 'meta.json'));
const BUILT = meta.builtAt.slice(0, 10);
const YEAR = BUILT.slice(0, 4);
const NAT = meta.national;
const SAFE = meta.thresholds.safest;

// ---------------------------------------------------------------- formatting
const nf = new Intl.NumberFormat('en-US');
const int = (n) => nf.format(n);
const pct = (r, d = 1) => `${(r * 100).toFixed(d)}%`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => { const s = String(d).replace(/-/g, ''); return `${MONTHS[Number(s.slice(4, 6)) - 1]} ${Number(s.slice(6, 8))}, ${s.slice(0, 4)}`; };
const monthYear = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const WIN_FROM = monthYear(meta.window.months[0]);
const WIN_TO = monthYear(meta.window.months[meta.window.months.length - 1]);
const noDash = (s) => s.replace(/\s*[\u2013\u2014]\s*/g, (m) => (/\s/.test(m) ? ', ' : ' to '));
// Same rule as core.js nice(): "B&H HEAVY HAUL LLC" -> "B&H Heavy Haul LLC".
const KEEP_UPPER = new Set(['LLC', 'LLP', 'LP', 'PC', 'PLLC', 'USA', 'US', 'II', 'III', 'IV', 'DBA', 'JR', 'SR', 'UPS', 'FedEx']);
const nice = (s) => (s || '').split(/(\s+|-|\/)/).map((w) => {
  if (!/[A-Za-z]/.test(w)) return w;
  const u = w.toUpperCase();
  if (KEEP_UPPER.has(u.replace(/[.,]/g, '')) || /&/.test(w) || !/[AEIOUY]/.test(u)) return u;
  return u[0] + u.slice(1).toLowerCase();
}).join('');
const cmp = (rate, nat) => (rate < nat ? 'lower than' : rate > nat ? 'higher than' : 'the same as');
const list3 = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const placeName = (st) => (st === 'US' ? 'the United States' : STATE_NAMES[st] || st);
const RATING = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
// Land neighbours, for "vs neighbouring states". Islands and territories compare with the nation only.
const NEIGHBORS = {
  AL: 'FL GA MS TN', AZ: 'CA CO NM NV UT', AR: 'LA MO MS OK TN TX', CA: 'AZ NV OR', CO: 'AZ KS NE NM OK UT WY', CT: 'MA NY RI',
  DE: 'MD NJ PA', DC: 'MD VA', FL: 'AL GA', GA: 'AL FL NC SC TN', ID: 'MT NV OR UT WA WY', IL: 'IN IA KY MO WI', IN: 'IL KY MI OH',
  IA: 'IL MN MO NE SD WI', KS: 'CO MO NE OK', KY: 'IL IN MO OH TN VA WV', LA: 'AR MS TX', ME: 'NH', MD: 'DE PA VA WV DC',
  MA: 'CT NH NY RI VT', MI: 'IN OH WI', MN: 'IA ND SD WI', MS: 'AL AR LA TN', MO: 'AR IL IA KS KY NE OK TN', MT: 'ID ND SD WY',
  NE: 'CO IA KS MO SD WY', NV: 'AZ CA ID OR UT', NH: 'ME MA VT', NJ: 'DE NY PA', NM: 'AZ CO OK TX UT', NY: 'CT MA NJ PA VT',
  NC: 'GA SC TN VA', ND: 'MN MT SD', OH: 'IN KY MI PA WV', OK: 'AR CO KS MO NM TX', OR: 'CA ID NV WA', PA: 'DE MD NJ NY OH WV',
  RI: 'CT MA', SC: 'GA NC', SD: 'IA MN MT NE ND WY', TN: 'AL AR GA KY MS MO NC VA', TX: 'AR LA NM OK', UT: 'AZ CO ID NV NM WY',
  VT: 'MA NH NY', VA: 'KY MD NC TN WV DC', WA: 'ID OR', WV: 'KY MD OH PA VA', WI: 'IL IA MI MN', WY: 'CO ID MT NE SD UT',
};

// ---------------------------------------------------------------- quality bar (owner rule: no thin pages)
// A page is generated only when it has enough real, distinct data to say something specific.
const MIN_ROWS = 10;          // every list page shows a table of at least this many carriers
const STATE_MIN = { carriers: 200, insp: 500 }; // a state page needs this much to compare it with anything
const DUP_OVERLAP = 0.6;      // a list sharing this share of its top carriers with a list already kept is dropped
const cut = { schoolThin: 0, schoolCityThin: 0, stateThin: 0, rankShort: 0, rankDup: 0, cityThin: 0, cityShort: 0, cityListShort: 0, cityListDup: 0, natShort: 0, natDup: 0, newThin: 0, cityCargoShort: 0, cityCargoThin: 0, cityCargoDupCity: 0, cityCargoDupCargo: 0, cityCargoDupState: 0, revokedThin: 0 };
// Lists kept first when two overlap: the headline lists, then safety, then work, then size and cargo.
const LIST_ORDER = ['safest', 'biggest', 'safest-10-49', 'safest-50-199', 'safest-200-plus', 'most-improved', 'hazmat-safest', 'bus-safest', 'intrastate-safest', 'miles-per-truck', 'intrastate'];
const listRank = (slug) => { const i = LIST_ORDER.indexOf(slug); return i < 0 ? LIST_ORDER.length : i; };

// ---------------------------------------------------------------- rows (compact carrier rows, carrier-row.js)
const R = { dot: 0, name: 1, city: 2, pu: 3, drv: 4, vi: 5, vo: 6, di: 7, do: 8, crashes: 9, rating: 10 };
const rate = (oos, n) => (n >= 5 ? oos / n : null);
// A place (state, territory, city, county, category): PLACE_MIN inspections or no rate (assets/js/place-rate.js).
const prate = placeRate;
const prateCell = (r, ref) => (r != null ? `${pct(r)} ${delta(r, ref, { arrow: true })}` : PLACE_FEW);
const rateCell = (oos, n) => (n >= 5 ? `${pct(oos / n)}<br><small>of ${int(n)}</small>` : `<small>${n ? 'Too few' : 'None'}</small>`);
const carrierUrl = (dot) => `/carrier/?dot=${dot}`;
// Company views are noindex lookups: links to them are nofollow so crawlers stay on the place pages.
// Safety badge (owner 2026-12-16, assets/js/badge-rule.js): a check mark after the name of every company that
// qualifies, and a legend under any table that has one (badgeLegend). The shards decide (an out-of-service
// order is not in the compact rows); a release without layout 2 shards marks nothing.
const t0Badge = Date.now();
const BADGE = loadBadgeSet(DATA, meta);
if (BADGE) {
  const top = Object.entries(BADGE.byState).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([st, n]) => `${st} ${int(n)}`).join(', ');
  console.log(`safety badge: ${int(BADGE.total)} of ${int(BADGE.carriers)} companies qualify (${top}; GA ${int(BADGE.byState.GA || 0)}, TX ${int(BADGE.byState.TX || 0)}, VT ${int(BADGE.byState.VT || 0)}), read in ${((Date.now() - t0Badge) / 1000).toFixed(1)} s`);
} else console.log('safety badge: no carrier shards in this release (data layout 2 needed), list tables carry no badge marks');
const hasBadge = (dot) => !!BADGE?.dots.has(Number(dot));
// The pill (badge-rule.js BADGE_PILL, about 95 bytes a marked row); site.css tints the row through tr:has(.sb).
const SB_MARK = ` ${BADGE_PILL}`;
const badgeMark = (dot) => (hasBadge(dot) ? SB_MARK : '');
const badgeLegend = (dots) => (dots.some(hasBadge) ? `<p class="muted tbl-foot sb-legend">${BADGE_PILL} Better than national out-of-service rates: ${SAFE.minPowerUnits}+ trucks, ${SAFE.minDriverInsp}+ driver and ${SAFE.minVehicleInsp}+ vehicle inspections, both rates at or below national, no out-of-service order, not rated Unsatisfactory. Not an FMCSA endorsement. <a href="/about/#badge">The rule</a></p>` : '');
const carrierCell = (r, city) => `<a rel="nofollow" href="${carrierUrl(r[R.dot])}">${esc(nice(r[R.name]))}</a>${badgeMark(r[R.dot])}<br><small>USDOT ${r[R.dot]}${city ? `, ${esc(nice(r[R.city]))}` : ''}</small>`;
const ratingCell = (r) => esc(RATING[r[R.rating]] || 'None');
const fine = (r) => r[R.pu] > 0 && !suspectSize(r[R.pu], r[R.drv], r[R.vi] + r[R.di]);

// A column: [label, cell(row), numeric, secondary]. Secondary columns are hidden on phones (CSS .x),
// so the key columns fit a 390 px screen without sideways scrolling.
function columns(kind, cols, { city = true } = {}) {
  const ix = Object.fromEntries((cols || []).map((c, i) => [c, i]));
  const name = ['Carrier', (r) => carrierCell(r, city)];
  const trucks = ['Trucks', (r) => int(r[R.pu]), 1];
  const veh = ['Vehicle OOS', (r) => rateCell(r[R.vo], r[R.vi]), 1];
  const drv = ['Driver OOS', (r) => rateCell(r[R.do], r[R.di]), 1];
  const crashes = ['Crashes', (r) => int(r[R.crashes]), 1, 1];
  const rating = ['Rating', ratingCell, 0, 1];
  if (kind === 'improved') {
    const share = (a, b) => (b ? `${pct(a / b)}<br><small>${int(a)} of ${int(b)}</small>` : '');
    return [name, [...trucks, 1],
      ['OOS, year before', (r) => share(r[ix.priorOos], r[ix.priorChecks]), 1],
      ['OOS, last year', (r) => share(r[ix.recentOos], r[ix.recentChecks]), 1],
      crashes, rating];
  }
  if (kind === 'miles') {
    return [name, [...trucks, 1],
      ['Miles per truck', (r) => int(r[ix.milesPerTruck]), 1],
      ['Total miles', (r) => `${int(r[ix.miles])}<br><small>for ${esc(r[ix.milesYear])}</small>`, 1, 1],
      ['Drivers', (r) => int(r[R.drv]), 1, 1], [...veh, 1]];
  }
  if (kind === 'safest') {
    return [name, trucks,
      ['Out of service', (r) => `${pct((r[R.vo] + r[R.do]) / (r[R.vi] + r[R.di]))}<br><small>of ${int(r[R.vi] + r[R.di])} checks</small>`, 1],
      [...veh, 1], [...drv, 1], crashes, rating];
  }
  return [name, trucks, ['Drivers', (r) => int(r[R.drv]), 1, 1], veh, [...drv, 1], crashes, rating];
}
const cls = (...c) => { const s = c.filter(Boolean).join(' '); return s ? ` class="${s}"` : ''; };

function table(rows, cols, caption) {
  if (!rows.length) return '';
  const th = cols.map(([l, , n, x]) => `<th${cls(!n && 'l', x && 'x')}>${l}</th>`).join('');
  const body = rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(([l, f, n, x]) => `<td${cls(!n && (l === 'Carrier' ? 'name' : 'l'), x && 'x')}>${f(r)}</td>`).join('')}</tr>`).join('\n');
  const legend = cols.some(([l]) => l === 'Carrier') ? badgeLegend(rows.map((r) => r[R.dot])) : '';
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th>#</th>${th}</tr></thead><tbody>\n${body}\n</tbody></table></div>${legend}</div>`;
}

// ---------------------------------------------------------------- page shell
// No Google tag in the head (since 2026-12-16): analytics is sent by assets/js/ga.js, imported by core.js.
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ICON = indexHtml.match(/<link rel="icon"[^>]*>/)[0];
// Up/down against the national figure, as on a market board: an arrow and a sign in text (never colour
// alone), red when worse (more out of service), green when better. Within 0.1 point: level.
const delta = (r, ref, { pts = false, arrow = false } = {}) => {
  if (r == null || ref == null) return '';
  const d = (r - ref) * 100;
  if (arrow) return Math.abs(d) < 0.1 ? '' : `<span class="dn ${d > 0 ? 'dn-bad' : 'dn-good'}" title="${Math.abs(d).toFixed(1)} points ${d > 0 ? 'above' : 'below'} national"><span aria-hidden="true">${d > 0 ? '▲' : '▼'}</span><span class="sr-only">${d > 0 ? 'above' : 'below'} national</span></span>`;
  if (Math.abs(d) < 0.1) return `<span class="dn dn-flat">= level</span>`;
  return `<span class="dn ${d > 0 ? 'dn-bad' : 'dn-good'}">${d > 0 ? '▲' : '▼'} ${d > 0 ? '+' : '-'}${Math.abs(d).toFixed(1)}${pts ? ' pts' : ''}</span>`;
};
// ---------------------------------------------------------------- weekly history (history/, scripts/build-history.mjs)
// Saved weekly summaries let a page say how a figure moved since an earlier data date. Only files with an
// OLDER data date than this build count: with one week saved (or none) nothing is shown, never a fake 0%.
// HISTORY_DIR overrides the folder (local tests with a scratch copy; never commit a fake week).
const HIST_DIR = path.resolve(process.env.HISTORY_DIR || path.join(ROOT, 'history'));
const HIST_ALL = (fs.existsSync(HIST_DIR) ? fs.readdirSync(HIST_DIR) : []).filter((f) => /^\d{4}-W\d{2}\.json$/.test(f))
  .map((f) => read(path.join(HIST_DIR, f))).filter((h) => h.v === 1 && h.dataDate <= BUILT).sort((a, b) => a.dataDate.localeCompare(b.dataDate));
const HIST = HIST_ALL.filter((h) => h.dataDate < BUILT);
const daysBefore = (d) => Math.round((Date.parse(BUILT) - Date.parse(d)) / 864e5);
// Week over week: the newest earlier file within 35 days. Year over year: the file closest to 364 days back (within 10).
const H_WEEK = [...HIST].reverse().find((h) => daysBefore(h.dataDate) <= 35) || null;
const H_YEAR = HIST.filter((h) => Math.abs(daysBefore(h.dataDate) - 364) <= 10).sort((a, b) => Math.abs(daysBefore(a.dataDate) - 364) - Math.abs(daysBefore(b.dataDate) - 364))[0] || null;
// A place's saved row as { col: value }: 'US', a state, or a city (slug; cities use cityCols).
const histRow = (h, st, slug) => {
  const r = slug ? h.cities?.[st]?.[slug] : st === 'US' ? h.us : h.states?.[st];
  return r ? Object.fromEntries((slug ? h.cityCols : h.cols).map((k, i) => [k, r[i]])) : null;
};
const histDate = (h) => { const [y, m, d] = h.dataDate.split('-').map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${d}${String(y) === YEAR && h !== H_YEAR ? '' : `, ${y}`}`; };
// "▲ 0.3% vs Dec 8": neutral colour, since more or fewer companies is neither good nor bad.
const chgCount = (cur, old, h) => {
  if (cur == null || !old) return '';
  const d = (cur - old) / old * 100;
  return `<span class="dn dn-flat">${Math.abs(d) < 0.05 ? 'level' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}%`} vs ${histDate(h)}</span>`;
};
// "▲ +0.2 pts vs Dec 8" for out-of-service rates: red when up (worse), green when down; arrow and sign are text.
const chgRate = (cur, old, h) => {
  if (cur == null || old == null) return '';
  const d = (cur - old) * 100;
  if (Math.abs(d) < 0.05) return `<span class="dn dn-flat">level vs ${histDate(h)}</span>`;
  return `<span class="dn ${d > 0 ? 'dn-bad' : 'dn-good'}">${d > 0 ? '▲ +' : '▼ -'}${Math.abs(d).toFixed(1)} pts vs ${histDate(h)}</span>`;
};
/** Changes for a place's stat tiles: { carriers, vr, dr } as HTML, or null without an earlier saved week. */
function placeChanges(st, sum, slug) {
  const out = { carriers: [], vr: [], dr: [] };
  for (const h of [H_WEEK, H_YEAR].filter(Boolean)) {
    const o = histRow(h, st, slug);
    if (!o) continue;
    out.carriers.push(chgCount(sum.carriers, o.carriers, h));
    out.vr.push(chgRate(prate(sum.vo, sum.vi), prate(o.vo, o.vi), h));
    out.dr.push(chgRate(prate(sum.do, sum.di), prate(o.do, o.di), h));
  }
  return out.carriers.some(Boolean) ? out : null;
}
// Left / joined the active list (census.left / census.joined, build-history.mjs with two snapshots): saved in
// the file of THIS data, so read only from a file with this build's data date. Absent: nothing shown.
const H_CENSUS = HIST_ALL.find((h) => h.dataDate === BUILT && h.census?.since && h.census.since < BUILT) || null;
function censusLine(st) {
  const c = H_CENSUS?.census, k = st === 'US' ? 'us' : st;
  if (!c || !(k in c.left || k in c.joined)) return '';
  const l = c.left[k] || 0, j = c.joined[k] || 0, W = st === 'US' ? 'U.S.' : esc(placeName(st));
  const net = j - l;
  return `<p class="muted census"><b>Left and joined the active list:</b> between ${esc(longDate(c.since))} and ${esc(longDate(BUILT))}, ${plural(l, `${W} company`, `${W} companies`)} dropped off FMCSA's list of active carriers and ${int(j)} joined it (${net === 0 ? 'no net change' : `net ${net > 0 ? 'gain' : 'loss'} of ${int(Math.abs(net))}`}). Joined counts new registrations and companies made active again${st === 'US' ? '' : '; a company that moved to or from another state counts in neither'}.</p>`;
}
const histNote = (ch) => (ch ? `<p class="muted tiles-chg">Changes compare this data (${esc(longDate(BUILT))}) with the figures we saved on ${list3([H_WEEK, H_YEAR].filter(Boolean).map((h) => esc(longDate(h.dataDate))))}. Out-of-service rates cover a rolling 24-month window, so they move slowly.</p>` : '');

// The bar of moving figures pinned to the bottom of every page (same markup as core.js tickerHtml; owner 2026-12-18:
// "numbers we dont understand ... have a bunch of random stuff on that footer and make the text a bit bigger"). Every
// item says in plain words what its number is, for where and when; no bare codes. The page carries a few (barPage):
// a state or city page its state's facts first, then the country's. The rest (every state, records and counts from
// across the site, barMore below) is `f` in assets/live/estimates.json, which edge-act.js barExtras reads on the
// first interaction, like the live counters, so first visits stay light. Moves from the first paint (site.css `tk`;
// --tk-d sets the keyframe's lap to about 34 px/s for this strip, estimated from its text).
const ST_PAGE = /^\/(?:state|city)\/([a-z]{2})\//;
const barSpan = (h) => `<span>${h}</span>`;
const BAR_SRC = `Trucking facts from ${SOURCE}, as of ${longDate(BUILT)}`;
const barNational = () => [
  barSpan(`<b>${int(US_CARRIERS)}</b> active trucking and bus companies in the US`),
  barSpan(`Nationwide, <b>${pct(NAT.vehicleOosRate)}</b> of truck inspections ended <a href="/learn/out-of-service/">out of service</a>: the truck was taken off the road until a problem was fixed`),
  barSpan(`Nationwide, <b>${pct(NAT.driverOosRate)}</b> of driver inspections ended with the driver out of service`),
  barSpan(`<b>${int(NAT.totalInsp)}</b> roadside inspections from ${WIN_FROM} to ${WIN_TO}`),
];
// The 50 states and DC with a page's worth of data (STATE_MIN, like statePagesBuilt) and their figures, for rankings.
const barRanked = (f, dir = 1) => states.filter((st) => rankedAsState(st) && heads[st]?.summary && heads[st].summary.carriers >= STATE_MIN.carriers
  && heads[st].summary.insp >= STATE_MIN.insp && f(st) != null).sort((a, b) => dir * (f(a) - f(b)));
const barVr = (st) => prate(heads[st].summary.vo, heads[st].summary.vi);
const barWeek = (st) => NEWS[st]?.week.length;
const barBiggest = (st) => {
  const e = (heads[st]?.rankings || []).find((l) => l.slug === 'biggest');
  return e ? (rankingOf(st, e)?.rows || []).find(fine) || null : null;
};
/** The state's own facts for its hub and every post under /state/<st>/ and /city/<st>/. */
function barLocal(st) {
  const s = heads[st]?.summary;
  if (!s) return [];
  const w = esc(placeName(st)), out = [];
  const rateItem = (r, n, what, nat) => (r != null ? `${w}: <b>${pct(r)}</b> of ${what} inspections ended out of service (national ${pct(nat)})`
    : `${w}: ${int(n)} ${what} inspections, not enough data for an out-of-service rate (a rate needs ${PLACE_MIN})`);
  out.push(rateItem(prate(s.vo, s.vi), s.vi, 'truck', NAT.vehicleOosRate), rateItem(prate(s.do, s.di), s.di, 'driver', NAT.driverOosRate));
  const most = barRanked((x) => heads[x].summary.carriers, -1), at = most.indexOf(st);
  out.push(`<b>${int(s.carriers)}</b> active trucking and bus companies based in ${w}${at >= 0 ? `, the ${at ? `${ordinal(at + 1)} most` : 'most'} of the ${statesWord(most)}` : ''}`);
  if (barWeek(st) != null) out.push(`<b>${int(barWeek(st))}</b> new trucking companies registered in ${w} this week`);
  if (BADGE) out.push(`<b>${int(BADGE.byState[st] || 0)}</b> companies in ${w} earn our safety badge`);
  out.push(`<b>${int(s.crashes)}</b> truck and bus crashes involving ${w} companies from ${WIN_FROM} to ${WIN_TO} (crash reports do not show fault)`);
  const sz = heads[st].sizes || [], listed = sz.reduce((a, x) => a + x.carriers, 0), one = sz.find((x) => x.label === '1')?.carriers;
  if (listed >= 100 && one != null) out.push(`<b>${pct(one / listed, 0)}</b> of ${w} companies run a single truck (self-reported)`);
  const big = barBiggest(st);
  if (big) out.push(`Biggest fleet based in ${w}: <b>${esc(nice(big[R.name]))}</b>, ${int(big[R.pu])} trucks (self-reported)`);
  return out.map((h) => barSpan(h));
}
const barCache = new Map();
/** The bar for one page path: a few items, local first. */
function barPage(p) {
  const st = (p.match(ST_PAGE)?.[1] || '').toUpperCase();
  const key = heads[st] ? st : '';
  if (barCache.has(key)) return barCache.get(key);
  // Short (owner 2026-12-18: "dont make it long ... schedule deferent thing per hour"): the source, the state's first
  // three facts, the country's four (road.js reads two of them); the state's other facts wait in a `.tk-more`
  // template for the hourly laps of edge-act.js crawl. One copy stays under about 5,000 px.
  const loc = key ? barLocal(key) : [];
  const items = [barSpan(BAR_SRC), ...loc.slice(0, 3), ...barNational()];
  // About 7.1 px a character of 15 px text plus the item's padding and rule: a lap of one copy at about 34 px/s.
  const px = items.reduce((a, h) => a + plain(h).length * 7.1 + 33, 0);
  const html = `<span class="tk-live">Trucking facts<small>${SOURCE}, as of ${esc(longDate(BUILT).replace(/^([A-Z][a-z]{2})[a-z]*/, '$1'))}</small></span><div class="tk-win"><div class="tk-track" style="--tk-d:${Math.round(px / 34)}s">${items.join('')}</div>${loc.length > 3 ? `<template class="tk-more">${loc.slice(3).join('')}</template>` : ''}</div>`;
  barCache.set(key, html);
  return html;
}
const plain = (h) => String(h).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

/**
 * One page. Every generated page reads like a post: H1, a one-sentence answer under it, the data date
 * and source, short sections under question H2s, advice, a visible FAQ. faq: [[question, answerHtml]]
 * is rendered at the end and becomes the FAQPage JSON-LD, so the schema always matches the visible text.
 */
// The footer (assets/js/footer.js), built once on first use: by then the build knows which states have
// a post and which national lists exist, so every link resolves.
const US_LIST_LABELS = { safest: 'Safest U.S. fleets', biggest: 'Biggest U.S. fleets', 'most-improved': 'Most improved U.S. fleets', 'hazmat-safest': 'Safest hazmat fleets' };
let footerCache = null;
// The inspection calendar alert (assets/js/blitz.js), set once the calendar is known (createCalendar below); '' when no event is near.
let BLITZ = '';
const footer = () => (footerCache ||= footerHtml({
  stateHref: (st) => (statePagesBuilt.has(st) ? statePagePath(st) : `/state/?st=${st}`),
  lists: [...Object.entries(US_LIST_LABELS).filter(([slug]) => natSlugs.has(slug)).map(([slug, label]) => [label, rankingPagePath('US', slug)]), ['New companies this week', NEW_US ? NEW_US_PATH : '/#new'], ...(CRASH.us && CRASH.posts.size ? [['Truck crashes by state', crashPagePath('US')]] : []), ['All posts (blog)', BLOG]],
  asOf: longDate(BUILT), year: YEAR,
}));

function page({ path: p, title, description, h1, answer, intro = '', crumbs, body, jsonld = [], faq = [], noindex = false, nav = 'state', hero = '', src = sources }) {
  const url = `${ORIGIN}${p}`;
  const crumbLd = crumbs && {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${ORIGIN}${href || p}` })),
  };
  const faqLd = faq.length && {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } })),
  };
  const ld = [...jsonld, crumbLd, faqLd].filter(Boolean).map((o) => `<script type="application/ld+json">${noDash(JSON.stringify(o)).replace(/</g, '\\u003c')}</script>`).join('\n');
  const cur = (k) => (k === nav ? ' aria-current="page"' : '');
  const faqHtml = faq.length ? `<section class="faq" id="faq"><h2>Questions and answers</h2>${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join('\n')}</section>` : '';
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="/">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex,follow">' : `<link rel="canonical" href="${esc(url)}">`}
${noindex ? '' : `<meta property="og:type" content="${p === '/' ? 'website' : 'article'}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:site_name" content="DOTDecoded">
<link rel="alternate" type="application/rss+xml" title="DOTDecoded" href="${FEED}">
`}${ICON}
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f6f6f9" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0d18" media="(prefers-color-scheme: dark)">
<script>try{var l=localStorage,d=document.documentElement,t=l.getItem('dd-theme');if(t==='light'||t==='dark')d.dataset.theme=t;d.dataset.color=l.getItem('dd-color')==='terminal'?'terminal':'market'}catch(e){}</script>
<link rel="stylesheet" href="/assets/css/site.css">
<link rel="stylesheet" href="/assets/css/lists.css">
<script type="module" src="/assets/js/static-page.js"></script>
${ld}
</head>
<body data-nav="${nav}" data-page="${p === '/404.html' ? '404' : p === '/' ? 'index' : p.split('/')[1]}">
<a class="skip" href="${p}#main">Skip to content</a>
<div class="ticker" aria-label="Trucking facts from FMCSA data"><div class="wrap" id="ticker" tabindex="-1">${barPage(p)}</div></div>
<header class="site-header"><div class="wrap">
${LOGO}
<nav class="site-nav" aria-label="Main"><a href="/search/">Search</a><a href="${STATES_HUB}"${cur('state')}>States</a><a href="/rankings/"${cur('ranking')}>Rankings</a><a href="/compare/">Compare</a><a href="/tools/">Tools</a><a href="/learn/">Learn</a></nav>
<form class="cmd" role="search" action="/search/"><label class="sr-only" for="cmd-q">Search by company name, USDOT or MC number</label><span class="prompt" aria-hidden="true">&gt;</span><input id="cmd-q" name="q" autocomplete="off" placeholder="Name, USDOT or MC"><kbd aria-hidden="true" title="Press / to search">/</kbd></form>
<button class="hdr-lookup" type="button" aria-haspopup="dialog" aria-label="Quick DOT lookup"><i aria-hidden="true"></i>Lookup</button>
<button class="theme-toggle" type="button"><i aria-hidden="true"></i><span>dark</span></button>
</div></header>
${BLITZ}<main id="main" class="wrap post">
${crumbs ? `<nav class="crumbs" aria-label="Breadcrumb">${crumbs.map(([n, href], i) => (i === crumbs.length - 1 ? esc(n) : `<a href="${href}">${esc(n)}</a>`)).join(' › ')}</nav>` : ''}
<h1>${esc(h1)}</h1>
${answer ? `<p class="answer">${answer}</p>` : ''}
${hero}${intro}
${body}
${faqHtml}
${noindex ? '' : src}
</main>
${footer()}
</body>
</html>
`;
  return sortableTables(noDash(html));
}

// ---------------------------------------------------------------- structured data
// Honest dates: datePublished is the day a page first went live (scripts/published.json, kept stable);
// dateModified is the data build date (the day the figures on the page last changed), never "today".
const PUB_FILE = path.join(ROOT, 'scripts', 'published.json');
const published = new Map();
if (fs.existsSync(PUB_FILE)) for (const [d, list] of Object.entries(read(PUB_FILE))) for (const p of list) published.set(p, d);
const newlyPublished = [];
const firstPublished = (p) => { if (published.has(p)) return published.get(p); newlyPublished.push(p); return BUILT; };
const isoDay = (d) => { const s = String(d).replace(/-/g, ''); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
const ORG = {
  '@type': 'Organization', name: 'DOTDecoded', url: `${ORIGIN}/`,
  logo: { '@type': 'ImageObject', url: `${ORIGIN}/assets/logo.png`, width: 512, height: 512 },
};
// How the name is said and what it means (owner 2026-12-18): on home's WebSite (its publisher gets the
// alternateName), so the other pages' Article/Dataset publisher stays small.
const ALT = ['D.O.T. Decoded', 'DOT Decoded'];
const NAME_LD = { alternateName: ALT, description: `${MEANING}: FMCSA records on US trucking companies. Not affiliated with FMCSA or USDOT.` };
// The studio that builds and runs the site (owner 2026-12-16): creator and maintainer of the WebSite only; Article and Dataset publisher stay ORG.
const BUILDER = { '@type': 'Organization', name: 'ArtivicoLab', url: 'https://artivicolab.com/' };
const article = (headline, description, p, modified = BUILT, publishedOn = null) => ({
  '@context': 'https://schema.org', '@type': 'Article', headline, description,
  datePublished: publishedOn || firstPublished(p), dateModified: modified, mainEntityOfPage: `${ORIGIN}${p}`,
  author: ORG, publisher: ORG,
});
const itemList = (name, rows, url = (r) => `${ORIGIN}${carrierUrl(r[R.dot])}`, label = (r) => nice(r[R.name])) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: Math.min(rows.length, 10),
  itemListElement: rows.slice(0, 10).map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: label(r), url: url(r) })),
});
// Reuse terms of our figures (/about/#license); every Dataset block carries it (check-pages.mjs).
const DATA_LICENSE = `${ORIGIN}/about/#license`;
const SRC_KEYS = ['census', 'inspections', 'crashes', 'oosOrders'];
const dataset = (name, description, place, p) => ({
  '@context': 'https://schema.org', '@type': 'Dataset', name, description, url: `${ORIGIN}${p}`,
  temporalCoverage: `${isoDay(meta.window.start)}/${isoDay(meta.window.end)}`,
  spatialCoverage: { '@type': 'Place', name: place },
  creator: { '@type': 'Organization', name: 'Federal Motor Carrier Safety Administration (FMCSA)', url: 'https://www.fmcsa.dot.gov/' },
  publisher: ORG, isBasedOn: SRC_KEYS.map((k) => meta.sources[k]?.url).filter(Boolean),
  dateModified: BUILT, isAccessibleForFree: true, license: DATA_LICENSE,
  keywords: ['trucking companies', 'FMCSA', 'roadside inspections', 'out-of-service rate', 'truck crashes', place],
  variableMeasured: ['Active trucking and bus companies', 'Roadside inspections', 'Out-of-service rate', 'Reportable crashes'],
});
const asOf = `<p class="src">${esc(sourceText(longDate(BUILT)))} Inspections and crashes from ${esc(longDate(meta.window.start))} to ${esc(longDate(meta.window.end))}. <a href="/about/">How it works</a>.</p>`;
const sources = `<p class="src">${esc(sourceText(longDate(BUILT)))} Crash counts include every reportable crash and do not show who was at fault. Trucks, drivers and miles are self-reported by each carrier on its MCS-150. Always confirm a company's live record on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a> before you rely on it.</p>`;
const card = (h, inner, id) => `<section class="card"${id ? ` id="${id}"` : ''}><h2>${h}</h2>${inner}</section>`;
const section = (h, inner, id) => `<section class="sec"${id ? ` id="${id}"` : ''}><h2>${h}</h2>${inner}</section>`;
const prose = (ps) => `<div class="prose">${ps.filter(Boolean).map((x) => `<p>${x}</p>`).join('\n')}</div>`;

// ---------------------------------------------------------------- advice ("What this means for you")
// Short, practical, honest notes for two readers: drivers choosing a company, and shippers or brokers
// choosing a carrier. Each sentence is picked by the page's own numbers (template branches, not one
// boilerplate block), states only what the data or FMCSA rules say, and links to the learn and tool pages.
const LINK = {
  oos: '<a href="/learn/out-of-service/">what out-of-service means</a>',
  rating: '<a href="/learn/safety-rating/">how safety ratings work</a>',
  authority: '<a href="/learn/operating-authority/">operating authority</a>',
  check: '<a href="/learn/check-a-company/">how to check a company</a>',
  offer: '<a href="/check/">job offer checker</a>',
  compare: '<a href="/compare/">compare two companies</a>',
  hos: '<a href="/tools/hos/">hours-of-service planner</a>',
  rate: '<a href="/tools/rate/">rate per mile calculator</a>',
  levels: '<a href="/learn/inspection-levels/">inspection levels</a>',
};
const adviceSeen = new Map(); // paragraph -> count, for the build report
// general: for anyone reading (families, researchers, the curious); then drivers and shippers as sub-cases.
function advice(general, driver, shipper, [dh, sh] = ['If you drive', 'If you ship or broker freight']) {
  const g = general.filter(Boolean).join(' '), d = driver.filter(Boolean).join(' '), s = shipper.filter(Boolean).join(' ');
  for (const x of [g, d, s]) adviceSeen.set(x, (adviceSeen.get(x) || 0) + 1);
  return section('What does this mean for you?', `<p>${g}</p><div class="advice"><div><h3>${dh}</h3><p>${d}</p></div><div><h3>${sh}</h3><p>${s}</p></div></div>`, 'advice');
}
// Where a rate sits against a yardstick, in rate points.
const band = (r, ref) => (r == null || ref == null ? 'none' : r - ref >= 0.05 ? 'much-higher' : r - ref >= 0.01 ? 'higher' : r - ref <= -0.05 ? 'much-lower' : r - ref <= -0.01 ? 'lower' : 'same');

/** Advice for a place (state, city, or the whole US). x: { where, sum, nat, ref, refName, nSafe, safeHref, bigHref, ratings, sizes, city } */
function placeAdvice(x) {
  const vr = prate(x.sum.vo, x.sum.vi), dr = prate(x.sum.do, x.sum.di);
  const nv = NAT.vehicleOosRate, nd = NAT.driverOosRate;
  const b = band(vr, nv), bd = band(dr, nd);
  const W = esc(x.where);
  const drv = [], shp = [];
  if (x.national) return advice([
    `Nationally, ${pct(nv)} of vehicle inspections and ${pct(nd)} of driver inspections end with the truck or driver taken off the road. Every state, city and list on this site is measured against those two yardsticks.`,
    'They are averages from public records. To judge one company, look it up by name or USDOT number in the search above.',
  ], [
    `A company well under ${pct(nv)} on its vehicle inspections, with plenty of them behind the rate, does better than most.${x.safeHref ? ` The <a href="${x.safeHref}">safest fleets in the US</a> are a short list to start from.` : ''}`,
    `Before you accept an offer, run the USDOT number through our ${LINK.offer} and read ${LINK.check}.`,
  ], [
    `Book on a carrier's own record: its out-of-service rates against ${pct(nv)} and ${pct(nd)}, with at least 5 inspections behind each rate (see ${LINK.oos}).`,
    `US carriers were in ${int(x.sum.crashes)} reportable crashes in 24 months; crash reports do not show who was at fault.`,
    `Confirm active ${LINK.authority} and insurance on the carrier's live FMCSA record before you book.`,
  ]);
  const gen = [{
    'much-higher': `${W} trucks fail roadside inspections well above the national rate. That is a fact about the group, not about any one company you meet on the road or do business with.`,
    higher: `${W} trucks fail roadside inspections a little more often than the national average.`,
    same: `${W} trucks fail roadside inspections about as often as trucks nationwide.`,
    lower: `${W} trucks fail roadside inspections a little less often than the national average.`,
    'much-lower': `${W} trucks fail roadside inspections well below the national rate, one of the better records in the country.`,
    none: `There is too little inspection data to judge ${W} trucks as a group.`,
  }[b], 'These figures are averages from public inspection and crash records. To judge one company, look it up by name or USDOT number in the search at the top of the page.'];
  drv.push({
    'much-higher': `Trucks from ${W} carriers fail roadside checks more often than most: ${pct(vr)} of vehicle inspections ended with the truck parked, against ${pct(nv)} nationally. In an interview, ask how often trucks get preventive maintenance, and look up the company's own vehicle rate before you sign.`,
    higher: `${W} carriers sit a little above the national vehicle out-of-service rate (${pct(vr)} against ${pct(nv)}). The average hides big differences between fleets, so look up the company itself before you sign.`,
    same: `${W} carriers are close to the national vehicle out-of-service rate (${pct(vr)} against ${pct(nv)}). That says little about any one company, so look up its own record before you sign.`,
    lower: `${W} carriers do a little better than the nation at roadside checks (${pct(vr)} of vehicle inspections out of service, against ${pct(nv)}). The average still hides weak fleets, so look up the company itself.`,
    'much-lower': `${W} carriers do well at roadside checks: ${pct(vr)} of vehicle inspections ended out of service, against ${pct(nv)} nationally. A good local average is no promise about one company, so still look up the one you are joining.`,
    none: `There are too few inspections to say how ${W} carriers do as a group, so look up each company's own record before you sign.`,
  }[b]);
  if (x.ref && x.refName && vr != null) {
    const rb = band(vr, x.ref);
    if (rb === 'much-lower' || rb === 'lower') drv.push(`Carriers based here also do better than ${esc(x.refName)} as a whole (${pct(x.ref)}).`);
    else if (rb === 'much-higher' || rb === 'higher') drv.push(`They also do worse than ${esc(x.refName)} as a whole (${pct(x.ref)}), so be pickier here.`);
  }
  if (bd === 'much-higher' || bd === 'higher') drv.push(`Drivers here are put out of service more often than nationally (${pct(dr)} against ${pct(nd)}). Those orders often come from hours-of-service, license or medical card problems, so ask how loads are planned; our ${LINK.hos} helps you check a schedule.`);
  else if (bd === 'much-lower') drv.push(`Driver out-of-service orders are rare here (${pct(dr)} against ${pct(nd)} nationally), a sign of fewer hours and paperwork problems.`);
  if (x.nSafe >= MIN_ROWS) drv.push(`A good short list to start from is the <a href="${x.safeHref}">${int(x.nSafe)} fleets that qualify for our safety ranking</a>.`);
  else if (x.nSafe > 0) drv.push(`Only ${plural(x.nSafe, 'fleet')} here ${x.nSafe === 1 ? 'has' : 'have'} enough inspections for our safety ranking, so for most companies you will need to read the record yourself.`);
  else if (x.nSafe === 0) drv.push('No fleet here has enough inspections for our safety ranking yet, so read each record yourself.');
  if (x.sizes) {
    const tot = x.sizes.reduce((a, s) => a + s.carriers, 0), one = x.sizes[0]?.carriers || 0;
    if (tot && one / tot >= 0.5 && x.bigHref) drv.push(`${pct(one / tot, 0)} of ${W} carriers run one truck, so many names you find are owner-operators, not fleets that hire. The <a href="${x.bigHref}">biggest fleets</a> are a quicker place to look for a seat.`);
  }
  drv.push(`Before you accept an offer, run the USDOT number through our ${LINK.offer}.`);

  if (b === 'much-higher' || b === 'higher') shp.push(`A truck parked at a roadside inspection means a late load. With ${W} above the national vehicle rate, ask a carrier for its own out-of-service rates and favor ones with many clean inspections.`);
  else if (b === 'none') shp.push(`There is not enough inspection data to judge ${W} carriers as a group, so book on each carrier's own record.`);
  else shp.push(`${W} carriers are ${b === 'same' ? 'about level with' : 'below'} the national vehicle out-of-service rate, which helps, but book on the carrier's own record, not the place.`);
  shp.push(`A rate means more with more checks behind it: we only show one after 5 inspections (see ${LINK.oos}).`);
  if (x.ratings) {
    const S = x.ratings.S || 0, C = x.ratings.C || 0, U = x.ratings.U || 0, rated = S + C + U;
    if (rated) {
      shp.push(`Only ${plural(rated, 'carrier')} here ${rated === 1 ? 'has' : 'have'} an FMCSA safety rating, so "not rated" is normal and not a warning sign.`);
      if (C) shp.push(`${int(C)} ${C === 1 ? 'has' : 'have'} a Conditional rating: an FMCSA review found gaps in safety controls, but the carrier can keep operating, so ask what was fixed and when (${LINK.rating}).`);
      if (U) shp.push(`${int(U)} ${U === 1 ? 'has' : 'have'} an Unsatisfactory rating: the carrier must stop operating unless it fixes the problems, so check the rating date and the live record.`);
    }
  }
  if (x.sum.crashes) shp.push(`${W} carriers were in ${plural(x.sum.crashes, 'reportable crash', 'reportable crashes')} in 24 months${x.sum.killed ? `, in which ${plural(x.sum.killed, 'person', 'people')} died` : ''}. Crash reports do not show who was at fault, so read crashes next to fleet size and inspections.`);
  shp.push(`Before you book, confirm active ${LINK.authority} and insurance on file on the carrier's live FMCSA record.`);
  return advice(gen, drv, shp);
}

/** Advice for a list post, driven by the list's kind and its rows. */
function listAdvice(it, place) {
  const { kind, rows, slug } = it;
  const W = esc(place.noun);
  const pv = prate(place.sum.vo, place.sum.vi);
  const drv = [], shp = [];
  const above = pv != null ? rows.filter((r) => { const v = rate(r[R.vo], r[R.vi]); return v != null && v > pv; }).length : 0;
  const cond = rows.filter((r) => r[R.rating] === 'C').length;
  const rated = rows.filter((r) => r[R.rating]).length;
  const checks = rows.map((r) => r[R.vi] + r[R.di]).sort((a, b) => a - b);
  const gen = [kind === 'safest' ? `This list ranks ${W} fleets by how rarely their trucks and drivers were taken off the road at roadside inspections, among fleets with enough inspections to judge.`
    : kind === 'improved' ? `This list shows ${W} fleets whose roadside inspection results got better from one year to the next.`
      : kind === 'miles' ? `This list shows the ${W} fleets that report the most miles per truck a year.`
        : `This list ranks ${W} fleets by size, the trucks each one reports to FMCSA. Size says nothing about safety on its own.`,
  cond ? `${plural(cond, 'of them carries', 'of them carry')} a Conditional safety rating, so read the full record before relying on any name here.` : 'Every figure comes from public FMCSA records; a place on the list is a fact, not an endorsement.'];
  if (kind === 'safest') {
    drv.push(`These fleets had the fewest out-of-service orders for the checks they faced. Checks behind each rate run from ${int(checks[0])} to ${int(checks[checks.length - 1])}: a rate backed by more checks is the firmer result.`);
    drv.push('A clean inspection record says nothing about pay, home time or equipment, so ask about those too.');
  } else if (kind === 'size' || kind === 'cargo') {
    drv.push(`Big fleets hire the most drivers, but size is not safety.${pv != null ? ` ${above ? `${plural(above, 'fleet')} on this list ${above === 1 ? 'has' : 'have'} a vehicle out-of-service rate above the ${W} figure of ${pct(pv)}.` : `None of these fleets is above the ${W} vehicle out-of-service rate of ${pct(pv)}.`}` : ''} Compare the rates before you pick one.`);
  } else if (kind === 'improved') {
    const ix = Object.fromEntries(it.cols.map((c, i) => [c, i]));
    const still = rows.filter((r) => r[ix.recentChecks] && pv != null && r[ix.recentOos] / r[ix.recentChecks] > pv).length;
    drv.push(`These fleets cut their out-of-service rate from one year to the next. ${still ? `${plural(still, 'of them is', 'of them are')} still above the ${W} rate, so improved does not always mean good yet.` : 'All of them are now at or below the place rate.'} Ask what changed: new trucks, a new shop, new managers.`);
  } else if (kind === 'miles') {
    drv.push(`High miles per truck mean trucks that run most days. If you are paid by the mile, more miles can mean more pay but longer weeks; our ${LINK.rate} turns an offer into a real rate.`);
  } else {
    drv.push(`Use the list as a starting point, then read each company's own record.`);
  }
  if (slug.includes('hazmat') || slug === 'cargo-hazmat') drv.push('Hauling hazmat needs the H endorsement on your CDL.');
  if (slug.includes('bus') || slug === 'cargo-passengers') drv.push('Driving a bus needs the P endorsement on your CDL.');
  if (slug.startsWith('intrastate')) drv.push(`These carriers told FMCSA they stay in ${W}. If you want to stay close to home, they are a place to look; ask about home time.`);
  drv.push(`Before you accept an offer, run the USDOT number through our ${LINK.offer}.`);

  if (slug.includes('bus') || slug === 'cargo-passengers') shp.push('Booking a bus or charter? Check the company\'s own record and that its passenger authority is active before you pay.');
  else if (slug.startsWith('intrastate')) shp.push(`These carriers told FMCSA they do not cross state lines. If your load leaves ${W}, you need a carrier with interstate ${LINK.authority}.`);
  else if (kind === 'cargo' || slug.includes('hazmat')) shp.push('Check that the carrier lists your kind of freight on its record and that its insurance covers it.');
  else shp.push(kind === 'safest' ? 'A low out-of-service rate points to fewer roadside delays, but it is a fact about past inspections, not a promise.' : 'Book on a carrier\'s record, not its place on a list.');
  if (cond) shp.push(`${plural(cond, 'carrier')} on this list ${cond === 1 ? 'has' : 'have'} a Conditional rating: FMCSA found gaps in a review, and the carrier can still operate (${LINK.rating}).`);
  else if (!rated) shp.push('None of these carriers has an FMCSA safety rating, which is normal: FMCSA only rates the carriers it reviews.');
  shp.push(`Crash counts do not show fault. Confirm active authority and insurance on the live FMCSA record, or ${LINK.compare} side by side.`);
  return advice(gen, drv, shp);
}

/** Advice for a new-companies post: vetting a brand-new carrier. */
// home: where an intrastate carrier stays (the place itself; "their home state" on the national post).
function newAdvice(where, week, inter, intra, solo, inspected, home = where) {
  const W = esc(where), H = esc(home), n = week.length;
  const gen = [`New registrations show where trucking is growing in ${W}: ${plural(n, 'company', 'companies')} this week.`, 'A new company has no inspection or crash history yet, so judge it by how it answers questions, not by its numbers.'];
  const drv = [`A brand-new company has no record yet${inspected ? ` (${plural(inspected, 'of these has', 'of these have')} a roadside inspection so far)` : ''}, so the numbers here cannot tell you how it runs.`];
  if (solo / n >= 0.5) drv.push(`Most of this week's registrations (${int(solo)} of ${int(n)}) report one truck or none, so most are owner-operators setting up, not fleets hiring.`);
  else drv.push(`${int(n - solo)} of this week's ${int(n)} registrations report two or more trucks.`);
  drv.push('If one offers you a job, ask how long it has run under this number, who maintains the trucks, and how and when you get paid, and get the offer in writing. Honest employers do not ask you to pay to get a job.');
  drv.push(`Run the USDOT number through our ${LINK.offer}.`);
  const shp = ['A new USDOT number is a registration, not proof the company is running trucks. FMCSA gives a new carrier a safety audit within its first 12 months (120 days for passenger carriers), so there is no audit and no rating yet.'];
  if (intra && inter) shp.push(`${int(inter)} of this week's carriers registered as interstate; the other ${int(intra)} told FMCSA they stay in ${H} and are not set up for loads that cross state lines.`);
  else if (!inter) shp.push(`None of this week's carriers registered as interstate, so none is set up for loads that leave ${H}.`);
  shp.push(`Before you book a new carrier, confirm its ${LINK.authority} is active (new authority only turns on once insurance is filed), check that the phone and email you were given match its FMCSA record, and start with small loads.`);
  return advice(gen, drv, shp);
}

// ---------------------------------------------------------------- output
const out = [];      // [path, lastmod]
let bytes = 0;
const counts = { state: 0, ranking: 0, newWeek: 0, newUs: 0, revokedWeek: 0, revokedUs: 0, national: 0, city: 0, cityList: 0, hub: 0, home: 0, schools: 0, schoolsCity: 0, schoolsHub: 0, question: 0, blog: 0, blogTopic: 0, cityCargo: 0, towingUs: 0, towing: 0, towingCity: 0, crash: 0, crashCounty: 0, crashUs: 0, training: 0, trainingUs: 0, calendar: 0 };
function emit(p, html, kind, lastmod = BUILT) {
  const file = path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // The post's own kind (towingCity, crashCounty, revokedWeek, training, ...) for analytics: core.js sends it as post_kind.
  if (kind && p.endsWith('/')) html = html.replace('</head>', `<meta name="dd-kind" content="${kind}">\n</head>`);
  fs.writeFileSync(file, html);
  bytes += Buffer.byteLength(html);
  if (kind) { counts[kind]++; out.push([p, lastmod, kind]); }
}
// Clear the last build's pages. /state/index.html and /city/index.html are the fixed interactive views
// (copied in by build-fixed.mjs, tracked in the repo), so only the folders under them go.
for (const d of ['us', 'states']) fs.rmSync(path.join(SITE, d), { recursive: true, force: true });
for (const d of ['state', 'city']) {
  const dir = path.join(SITE, d);
  if (fs.existsSync(dir)) for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) fs.rmSync(path.join(dir, e.name), { recursive: true, force: true });
}

// ---------------------------------------------------------------- titles for lists
const CARGO_NOUN = { 'general-freight': 'general freight', reefer: 'reefer', flatbed: 'flatbed', hazmat: 'hazmat', tanker: 'tanker', dump: 'dump truck and construction', 'dry-bulk': 'dry bulk', log: 'log and lumber', 'car-haulers': 'car hauling and tow-away', movers: 'moving', intermodal: 'intermodal container', livestock: 'livestock', grain: 'grain, feed and hay', produce: 'fresh produce', beverages: 'beverage', oilfield: 'oilfield equipment', garbage: 'garbage and refuse', passengers: 'bus and passenger' };
function listTitle(r, st) {
  const where = placeName(st);
  const fixed = {
    biggest: `Biggest trucking companies in ${where}`,
    safest: `Safest trucking companies in ${where}`,
    'safest-10-49': `Safest small trucking companies in ${where} (10 to 49 trucks)`,
    'safest-50-199': `Safest mid-size trucking companies in ${where} (50 to 199 trucks)`,
    'safest-200-plus': `Safest large trucking companies in ${where} (200+ trucks)`,
    'most-improved': `Most improved trucking companies in ${where}`,
    'miles-per-truck': `Trucking companies with the most miles per truck in ${where}`,
    'hazmat-safest': `Safest hazmat trucking companies in ${where}`,
    'bus-safest': `Safest bus and charter companies in ${where}`,
    intrastate: `Biggest trucking companies that stay in ${where}`,
    'intrastate-safest': `Safest trucking companies that stay in ${where}`,
  };
  if (fixed[r.slug]) return fixed[r.slug];
  if (r.slug.startsWith('cargo-')) {
    const k = r.slug.slice(6);
    return `Biggest ${CARGO_NOUN[k] || k.replace(/-/g, ' ')} companies in ${where}`;
  }
  return noDash(r.title.replace(new RegExp(` in ${st}$`), ` in ${where}`));
}
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);

// ---------------------------------------------------------------- load everything
const states = meta.states.map((s) => s.st);
const heads = Object.fromEntries(states.map((st) => [st, read(path.join(DATA, 'states', `${st}.json`))]));
const rankFiles = new Map();
const rankFile = (st, name) => {
  const f = path.join(DATA, 'rankings', st, `${name}.json`);
  if (!rankFiles.has(f)) rankFiles.set(f, read(f));
  return rankFiles.get(f);
};
// A whole list: an old per-list file, a bundle of whole lists (_r, releases before 2026-12-17), or a first view
// (_l: first rows, `listed`, `more`) plus the rest of its rows from the `more` bundle.
const rankingOf = (st, entry) => {
  const j = rankFile(st, entry.file || entry.slug);
  const r = j.lists && !j.rows ? j.lists[entry.slug] : j;
  if (!r || !r.more) return r;
  const { more, listed, ...head } = r;
  const rest = (rankFile(st, more).items || {})[entry.slug] || [];
  const rows = r.rows.concat(rest);
  if (listed != null && rows.length !== listed) throw new Error(`rankings/${st}: ${entry.slug} has ${rows.length} rows, its first view says ${listed}`);
  return { ...head, rows };
};
function citiesOf(st) {
  const dir = path.join(DATA, 'cities', st), m = new Map();
  if (!fs.existsSync(dir)) return m;
  for (const f of fs.readdirSync(dir)) {
    if (!/^_[pb]\d+\.json$/.test(f) && !(heads[st].cityOwn || []).some((s) => f === `${s}.json`)) continue;
    const j = read(path.join(dir, f));
    if (j.cities && !j.summary) for (const [slug, c] of Object.entries(j.cities)) m.set(slug, c);
    else if (j.slug) m.set(j.slug, j);
  }
  return m;
}
const statePages = {};  // st -> { cities: [city objects with pages] }

// ---------------------------------------------------------------- shared place figures
const combined = (x) => (x.vi + x.di >= 5 ? (x.vo + x.do) / (x.vi + x.di) : null);
const rowSum = (rows) => rows.reduce((a, r) => ({ vi: a.vi + r[R.vi], vo: a.vo + r[R.vo], di: a.di + r[R.di], do: a.do + r[R.do] }), { vi: 0, vo: 0, di: 0, do: 0 });
// Four stat boxes: two rows of two on phones, one row on wide screens. Inspections sit under carriers.
// chg (placeChanges): moves since the saved weeks, one line each under the tile's note, plus one dated note under the tiles.
const tiles = (sum, { national = false, chg = null } = {}) => {
  // The national tiles read meta.national (NAT) itself: one national figure everywhere.
  const vr = national ? NAT.vehicleOosRate : prate(sum.vo, sum.vi), dr = national ? NAT.driverOosRate : prate(sum.do, sum.di);
  const few = (n, what) => `${int(n)} ${what} inspections; a rate needs ${PLACE_MIN}`;
  const t = [
    ['Active carriers', int(sum.carriers), `${int(sum.insp)} inspections in 24 months`, chg?.carriers],
    vr != null ? ['Vehicle OOS', pct(vr), national ? `of ${int(sum.vi)} vehicle inspections` : `${delta(vr, NAT.vehicleOosRate, { pts: true })} vs national ${pct(NAT.vehicleOosRate)}`, chg?.vr] : sum.vi && ['Vehicle OOS', PLACE_FEW, few(sum.vi, 'vehicle')],
    dr != null ? ['Driver OOS', pct(dr), national ? `of ${int(sum.di)} driver inspections` : `${delta(dr, NAT.driverOosRate, { pts: true })} vs national ${pct(NAT.driverOosRate)}`, chg?.dr] : sum.di && ['Driver OOS', PLACE_FEW, few(sum.di, 'driver')],
    ['Crashes', int(sum.crashes), 'not a measure of fault'],
  ].filter(Boolean);
  const moves = (c) => (c || []).filter(Boolean).map((x) => `<div class="note chg">${x}</div>`).join('');
  return `<div class="tiles">${t.map(([l, v, n, c]) => `<div class="tile"><div class="label">${l}</div><div class="value">${v}</div><div class="note">${n}</div>${moves(c)}</div>`).join('')}</div>${histNote(chg)}`;
};
// Place comparison table: one row per place, the current one in bold. Inspections and crashes hide on phones.
function placeTable(caption, head, places, current, natRow = true) {
  const td = (x) => { const vr = prate(x.sum.vo, x.sum.vi), dr = prate(x.sum.do, x.sum.di); return `<td>${int(x.sum.carriers)}</td><td class="x">${int(x.sum.insp)}</td><td>${prateCell(vr, NAT.vehicleOosRate)}</td><td>${prateCell(dr, NAT.driverOosRate)}</td><td class="x">${int(x.sum.crashes)}</td>`; };
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th class="l">${head}</th><th>Carriers</th><th class="x">Inspections</th><th>Vehicle OOS</th><th>Driver OOS</th><th class="x">Crashes</th></tr></thead><tbody>\n${places.map((x) => `<tr${x.pin ? ' data-pin' : ''}><td class="name">${x.key === current ? `<b>${esc(x.name)}</b>` : x.href ? `<a href="${x.href}">${esc(x.name)}</a>` : esc(x.name)}</td>${td(x)}</tr>`).join('\n')}${natRow ? `\n<tr data-pin><td class="name">United States</td><td>${int(US_CARRIERS)}</td><td class="x">${int(NAT.totalInsp)}</td><td>${pct(NAT.vehicleOosRate)}</td><td>${pct(NAT.driverOosRate)}</td><td class="x">${int(US_CRASHES)}</td></tr>` : ''}\n</tbody></table></div></div>`;
}
const US_CARRIERS = meta.states.reduce((a, s) => a + s.carriers, 0);
const US_CRASHES = states.reduce((a, st) => a + (heads[st]?.summary?.crashes || 0), 0);
const US_KILLED = states.reduce((a, st) => a + (heads[st]?.summary?.killed || 0), 0);
const OOS_NOTE = '<p class="muted">OOS (out of service) is the share of inspections that ended with the truck or driver taken off the road until a problem was fixed.</p>';
const OOS_NOTE_ARROWS = OOS_NOTE.replace('</p>', ' ▲ is above the national rate (worse), ▼ below it (better).</p>');

// ---------------------------------------------------------------- list selection (thresholds + near-duplicates)
/** Candidate lists -> the ones worth a page. items: [{ slug, rows, ... }]. Returns kept items; counts cuts. */
function pickLists(items, cuts) {
  const kept = [];
  const order = [...items].sort((a, b) => listRank(a.slug) - listRank(b.slug) || b.count - a.count);
  for (const it of order) {
    if (it.rows.length < MIN_ROWS) { cuts.short++; continue; }
    const dots = new Set(it.rows.map((r) => r[R.dot]));
    const dup = kept.find((k) => { let n = 0; for (const r of k.rows) if (dots.has(r[R.dot])) n++; return n / Math.min(dots.size, k.rows.length) >= DUP_OVERLAP; });
    if (dup) { cuts.dup++; it.dupOf = dup.slug; continue; }
    kept.push(it);
  }
  return kept;
}

// ---------------------------------------------------------------- list posts (state, national and city lists)
const RANK_ROWS = 25;
/**
 * One list post. it: { slug, kind, cols, rows, count, description, title }; place: { st, key, name, sum,
 * path(slug), hubPath, hubName, crumbs, live }. Place figures lead; the carrier table supports them.
 */
function listPost(it, place, siblings) {
  const { kind, rows } = it;
  const t = it.title;
  const p = place.path(it.slug);
  const listed = rowSum(rows);
  const where = place.name, noun = esc(place.noun);
  const lc = combined(listed), pc = placeCombined(place.sum), nc = (NAT.vehicleOos + NAT.driverOos) / (NAT.vehicleInsp + NAT.driverInsp);
  const top = rows.slice(0, 3).map((r) => esc(nice(r[R.name])));
  const answer = `The top ${top.length === 1 ? 'one is' : `${top.length} are`} ${list3(top)}${lc != null && kind !== 'improved' ? `. Together the ${rows.length} fleets listed had ${pct(lc)} of their checks end out of service, against ${pct(pc ?? nc)} for ${pc != null ? `all ${noun} carriers` : 'the nation'}` : ''}.`;
  const ps = [];
  ps.push(`${int(it.count)} ${noun} ${it.count === 1 ? 'carrier qualifies' : 'carriers qualify'} for this list${kind === 'size' || kind === 'miles' || kind === 'cargo' ? `, out of ${int(place.sum.carriers)} active carriers` : `, out of ${int(place.sum.inspected)} inspected in 24 months`}. ${rows.length < it.count ? `The top ${rows.length} are below.` : 'All of them are below.'}`);
  if (kind === 'improved') {
    const ix = Object.fromEntries(it.cols.map((c, i) => [c, i]));
    const pb = rows.reduce((a, r) => [a[0] + r[ix.priorOos], a[1] + r[ix.priorChecks], a[2] + r[ix.recentOos], a[3] + r[ix.recentChecks]], [0, 0, 0, 0]);
    ps.push(`Taken together, they went from ${pct(pb[0] / pb[1])} of checks ending out of service to ${pct(pb[2] / pb[3])}.${pc != null ? ` All ${noun} carriers: ${pct(pc)}. Nationally: ${pct(nc)}.` : ''}`);
  } else if (lc != null) {
    ps.push(`Their combined out-of-service rate is ${pct(lc)}, against ${pc != null ? `${pct(pc)} for all ${noun} carriers and ` : ''}${pct(nc)} nationally.${(kind === 'size' || kind === 'miles') && place.sum.vi ? ` They account for ${pct(listed.vi / place.sum.vi)} of ${noun}'s vehicle inspections.` : ''}`);
  }
  if (kind === 'miles') {
    const ix = Object.fromEntries(it.cols.map((c, i) => [c, i]));
    const m = rows.map((r) => r[ix.milesPerTruck]).sort((a, b) => a - b);
    ps.push(`They report between ${int(m[0])} and ${int(m[m.length - 1])} miles per truck a year.`);
  }
  const how = `${esc(noDash(it.description || ''))} ${kind === 'safest' || kind === 'improved' ? 'A low out-of-service rate is a fact from roadside inspections, not a promise about any company.' : 'Trucks, drivers and miles are what each carrier reports on its MCS-150. Sizes that cannot be real (more than 20 trucks per driver, or 1,000+ trucks never inspected) are left out.'} <a href="/about/">The full method</a>.`;
  const desc = noDash(`${t} (${YEAR}): ${it.count === rows.length ? `all ${rows.length}` : `the top ${rows.length} of ${int(it.count)}`} qualifying carriers${lc != null ? `, ${pct(lc)} of their inspections out of service vs ${pc != null ? `${pct(pc)} for all of ${where}` : `${pct(nc)} nationally`}` : ''}. FMCSA data, ${WIN_FROM} to ${WIN_TO}.`);
  const others = siblings.filter((x) => x.slug !== it.slug).map((x) => `<li><a href="${place.path(x.slug)}">${esc(x.title)}</a></li>`).join('');
  const body = `${prose(ps)}
${section(`Which are the ${esc(lowerFirst(t))}?`, table(rows, columns(kind, it.cols, { city: place.showCity }), t) + OOS_NOTE.replace('muted', 'muted tbl-foot') + (place.live ? `<p class="tbl-foot"><a href="${place.live(it.slug)}">Sort and filter the full list</a></p>` : ''), 'list')}
${section('How were they picked?', `<p>${how}</p>`)}
${listAdvice(it, place)}
${it.after || ''}${place.hubPath ? `<p><a href="${place.hubPath}">${esc(place.hubName)}</a>${it.twin ? ` · <a href="${it.twin}">The same list for the whole US</a>` : ''}</p>` : ''}
${others ? section(`More lists for ${esc(where)}`, `<ul class="linklist lists-one-col">${others}</ul>`) : ''}`;
  const r1 = rows[0];
  const faq = [
    [`How many ${lowerFirst(t.replace(/^(Safest|Biggest|Most improved)( \w+)? trucking companies/, (m) => m))} are there?`.replace(/^How many (safest|biggest|most improved)/, 'How many carriers make the list of $1'),
      `${int(it.count)} ${noun} carriers qualify for this list as of ${esc(longDate(BUILT))}. This page shows ${rows.length < it.count ? `the top ${rows.length}` : `all ${rows.length}`}.`],
    [`Which company is first on the list?`, `${esc(nice(r1[R.name]))} (USDOT ${r1[R.dot]}) is first${kind === 'safest' ? `, with ${pct((r1[R.vo] + r1[R.do]) / (r1[R.vi] + r1[R.di]))} of ${int(r1[R.vi] + r1[R.di])} checks out of service` : kind === 'size' || kind === 'cargo' ? `, with ${int(r1[R.pu])} trucks reported` : ''}.`],
    lc != null && kind !== 'improved' ? [`How do these fleets compare with all ${place.noun} carriers?`, `Together they had ${pct(lc)} of their checks end out of service, against ${pc != null ? `${pct(pc)} for all ${noun} carriers and ` : ''}${pct(nc)} nationally.`] : null,
    ['Do crash counts show who was at fault?', 'No. Crash reports count every reportable crash and do not say who caused it.'],
  ].filter(Boolean);
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: asOf, crumbs: [...place.crumbs, [t]], body, nav: 'ranking', faq,
    jsonld: [article(`${t} (${YEAR})`, desc, p), itemList(t, rows)] });
}

/** A state's (or the nation's) ranking lists as candidates for pages. */
function stateLists(st, head) {
  return (head.rankings || []).filter((e) => e.count).map((e) => {
    const r = rankingOf(st, e);
    if (!r || !r.rows) return null;
    const kind = r.kind || e.kind;
    const rows = (kind === 'size' || kind === 'miles' ? r.rows.filter(fine) : r.rows).slice(0, RANK_ROWS);
    return { slug: e.slug, kind, cols: r.cols, rows, count: e.count, description: r.description || e.description, title: listTitle(e, st), group: e.group };
  }).filter(Boolean);
}

// ---------------------------------------------------------------- new companies this week (state and national posts)
// Every place's data/states/<ST>-new.json (registrations of the last 30 days, the week marked by from.week).
// A state post needs NEW_MIN registrations in the week; the national post /us/new-this-week/ ranks all 56
// places, lists the newest companies and gives every place below NEW_MIN a section of its own, so every
// company of the week is reachable from it (the rest of the national list loads on demand, assets/js/new-us.js).
const NEW_MIN = MIN_ROWS; // at least this many registrations in the week, else no state post that week
const NEW_US_PATH = '/us/new-this-week/';
const NEW_US_SHOW = 100;  // newest companies pre-rendered on the national post; the rest load on demand
const NEW_RATE_MIN = 1000; // carriers, for "per 1,000 carriers" (tiny territories would swing it)
const NEWS = {}; // st -> { n, ix, week }
for (const st of states) {
  const f = path.join(DATA, 'states', `${st}-new.json`);
  if (!fs.existsSync(f)) continue;
  const n = read(f), ix = Object.fromEntries(n.cols.map((c, i) => [c, i]));
  NEWS[st] = { n, ix, week: n.rows.filter((r) => r[ix.added] > n.from.week) };
}
// Like the national lists: only with every place built (states/US.json) and one shared week.
const NEW_US = fs.existsSync(path.join(DATA, 'states', 'US.json')) && states.every((st) => NEWS[st])
  && new Set(states.map((st) => `${NEWS[st].n.asOf} ${NEWS[st].n.from.week}`)).size === 1;
const NEW_H = { esc, nice, int, cargo: Object.fromEntries(meta.cargo.map((k) => [k.slug, k.label.replace(/ \(.*\)$/, '')])) };
const newTable = (caption, items, state) => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${newHead(state)}</tr></thead><tbody>\n${items.map(([st, r]) => newRow(r, NEWS[st].ix, st, NEW_H, state)).join('\n')}\n</tbody></table></div></div>`;
const newRankOf = (st) => 1 + states.filter((x) => NEWS[x] && NEWS[x].week.length > NEWS[st].week.length).length;
const weekCounts = {}; // st -> { week, month, asOf, p } for the home page and the state hubs
function newPost(st, s, hubName) {
  if (!NEWS[st]) return null;
  const { n, ix, week } = NEWS[st];
  weekCounts[st] = { week: week.length, month: n.rows.length, asOf: n.asOf };
  if (week.length < NEW_MIN) { cut.newThin++; return null; }
  const where = placeName(st), p = `${statePagePath(st)}new-this-week/`;
  weekCounts[st].p = p;
  const t = `New trucking companies in ${where} this week`;
  const inter = week.filter((r) => r[ix.operation] === 'A').length;
  const intra = week.filter((r) => r[ix.operation] === 'B' || r[ix.operation] === 'C').length;
  const byCity = {};
  for (const r of week) byCity[r[ix.city]] = (byCity[r[ix.city]] || 0) + 1;
  const topCities = Object.entries(byCity).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).filter(([, k]) => k >= 2).slice(0, 3);
  const byCargo = {};
  for (const r of week) for (const k of r[ix.cargo]) byCargo[k] = (byCargo[k] || 0) + 1;
  const topCargo = Object.entries(byCargo).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const solo = week.filter((r) => r[ix.powerUnits] != null && r[ix.powerUnits] <= 1).length;
  const inspected = week.filter((r) => r[ix.inspections] > 0).length;
  const W = esc(where);
  const answer = `${plural(week.length, 'new carrier')} based in ${W} registered with FMCSA in the 7 days to ${esc(longDate(n.asOf))}, and ${int(n.rows.length)} in the last 30 days.`;
  const rank = NEW_US ? newRankOf(st) : 0;
  const ps = [
    `${int(inter)} of them registered as interstate (they may haul across state lines) and ${int(intra)} said they will stay in ${W}. ${int(solo)} report one truck or none. ${W} has ${int(s.summary.carriers)} active carriers in all.`,
    topCities.length || topCargo.length ? `${topCities.length ? `Most came from ${list3(topCities.map(([c, k]) => `${esc(nice(c))} (${k})`))}.` : ''}${topCargo.length ? ` The cargo they ticked most often: ${list3(topCargo.map(([k, c]) => `${esc((NEW_H.cargo[k] || k).toLowerCase())} (${c})`))}.` : ''}` : '',
    rank ? `That is the ${rank === 1 ? 'most' : `${ordinal(rank)} most`} of the ${states.length} states and territories this week. <a href="${NEW_US_PATH}">See every state and every new company in the U.S.</a>` : '',
  ];
  const items = week.map((r) => [st, r]);
  const tbl = newTable(t, items, false) + `<p class="tbl-foot"><a href="/new/?st=${st}&amp;span=month">The last 30 days</a></p>`;
  const body = `${prose(ps)}
${section(`Which companies registered in ${W} this week?`, `<p class="muted">All ${int(week.length)}, newest first. Trucks, drivers and cargo are self-reported.</p>` + tbl, 'list')}
${newAdvice(where, week, inter, intra, solo, inspected)}
<p><a href="${statePagePath(st)}">${esc(hubName)}</a>${NEW_US ? `<br><a href="${NEW_US_PATH}">New trucking companies in the U.S. this week</a>` : ''}</p>`;
  const faq = [
    [`How many new trucking companies registered in ${where} this week?`, `${int(week.length)} in the 7 days to ${esc(longDate(n.asOf))}, and ${int(n.rows.length)} in the last 30 days.`],
    [`How many of them can haul across state lines?`, `${int(inter)} registered as interstate and ${int(intra)} said they will stay in ${W}.`],
    ['Is a new USDOT number proof a company is running?', `No. It is a registration. ${inspected ? `${plural(inspected, 'of these has', 'of these have')} a roadside inspection on record so far.` : 'None of these has a roadside inspection on record yet.'} FMCSA's census can lag a few days.`],
    topCities.length ? [`Where in ${where} are the new trucking companies?`, `Most came from ${list3(topCities.map(([c, k]) => `${esc(nice(c))} (${k})`))}.`] : null,
  ].filter(Boolean);
  const desc = noDash(`${t}: ${week.length} carriers registered with FMCSA in the 7 days to ${longDate(n.asOf)}, ${inter} interstate and ${intra} intrastate${topCities.length ? `, most in ${nice(topCities[0][0])}` : ''}.`);
  const weekStart = isoDay(String(Number(n.from.week) + 1).padStart(8, '0'));
  const lastmod = isoDay(n.latestAdded);
  const html = page({ path: p, title: `${t} | DOTDecoded`, description: desc, h1: t, answer, intro: asOf, crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], ['New this week']], body, nav: 'state', faq,
    // A weekly post: published when the week opened, modified on the latest registration it lists.
    jsonld: [article(t, desc, p, lastmod, weekStart <= lastmod ? weekStart : lastmod), itemList(t, week, (r) => `${ORIGIN}${carrierUrl(r[ix.dot])}`, (r) => nice(r[ix.name]))] });
  return { p, html, lastmod, title: t };
}

/** The national post: every place ranked, the busiest cities, the newest companies (all on demand). Call after the state loop. */
function usNewPost() {
  const p = NEW_US_PATH, n0 = NEWS[states[0]].n;
  const all = states.flatMap((st) => NEWS[st].week.map((r) => [st, r]));
  const added = (x) => x[1][NEWS[x[0]].ix.added];
  all.sort((a, b) => added(b).localeCompare(added(a))); // stable: place order, then the place's own order (as the data file)
  const total = all.length, month = states.reduce((a, st) => a + NEWS[st].n.rows.length, 0);
  const carriersOf = Object.fromEntries(meta.states.map((x) => [x.st, x.carriers]));
  const wk = (st) => NEWS[st].week.length;
  const per1k = (st) => (carriersOf[st] >= NEW_RATE_MIN ? wk(st) / carriersOf[st] * 1000 : null);
  const ranked = [...states].sort((a, b) => wk(b) - wk(a) || placeName(a).localeCompare(placeName(b)));
  const withAny = ranked.filter((st) => wk(st) > 0), posts = ranked.filter((st) => weekCounts[st]?.p);
  const thin = withAny.filter((st) => !weekCounts[st]?.p), none = ranked.filter((st) => !wk(st));
  const anchor = (st) => `st-${st.toLowerCase()}`;
  const href = (st) => weekCounts[st]?.p || (wk(st) ? `${p}#${anchor(st)}` : statePagesBuilt.has(st) ? statePagePath(st) : null);
  const placeA = (st) => (href(st) ? `<a href="${href(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
  const usTotal = (o) => o?.us?.[o.cols.indexOf('newWeek')];
  const prev = H_WEEK && H_WEEK.cols.includes('newWeek') ? H_WEEK : null;
  const prevOf = (st) => (prev ? histRow(prev, st)?.newWeek ?? null : null);
  const chg = (cur, old) => (old == null ? 'n/a' : cur > old ? `+${int(cur - old)}` : cur < old ? `${int(cur - old)}` : '0');
  const ix0 = (st) => NEWS[st].ix;
  const count = (f) => all.filter(([st, r]) => f(r, ix0(st))).length;
  const inter = count((r, ix) => r[ix.operation] === 'A'), intra = count((r, ix) => r[ix.operation] === 'B' || r[ix.operation] === 'C');
  const solo = count((r, ix) => r[ix.powerUnits] != null && r[ix.powerUnits] <= 1), inspected = count((r, ix) => r[ix.inspections] > 0);
  const dateTo = esc(longDate(n0.asOf));
  const t = 'New trucking companies in the U.S. this week';
  const top3 = withAny.slice(0, 3);
  const rateBy = ranked.filter((st) => per1k(st) != null && wk(st) > 0).sort((a, b) => per1k(b) - per1k(a));
  const answer = `${plural(total, 'new trucking or bus company', 'new trucking and bus companies')} registered with FMCSA in the 7 days to ${dateTo}, in ${int(withAny.length)} of ${states.length} states and territories. ${top3.length ? `${placeA(top3[0])} had the most (${int(wk(top3[0]))}).` : ''}`;
  // Cities: the busiest of the week nationwide, linked to their city post when one exists.
  const cityPages = new Set(states.flatMap((st) => (statePages[st]?.cities || []).map((c) => cityPagePath(st, c.slug))));
  const byCity = new Map();
  for (const [st, r] of all) { const k = `${st}|${r[ix0(st).city]}`; byCity.set(k, (byCity.get(k) || 0) + 1); }
  const cities = [...byCity].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 15).map(([k, c]) => {
    const [st, city] = k.split('|'), cp = cityPagePath(st, slugify(city));
    return { st, city, c, href: cityPages.has(cp) ? cp : null };
  });
  const cityName = (x) => (x.href ? `<a href="${x.href}">${esc(nice(x.city))}, ${x.st}</a>` : `${esc(nice(x.city))}, ${x.st}`);
  const ps = [
    `${int(inter)} of them registered as interstate (they may haul across state lines) and ${int(intra)} said they will stay in their home state. ${int(solo)} report one truck or none. There are ${int(US_CARRIERS)} active carriers in all.`,
    top3.length >= 3 ? `${list3(top3.map((st) => `${placeA(st)} (${int(wk(st))})`))} had the most new companies.${rateBy.length ? ` For its size, ${placeA(rateBy[0])} added the most: ${per1k(rateBy[0]).toFixed(2)} for every 1,000 carriers already there, against ${(total / US_CARRIERS * 1000).toFixed(2)} nationally.` : ''}${cities.length ? ` The busiest city was ${cityName(cities[0])} with ${int(cities[0].c)}.` : ''}` : '',
    prev && usTotal(prev) != null ? `That is ${total === usTotal(prev) ? 'the same number as' : `${int(Math.abs(total - usTotal(prev)))} ${total > usTotal(prev) ? 'more than' : 'fewer than'}`} in the 7 days to ${esc(longDate(prev.dataDate))} (${int(usTotal(prev))}), the last week we saved.` : '',
    `${int(posts.length)} places had ${NEW_MIN} or more and have a post of their own. ${thin.length ? `${int(thin.length)} had fewer: <a href="${p}#small">their companies are listed below</a>.` : ''}${none.length ? ` ${int(none.length)} had none.` : ''}`,
  ];
  const rankHead = `<th>#</th><th class="l">Place</th><th>New this week</th><th>Share of U.S.</th><th>Per 1,000 carriers</th><th>Last 30 days</th>${prev ? `<th>vs ${esc(histDate(prev))}</th>` : ''}`;
  const rankRow = (st) => `<tr><td>${newRankOf(st)}</td><td class="name">${placeA(st)}</td><td>${int(wk(st))}</td><td>${total ? pct(wk(st) / total) : 'n/a'}</td><td>${per1k(st) == null ? 'Too few' : per1k(st).toFixed(2)}</td><td>${int(NEWS[st].n.rows.length)}</td>${prev ? `<td>${chg(wk(st), prevOf(st))}</td>` : ''}</tr>`;
  const usRow = `<tr data-pin><td></td><td class="name">United States</td><td>${int(total)}</td><td>100%</td><td>${(total / US_CARRIERS * 1000).toFixed(2)}</td><td>${int(month)}</td>${prev ? `<td>${chg(total, usTotal(prev))}</td>` : ''}</tr>`;
  const rankTbl = `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">New trucking companies this week by state</caption><thead><tr>${rankHead}</tr></thead><tbody>\n${ranked.map(rankRow).join('\n')}\n${usRow}\n</tbody></table></div></div>`;
  const cityTbl = cities.length ? `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Cities with the most new trucking companies this week</caption><thead><tr><th>#</th><th class="l">City</th><th>New this week</th></tr></thead><tbody>\n${cities.map((x, i) => `<tr><td>${i + 1}</td><td class="name">${cityName(x)}</td><td>${int(x.c)}</td></tr>`).join('\n')}\n</tbody></table></div></div>` : '';
  const shown = all.slice(0, NEW_US_SHOW);
  const more = total - shown.length;
  const loader = more > 0 ? `<p class="tbl-foot"><button class="btn" type="button" id="new-all" data-total="${total}" data-states="${withAny.join(',')}">Show all ${int(total)} companies</button></p>
<noscript><p class="muted">Every company is also listed on its state's post (linked in the table of places above) or below.</p></noscript>
<script type="module">const b=document.getElementById('new-all');b.addEventListener('click',()=>import('/assets/js/new-us.js').then((m)=>m.showAll(b)),{once:true})</script>` : '';
  const small = thin.length || none.length ? section(`Which places had fewer than ${NEW_MIN} new companies?`, `<p class="muted">Too few for a post of their own, so their new companies are listed here, place by place.</p>${thin.map((st) => `<h3 id="${anchor(st)}">${esc(placeName(st))}: ${plural(wk(st), 'new company', 'new companies')}</h3>${newTable(`New trucking companies in ${placeName(st)} this week`, NEWS[st].week.map((r) => [st, r]), false)}${statePagesBuilt.has(st) ? `<p class="tbl-foot"><a href="${statePagePath(st)}">${esc(hubNames[st] || placeName(st))}</a></p>` : ''}`).join('\n')}${none.length ? `<p>No new registrations this week: ${list3(none.map((st) => esc(placeName(st))))}.</p>` : ''}`, 'small') : '';
  const body = `${prose(ps)}
${section('Where are the most new trucking companies this week?', `<p class="muted">Every state and territory by carriers registered in the 7 days to ${dateTo}. Per 1,000 carriers compares with the active carriers already based there (places with ${int(NEW_RATE_MIN)} or more).${prev ? ` The last column compares with the week we saved on ${esc(longDate(prev.dataDate))}.` : ''}</p>${rankTbl}`, 'states')}
${cityTbl ? section('Which cities had the most new trucking companies?', cityTbl, 'cities') : ''}
${section('Which companies registered this week?', `<p class="muted">${more > 0 ? `The newest ${int(shown.length)} of ${int(total)}, newest first.` : `All ${int(total)}, newest first.`} Trucks, drivers and cargo are self-reported.</p>${newTable(t, shown, true)}${loader}`, 'all')}
${small}
${newAdvice('the United States', all.map(([, r]) => r), inter, intra, solo, inspected, 'their home state')}
<p><a href="/">National facts</a><br><a href="${STATES_HUB}">Trucking companies by state</a></p>`;
  const faq = [
    ['How many new trucking companies registered in the U.S. this week?', `${int(total)} in the 7 days to ${dateTo}, and ${int(month)} in the last 30 days.`],
    top3.length ? ['Which state had the most new trucking companies this week?', `${esc(placeName(top3[0]))}, with ${int(wk(top3[0]))}${top3.length > 1 ? `, then ${list3(top3.slice(1).map((st) => `${esc(placeName(st))} (${int(wk(st))})`))}` : ''}.`] : null,
    ['How many of them can haul across state lines?', `${int(inter)} registered as interstate and ${int(intra)} said they will stay in their home state.`],
    none.length ? ['Which places had no new trucking companies this week?', `${list3(none.map((st) => esc(placeName(st))))}.`] : null,
    ['Is a new USDOT number proof a company is running?', `No. It is a registration. ${inspected ? `${plural(inspected, 'of these has', 'of these have')} a roadside inspection on record so far.` : 'None of these has a roadside inspection on record yet.'} FMCSA's census can lag a few days.`],
  ].filter(Boolean);
  const desc = noDash(`${t}: ${int(total)} carriers registered with FMCSA in the 7 days to ${longDate(n0.asOf)}, every state ranked${top3.length ? `, most in ${list3(top3.map((st) => `${placeName(st)} (${int(wk(st))})`))}` : ''}.`);
  const weekStart = isoDay(String(Number(n0.from.week) + 1).padStart(8, '0'));
  const latest = states.map((st) => NEWS[st].n.latestAdded).filter((d) => d && d <= n0.asOf).sort().pop() || n0.asOf;
  const lastmod = isoDay(latest);
  const html = page({ path: p, title: `${t} | DOTDecoded`, description: desc, h1: t, answer, intro: asOf, crumbs: [['Home', '/'], ['States', STATES_HUB], ['New this week']], body, nav: 'state', faq,
    jsonld: [article(t, desc, p, lastmod, weekStart <= lastmod ? weekStart : lastmod), itemList('States with the most new trucking companies this week', withAny, (st) => `${ORIGIN}${href(st)}`, (st) => placeName(st))] });
  return { p, html, lastmod, total };
}

// ---------------------------------------------------------------- city hub + city lists
const CITY_PREVIEW = 10;
function cityLists(st, c) {
  const items = [];
  const safest = (c.safest || []).slice(0, RANK_ROWS);
  const city = nice(c.name);
  items.push({ slug: 'safest', kind: 'safest', cols: c.cols, rows: safest, count: (c.safest || []).length, title: `Safest trucking companies in ${city}, ${st}`,
    description: `Lowest combined out-of-service rate over 24 months. Only fleets with at least ${SAFE.minPowerUnits} trucks, at least ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections, no Unsatisfactory rating and no active out-of-service order. Bus and charter companies are not included.` });
  const big = (c.biggest || []).filter(fine);
  items.push({ slug: 'biggest', kind: 'size', cols: c.cols, rows: big.slice(0, RANK_ROWS), count: c.truncated ? c.summary.carriers : big.length, title: `Biggest trucking companies in ${city}, ${st}`,
    description: 'Ranked by power units (trucks and tractors) reported on the carrier\'s MCS-150.' });
  return items;
}

function cityHub(st, c, ctx, lists) {
  const sum = c.summary, where = placeName(st), city = nice(c.name);
  const W = esc(where), C = esc(city);
  const p = cityPagePath(st, c.slug);
  const t = `Trucking companies in ${city}, ${st}`;
  const vr = prate(sum.vo, sum.vi), dr = prate(sum.do, sum.di);
  const sv = prate(ctx.sum.vo, ctx.sum.vi), sd = prate(ctx.sum.do, ctx.sum.di);
  const peers = ctx.cities;                          // every city page in the state, biggest first
  const rated = peers.filter((x) => prate(x.summary.vo, x.summary.vi) != null).sort((a, b) => prate(a.summary.vo, a.summary.vi) - prate(b.summary.vo, b.summary.vi));
  const pos = rated.findIndex((x) => x.slug === c.slug) + 1;
  const posWord = pos === 1 ? 'the lowest' : pos === rated.length ? 'the highest' : `the ${ordinal(pos)} lowest`;
  const answer = `${C} has ${plural(sum.carriers, 'active trucking or bus company', 'active trucking and bus companies')}${vr != null ? `, and their trucks were put out of service in ${pct(vr)} of roadside inspections, ${cmp(vr, sv ?? NAT.vehicleOosRate)} ${sv != null ? `${W}'s ${pct(sv)}` : `the national ${pct(NAT.vehicleOosRate)}`}` : ''}.`;
  const ps = [];
  ps.push(`That is ${pct(sum.carriers / ctx.sum.carriers)} of all carriers based in ${W}.${vr != null ? ` Nationally, ${pct(NAT.vehicleOosRate)} of vehicle inspections end out of service.` : ''}${dr != null ? ` ${C} drivers were put out of service in ${pct(dr)} of checks (${sd != null ? `${W}: ${pct(sd)}, ` : ''}national: ${pct(NAT.driverOosRate)}).` : ''}`);
  if (pos && rated.length >= 3) ps.push(`Of the ${rated.length} ${W} cities with a page here and ${PLACE_MIN}+ vehicle inspections, ${C} has ${posWord} truck out-of-service rate. ${pos === 1 ? '' : `The lowest is <a href="${cityPagePath(st, rated[0].slug)}">${esc(nice(rated[0].name))}</a> (${pct(prate(rated[0].summary.vo, rated[0].summary.vi))}).`}`);
  const cargo = (c.cargo || []).filter((k) => k.carriers).sort((a, b) => b.carriers - a.carriers);
  const cl = (k) => esc(k.label.replace(/ \(.*\)$/, '').toLowerCase());
  const nSafe = (c.safest || []).length;
  if (cargo.length >= 3) ps.push(`Most ${C} carriers haul ${cl(cargo[0])}, then ${cl(cargo[1])} and ${cl(cargo[2])}. ${nSafe ? `${plural(nSafe, 'fleet meets', 'fleets meet')} the minimums for our safety ranking.` : 'No fleet here meets the minimums for our safety ranking yet.'}`);
  // Compare with the state's biggest cities (and this one, if it is not among them).
  const cmpCities = peers.slice(0, 10);
  if (!cmpCities.some((x) => x.slug === c.slug)) cmpCities.push(c);
  const placeRows = cmpCities.map((x) => ({ key: x.slug, name: nice(x.name), sum: x.summary, href: cityPagePath(st, x.slug) }));
  placeRows.push({ key: st, name: where, sum: ctx.sum, href: statePagePath(st), pin: true });
  const byName = Object.fromEntries(lists.map((l) => [l.slug, l]));
  const preview = (l, kind, q) => section(q, table(l.rows.slice(0, CITY_PREVIEW), columns(kind, l.cols, { city: false }), l.title)
    + (l.slug === 'biggest' ? `<p class="tbl-foot"><a href="/city/?st=${st}&amp;city=${c.slug}&amp;live=1">Sort, filter by cargo and see more ${C} carriers</a></p>` : `<p class="tbl-foot"><a href="${cityPagePath(st, c.slug)}${l.slug}/">See the ${l.rows.length < l.count ? `top ${l.rows.length}` : 'full list'}</a></p>`));
  const desc = noDash(`${t} (${YEAR}): ${int(sum.carriers)} carriers, ${int(sum.insp)} roadside inspections${vr != null ? `, ${pct(vr)} vehicle out-of-service rate vs ${sv != null ? `${pct(sv)} in ${where}` : `${pct(NAT.vehicleOosRate)} nationally`}` : ''}, ${int(sum.crashes)} crashes. FMCSA data.`);
  const near = peers.filter((x) => x.slug !== c.slug && !cmpCities.includes(x)).slice(0, 12);
  const body = `${tiles(sum, { chg: placeChanges(st, sum, c.slug) })}
${prose(ps)}
${stateTrend(st, sum, c.slug, city)}${section(`How does ${C} compare with other ${W} cities?`, OOS_NOTE_ARROWS + placeTable(`${city} compared with other ${where} cities`, 'City', placeRows, c.slug), 'compare')}
${byName.safest ? preview(byName.safest, 'safest', `What are the safest trucking companies in ${C}?`) : nSafe ? section(`What are the safest trucking companies in ${C}?`, table(c.safest, columns('safest', c.cols, { city: false }), `Safest trucking companies in ${city}`)) : ''}
${byName.biggest ? preview(byName.biggest, 'size', `What are the biggest trucking companies in ${C}?`) : ''}
${placeAdvice({ where: city, sum, ref: sv, refName: where, nSafe, safeHref: byName.safest ? `${p}safest/` : `${p}#list`, bigHref: null })}
${cargo.length ? section(`What do ${C} carriers haul?`, `<p class="muted">Carriers ticking each cargo box on their MCS-150. One carrier can tick several. <a href="/city/?st=${st}&amp;city=${c.slug}&amp;live=1">Carriers by cargo</a>.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Carriers by cargo in ${C}</caption><thead><tr><th class="l">Cargo</th><th>Carriers</th></tr></thead><tbody>${cargo.map((k) => { const x = ctx.cargoPosts?.find((y) => y.k === k.slug); return `<tr><td class="l">${x ? `<a href="${x.path}">${esc(noDash(k.label))}</a>` : esc(noDash(k.label))}</td><td>${int(k.carriers)}</td></tr>`; }).join('')}</tbody></table></div></div>`) : ''}
${section(`More in ${W}`, `<p><a href="${statePagePath(st)}">${esc(ctx.hubName)}</a>${schoolPages[st]?.cities.has(c.slug) ? `. <a href="${schoolsCityPath(st, c.slug)}">CDL schools in ${C}</a>` : ''}${TW.cityLink(st, c.slug) ? `. ${TW.cityLink(st, c.slug)}` : ''}</p>${near.length ? `<ul class="linklist">${near.map((x) => `<li><a href="${cityPagePath(st, x.slug)}">${esc(nice(x.name))} <span>${int(x.summary.carriers)}</span></a></li>`).join('')}</ul>` : ''}`)}`;
  const faq = [
    [`How many trucking companies are in ${city}, ${st}?`, `${C} has ${int(sum.carriers)} active trucking and bus companies registered with FMCSA, ${pct(sum.carriers / ctx.sum.carriers)} of all ${W} carriers.`],
    vr != null ? [`How often are ${city} trucks put out of service?`, `In ${pct(vr)} of ${int(sum.vi)} vehicle inspections over 24 months, against ${sv != null ? `${pct(sv)} in ${W} and ` : ''}${pct(NAT.vehicleOosRate)} nationally.`] : null,
    pos && rated.length >= 3 ? [`How does ${city} rank among ${where} cities?`, `${C} has ${posWord} truck out-of-service rate of the ${rated.length} ${W} cities with a page here and ${PLACE_MIN}+ vehicle inspections.`] : null,
    [`How many crashes did ${city} carriers have?`, `${plural(sum.crashes, 'reportable crash', 'reportable crashes')} in 24 months${sum.killed ? `, in which ${plural(sum.killed, 'person', 'people')} died` : ''}. Crash reports do not show who was at fault.`],
    nSafe && byName.safest ? [`What is the safest trucking company in ${city}?`, `By roadside inspections, ${esc(nice(byName.safest.rows[0][R.name]))} leads our list of ${plural(nSafe, 'qualifying fleet')}.`] : null,
  ].filter(Boolean);
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: asOf,
    crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city]], body, faq,
    jsonld: [article(`${t} (${YEAR})`, desc, p), ...(byName.safest ? [itemList(byName.safest.title, byName.safest.rows)] : byName.biggest ? [itemList(byName.biggest.title, byName.biggest.rows)] : [])] });
}

// ---------------------------------------------------------------- state hubs
// Week by week (history/): only once 4+ weeks in the last 9 exist for the place, this data included. Newest first, up to 8.
const TREND_MIN = 4;
// City pages pass the city slug and name; their rows come from the saved cities (cityCols).
function stateTrend(st, sum, slug, name) {
  const past = HIST.filter((h) => daysBefore(h.dataDate) <= 63).map((h) => [h, histRow(h, st, slug)]).filter(([, o]) => o);
  if (past.length + 1 < TREND_MIN) return '';
  const newNow = slug ? (NEWS[st] ? NEWS[st].week.filter((r) => slugify(r[NEWS[st].ix.city]) === slug).length : null) : weekCounts[st]?.week;
  const rows = [[BUILT, { ...sum, newWeek: newNow }], ...past.reverse().map(([h, o]) => [h.dataDate, o])].slice(0, 8);
  const W = esc(name || placeName(st));
  const vr = (o) => { const r = prate(o.vo, o.vi); return r == null ? PLACE_FEW : pct(r); };
  return section(`How has ${W} changed week to week?`, `<p class="muted">Figures saved from each weekly FMCSA data build. Trucks are self-reported; inspections and out-of-service rates cover a rolling 24-month window.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${W} week by week</caption><thead><tr><th class="l">Data of</th><th>Carriers</th><th>Trucks</th><th class="x">New in 7 days</th><th class="x">Vehicle OOS</th></tr></thead><tbody>${rows.map(([d, o]) => `<tr><td class="l nw">${esc(histDate({ dataDate: d }))}</td><td>${int(o.carriers)}</td><td>${int(o.powerUnits)}</td><td class="x">${o.newWeek == null ? '' : int(o.newWeek)}</td><td class="x">${vr(o)}</td></tr>`).join('')}</tbody></table></div></div>`, 'trend');
}

// "New companies" links on a state hub: its own weekly post, and the national post (where a place below
// NEW_MIN has its companies listed in a section of its own).
function newLinks(st, extra) {
  const k = weekCounts[st]?.week ?? 0;
  const items = [];
  if (extra) items.push(`<a href="${extra.p}">${esc(extra.title)} <span>${int(k)}</span></a>`);
  if (NEW_US) items.push(extra ? `<a href="${NEW_US_PATH}">New trucking companies in the U.S. this week</a>`
    : k ? `<a href="${NEW_US_PATH}#st-${st.toLowerCase()}">${plural(k, 'new company', 'new companies')} registered this week</a>`
      : `<a href="${NEW_US_PATH}#small">No new companies registered this week</a>`);
  return items.length ? `<h3>New companies</h3><ul class="linklist lists-one-col">${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
}
function stateHub(st, s, cities, lists, extra, stateRank) {
  const where = placeName(st), sum = s.summary, W = esc(where);
  const p = statePagePath(st);
  const byName = Object.fromEntries(lists.map((l) => [l.slug, l]));
  const best = !!byName.safest;
  const t = best ? `Best trucking companies in ${where}` : `Trucking companies in ${where}`;
  const vr = prate(sum.vo, sum.vi), dr = prate(sum.do, sum.di);
  const s1 = best && byName.safest.rows[0];
  const answer = `${W} has ${plural(sum.carriers, 'active trucking or bus company', 'active trucking and bus companies')}${best ? `; ${int(byName.safest.count)} of them have enough inspections to rank, and the safest by roadside inspections is ${esc(nice(s1[R.name]))}` : ''}.`;
  const ps = [];
  if (vr != null) ps.push(`Their trucks were put out of service in ${pct(vr)} of roadside inspections, ${cmp(vr, NAT.vehicleOosRate)} the national ${pct(NAT.vehicleOosRate)}.${stateRank.pos ? ` That is the ${stateRank.pos === 1 ? 'lowest' : `${ordinal(stateRank.pos)} lowest`} rate of the ${stateRank.of}.` : ''}${dr != null ? ` Drivers were put out of service in ${pct(dr)} of checks (national ${pct(NAT.driverOosRate)}).` : ''}`);
  const nb = (NEIGHBORS[st] || '').split(' ').filter((x) => x && heads[x] && heads[x].summary);
  const nbRated = nb.filter((x) => prate(heads[x].summary.vo, heads[x].summary.vi) != null);
  if (nbRated.length && vr != null) {
    const better = nbRated.filter((x) => prate(heads[x].summary.vo, heads[x].summary.vi) < vr).map(placeName);
    ps.push(better.length === 0 ? `${W} has a lower truck out-of-service rate than all its neighbors.` : better.length === nbRated.length ? `All of ${W}'s neighbors have a lower truck out-of-service rate.` : `Among its neighbors, ${list3(better)} ${better.length === 1 ? 'does' : 'do'} better.`);
  }
  const rc = cities.filter((x) => prate(x.summary.vo, x.summary.vi) != null).sort((a, b) => prate(a.summary.vo, a.summary.vi) - prate(b.summary.vo, b.summary.vi));
  const cityLink = (c) => `<a href="${cityPagePath(st, c.slug)}">${esc(nice(c.name))}</a>`;
  if (cities.length >= 3) ps.push(`Most carriers are in ${list3(cities.slice(0, 3).map(cityLink))}.${rc.length ? ` Of the ${rc.length} cities with a page here and ${PLACE_MIN}+ vehicle inspections, ${cityLink(rc[0])} has the lowest truck out-of-service rate (${pct(prate(rc[0].summary.vo, rc[0].summary.vi))}).` : ''}`);
  const desc = noDash(`${t} (${YEAR}): ${int(sum.carriers)} carriers, ${int(sum.insp)} roadside inspections${vr != null ? `, ${pct(vr)} vehicle out-of-service rate (national ${pct(NAT.vehicleOosRate)})` : ''}${stateRank.pos ? `, ${ordinal(stateRank.pos)} lowest of ${stateRank.of}` : ''}. Safest and biggest fleets and ${cities.length} cities.`);
  const nbRows = [st, ...nb].map((x) => ({ key: x, name: placeName(x), sum: heads[x].summary, href: statePagesBuilt.has(x) ? statePagePath(x) : null }));
  const cityRows = cities.slice(0, 15).map((c) => ({ key: c.slug, name: nice(c.name), sum: c.summary, href: cityPagePath(st, c.slug) }));
  const GROUPS = [['safety', 'Safety lists'], ['work', 'By kind of work'], ['size', 'Size and miles'], ['cargo', 'Biggest fleets by cargo']];
  const linksHtml = GROUPS.map(([g, label]) => {
    const items = lists.filter((r) => r.group === g);
    return items.length ? `<h3>${label}</h3><ul class="linklist lists-one-col">${items.map((r) => `<li><a href="${rankingPagePath(st, r.slug)}">${esc(r.title)} <span>${int(r.count)}</span></a></li>`).join('')}</ul>` : '';
  }).join('') + (CRASH.posts.has(st) ? `<h3>Crashes</h3><ul class="linklist lists-one-col"><li><a href="${crashPagePath(st)}">Truck crashes in ${W} <span>${int(CRASH.data[st].total.n)}</span></a></li></ul>` : '') + (schoolPages[st] || DL.has(st) ? `<h3>Driver training</h3><ul class="linklist lists-one-col">${schoolPages[st] ? `<li><a href="${schoolsPagePath(st)}">CDL schools in ${W} <span>${int(schoolData[st].rows.length)}</span></a></li>` : ''}${DL.has(st) ? `<li><a href="${trainingPagePath(st)}">Fleets with their own CDL training in ${W} <span>${int(DL.count(st))}</span></a></li>` : ''}</ul>` : '') + TW.hubLinks(st) + CAL.hubLinks(st) + newLinks(st, extra) + REVK.hubLinks(st);
  const method = `<p class="muted"><b>How we pick the best.</b> The lowest combined out-of-service rate over 24 months of roadside inspections, among fleets with at least ${SAFE.minPowerUnits} trucks, ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections, no Unsatisfactory rating and no active out-of-service order. Bus and charter companies are listed separately. A fact from public records, not a verdict. <a href="/about/">The full method</a>.</p>`;
  const body = `${tiles(sum, { chg: placeChanges(st, sum) })}${censusLine(st)}
${prose(ps)}
${stateTrend(st, sum)}${best ? section(`What are the safest trucking companies in ${W}?`, method + table(byName.safest.rows.slice(0, 10), columns('safest', byName.safest.cols), byName.safest.title) + `<p class="tbl-foot"><a href="${rankingPagePath(st, 'safest')}">See the top ${byName.safest.rows.length}</a></p>`, 'safest') : `<p>Fewer than ${MIN_ROWS} ${W} fleets meet the minimums for a safety ranking, so there is no safest list here. We would rather show nothing than rank on too few inspections.</p>`}
${byName.biggest ? section(`What are the biggest trucking companies in ${W}?`, table(byName.biggest.rows.slice(0, 10), columns('size', byName.biggest.cols), byName.biggest.title) + `<p class="tbl-foot"><a href="${rankingPagePath(st, 'biggest')}">See the top ${byName.biggest.rows.length}</a></p>`, 'biggest') : ''}
${placeAdvice({ where, sum, nSafe: best ? byName.safest.count : 0, safeHref: rankingPagePath(st, 'safest'), bigHref: byName.biggest ? rankingPagePath(st, 'biggest') : null, ratings: s.ratings, sizes: s.sizes })}
${nb.length ? section(`How does ${W} compare with neighboring states?`, OOS_NOTE_ARROWS + placeTable(`${where} compared with neighboring states`, 'State', nbRows, st), 'neighbors') : ''}
${cityRows.length ? section(`Which ${W} cities have the most trucking companies?`, placeTable(`${where} cities compared`, 'City', cityRows, null), 'top-cities') : ''}
${linksHtml ? section(`More ${W} lists`, linksHtml, 'rankings') : ''}
${cities.length ? section(`Trucking companies by city in ${W}`, `<p class="muted">Cities with at least ${CITY_PAGE_MIN.carriers} carriers, ${CITY_PAGE_MIN.inspected} of them inspected and ${CITY_PAGE_MIN.insp} inspections in 24 months. <a href="/state/?st=${st}&amp;live=1">Charts and every city</a>.</p><ul class="linklist">${cities.map((c) => `<li><a href="${cityPagePath(st, c.slug)}">${esc(nice(c.name))} <span>${int(c.summary.carriers)}</span></a></li>`).join('')}</ul>`, 'cities') : `<p><a href="/state/?st=${st}&amp;live=1">Charts and every city in ${W}</a></p>`}
${section(`How many trucks do ${W} carriers run?`, `<p class="muted">Carriers by number of trucks. Most are one-truck owner-operators.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${W} carriers by fleet size</caption><thead><tr><th class="l" data-type="num" data-sort-first="asc">Trucks</th><th>Carriers</th></tr></thead><tbody>${s.sizes.map((x) => `<tr><td class="l">${esc(noDash(x.label))}</td><td>${int(x.carriers)}</td></tr>`).join('')}</tbody></table></div></div>`)}
<p><a href="/violations/?st=${st}">What inspectors write up in ${W}</a><br><a href="${STATES_HUB}?a=${st}#compare">Compare ${W} with another state</a></p>`;
  const ratedN = (s.ratings.S || 0) + (s.ratings.C || 0) + (s.ratings.U || 0);
  const faq = [
    [`How many trucking companies are in ${where}?`, `${int(sum.carriers)} active trucking and bus companies are registered with FMCSA in ${W}, as of ${esc(longDate(BUILT))}.`],
    vr != null ? [`What is ${where}'s truck out-of-service rate?`, `${pct(vr)} of ${int(sum.vi)} vehicle inspections over 24 months ended out of service, against ${pct(NAT.vehicleOosRate)} nationally.${stateRank.pos ? ` That is the ${stateRank.pos === 1 ? 'lowest' : `${ordinal(stateRank.pos)} lowest`} of ${stateRank.of}.` : ''}`] : null,
    cities.length ? [`Which ${where} city has the most trucking companies?`, `${esc(nice(cities[0].name))}, with ${int(cities[0].summary.carriers)} active carriers.`] : null,
    ratedN ? [`How many ${where} carriers have a safety rating?`, `${int(ratedN)}: ${int(s.ratings.S || 0)} Satisfactory, ${int(s.ratings.C || 0)} Conditional and ${int(s.ratings.U || 0)} Unsatisfactory. FMCSA only rates the carriers it reviews.`] : null,
    best ? [`What is the safest trucking company in ${where}?`, `By roadside inspections, ${esc(nice(s1[R.name]))} (USDOT ${s1[R.dot]}) leads our list of ${int(byName.safest.count)} qualifying fleets, with ${pct((s1[R.vo] + s1[R.do]) / (s1[R.vi] + s1[R.di]))} of ${int(s1[R.vi] + s1[R.di])} checks out of service.`] : null,
  ].filter(Boolean);
  return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: asOf,
    crumbs: [['Home', '/'], ['States', STATES_HUB], [where]], body, faq,
    jsonld: [article(`${t} (${YEAR})`, desc, p), dataset(`Trucking company safety figures for ${where}`, `Active trucking and bus companies based in ${where}, with roadside inspections, out-of-service rates and reportable crashes from ${longDate(meta.window.start)} to ${longDate(meta.window.end)}, built from FMCSA data.`, where, p),
      ...(best ? [itemList(byName.safest.title, byName.safest.rows)] : byName.biggest ? [itemList(byName.biggest.title, byName.biggest.rows)] : [])] });
}

// ---------------------------------------------------------------- CDL schools (ROADMAP #13)
// Entry-level driver training (ELDT) locations from FMCSA's Training Provider Registry, written by
// scripts/build-schools.mjs into data/schools/. Only active locations open to the public are listed
// (private-enrollment ones, such as carriers training their own hires and school districts training bus
// drivers, are only counted). No phone, email, website or street address is in the data at all.
// Quality bar: a state post needs SCHOOL_MIN public in-person locations, a city post SCHOOL_CITY_MIN;
// smaller cities fold into the state post. Without data/schools/ (an older data release) nothing is built.
const SCHOOL_MIN = MIN_ROWS;
const SCHOOL_CITY_MIN = MIN_ROWS;
const SCHOOL_DIR = path.join(DATA, 'schools');
const SCH = fs.existsSync(path.join(SCHOOL_DIR, 'meta.json')) ? read(path.join(SCHOOL_DIR, 'meta.json')) : null;
const schoolData = {};   // st -> { rows: [{ name, provider, city, slug, f, web }], travel, counts, cities: [{ slug, name, rows }] }
const schoolPages = {};  // st -> { cities: Set of slugs with a city post }
const mixedCase = (s) => /[a-z]/.test(s) && /[A-Z]/.test(s);
const tidy = (s) => (mixedCase(s) ? s : nice(s));
const F = {};            // flag name -> bit, from the file's own list
const has = (r, k) => (r.f & F[k]) !== 0;
const COURSES = [['a', 'Class A'], ['b', 'Class B'], ['p', 'Passenger'], ['s', 'School bus']];
const course = (r, c) => { const parts = [['T', 'Theory'], ['R', 'Range'], ['P', 'Road']].filter(([k]) => has(r, c + k)); return parts.length === 3 ? 'All' : parts.length ? parts.map(([, l]) => l).join(', ') : 'None'; };
const fullA = (r) => has(r, 'aT') && has(r, 'aR') && has(r, 'aP');
const offers = (r, c) => has(r, `${c}T`) || has(r, `${c}R`) || has(r, `${c}P`);
const btwOnlyA = (r) => !has(r, 'aT') && (has(r, 'aR') || has(r, 'aP'));
if (SCH) {
  for (const st of Object.keys(SCH.states)) {
    const j = read(path.join(SCHOOL_DIR, `${st}.json`));
    j.flags.forEach((k, i) => { F[k] = 1 << i; });
    const ci = Object.fromEntries(j.cols.map((c, i) => [c, i])), ti = Object.fromEntries(j.travelCols.map((c, i) => [c, i]));
    // older releases have no web column; only an http(s) address is ever a link (a tampered release could hold javascript:)
    const web = (r, ix) => { const u = ix.web == null ? '' : r[ix.web] || ''; return /^https?:\/\//i.test(u) ? u : ''; };
    const rows = j.rows.map((r) => ({ name: tidy(r[ci.name]), provider: r[ci.provider] ? tidy(r[ci.provider]) : '', city: r[ci.city], slug: slugify(r[ci.city]), f: r[ci.f], web: web(r, ci) })).filter((r) => r.slug);
    const by = new Map();
    for (const r of rows) { if (!by.has(r.slug)) by.set(r.slug, []); by.get(r.slug).push(r); }
    const cities = [...by].map(([slug, rs]) => ({ slug, rows: rs, name: tidy(rs.map((r) => r.city).find(mixedCase) || rs[0].city) }))
      .sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name));
    for (const c of cities) for (const r of c.rows) r.city = c.name;
    rows.sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
    schoolData[st] = { rows, cities, counts: j.counts, travel: j.travel.map((r) => ({ name: tidy(r[ti.name]), provider: r[ti.provider] ? tidy(r[ti.provider]) : '', f: r[ti.f], web: web(r, ti) })) };
  }
  for (const [st, d] of Object.entries(schoolData)) {
    if (!STATE_NAMES[st]) continue;
    if (d.rows.length < SCHOOL_MIN) { cut.schoolThin++; continue; }
    const cities = new Set(d.cities.filter((c) => c.rows.length >= SCHOOL_CITY_MIN).map((c) => c.slug));
    cut.schoolCityThin += d.cities.length - cities.size;
    schoolPages[st] = { cities };
  }
}
const SCH_DATE = SCH ? SCH.asOf.replace(/-/g, '') : null;
const schoolRank = Object.keys(schoolPages).sort((a, b) => schoolData[b].rows.length - schoolData[a].rows.length);
const schoolsLink = (st) => (schoolPages[st] ? `<a href="${schoolsPagePath(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
const schoolAsOf = () => `<p class="src">${esc(sourceText(longDate(SCH_DATE)))} <a href="/about/#schools">How we build these lists</a>.</p>`;
const schoolSrc = () => `<p class="src">${esc(sourceText(longDate(SCH_DATE)))} Only active locations open to the public are listed. Providers register and self-certify that they meet the federal training rules; a listing is not a rating of quality. A school's name links to its website only when the provider listed one in the registry, exactly as listed there; we do not check those sites. Phone numbers, emails and street addresses are left out: get them from the <a href="${esc(/^https:\/\//i.test(SCH.source?.url || '') ? SCH.source.url : 'https://tpr.fmcsa.dot.gov/Search')}">registry's search</a> or the school itself.</p>`;
const SCHOOL_LEGEND = '<p class="muted">Theory: classroom or online lessons. Range: behind the wheel on a practice range. Road: behind the wheel on public roads. All: all three. Hazmat training is theory only.</p>';
// The name links to the school's own website only when the registry lists one (build-schools.mjs webUrl());
// never a guessed or searched site. Provider-supplied, unchecked links: rel nofollow ugc, same tab like the
// site's other outside links. The link text stays the name, so sortable.js still sorts on it.
const schoolName = (r) => `${r.web ? `<a href="${esc(r.web)}" rel="nofollow ugc" aria-label="${esc(r.name)}, website as listed in the registry">${esc(r.name)}</a>` : esc(r.name)}${r.provider ? `<br><small>${esc(r.provider)}</small>` : ''}`;
// JSON-LD url only for the school's own site: a social-media profile is not the organization's URL.
const SOCIAL = /(^|\.)(facebook|fb|instagram|linkedin|twitter|x|youtube|tiktok|yelp)\.com$/;
const ownSite = (u) => { try { return u && !SOCIAL.test(new URL(u).hostname) ? u : null; } catch { return null; } };
function schoolTable(rows, caption, { city = true } = {}) {
  const cols = [...(city ? [['City', (r) => esc(r.city), 'l']] : []), ...COURSES.map(([c, l]) => [l, (r) => course(r, c), 'l']), ['Hazmat', (r) => (has(r, 'hT') ? 'Yes' : 'None'), 'l']];
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th class="l">School</th>${cols.map(([l, , c]) => `<th class="${c}">${l}</th>`).join('')}</tr></thead><tbody>\n${rows.map((r) => `<tr><td class="name">${schoolName(r)}</td>${cols.map(([, fn, c]) => `<td class="${c}">${fn(r)}</td>`).join('')}</tr>`).join('\n')}\n</tbody></table></div></div>`;
}
const schoolStats = (rows) => ({ n: rows.length, fullA: rows.filter(fullA).length, a: rows.filter((r) => offers(r, 'a')).length, b: rows.filter((r) => offers(r, 'b')).length,
  p: rows.filter((r) => offers(r, 'p')).length, s: rows.filter((r) => offers(r, 's')).length, h: rows.filter((r) => has(r, 'hT')).length, btwA: rows.filter(btwOnlyA).length });
const schoolItemList = (name, rows, st) => ({
  '@context': 'https://schema.org', '@type': 'ItemList', name, numberOfItems: Math.min(rows.length, 10),
  itemListElement: rows.slice(0, 10).map((r, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'EducationalOrganization', name: r.name, ...(ownSite(r.web) ? { url: r.web } : {}), address: { '@type': 'PostalAddress', addressLocality: r.city, addressRegion: st, addressCountry: 'US' } } })),
});
const ELDT_RULE = 'Since February 7, 2022, you must finish entry-level driver training with a provider on FMCSA\'s Training Provider Registry before you can take the test for a first Class A or Class B CDL, an upgrade from Class B to Class A, or a first school bus, passenger or hazmat endorsement.';
const ELDT_LINK = '<a href="https://tpr.fmcsa.dot.gov/Drivers/Applicability">FMCSA\'s ELDT rules</a>';

// Advice built from the page's own counts: how many teach the full Class A course, whether behind-the-wheel-only
// training exists, how many cities have a school, trainers that travel, company-only programs.
function schoolAdvice(where, s, { cities = 0, travel = 0, priv = 0, city = null, national = false } = {}) {
  const W = esc(where);
  const general = [
    s.fullA === s.n ? `Every location listed here teaches the full Class A course.` : s.fullA / s.n >= 0.6 ? `Most of these locations (${int(s.fullA)} of ${int(s.n)}) teach the full Class A course, so a new truck driver has real choice in ${W}.` : s.fullA ? `Only ${int(s.fullA)} of the ${int(s.n)} locations teach the full Class A course; the rest teach part of it, Class B, or endorsements only. Read the columns before you call.` : `None of these locations teaches the full Class A course on its own: you would combine theory with behind-the-wheel training elsewhere.`,
    'A school being on the registry means it registered and says it meets the federal rules. It is not a rating, so compare price, truck time and pass rates yourself.',
  ];
  const driver = [
    s.btwA ? `If you already did theory online, ${plural(s.btwA, 'location here offers', 'locations here offer')} Class A behind-the-wheel training without theory. FMCSA warns that many schools make you buy both, so ask first.` : 'No location here sells Class A behind-the-wheel training on its own, so plan to take theory and driving at the same school.',
    national ? 'You can train in one state and take the skills test in another.' : city ? `You can also train elsewhere in ${esc(city)} or in another state and test there.` : cities >= 3 ? `Schools sit in ${plural(cities, 'city', 'cities')}; you can also train in a neighboring state and test there.` : 'You can also train in a neighboring state and test there.',
    travel ? `${plural(travel, 'trainer comes', 'trainers come')} to you instead of teaching at a fixed site.` : '',
    `Ask your state workforce office about funding, and ask carriers about paid training. Before your test, <a href="https://tpr.fmcsa.dot.gov/Check">check that your school reported your training</a>.`,
    `For the written knowledge tests (general knowledge, air brakes, combination vehicles), our sister site QuizBuffet has a <a href="${QB_CDL}">free CDL Class A practice test</a>.`,
  ];
  const hirer = [
    priv ? `${int(priv)} more locations${national ? ' nationwide' : ` in ${W}`} train only their own people. If you run a fleet or a school district, you can register your own program too.` : 'If you run a fleet or a school district, you can register your own training program on the registry.',
    'New drivers can look up their own training record on the registry, so you can ask to see it before a road test.',
  ];
  return advice(general, driver, hirer, ['If you want to drive', 'If you hire drivers']);
}

function schoolsStatePage(st) {
  const d = schoolData[st], where = placeName(st), W = esc(where), p = schoolsPagePath(st);
  const s = schoolStats(d.rows);
  const t = `CDL schools in ${where}`;
  const pos = schoolRank.indexOf(st) + 1;
  const top = d.cities.slice(0, 3);
  const cityRef = (c) => (schoolPages[st].cities.has(c.slug) ? `<a href="${schoolsCityPath(st, c.slug)}">${esc(c.name)}</a>` : esc(c.name));
  const answer = `${W} has ${plural(s.n, 'CDL training location', 'CDL training locations')} open to the public on FMCSA's Training Provider Registry, in ${plural(d.cities.length, 'city', 'cities')}; ${int(s.fullA)} of them teach the full Class A course (theory, range and public road).`;
  const ps = [
    ELDT_RULE,
    `${W} ranks ${ordinal(pos)} of ${schoolRank.length} states for public training locations. ${top.length >= 3 ? `The most are in ${list3(top.map((c) => `${cityRef(c)} (${int(c.rows.length)})`))}. ` : ''}${int(s.b)} teach Class B, ${int(s.s)} school bus, ${int(s.p)} passenger and ${int(s.h)} hazmat.`,
    `${d.counts.private ? `Another ${int(d.counts.private)} ${W} locations train only their own people, for example carriers training new hires and school districts training bus drivers, so they are not listed. ` : ''}${d.travel.length ? `${plural(d.travel.length, 'trainer', 'trainers')} open to the public come to the student instead of teaching at a fixed site.` : ''}`,
  ];
  const cityRows = d.cities.slice(0, 15);
  const nb = (NEIGHBORS[st] || '').split(' ').filter((x) => x && schoolData[x]);
  const nbTable = nb.length ? section(`How does ${W} compare with neighboring states?`, `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">CDL schools in ${W} and neighboring states</caption><thead><tr><th class="l">State</th><th>Public locations</th><th>Full Class A</th><th>Travel to you</th></tr></thead><tbody>\n${[st, ...nb].map((x) => { const y = schoolStats(schoolData[x].rows); return `<tr><td class="name">${x === st ? `<b>${W}</b>` : schoolsLink(x)}</td><td>${int(y.n)}</td><td>${int(y.fullA)}</td><td>${int(schoolData[x].travel.length)}</td></tr>`; }).join('\n')}\n</tbody></table></div></div>`, 'neighbors') : '';
  const desc = noDash(`${t} (${YEAR}): ${int(s.n)} public training locations on FMCSA's registry in ${int(d.cities.length)} cities, ${int(s.fullA)} with the full Class A course, plus Class B, school bus, passenger and hazmat.`);
  const body = `${prose(ps)}
${section(`Where can you train for a CDL in ${W}?`, `${SCHOOL_LEGEND}${schoolTable(d.rows, `CDL schools in ${where}`)}`, 'schools')}
${section(`Which ${W} cities have the most CDL schools?`, `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">CDL schools by city in ${W}</caption><thead><tr><th class="l">City</th><th>Locations</th><th>Full Class A</th><th>Class B</th></tr></thead><tbody>\n${cityRows.map((c) => { const y = schoolStats(c.rows); return `<tr><td class="name">${cityRef(c)}</td><td>${int(y.n)}</td><td>${int(y.fullA)}</td><td>${int(y.b)}</td></tr>`; }).join('\n')}\n</tbody></table></div></div>${d.cities.length > cityRows.length ? `<p class="muted">The ${int(d.cities.length - cityRows.length)} other cities are in the full list above. A city gets its own page with ${SCHOOL_CITY_MIN} or more locations.</p>` : ''}`, 'cities')}
${d.travel.length ? section('Which trainers come to you?', `<p class="muted">Registered trainers open to the public that teach at the student's or employer's location in ${W}.</p>${schoolTable(d.travel, `CDL trainers that travel in ${where}`, { city: false })}`, 'travel') : ''}
${schoolAdvice(where, s, { cities: d.cities.length, travel: d.travel.length, priv: d.counts.private })}
${nbTable}
${section(`More about trucking in ${W}`, `<ul class="linklist lists-one-col">${statePagesBuilt.has(st) ? `<li><a href="${statePagePath(st)}">${esc(hubNames[st] || `Trucking companies in ${where}`)}</a></li>` : ''}<li><a href="${schoolsPagePath('US')}">CDL schools by state</a></li>${DL.has(st) ? `<li><a href="${trainingPagePath(st)}">Fleets with their own CDL training in ${W}</a></li>` : ''}<li><a href="/learn/">Guides for drivers</a></li></ul>`)}`;
  const faq = [
    [`How many CDL schools are in ${where}?`, `${int(s.n)} training locations open to the public are on FMCSA's Training Provider Registry in ${W}, as of ${esc(longDate(SCH_DATE))}, plus ${int(d.travel.length)} trainers that travel to you.`],
    top.length ? [`Which ${where} city has the most CDL schools?`, `${esc(top[0].name)}, with ${plural(top[0].rows.length, 'location')}${top[1] ? `, then ${esc(top[1].name)} (${int(top[1].rows.length)})` : ''}.`] : null,
    [`How many ${where} schools teach the full Class A course?`, `${int(s.fullA)} of ${int(s.n)} teach Class A theory, range and public road driving. ${int(s.a - s.fullA)} more teach part of the Class A course.`],
    ['Do I need a registered school to get a CDL?', `Yes for a first Class A or B CDL, a B to A upgrade, or a first school bus, passenger or hazmat endorsement, since February 7, 2022. See ${ELDT_LINK}.`],
    [`Can I train in another state and test in ${where}?`, 'Federal rules let you train and take the skills test in a state other than your home state. Some states add their own training rules, so check with your licensing agency.'],
  ].filter(Boolean);
  const modified = isoDay(SCH_DATE) > (published.get(p) || BUILT) ? isoDay(SCH_DATE) : (published.get(p) || BUILT);
  return { modified, html: page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: schoolAsOf(), src: schoolSrc(),
    crumbs: [['Home', '/'], ['States', STATES_HUB], ...(statePagesBuilt.has(st) ? [[where, statePagePath(st)]] : []), ['CDL schools']], body, faq,
    jsonld: [article(`${t} (${YEAR})`, desc, p, modified), schoolItemList(`CDL schools in ${where}`, d.rows, st)] }) };
}

function schoolsCityPage(st, c) {
  const d = schoolData[st], where = placeName(st), W = esc(where), C = esc(c.name), p = schoolsCityPath(st, c.slug);
  const s = schoolStats(c.rows), all = schoolStats(d.rows);
  const t = `CDL schools in ${c.name}, ${st}`;
  const peers = d.cities.filter((x) => schoolPages[st].cities.has(x.slug));
  const pos = d.cities.indexOf(c) + 1;
  const answer = `${C} has ${plural(s.n, 'CDL training location', 'CDL training locations')} open to the public on FMCSA's Training Provider Registry, ${pct(s.n / all.n)} of all in ${W}; ${int(s.fullA)} teach the full Class A course.`;
  const ps = [
    `${C} has the ${pos === 1 ? 'most' : `${ordinal(pos)} most`} public training locations of any ${W} city. ${int(s.b)} teach Class B, ${int(s.s)} school bus, ${int(s.p)} passenger and ${int(s.h)} hazmat. Across ${W}, ${pct(all.fullA / all.n)} of locations teach the full Class A course; here it is ${pct(s.fullA / s.n)}.`,
    ELDT_RULE,
  ];
  const hubCity = statePages[st]?.cities.find((x) => x.slug === c.slug);
  const desc = noDash(`${t} (${YEAR}): ${int(s.n)} public training locations on FMCSA's registry, ${int(s.fullA)} with the full Class A course, ${int(s.b)} with Class B, ${int(s.h)} with hazmat. As of ${longDate(SCH_DATE)}.`);
  const body = `${prose(ps)}
${section(`Where can you train for a CDL in ${C}?`, `${SCHOOL_LEGEND}${schoolTable(c.rows, `CDL schools in ${c.name}`, { city: false })}`, 'schools')}
${schoolAdvice(c.name, s, { city: where })}
${section(`More CDL schools in ${W}`, `<p><a href="${schoolsPagePath(st)}">All ${int(all.n)} CDL schools in ${W}</a>${hubCity ? `. <a href="${cityPagePath(st, c.slug)}">Trucking companies in ${C}</a>` : ''}.</p>${peers.length > 1 ? `<ul class="linklist">${peers.filter((x) => x !== c).map((x) => `<li><a href="${schoolsCityPath(st, x.slug)}">${esc(x.name)} <span>${int(x.rows.length)}</span></a></li>`).join('')}</ul>` : ''}`)}`;
  const faq = [
    [`How many CDL schools are in ${c.name}, ${st}?`, `${int(s.n)} training locations open to the public are on FMCSA's Training Provider Registry in ${C}, as of ${esc(longDate(SCH_DATE))}.`],
    [`How many ${c.name} schools teach Class A?`, `${int(s.fullA)} teach the full Class A course (theory, range and public road); ${int(s.a)} teach at least part of it.`],
    [`Can I get a hazmat endorsement course in ${c.name}?`, s.h ? `${plural(s.h, 'location here teaches', 'locations here teach')} hazmat theory, which is the only training the hazmat endorsement needs.` : `None of the ${C} locations lists hazmat theory. ${int(all.h)} ${W} locations do, and many teach it online.`],
    ['Do I need a registered school to get a CDL?', `Yes for a first Class A or B CDL, a B to A upgrade, or a first school bus, passenger or hazmat endorsement, since February 7, 2022. See ${ELDT_LINK}.`],
  ];
  const modified = isoDay(SCH_DATE) > (published.get(p) || BUILT) ? isoDay(SCH_DATE) : (published.get(p) || BUILT);
  return { modified, html: page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: schoolAsOf(), src: schoolSrc(),
    crumbs: [['Home', '/'], ['States', STATES_HUB], ...(statePagesBuilt.has(st) ? [[where, statePagePath(st)]] : []), ['CDL schools', schoolsPagePath(st)], [c.name]], body, faq,
    jsonld: [article(`${t} (${YEAR})`, desc, p, modified), schoolItemList(`CDL schools in ${c.name}, ${st}`, c.rows, st)] }) };
}

function schoolsUsPage() {
  const p = schoolsPagePath('US');
  const sts = Object.keys(schoolData).filter((st) => STATE_NAMES[st] && schoolData[st].rows.length).sort((a, b) => schoolData[b].rows.length - schoolData[a].rows.length);
  const n = sts.reduce((a, st) => a + schoolData[st].rows.length, 0);
  const travel = sts.reduce((a, st) => a + schoolData[st].travel.length, 0);
  const priv = Object.values(SCH.states).reduce((a, x) => a + x.private, 0);
  const all = schoolStats(sts.flatMap((st) => schoolData[st].rows));
  const t = 'CDL schools by state';
  const top = sts[0], low = schoolRank[schoolRank.length - 1];
  const answer = `FMCSA's Training Provider Registry lists ${int(n)} CDL training locations open to the public across ${sts.length} states and territories; ${schoolsLink(top)} has the most (${int(schoolData[top].rows.length)}).`;
  const ps = [
    ELDT_RULE,
    `${int(all.fullA)} of the ${int(n)} locations teach the full Class A course. ${int(travel)} more public trainers travel to the student, ${int(SCH.counts.online.public)} providers teach theory online, and ${int(priv)} locations train only their own people (carriers, school districts and others), so they are not listed. ${schoolRank.length} states have enough schools for a page of their own (${SCHOOL_MIN} or more locations).`,
  ];
  const rows = sts.map((st) => { const y = schoolStats(schoolData[st].rows); return `<tr><td class="name">${schoolsLink(st)}</td><td>${int(y.n)}</td><td>${int(y.fullA)}</td><td>${int(y.b)}</td><td>${int(y.h)}</td><td>${int(schoolData[st].travel.length)}</td><td>${int(schoolData[st].counts.private)}</td></tr>`; }).join('\n');
  const desc = noDash(`${t} (${YEAR}): ${int(n)} public CDL training locations on FMCSA's Training Provider Registry, ${int(all.fullA)} with the full Class A course. ${placeName(top)} has the most. As of ${longDate(SCH_DATE)}.`);
  const body = `${prose(ps)}
${section('Which states have the most CDL schools?', `<p class="muted">Public locations: open to anyone, at a fixed site. Company only: locations that train only their own people.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">CDL schools by state</caption><thead><tr><th class="l">State</th><th>Public locations</th><th>Full Class A</th><th>Class B</th><th>Hazmat</th><th>Travel to you</th><th>Company only</th></tr></thead><tbody>\n${rows}\n</tbody></table></div></div>`, 'states')}
${schoolAdvice('the US', all, { travel, priv, national: true })}`;
  const faq = [
    ['How many CDL schools are there in the US?', `${int(n)} training locations open to the public are on FMCSA's Training Provider Registry, as of ${esc(longDate(SCH_DATE))}, plus ${int(travel)} trainers that travel to you and ${int(SCH.counts.online.public)} online theory providers.`],
    ['Which state has the most CDL schools?', `${esc(placeName(top))}, with ${int(schoolData[top].rows.length)} public locations${sts[1] ? `, then ${esc(placeName(sts[1]))} (${int(schoolData[sts[1]].rows.length)})` : ''}.`],
    low ? ['Which states have the fewest CDL schools?', `Among states with a page here, ${esc(placeName(low))} has the fewest (${int(schoolData[low].rows.length)}). ${int(sts.length - schoolRank.length)} places have fewer than ${SCHOOL_MIN}.`] : null,
    ['Do I need a registered school to get a CDL?', `Yes for a first Class A or B CDL, a B to A upgrade, or a first school bus, passenger or hazmat endorsement, since February 7, 2022. See ${ELDT_LINK}.`],
  ].filter(Boolean);
  const modified = isoDay(SCH_DATE) > (published.get(p) || BUILT) ? isoDay(SCH_DATE) : (published.get(p) || BUILT);
  return { modified, html: page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: schoolAsOf(), src: schoolSrc(),
    crumbs: [['Home', '/'], ['States', STATES_HUB], ['CDL schools']], body, faq, nav: 'ranking',
    jsonld: [article(`${t} (${YEAR})`, desc, p, modified), itemList('CDL schools by state', schoolRank, (st) => `${ORIGIN}${schoolsPagePath(st)}`, (st) => placeName(st))] }) };
}

// ---------------------------------------------------------------- city x cargo posts (scripts/city-cargo.mjs, ROADMAP #6)
const CC = createCityCargo({ R, MIN_ROWS, DUP_OVERLAP, RANK_ROWS, DATA, meta, NAT, YEAR, BUILT, cut, fine, nice, esc, int, pct, plural, list3, noDash, rate, combined,
  rowSum, ordinal, longDate, placeName, table, columns, page, section, prose, article, itemList, advice, band, LINK, OOS_NOTE, asOf,
  cityPagePath, rankingPagePath, statePagePath, STATES_HUB });
// ---------------------------------------------------------------- fleets with their own CDL training (scripts/driver-lists.mjs, ROADMAP #22)
const DL = createDriverLists({ DATA, meta, NAT, SAFE, YEAR, BUILT, MIN_ROWS, R, cut, esc, int, pct, plural, list3, nice, noDash, longDate, placeName,
  table, columns, page, section, prose, article, itemList, advice, sources, OOS_NOTE, LINK, STATES_HUB, suspectSize,
  schoolsHref: (st) => (schoolPages[st] ? schoolsPagePath(st) : null), hubName: (st) => hubNames[st] || `Trucking companies in ${placeName(st)}` });

// ---------------------------------------------------------------- build
const usHead = fs.existsSync(path.join(DATA, 'states', 'US.json')) ? read(path.join(DATA, 'states', 'US.json')) : null;
const natAll = usHead ? stateLists('US', usHead) : [];
const natCuts = { short: 0, dup: 0 };
const natLists = pickLists(natAll, natCuts);
const natSlugs = new Set(natLists.map((l) => l.slug));
cut.natShort = natCuts.short; cut.natDup = natCuts.dup;

// Which states get a page (decided first, so neighbour tables only link to pages that exist).
const statePagesBuilt = new Set(states.filter((st) => {
  const s = heads[st];
  if (!s || !s.summary) return false;
  if (s.summary.carriers < STATE_MIN.carriers || s.summary.insp < STATE_MIN.insp) { cut.stateThin++; return false; }
  return true;
}));
const vrOf = (st) => prate(heads[st].summary.vo, heads[st].summary.vi);
// Towing posts (scripts/towing.mjs): companies picked by name from the carrier shards; state posts decided here, city posts per state below.
const TW = createTowing({ DATA, meta, NAT, YEAR, BUILT, MIN_ROWS, RANK_ROWS, DUP_OVERLAP, ORIGIN, esc, int, pct, plural, list3, noDash, nice, rate, delta,
  ordinal, placeName, page, section, prose, article, itemList, advice, band, LINK, asOf, heads, statePagesBuilt, states, suspectSize, longDate, WIN_FROM, WIN_TO,
  statePagePath, cityPagePath, rankingPagePath, STATES_HUB, NEIGHBORS, badgeMark, badgeLegend, hubName: (st) => hubNames[st] || `Trucking companies in ${placeName(st)}` });
// Ranked "states": the 50 states and DC with a page and PLACE_MIN+ vehicle inspections; territories are never ranked as states.
const ranked = [...statePagesBuilt].filter((st) => rankedAsState(st) && vrOf(st) != null).sort((a, b) => vrOf(a) - vrOf(b));
const hubNames = {};
// Authority that went inactive this week (#21): which posts exist is known now, the posts are written after the state loop.
const REVK = revokedPosts({ DATA, states, meta, read, esc, nice, int, pct, plural, list3, ordinal, longDate, isoDay, placeName, page, section, prose, advice,
  article, itemList, ORIGIN, carrierUrl, statePagePath, cityPagePath, slugify, STATES_HUB, statePagesBuilt, hubNames, statePages, MIN_ROWS, cut, LINK, noDash });
// Truck crash posts (scripts/crash-pages.mjs): which exist is known before the first page, for the footer and hub links.
const CRASH = loadCrashes(DATA, (st) => statePagesBuilt.has(st));
Object.assign(cut, CRASH.cut);
// Inspection calendar (scripts/inspection-calendar.mjs): the post /us/inspection-calendar/, its hub and list links, and the
// site-wide alert bar (only when the post exists: the bar links to it).
const CAL = createCalendar({ ROOT, DATA, meta, heads, states, BUILT, YEAR, ORIGIN, statePagesBuilt, statePagePath, placeName, page, section, prose, advice, article,
  esc, int, pct, list3, noDash, longDate, sourceText, STATES_HUB, LINK });
if (CAL.ok) BLITZ = CAL.bar ? `${CAL.bar}\n` : '';
console.log(CAL.ok ? `inspection calendar: busiest ${CAL.busiest.m + 1}, quietest ${CAL.quietest.m + 1}; per-day files ${CAL.days ? 'yes' : 'no (older release)'}; alert ${CAL.events.length ? CAL.events.map((e) => e.id).join(', ') : 'none'}` : 'inspection calendar: skipped (needs every place with monthly inspections)');

for (const st of states) {
  if (!statePagesBuilt.has(st)) continue;
  const s = heads[st];
  const where = placeName(st);
  const all = citiesOf(st);
  const candidates = [...all.values()].filter((c) => {
    if (cityHasPage(c.summary)) return true;
    cut.cityThin++; return false;
  });
  const cuts = { short: 0, dup: 0 };
  const lists = pickLists(stateLists(st, s), cuts).sort((a, b) => listRank(a.slug) - listRank(b.slug) || b.count - a.count);
  cut.rankShort += cuts.short; cut.rankDup += cuts.dup;
  for (const l of lists) if (natSlugs.has(l.slug)) l.twin = rankingPagePath('US', l.slug);
  const hubName = lists.some((l) => l.slug === 'safest') ? `Best trucking companies in ${where}` : `Trucking companies in ${where}`;
  hubNames[st] = hubName;
  // Cities: each needs a biggest-fleet table of at least MIN_ROWS rows to be worth a page.
  const cityData = [];
  for (const c of candidates) {
    const cl = cityLists(st, c);
    const cc = { short: 0, dup: 0 };
    const keep = pickLists(cl, cc);
    if (!keep.some((l) => l.slug === 'biggest')) { cut.cityShort++; continue; }
    // The biggest fleets sit on the city page itself; only the safest list is a post of its own.
    cut.cityListShort += cc.short; cut.cityListDup += cc.dup;
    cityData.push([c, keep]);
  }
  const cities = cityData.map(([c]) => c).sort((a, b) => b.summary.carriers - a.summary.carriers || a.slug.localeCompare(b.slug));
  const cargoPicked = CC.pick(st, cityData, lists); // city x cargo posts that clear the bar
  TW.pickCities(st, cities); // towing city posts that clear the bar (before the city hubs link to them)
  for (const l of lists) if (l.slug.startsWith('cargo-')) l.after = CC.stateBlock(st, l.slug.slice(6), cargoPicked, cities);
  const extra = newPost(st, s, hubName);
  emit(statePagePath(st), stateHub(st, s, cities, lists, extra, { pos: ranked.indexOf(st) + 1, of: statesWord(ranked) }), 'state');
  const place = {
    st, name: where, noun: where, sum: s.summary, showCity: true, path: (slug) => rankingPagePath(st, slug),
    hubPath: statePagePath(st), hubName, crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)]],
    live: (slug) => `/rankings/?st=${st}&amp;r=${slug}&amp;live=1`,
  };
  for (const l of lists) emit(rankingPagePath(st, l.slug), listPost(l, place, lists), 'ranking');
  if (extra) emit(extra.p, extra.html, 'newWeek', extra.lastmod);
  const ctx = { sum: s.summary, cities, hubName };
  for (const [c, keep] of cityData) {
    const city = nice(c.name);
    const cargoPosts = cargoPicked.get(c.slug) || [];
    emit(cityPagePath(st, c.slug), cityHub(st, c, { ...ctx, cargoPosts }, keep), 'city');
    const cplace = {
      st, name: `${city}, ${st}`, noun: city, sum: c.summary, showCity: false, path: (slug) => `${cityPagePath(st, c.slug)}${slug}/`,
      hubPath: cityPagePath(st, c.slug), hubName: `Trucking companies in ${city}, ${st}`,
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city, cityPagePath(st, c.slug)]],
      live: () => `/city/?st=${st}&amp;city=${c.slug}&amp;live=1`,
    };
    for (const l of keep) if (l.slug !== 'biggest') emit(cplace.path(l.slug), listPost(l, cplace, keep.filter((x) => x.slug !== 'biggest')), 'cityList');
    for (const it of cargoPosts) {
      emit(it.path, CC.post(it, { st, c, cityItems: cargoPosts, peers: CC.peersOf(it.k, cities, cargoPicked), stateSum: s.summary, stateCargo: (s.cargo || []).find((x) => x.slug === it.k),
        stateList: lists.find((l) => l.slug === `cargo-${it.k}`) || null, safestPath: keep.some((l) => l.slug === 'safest') ? cplace.path('safest') : null }), 'cityCargo');
    }
  }
  statePages[st] = { cities };
}
const usSum = { carriers: US_CARRIERS, inspected: states.reduce((a, st) => a + (heads[st]?.summary?.inspected || 0), 0), insp: NAT.totalInsp, vi: NAT.vehicleInsp, vo: NAT.vehicleOos, di: NAT.driverInsp, do: NAT.driverOos, crashes: US_CRASHES, killed: US_KILLED };
if (usHead) {
  heads.US = usHead;
  const place = {
    st: 'US', name: 'the United States', noun: 'US', sum: usSum,
    showCity: true, path: (slug) => rankingPagePath('US', slug), hubPath: STATES_HUB, hubName: 'Trucking companies by state',
    crumbs: [['Home', '/'], ['States', STATES_HUB]], live: (slug) => `/rankings/?st=US&amp;r=${slug}&amp;live=1`,
  };
  for (const l of natLists) { l.title = listTitle(l, 'US'); emit(rankingPagePath('US', l.slug), listPost(l, place, natLists), 'national'); }
}
// The national new-this-week post (after the state loop: it links to the state posts that were built).
const newUs = NEW_US ? usNewPost() : null;
if (newUs) emit(newUs.p, newUs.html, 'newUs', newUs.lastmod);
const newUsLi = newUs ? `<li><a href="${NEW_US_PATH}">New trucking companies in the U.S. this week <span>${int(newUs.total)}</span></a></li>` : '';
for (const st of states) { const r = REVK.statePost(st); if (r) emit(r.p, r.html, 'revokedWeek', r.lastmod); }
const revokedUs = REVK.usPost();
if (revokedUs) emit(revokedUs.p, revokedUs.html, 'revokedUs', revokedUs.lastmod);
const revokedUsLi = revokedUs ? `<li><a href="${REVOKED_US_PATH}">Trucking authority revoked or inactive this week <span>${int(revokedUs.total)}</span></a></li>` : '';

// CDL school posts (after the state loop, so breadcrumbs and links only point at pages that exist)
if (SCH && schoolRank.length) {
  const e = schoolsUsPage(); emit(schoolsPagePath('US'), e.html, 'schoolsHub', e.modified);
  for (const st of schoolRank) {
    const sp = schoolsStatePage(st); emit(schoolsPagePath(st), sp.html, 'schools', sp.modified);
    for (const c of schoolData[st].cities) if (schoolPages[st].cities.has(c.slug)) { const cp = schoolsCityPage(st, c); emit(schoolsCityPath(st, c.slug), cp.html, 'schoolsCity', cp.modified); }
  }
}
// Truck crash posts (after the state loop: breadcrumbs link to the state hubs that were built)
for (const x of crashPages({ page, section, prose, advice, article, esc, int, pct, plural, longDate, list3, noDash, ordinal, ORIGIN, YEAR, BUILT, meta, ORG, isoDay, LINK,
  hubName: (st) => hubNames[st] }, CRASH)) emit(x.p, x.html, x.kind);
const crashLi = CRASH.us && CRASH.posts.size ? `<li><a href="${crashPagePath('US')}">Truck crashes by state <span>${int(CRASH.posts.size)}</span></a></li>` : '';
DL.build(emit, (st) => (statePagesBuilt.has(st) ? statePagePath(st) : null));
const trainingLi = DL.on ? `<li><a href="${trainingPagePath('US')}">Fleets with their own CDL training <span>${int(DL.total())}</span></a></li>` : '';
const schoolsLi = SCH && schoolRank.length ? `<li><a href="${schoolsPagePath('US')}">CDL schools by state <span>${int(schoolRank.length)}</span></a></li>` : '';
// Towing posts, after the state loop (every state's city posts are decided); the national list entry goes next to the schools one.
for (const [tp, html, kind] of TW.pages()) emit(tp, html, kind);
const towLi = TW.ok ? TW.natLi() : '';
for (const [cp, html, kind] of CAL.pages()) emit(cp, html, kind);
const calLi = CAL.ok ? CAL.natLi() : '';

// ---------------------------------------------------------------- states hub
const builtStates = states.filter((st) => statePagesBuilt.has(st));
// ---------------------------------------------------------------- trucking by category (home and /states/)
// Carriers, self-reported trucks and drivers and vehicle OOS per cargo family, operation and class
// (scripts/categories.mjs). Summed from each place's states/<ST>-categories.json; a release without them
// (before 2026-12-16) gets the same figures from the carrier shards (about 4 s). Neither: no table.
const CATS = await (async () => {
  const files = states.map((st) => path.join(SITE, stateCategoriesPath(st)));
  if (files.every((f) => fs.existsSync(f))) return mergeCategories(files.map(read));
  const dir = path.join(DATA, 'carriers');
  return meta.layout === 2 && meta.cargo && fs.existsSync(dir) ? categoriesFromShards(dir, meta.cargo, CARRIER_FIELDS) : null;
})();
const CAT_ALL = CATS?.rows.all ? catRow(CATS.rows.all) : null;
const CAT_NAT = { hazmat: ['hazmat-safest', 'Safest'], passengers: ['bus-safest', 'Safest'] };
if (CAT_ALL) console.log(`categories: ${int(CAT_ALL.carriers)} carriers (meta ${int(US_CARRIERS)}), trucks counted ${int(CAT_ALL.trucks)} of ${int(CAT_ALL.filed)} as filed, ${int(CAT_ALL.carriers - CAT_ALL.counted)} carriers' sizes left out`);
/** Its national list when one was built, else the built state list with the most companies, else none. */
function catLink(d, built) {
  const [natSlug, natLabel] = CAT_NAT[d.id] || [];
  if (natSlug && built.has(rankingPagePath('US', natSlug))) return `<a href="${rankingPagePath('US', natSlug)}">${natLabel}, US</a>`;
  const slug = d.id === 'all' ? 'biggest' : d.group === 'cargo' ? `cargo-${d.id}` : d.id === 'intrastate' ? 'intrastate' : null;
  if (slug === 'biggest' && built.has(rankingPagePath('US', slug))) return `<a href="${rankingPagePath('US', slug)}">Biggest, US</a>`;
  const count = (st) => (heads[st].rankings || []).find((r) => r.slug === slug)?.count || 0;
  const st = slug && builtStates.filter((x) => built.has(rankingPagePath(x, slug))).sort((a, b) => count(b) - count(a))[0];
  return st ? `<a href="${rankingPagePath(st, slug)}" title="Biggest in ${esc(placeName(st))}">Biggest, ${st}</a>` : 'None';
}
function categorySection() {
  if (!CAT_ALL) return '';
  const built = new Set(out.map(([p]) => p));
  const defs = categoryDefs(meta.cargo).filter((d) => CATS.rows[d.id]);
  const first = ['hazmat', 'passengers'];
  const order = [...defs.filter((d) => first.includes(d.id)).sort((a, b) => first.indexOf(a.id) - first.indexOf(b.id)),
    ...defs.filter((d) => d.group === 'cargo' && !first.includes(d.id)).sort((a, b) => CATS.rows[b.id][0] - CATS.rows[a.id][0]),
    ...defs.filter((d) => d.group !== 'cargo')];
  const tr = (d, pin) => {
    // One national figure (owner 2026-12-17): rows compare with meta.national, and the pinned row shows it rather
    // than its own sum (which counts only inspections tied to an active carrier and differs by about 0.1 points).
    const r = CATS.rows[d.id], x = catRow(r), vr = pin ? NAT.vehicleOosRate : prate(x.vo, x.vi), med = medianTrucks(r);
    return `<tr${pin ? ' data-pin' : ''}><td class="name">${esc(d.label)}</td><td>${int(x.carriers)}</td><td>${pct(x.carriers / CAT_ALL.carriers)}</td><td>${int(x.trucks)}</td><td>${int(x.drivers)}</td><td>${med ?? 'n/a'}</td><td>${pin ? pct(vr) : prateCell(vr, NAT.vehicleOosRate)}</td><td class="l">${catLink(d, built)}</td></tr>`;
  };
  const hz = CATS.rows.hazmat && catRow(CATS.rows.hazmat), ps = CATS.rows.passengers && catRow(CATS.rows.passengers);
  const lead = hz ? `<p>${int(hz.carriers)} active companies (${pct(hz.carriers / CAT_ALL.carriers)}) are registered to haul hazardous materials, with ${int(hz.trucks)} trucks by their own count${ps ? `; ${int(ps.carriers)} carry passengers` : ''}. Each row below is one kind of trucking.</p>` : '';
  const left = CAT_ALL.carriers - CAT_ALL.counted;
  const table = `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Trucking by category</caption><thead><tr><th class="l">Category</th><th>Carriers</th><th>Share of all</th><th>Trucks (self-reported)</th><th>Drivers (self-reported)</th><th>Median fleet</th><th>Vehicle OOS</th><th class="l">List</th></tr></thead><tbody>\n${order.map((d) => tr(d)).join('\n')}\n${tr({ id: 'all', label: 'All active carriers' }, true)}\n</tbody></table></div></div>`;
  const notes = `<p class="muted">A company can haul several kinds of freight, so it can sit in several rows and the shares add up to more than 100%. Cargo rows are the boxes a company ticks on its MCS-150 registration (hazmat: FMCSA's hazmat flag); there is no equipment type, so "flatbed" means freight that usually rides on flatbeds. Interstate and intrastate are the operation on file, for-hire and private the company's class (a company can be both).</p>
<p class="muted">Trucks (power units; buses for passenger carriers) and drivers are what each company reports on its MCS-150, unchecked. Some filings cannot be real: summed as filed, the US would have ${int(Math.round(CAT_ALL.filed / 1e6))} million trucks. We count a company's trucks and drivers only when both look possible, and leave out the ${int(left)} companies (${pct(left / CAT_ALL.carriers, 2)}) reporting 100 or more trucks with over 20 trucks per driver, 100 or more drivers with over 20 drivers per truck, or 1,000 or more of either with no roadside inspection in 24 months; they still count as carriers. Median fleet: half of the counted companies run this many trucks or fewer.</p>
<p class="muted">Vehicle OOS: share of the category's vehicle inspections from ${WIN_FROM} to ${WIN_TO} that ended out of service, against the national ${pct(NAT.vehicleOosRate)} (▲ above, worse; ▼ below, better); a category needs ${PLACE_MIN} vehicle inspections for a rate.</p>
<p class="src">${esc(sourceText(longDate(BUILT)))}</p>`;
  return section('How many companies, trucks and drivers are in each kind of trucking?', lead + table + notes, 'categories');
}

const stateLink = (st) => (statePagesBuilt.has(st) ? `<a href="${statePagePath(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
// Territories sit in the all-states table, labelled, and are never ranked as states.
const terrTag = (st) => (isTerritory(st) ? '<br><small>Territory</small>' : '');
const allStatesTable = (caption) => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th class="l">State</th><th>Carriers</th><th>Inspections</th><th>Vehicle OOS</th><th>Driver OOS</th><th>City pages</th></tr></thead><tbody>\n${states.filter((st) => heads[st]?.summary).map((st) => {
  const s = heads[st].summary, vr = prate(s.vo, s.vi), dr = prate(s.do, s.di);
  return `<tr><td class="name">${stateLink(st)}${terrTag(st)}</td><td>${int(s.carriers)}</td><td>${int(s.insp)}</td><td>${prateCell(vr, NAT.vehicleOosRate)}</td><td>${prateCell(dr, NAT.driverOosRate)}</td><td>${int(statePages[st]?.cities.length || 0)}</td></tr>`;
}).join('\n')}\n</tbody></table></div></div>${PLACE_NOTE}`;
const PLACE_NOTE = `<p class="muted tbl-foot">A place needs ${PLACE_MIN} vehicle inspections for a vehicle rate and ${PLACE_MIN} driver inspections for a driver rate; below that it says "not enough data". Territories are listed, not ranked as states.</p>`;
const lo = ranked[0], hi = ranked[ranked.length - 1];
// State vs state compare (ideas PDF section 26, owner-approved 2026-12-18): a box on /states/ (#compare). The two
// pickers are in the HTML; the figures are assets/live/state-compare.json (stateCompareData below) and the view is
// assets/js/state-compare.js, both loaded only when the box comes near the screen or the address carries ?a= / ?b=.
// /states/?a=GA&b=FL is the same page: its canonical stays /states/, so no pair is ever indexed.
const SC_OPTS = (() => {
  const by = (a, b) => placeName(a).localeCompare(placeName(b));
  const opt = (st) => `<option value="${st}">${esc(placeName(st))}</option>`;
  const live = states.filter((st) => heads[st]?.summary);
  return `<option value="">Pick a state</option><optgroup label="States and DC">${live.filter((st) => !isTerritory(st)).sort(by).map(opt).join('')}</optgroup><optgroup label="Territories">${live.filter(isTerritory).sort(by).map(opt).join('')}</optgroup>`;
})();
const compareBox = () => section('How do two states compare?', `<p>Pick any two states to see them side by side: companies, trucks and drivers, inspections, out-of-service rates, crashes, new companies and more. The address keeps your pick, so you can share it.</p>
<form class="sc-pick" id="sc-form"><label for="sc-a"><span class="side-tag">A</span> First state</label><select id="sc-a" name="a">${SC_OPTS}</select><button class="btn secondary" type="button" id="sc-swap" aria-label="Swap A and B" title="Swap A and B">⇄</button><label for="sc-b"><span class="side-tag">B</span> Second state</label><select id="sc-b" name="b">${SC_OPTS}</select></form>
<div id="sc-out" aria-live="polite"><noscript><p class="muted">The side by side view needs JavaScript; the table above has every state.</p></noscript></div>
<script type="module">const s=document.getElementById('compare'),go=()=>import('/assets/js/state-compare.js');if(/[?&][ab]=/.test(location.search))go();else new IntersectionObserver((e,o)=>{if(e.some((x)=>x.isIntersecting)){o.disconnect();go()}},{rootMargin:'600px'}).observe(s);for(const x of s.querySelectorAll('select,button'))x.addEventListener('focus',go,{once:true})</script>`, 'compare');
{
  const p = STATES_HUB;
  const t = 'Best trucking companies by state';
  const desc = `Trucking companies in ${statePagesBuilt.size} US states and territories: safest and biggest fleets, out-of-service rates and city lists, from ${SOURCE} (${YEAR}).`;
  const answer = `${statePagesBuilt.size} states and territories have a page here. ${lo && hi ? `Of the ${statesWord(ranked)} ranked, ${stateLink(lo)} has the lowest truck out-of-service rate (${pct(vrOf(lo))}) and ${stateLink(hi)} the highest (${pct(vrOf(hi))}).` : ''}`;
  const body = `${prose([`Pick a state to see how its trucking companies do at roadside inspections, how it compares with its neighbors, its cities, and its safest and biggest fleets. Nationally, ${pct(NAT.vehicleOosRate)} of vehicle inspections and ${pct(NAT.driverOosRate)} of driver inspections ended out of service between ${WIN_FROM} and ${WIN_TO}.`])}
${section('How do the states compare?', OOS_NOTE_ARROWS + allStatesTable('Trucking companies by state') + '<p class="tbl-foot"><a href="/states/#compare">Compare two states side by side</a></p>')}
${compareBox()}
${categorySection()}
${natLists.length || schoolsLi || newUsLi || revokedUsLi || towLi || crashLi || trainingLi || calLi ? section('National lists', `<ul class="linklist lists-one-col">${natLists.map((e) => `<li><a href="${rankingPagePath('US', e.slug)}">${esc(e.title)} <span>${int(e.count)}</span></a></li>`).join('')}${newUsLi}${revokedUsLi}${calLi}${schoolsLi}${trainingLi}${towLi}${crashLi}</ul>`) : ''}`;
  const faq = [
    ['Which state has the lowest truck out-of-service rate?', lo ? `${esc(placeName(lo))}, at ${pct(vrOf(lo))} of vehicle inspections, among the ${statesWord(ranked)} ranked here (territories are listed but not ranked as states).` : ''],
    ['What is the national truck out-of-service rate?', `${pct(NAT.vehicleOosRate)} of ${int(NAT.vehicleInsp)} vehicle inspections between ${WIN_FROM} and ${WIN_TO}.`],
    ['Why do some places have no page?', `A state page needs at least ${STATE_MIN.carriers} carriers and ${STATE_MIN.insp} inspections, so there is enough data to say something real.`],
  ].filter(([, a]) => a);
  emit(p, page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: asOf, crumbs: [['Home', '/'], ['States']], body, faq,
    jsonld: [article(t, desc, p), itemList('US states and territories', builtStates, (st) => `${ORIGIN}${statePagePath(st)}`, (st) => placeName(st))] }), 'hub');
}

// ---------------------------------------------------------------- live estimates (scripts/estimates.mjs)
// Counters that start at the latest actual count and tick at the recent rate (home band, assets/live/
// estimates.json for any page, /about/#estimates). Checks: every earlier estimate saved in history/ that
// later data has now covered (stored by build-history.mjs), plus the newest saved estimate against this data.
const LIVE = (() => {
  const inp = estimateInputs(DATA, CARRIER_FIELDS);
  const metrics = makeEstimates(inp);
  if (!metrics.length) { console.log('live estimates: none (no monthly series or carrier shards)'); return null; }
  const prev = [...HIST].reverse().find((h) => h.estimates?.metrics);
  const checks = mergeChecks([...HIST.flatMap((h) => h.estimates?.checks || []), ...checkEstimates(prev?.estimates, inp)]);
  const src = sourceText(longDate(BUILT));
  const h = { esc, int, longDate, monthYear, src };
  console.log(`live estimates: ${metrics.map((m) => `${m.id} ${int(m.b)} through ${m.through}, ${m.perDay}/day`).join('; ')}; ${checks.length} checked against later data`);
  return { metrics, checks, h, spec: browserSpec(metrics, longDate(BUILT), src) };
})();

// ---------------------------------------------------------------- home page: the whole country at a glance
// Pre-rendered at build time like the state pages. Skipped when building into the repo itself (".") so the
// tracked index.html source (the no-data fallback) is never overwritten.
// The name, said and spelled out, under the home hero (owner 2026-12-18); the same sentence is on /about/#who.
const NAME_P = `<p class="src">DOTDecoded, said “D.O.T. Decoded”, means ${MEANING}. FMCSA, our source, is part of USDOT; we are independent and not affiliated with either.</p>`;
const TAGLINE = 'Who’s hauling America, and how safely.'; // owner pick 2026-12-16 (replaced the 2026-12-15 'safety data ... in plain English' line)
const HOME_STATE_MIN = 1000; // carriers, for "per carrier" comparisons (tiny territories would swing them)
{
  const p = '/';
  const by = (f, dir = -1) => builtStates.filter((st) => f(st) != null).sort((a, b) => dir * (f(a) - f(b)));
  // Ranked "states" lists hold the 50 states and DC only (territories are in the all-states table, unranked).
  const byState = (f, dir) => by(f, dir).filter(rankedAsState);
  const most = by((st) => heads[st].summary.carriers);
  const crashRate = (st) => (heads[st].summary.carriers >= HOME_STATE_MIN ? heads[st].summary.crashes / heads[st].summary.carriers * 1000 : null);
  const crashBy = byState(crashRate);
  const drvBy = byState((st) => prate(heads[st].summary.do, heads[st].summary.di), 1);
  const newBy = builtStates.filter((st) => weekCounts[st]?.week).sort((a, b) => weekCounts[b].week - weekCounts[a].week);
  const allCities = builtStates.flatMap((st) => (statePages[st]?.cities || []).map((c) => ({ st, c }))).sort((a, b) => b.c.summary.carriers - a.c.summary.carriers);
  const cityA = ({ st, c }) => `<a href="${cityPagePath(st, c.slug)}">${esc(nice(c.name))}, ${st}</a>`;
  const newLink = (st) => (weekCounts[st].p ? `<a href="${weekCounts[st].p}">${esc(placeName(st))}</a>` : stateLink(st));
  const top = most[0];
  const t = 'US trucking companies by state and city';
  const answer = `There are ${int(US_CARRIERS)} active trucking and bus companies in the US, and ${stateLink(top)} has the most (${int(heads[top].summary.carriers)}).`;
  const li = (items) => `<ol class="facts">${items.map((x) => `<li>${x}</li>`).join('')}</ol>`;
  const facts = [
    section('Which state has the most trucking companies?', li(most.slice(0, 5).map((st) => `${stateLink(st)}: ${int(heads[st].summary.carriers)} carriers`)), 'most'),
    lo && hi ? section('Which states have the safest trucks?', `<p>Lowest share of vehicle inspections ending out of service, against ${pct(NAT.vehicleOosRate)} nationally:</p>${li(ranked.slice(0, 5).map((st) => `${stateLink(st)}: ${pct(vrOf(st))}`))}<p>Highest: ${list3(ranked.slice(-3).reverse().map((st) => `${stateLink(st)} (${pct(vrOf(st))})`))}.</p>`, 'safest-states') : '',
    newBy.length ? section('Where are the most new trucking companies this week?', `${li(newBy.slice(0, 5).map((st) => `${newLink(st)}: ${plural(weekCounts[st].week, 'new carrier')}`))}<p class="muted">Registrations with FMCSA in the 7 days to ${esc(longDate(weekCounts[newBy[0]].asOf))}.</p>${newUs ? `<p class="tbl-foot"><a href="${NEW_US_PATH}">Every state and all ${int(newUs.total)} new companies</a></p>` : ''}`, 'new') : '',
    allCities.length ? section('What are the biggest trucking cities?', li(allCities.slice(0, 10).map((x) => `${cityA(x)}: ${int(x.c.summary.carriers)} carriers`)), 'cities') : '',
    crashBy.length ? section('Which states have the most crashes per carrier?', `<p>Reportable crashes in 24 months per 1,000 active carriers, among states with ${int(HOME_STATE_MIN)}+ carriers. Crash reports do not show who was at fault.</p>${li(crashBy.slice(0, 5).map((st) => `${stateLink(st)}: ${crashRate(st).toFixed(1)}`))}<p>Fewest: ${list3(crashBy.slice(-3).reverse().map((st) => `${stateLink(st)} (${crashRate(st).toFixed(1)})`))}.</p>${crashLi ? `<p class="tbl-foot"><a href="${crashPagePath('US')}">Where truck crashes happen, state by state</a></p>` : ''}`, 'crashes') : '',
    drvBy.length ? section('Where are drivers put out of service least?', li(drvBy.slice(0, 5).map((st) => `${stateLink(st)}: ${pct(prate(heads[st].summary.do, heads[st].summary.di))} of driver inspections`)) + `<p class="muted">National: ${pct(NAT.driverOosRate)}.</p>`, 'drivers') : '',
  ].filter(Boolean);
  const hero = `<form class="searchbar" role="search" action="/search/"><label class="sr-only" for="hero-q">Company name, USDOT or MC number</label><input id="hero-q" name="q" autocomplete="off" placeholder="Look up a company: name, USDOT or MC number"><button class="btn lookup">Search</button></form>`;
  const body = `${tiles(usSum, { national: true, chg: placeChanges('US', usSum) })}${censusLine('US')}
${LIVE ? liveBand(LIVE.metrics, LIVE.checks, LIVE.spec, LIVE.h) : ''}
${prose([`Inspectors ran ${int(NAT.totalInsp)} roadside inspections between ${WIN_FROM} and ${WIN_TO}. ${pct(NAT.vehicleOosRate)} of vehicle inspections and ${pct(NAT.driverOosRate)} of driver inspections ended with the truck or driver taken off the road. Pick a state for its safest and biggest fleets, its cities and its new companies.`])}
<div class="facts-grid">${facts.join('\n')}</div>
${categorySection()}
${placeAdvice({ national: true, where: 'US', sum: usSum, nSafe: natLists.find((l) => l.slug === 'safest')?.count ?? -1, safeHref: natSlugs.has('safest') ? rankingPagePath('US', 'safest') : null, bigHref: null })}
${section('How do all the states compare?', OOS_NOTE_ARROWS + allStatesTable('All states and territories'), 'states')}
${natLists.length || schoolsLi || newUsLi || revokedUsLi || towLi || crashLi || trainingLi || calLi ? section('National lists', `<ul class="linklist lists-one-col">${natLists.map((e) => `<li><a href="${rankingPagePath('US', e.slug)}">${esc(e.title)} <span>${int(e.count)}</span></a></li>`).join('')}${newUsLi}${revokedUsLi}${calLi}${schoolsLi}${trainingLi}${towLi}${crashLi}</ul>`) : ''}`;
  const desc = noDash(`${int(US_CARRIERS)} active US trucking companies from FMCSA data: the state with the most (${placeName(top)}), safest and riskiest states, new companies this week and the biggest trucking cities (${YEAR}).`);
  const faq = [
    ['How many trucking companies are there in the US?', `${int(US_CARRIERS)} active trucking and bus companies are registered with FMCSA across ${states.length} states and territories, as of ${esc(longDate(BUILT))}.`],
    ['Which state has the most trucking companies?', `${esc(placeName(top))}, with ${int(heads[top].summary.carriers)} active carriers${most[1] ? `, then ${esc(placeName(most[1]))} (${int(heads[most[1]].summary.carriers)})` : ''}.`],
    lo ? ['Which state has the lowest truck out-of-service rate?', `${esc(placeName(lo))}: ${pct(vrOf(lo))} of vehicle inspections ended out of service, against ${pct(NAT.vehicleOosRate)} nationally.`] : null,
    allCities.length ? ['What city has the most trucking companies?', `${esc(nice(allCities[0].c.name))}, ${allCities[0].st}, with ${int(allCities[0].c.summary.carriers)} active carriers among the cities with a page here.`] : null,
    ['Where does the data come from?', `${SOURCE}: the company census, roadside inspections, crashes and out-of-service orders. Crash reports do not show fault.`],
  ].filter(Boolean);
  const website = { '@context': 'https://schema.org', '@type': 'WebSite', name: 'DOTDecoded', ...NAME_LD, url: `${ORIGIN}/`, publisher: { ...ORG, alternateName: ALT }, creator: BUILDER, maintainer: BUILDER,
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${ORIGIN}/search/?q={search_term_string}` }, 'query-input': 'required name=search_term_string' } };
  const html = page({ path: p, title: `US trucking companies by state and city (${YEAR}) | DOTDecoded`, description: desc, h1: TAGLINE, answer, hero, intro: asOf + NAME_P, body, nav: '', faq,
    jsonld: [website, article(`${t} (${YEAR})`, desc, p), dataset('US trucking company safety figures by state', `Active trucking and bus companies in ${states.length} US states and territories, with roadside inspections, out-of-service rates and reportable crashes from ${longDate(meta.window.start)} to ${longDate(meta.window.end)}, built from FMCSA data.`, 'United States', p)] });
  if (SITE === ROOT) console.log('home: not written (building into the repo would overwrite the index.html source; build into a site folder)');
  else emit(p, html, 'home');
}

// The blog layer (scripts/blog.mjs): national question posts, /blog/, topic hubs, related posts, /feed.xml.
// Last, so it can list and link every post written above.
buildBlog({ ORIGIN, SITE, BUILT, YEAR, meta, NAT, states, heads, statePagesBuilt, statePages, NEIGHBORS, out, page, emit, article, itemList,
  esc, int, pct, plural, longDate, placeName, section, prose, advice, asOf, delta, rate, nice, list3, ordinal, noDash, plain, firstPublished,
  LINK, ORG, STATE_MIN, natSlugs, newUsPath: newUs ? NEW_US_PATH : null, US_CARRIERS, HOME_STATE_MIN, WIN_FROM, WIN_TO });

// 404 (GitHub Pages serves it with status 404 for any missing path; never a redirect). After the blog, so it can
// list every national post. notfound.js guesses from the address ("Did you mean": state, closest city, a USDOT or MC
// number, posts by topic, near fixed addresses); the rest works without JS. #nf-data: national posts and fixed pages
// with their titles, for the guesses (about 1 KB gz); city names come from the guessed state's pages.json.
{
  const titleOf = (file, re) => { try { const m = re.exec(fs.readFileSync(file, 'utf8')); return m && plain(m[1]).replace(/ \| DOTDecoded$/, ''); } catch { return null; } };
  const us = [[STATES_HUB, 'Trucking companies by state'], [BLOG, 'All posts (blog)'],
    ...out.filter(([p]) => /^\/(us|blog)\/[^/]+\/$/.test(p)).map(([p]) => [p, titleOf(path.join(SITE, p, 'index.html'), /<h1>([^<]+)<\/h1>/)]).filter(([, t]) => t)];
  const fixed = FIXED.filter(([url, , src, indexable]) => src && url !== '/' && (indexable || ['/search/', '/compare/', '/rankings/', '/saved/'].includes(url))).map(([url, , src]) => [url, titleOf(path.join(SITE, src), /<title>([^<]+)<\/title>/)]).filter(([, t]) => t);
  const nfData = JSON.stringify({ us, fixed }).replace(/</g, '\\u003c');
  const hubOf = (st) => (statePagesBuilt.has(st) ? statePagePath(st) : `/state/?st=${st}`);
  const byName = Object.keys(STATE_NAMES).sort((a, b) => STATE_NAMES[a].localeCompare(STATE_NAMES[b]));
  const popular = [['/', 'Home'], [STATES_HUB, 'All states'], [BLOG, 'Blog'], ['/rankings/', 'Rankings'],
    ...us.filter(([p]) => /^\/us\//.test(p)).slice(0, 12), ['/learn/', 'Learn the terms'], ['/tools/', 'Driver tools']];
  const css = `<style>.nf-path{font-family:var(--mono);overflow-wrap:anywhere}.nf-did{margin-bottom:1.5rem}.nf-did ol{list-style:none;margin:.6rem 0 0;padding:0;display:grid;gap:.45rem}
.nf-did a{display:block;min-height:44px;padding:.6rem .85rem;border:1px solid var(--line-2);border-left:3px solid var(--accent);border-radius:var(--radius);background:var(--surface);text-decoration:none;font-weight:600}
.nf-did a:hover{border-color:var(--accent)}.nf-did .why{display:block;font-weight:400;font-size:.85rem;color:var(--text-2)}
.nf-search{max-width:620px}.nf-states,.nf-more{list-style:none;padding:0;margin:.5rem 0;columns:8.5rem;column-gap:1rem}
.nf-states li,.nf-more li{break-inside:avoid}.nf-states a,.nf-more a{display:inline-block;padding:.25rem 0;min-height:24px}</style>`;
  const body = `<p class="answer">There is no page at <span class="nf-path" id="nf-path">this address</span>. It may have moved when we gave every page a clean address, the link may have a typo, or we have no post for that place yet.</p>
<section class="nf-did" id="nf-did" hidden aria-live="polite"><h2>Did you mean</h2><ol></ol></section>
<section><h2>Look up a company</h2><form class="searchbar nf-search" role="search" action="/search/"><label class="sr-only" for="nf-q">Company name, USDOT or MC number</label><input id="nf-q" name="q" autocomplete="off" placeholder="Company name, USDOT or MC number"><button class="btn">Search</button></form>
<p>Search by the name on the trailer, a USDOT number or an MC number.</p></section>
<section><h2>Trucking companies by state</h2><ul class="nf-states">${byName.map((st) => `<li><a href="${hubOf(st)}">${esc(STATE_NAMES[st])}</a></li>`).join('')}</ul>
<p><a href="${STATES_HUB}">All states compared</a></p></section>
<section><h2>Popular pages</h2><ul class="nf-more">${popular.map(([p, t]) => `<li><a href="${p}">${esc(t)}</a></li>`).join('')}</ul></section>
<script type="application/json" id="nf-data">${nfData}</script>`;
  const html = page({ path: '/404.html', title: 'Page not found | DOTDecoded', description: 'This page does not exist on DOTDecoded.', h1: 'Page not found', noindex: true, nav: '', body })
    .replace('</head>', `<script type="module" src="/assets/js/notfound.js"></script>\n${css}\n</head>`);
  emit('/404.html', html);
}

// The same footer, static, in the fixed pages build-fixed.mjs copied in (core.js then leaves it alone).
// Never in the repo itself: those files are the tracked sources.
let fixedFooters = 0;
if (SITE !== ROOT) for (const [, , src] of FIXED) {
  const file = src && src !== 'index.html' && path.join(SITE, src);
  if (!file || !fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, 'utf8');
  let next = /<footer class="site-footer">[\s\S]*?<\/footer>/.test(html) ? html.replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, footer()) : html.replace('</body>', `${footer()}\n</body>`);
  // The inspection calendar alert: right after <body>, so core.js's header (inserted 'afterbegin') lands above it.
  // Not on a page whose <body> says data-no-blitz: /state/ forwards almost every visit to the hub, which has the bar,
  // and its bytes would count twice in the state budget (CLAUDE.md "Page weight", "State hubs").
  if (BLITZ && !next.includes('id="blitz"') && !/<body[^>]*\sdata-no-blitz/.test(next)) next = next.replace(/<body[^>]*>\n?/, (m) => `${m}${BLITZ}`);
  if (next !== html) { fs.writeFileSync(file, next); fixedFooters++; }
}
console.log(`footer: ${Buffer.byteLength(footer())} bytes on every page, written into ${fixedFooters} fixed pages`);

// The bar's facts beyond the page's own (barPage above): `f` in assets/live/estimates.json, read by edge-act.js barExtras
// on the first interaction, which shows every national fact and a few states a day (a different pick and order each
// day and page), leaving out the page's own state (its facts are in the page). [state code or '', item HTML]; every
// figure from this build's data, every count with what it counts, where and when, crashes with the fault note.
function barMore() {
  const out = [], nat = (h) => out.push(['', h]);
  const link = (href, h) => (href ? `<a href="${href}">${h}</a>` : h);
  const stA = (st) => link(statePagesBuilt.has(st) ? statePagePath(st) : null, esc(placeName(st)));
  const sum = (f) => states.reduce((a, st) => a + (f(heads[st]) || 0), 0);
  const vr = barRanked(barVr), dr = barRanked((st) => prate(heads[st].summary.do, heads[st].summary.di));
  if (vr.length) nat(`Lowest share of truck inspections ending out of service among the ${statesWord(vr)}: ${stA(vr[0])}, <b>${pct(barVr(vr[0]))}</b> (national ${pct(NAT.vehicleOosRate)})`);
  if (dr.length) nat(`Lowest share of driver inspections ending out of service among the ${statesWord(dr)}: ${stA(dr[0])}, <b>${pct(prate(heads[dr[0]].summary.do, heads[dr[0]].summary.di))}</b> (national ${pct(NAT.driverOosRate)})`);
  const most = barRanked((st) => heads[st].summary.carriers, -1);
  if (most.length > 1) nat(`Most trucking companies of the ${statesWord(most)}: ${stA(most[0])}, <b>${int(heads[most[0]].summary.carriers)}</b>, then ${stA(most[1])} (${int(heads[most[1]].summary.carriers)})`);
  const wk = states.filter((st) => barWeek(st) != null).sort((a, b) => barWeek(b) - barWeek(a));
  if (wk.length) nat(`${link(newUs ? NEW_US_PATH : null, `<b>${int(wk.reduce((a, st) => a + barWeek(st), 0))}</b> new trucking companies`)} registered across the US this week; the most in ${stA(wk[0])} (${int(barWeek(wk[0]))})`);
  const cities = states.flatMap((st) => (statePages[st]?.cities || []).map((c) => ({ st, c }))).sort((a, b) => b.c.summary.carriers - a.c.summary.carriers);
  if (cities[0]) nat(`Biggest trucking city: ${link(cityPagePath(cities[0].st, cities[0].c.slug), `${esc(nice(cities[0].c.name))}, ${cities[0].st}`)}, <b>${int(cities[0].c.summary.carriers)}</b> active companies`);
  const big = heads.US && barBiggest('US');
  if (big) nat(`${link(natSlugs.has('biggest') ? rankingPagePath('US', 'biggest') : null, 'Biggest fleet in the US')}: <b>${esc(nice(big[R.name]))}</b>, ${int(big[R.pu])} trucks (self-reported)`);
  if (BADGE) nat(`${link('/about/#badge', `<b>${int(BADGE.total)}</b> companies earn our safety badge`)}: better than national out-of-service rates`);
  nat(`${link(CRASH.us && CRASH.posts.size ? crashPagePath('US') : null, `<b>${int(US_CRASHES)}</b> truck and bus crashes`)} reported from ${WIN_FROM} to ${WIN_TO} (crash reports do not show fault)`);
  const ms = (d) => Date.parse(String(d).replace(/^(\d{4})-?(\d{2})-?(\d{2}).*$/, '$1-$2-$3'));
  const days = Math.round((ms(meta.window.end) - ms(meta.window.start)) / 864e5) + 1;
  if (days > 300) nat(`About <b>${int(Math.round(NAT.totalInsp / days))}</b> roadside inspections a day, ${WIN_FROM} to ${WIN_TO}`);
  if (CAL.ok) nat(`Busiest month for roadside inspections: ${link(CAL_PATH, `<b>${MONTHS[CAL.busiest.m]}</b>`)}, about ${int(Math.round(CAL.busiest.perDay))} a day`);
  const sizes = {};
  for (const st of states) for (const x of heads[st].sizes || []) sizes[x.label] = (sizes[x.label] || 0) + x.carriers;
  const listed = Object.values(sizes).reduce((a, n) => a + n, 0);
  if (listed && sizes['1'] != null) nat(`<b>${pct(sizes['1'] / listed, 0)}</b> of US trucking companies run a single truck (self-reported)`);
  if (sizes['501+']) nat(`<b>${int(sizes['501+'])}</b> US companies run more than 500 trucks (self-reported)`);
  const unrated = meta.states.reduce((a, x) => a + (x.ratings?.none || 0), 0);
  if (unrated) nat(`<b>${pct(unrated / US_CARRIERS, 0)}</b> of active companies have ${link('/learn/safety-rating/', 'no FMCSA safety rating')}`);
  const cargo = {};
  for (const st of states) for (const x of heads[st].cargo || []) cargo[x.slug] = (cargo[x.slug] || 0) + x.carriers;
  const top = Object.entries(cargo).filter(([k]) => CARGO_NOUN[k]).sort((a, b) => b[1] - a[1]);
  if (top.length > 2) nat(`Most common cargo: <b>${CARGO_NOUN[top[0][0]]}</b> (${int(top[0][1])} companies), then ${CARGO_NOUN[top[1][0]]} (${int(top[1][1])}) and ${CARGO_NOUN[top[2][0]]} (${int(top[2][1])}), self-reported`);
  if (cargo.hazmat) nat(`<b>${int(cargo.hazmat)}</b> companies say they haul hazardous materials (self-reported)`);
  if (cargo.passengers) nat(`<b>${int(cargo.passengers)}</b> bus and passenger companies are active in the US`);
  if (TW.ok) nat(link(TW.usPath, `<b>${int(TW.count)}</b> towing companies are registered with FMCSA`));
  if (SCH && schoolRank.length) {
    const n = Object.keys(schoolData).filter((st) => STATE_NAMES[st]).reduce((a, st) => a + schoolData[st].rows.length, 0);
    nat(`${link(schoolsPagePath('US'), `<b>${int(n)}</b> CDL school locations`)} open to the public, on FMCSA's training registry as of ${esc(longDate(SCH.asOf))}`);
  }
  if (DL.on) nat(`${link(trainingPagePath('US'), `<b>${int(DL.total())}</b> trucking fleets`)} run their own registered CDL training`);
  if (revokedUs) nat(`Trucking authority revoked or inactive this week: ${link(REVOKED_US_PATH, `<b>${int(revokedUs.total)}</b> companies`)}`);
  const vf = path.join(DATA, 'viol', 'US.json');
  if (fs.existsSync(vf)) {
    const v = read(vf), names = Object.fromEntries((read(path.join(DATA, 'viol', 'meta.json')).categories || []).map((c) => [c.key, c.label]));
    const cats = (v.categories || []).filter((c) => names[c.key]);
    const byN = [...cats].sort((a, b) => b.n - a.n)[0], byO = [...cats].sort((a, b) => b.oos - a.oos)[0];
    if (byN && v.violations) nat(`Most common problem written up at roadside inspections: ${link('/violations/?st=US', `<b>${esc(names[byN.key])}</b>`)}, ${pct(byN.n / v.violations)} of ${int(v.violations)} violations, ${WIN_FROM} to ${WIN_TO}`);
    if (byO && byO.oos) nat(`Most common out-of-service violation at roadside inspections: <b>${esc(names[byO.key])}</b> (${int(byO.oos)}), ${WIN_FROM} to ${WIN_TO}`);
  }
  const hw = [H_WEEK, H_YEAR].filter(Boolean).map((h) => [h, histRow(h, 'US')]).find(([, o]) => o?.carriers);
  if (hw) { const d = US_CARRIERS - hw[1].carriers; nat(`Active trucking and bus companies in the US: <b>${int(US_CARRIERS)}</b>, ${d === 0 ? 'the same as' : `${d > 0 ? 'up' : 'down'} ${int(Math.abs(d))} from`} ${esc(longDate(hw[0].dataDate))}`); }
  // Every state's truck rate (the page's own state is left out in the browser: it is in the page).
  for (const st of states) {
    const s = heads[st]?.summary, r = s && prate(s.vo, s.vi);
    if (r != null) out.push([st, `${stA(st)}: <b>${pct(r)}</b> of truck inspections ended out of service (national ${pct(NAT.vehicleOosRate)})`]);
  }
  return out.map(([st, h]) => [st, noDash(h)]);
}
const BAR_MORE = barMore();
console.log(`bar facts: ${BAR_MORE.filter(([st]) => !st).length} national, ${BAR_MORE.filter(([st]) => st).length} states, ${Buffer.byteLength(JSON.stringify(BAR_MORE))} bytes`);

// State vs state compare (the box on /states/, compareBox above): one small file with every place's figures,
// assets/live/state-compare.json, read by assets/js/state-compare.js when the box is used. Every figure is one the
// site already publishes: the state summary (counts, inspections, crashes by the company's home state), the
// self-reported trucks and drivers of states/<ST>-categories.json (impossible filings left out, `countable`), the
// week's new and revoked counts, cargo, violations, safety badge, towing and CDL school counts. Rates follow
// PLACE_MIN (null = "Not enough data"), crashes per 1,000 companies need NEW_RATE_MIN (1,000) companies. A missing
// source drops its figure (null) and, when no place has it, its row (the head's flags).
function stateCompareData() {
  const vNames = (() => { const f = path.join(DATA, 'viol', 'meta.json'); return fs.existsSync(f) ? Object.fromEntries((read(f).categories || []).map((c) => [c.key, c.label])) : {}; })();
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const out = {}, ymd = (d) => isoDay(d), after = (d) => new Date(Date.parse(isoDay(d)) + 864e5).toISOString().slice(0, 10); // weeks run from the day after `from`
  let newWk = null, revWk = null;
  for (const st of states) {
    const h = heads[st], s = h?.summary;
    if (!s) continue;
    const cf = path.join(DATA, 'states', `${st}-categories.json`), cat = fs.existsSync(cf) ? read(cf) : null;
    const all = cat?.rows?.all ? catRow(cat.rows.all) : null;
    const vf = path.join(DATA, 'viol', `${st}.json`), v = fs.existsSync(vf) ? read(vf) : null;
    const viol = v?.violations ? (v.categories || []).filter((c) => vNames[c.key] && c.n).sort((a, b) => b.n - a.n).slice(0, 3).map((c) => [vNames[c.key], c.n, Math.round(c.n / v.violations * 1000) / 1000]) : null;
    const cargo = (h.cargo || []).filter((x) => CARGO_NOUN[x.slug] && x.carriers).sort((a, b) => b.carriers - a.carriers).slice(0, 3).map((x) => [cap(CARGO_NOUN[x.slug]), x.carriers]);
    if (NEWS[st] && !newWk) newWk = [after(NEWS[st].n.from.week), ymd(NEWS[st].n.asOf)];
    const rw = REVK.weekOf(st);
    if (rw && !revWk) revWk = [after(rw.from), ymd(rw.asOf)];
    const vr = prate(s.vo, s.vi), dr = prate(s.do, s.di);
    out[st] = {
      n: placeName(st), t: isTerritory(st) ? 1 : 0, h: statePagesBuilt.has(st) ? statePagePath(st) : null,
      c: s.carriers, tr: all ? all.trucks : null, dv: all ? all.drivers : null, i: s.insp,
      vi: s.vi, vr: vr == null ? null : Math.round(vr * 1e6) / 1e6, di: s.di, dr: dr == null ? null : Math.round(dr * 1e6) / 1e6,
      cr: s.crashes ?? null, cpk: s.carriers >= NEW_RATE_MIN && s.crashes != null ? Math.round(s.crashes / s.carriers * 1e4) / 10 : null,
      nw: NEWS[st] ? NEWS[st].week.length : null, rv: REVK.countOf(st), cg: cargo, vl: viol,
      bd: BADGE ? BADGE.byState[st] || 0 : null, tw: TW.ok ? TW.countOf(st) : null, sc: SCH ? schoolData[st]?.rows.length || 0 : null,
    };
  }
  const has = (k) => Object.values(out).some((x) => x[k] != null);
  return { asOf: ymd(BUILT), win: [WIN_FROM, WIN_TO], nat: { v: NAT.vehicleOosRate, d: NAT.driverOosRate },
    min: PLACE_MIN, perMin: NEW_RATE_MIN, newWk, revWk, sch: SCH ? ymd(SCH.asOf) : null,
    rows: ['tr', 'dv', 'nw', 'rv', 'vl', 'bd', 'tw', 'sc'].filter(has), p: out };
}
if (SITE !== ROOT) {
  const scd = stateCompareData(), f = path.join(SITE, 'assets', 'live', 'state-compare.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, noDash(JSON.stringify(scd)));
  console.log(`state compare: ${Object.keys(scd.p).length} places, rows ${scd.rows.join(' ')}, ${Buffer.byteLength(fs.readFileSync(f))} bytes`);
}

// Live estimates for any page (assets/js/live-count.js mountLiveCounters(el, { compact: true })), and the
// accuracy table in the built /about/ (#est-acc keeps its no-data text when nothing was checked yet).
// The same file carries the bar's facts (`f`, barMore), so the bar reads one stamped file on the first interaction.
if (SITE !== ROOT) {
  fs.mkdirSync(path.join(SITE, 'assets', 'live'), { recursive: true });
  fs.writeFileSync(path.join(SITE, 'assets', 'live', 'estimates.json'), JSON.stringify({ ...LIVE?.spec, f: BAR_MORE }));
}
if (SITE !== ROOT && LIVE) {
  const about = path.join(SITE, 'about', 'index.html'), acc = accuracyHtml(LIVE.checks, LIVE.h);
  if (acc && fs.existsSync(about)) {
    const html = fs.readFileSync(about, 'utf8');
    const next = html.replace(/<div id="est-acc">[\s\S]*?<\/div><!--\/est-acc-->/, `<div id="est-acc">${sortableTables(acc)}</div><!--/est-acc-->`);
    if (next === html) throw new Error('about/index.html: no <div id="est-acc">...</div><!--/est-acc--> block for the estimates table');
    fs.writeFileSync(about, next);
  }
  console.log(`live estimates: assets/live/estimates.json ${Buffer.byteLength(JSON.stringify(LIVE.spec))} bytes; /about/ table ${LIVE.checks.length} rows`);
}

// "Near me" (assets/js/driver-near.js): every city page with its coordinates (scripts/city-coords.json,
// from the Census Gazetteer) and, per state, whether its safest list and new-this-week posts exist, so the
// pop-up links only to pages that were built. Read in the browser only when someone taps "Near me".
// { st: [name, hasSafest, hasNewWeek, [[slug, lat*100, lon*100, name if not the title-cased slug], ...], hasCdlSchoolsPost] }
if (SITE !== ROOT) {
  const CC = path.join(ROOT, 'scripts', 'city-coords.json');
  const coords = fs.existsSync(CC) ? read(CC).cities : {};
  const built = new Set(out.map(([p]) => p));
  const title = (slug) => slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  const near = {};
  let placed = 0, unplaced = 0;
  for (const st of states) {
    if (!statePagesBuilt.has(st)) continue;
    const rows = [];
    for (const c of statePages[st]?.cities || []) {
      const ll = coords[st]?.[c.slug];
      if (!ll) { unplaced++; continue; }
      const name = nice(c.name);
      rows.push([c.slug, Math.round(ll[0] * 100), Math.round(ll[1] * 100), ...(name === title(c.slug) ? [] : [name])]);
      placed++;
    }
    near[st] = [placeName(st), built.has(rankingPagePath(st, 'safest')) ? 1 : 0, built.has(`${statePagePath(st)}new-this-week/`) ? 1 : 0, rows, schoolPages[st] ? 1 : 0];
  }
  fs.mkdirSync(path.join(SITE, 'assets', 'driver'), { recursive: true });
  fs.writeFileSync(path.join(SITE, 'assets', 'driver', 'near.json'), JSON.stringify(near));
  console.log(`near me: ${placed} city pages with coordinates, ${unplaced} without (run scripts/build-city-coords.mjs after a data release)`);

  // "CDL schools near me" (same pop-up): every city with a public in-person training location and its
  // coordinates (scripts/school-coords.json), how many locations it has and whether the state and city CDL
  // posts exist. The names come from the data site's schools/<ST>.json when someone asks. Always written
  // (empty without school data), because driver-near.js names the file.
  // { asOf, st: { ST: [hasStatePost, [[slug, lat*100, lon*100, locations, hasCityPost], ...]] } }
  const SC = path.join(ROOT, 'scripts', 'school-coords.json');
  const sCoords = fs.existsSync(SC) ? read(SC).cities : {};
  const sNear = { asOf: SCH?.asOf || null, st: {} };
  let sPlaced = 0, sUnplaced = 0;
  for (const st of Object.keys(schoolData).sort()) {
    const rows = [];
    for (const c of schoolData[st].cities) {
      const ll = sCoords[st]?.[c.slug];
      if (!ll) { sUnplaced += c.rows.length; continue; }
      rows.push([c.slug, Math.round(ll[0] * 100), Math.round(ll[1] * 100), c.rows.length, schoolPages[st]?.cities.has(c.slug) ? 1 : 0]);
      sPlaced += c.rows.length;
    }
    if (rows.length) sNear.st[st] = [schoolPages[st] ? 1 : 0, rows];
  }
  fs.writeFileSync(path.join(SITE, 'assets', 'driver', 'schools-near.json'), JSON.stringify(sNear));
  console.log(`schools near me: ${sPlaced} school locations placed, ${sUnplaced} in cities without coordinates (run scripts/build-city-coords.mjs after a registry update)`);
}

// Which pre-rendered pages each place has, for the old query-string views (paths.js placePages): they forward to a
// page only when it is listed here, so they never ask for a page that does not exist (GitHub Pages answers 404).
// /state/<st>/pages.json for every covered place (also those without a hub page), /us/pages.json for the national lists.
{
  const places = Object.fromEntries([...states, 'US'].map((st) => [st, { hub: st === 'US', lists: [], cities: [], cityCargo: [] }]));
  for (const [p] of out) {
    let m = /^\/state\/([a-z]{2})\/(?:([^/]+)\/)?$/.exec(p);
    if (m && places[m[1].toUpperCase()]) { const pl = places[m[1].toUpperCase()]; if (m[2]) pl.lists.push(m[2]); else pl.hub = true; continue; }
    m = /^\/city\/([a-z]{2})\/([^/]+)\/$/.exec(p);
    if (m && places[m[1].toUpperCase()]) { places[m[1].toUpperCase()].cities.push(m[2]); continue; }
    m = /^\/city\/([a-z]{2})\/([^/]+)\/cargo-([^/]+)\/$/.exec(p); // city x cargo posts: 'city/cargo'
    if (m && places[m[1].toUpperCase()]) { places[m[1].toUpperCase()].cityCargo.push(`${m[2]}/${m[3]}`); continue; }
    m = /^\/us\/([^/]+)\/$/.exec(p);
    if (m) places.US.lists.push(m[1]);
  }
  for (const [st, pl] of Object.entries(places)) {
    const dir = path.join(SITE, st === 'US' ? 'us' : `state/${st.toLowerCase()}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(pl));
  }
  // Every city post by first letter, for the 404 page's guess when an address names a city but no state
  // (notfound.js): /us/city-names/<a-z>.json, { slug: [ST, ...] }, about 0.2 to 1.3 KB gz each; it reads one to three.
  const byLetter = {};
  for (const [st, pl] of Object.entries(places)) for (const c of pl.cities) ((byLetter[c[0]] ||= {})[c] ||= []).push(st);
  const nd = path.join(SITE, 'us', 'city-names');
  fs.mkdirSync(nd, { recursive: true });
  for (const l of 'abcdefghijklmnopqrstuvwxyz0123456789') fs.writeFileSync(path.join(nd, `${l}.json`), JSON.stringify(byLetter[l] || {}));
}

// Old-name stubs again, now that the posts exist: their link list names every state hub and national post.
console.log(`old-name stubs: ${writeStubs(SITE)} rewritten with links`);
// Cache busting and the version (scripts/stamp.mjs), last, once every page and asset is in the site folder.
if (SITE !== ROOT) {
  const st = stampSite(SITE, ROOT);
  console.log(`stamp: ${st.version}; ${st.assets} assets by content hash, ${st.pages} pages stamped, biggest import map ${st.mapMax} bytes`);
}
fs.writeFileSync(path.join(SITE, 'pages.json'),JSON.stringify({ builtAt: meta.builtAt, pages: out.map(([p, l]) => [p, l]), kinds: Object.fromEntries(out.map(([p, , k]) => [p, k])) }));
// First-publish dates: --record writes this build's new paths into scripts/published.json (commit it).
if (newlyPublished.length) {
  if (process.argv.includes('--record')) {
    const j = fs.existsSync(PUB_FILE) ? read(PUB_FILE) : {};
    j[BUILT] = [...new Set([...(j[BUILT] || []), ...newlyPublished])].sort();
    fs.writeFileSync(PUB_FILE, `${JSON.stringify(j, null, 0)}\n`);
    console.log(`published.json: recorded ${newlyPublished.length} new paths under ${BUILT}`);
  } else console.log(`published.json: ${newlyPublished.length} pages have no first-publish date yet (shown as ${BUILT}); run with --record and commit scripts/published.json`);
}
const shapes = new Set([...adviceSeen.keys()].map((x) => x.replace(/<[^>]+>/g, '').replace(/[\d.,]+%?/g, '#').replace(/\b[A-Z][a-z]+(?: [A-Z][a-z]+)*\b/g, 'N')));
console.log(`pages: ${JSON.stringify(counts)}, total ${out.length} + 404; ${(bytes / 1e6).toFixed(1)} MB`);
console.log(`advice: ${adviceSeen.size} distinct paragraphs over ${[...adviceSeen.values()].reduce((a, b) => a + b, 0)} uses; ${shapes.size} distinct shapes with numbers and names masked`);
console.log(`cut: ${JSON.stringify(cut)}`);
