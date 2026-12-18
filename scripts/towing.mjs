// Towing company posts: /us/towing-companies/ (kind towingUs), /state/<st>/towing-companies/ (towing) and
// /city/<st>/<city>/towing-companies/ (towingCity). FMCSA has no tow-truck category (the "drive/tow-away"
// cargo box means delivering vehicles, already in the car-haulers list), so companies are picked by the
// name they registered (scripts/towing-match.mjs). Read at page-build time from the carrier shards
// already in the data release (data/carriers/*.json, layout 2): no new data file, and an older release
// without shards just skips these posts. Used by build-pages.mjs, which hands in its page helpers (h).
//
// Quality bar (no thin pages), each cut counted for the build report (towing line):
//   state post: the state has a hub, 25+ towing companies, 10+ (MIN_ROWS) listed fleets with a plausible
//     truck count and 20+ vehicle inspections between them (a group rate to compare); otherwise the place
//     gets a section on the national post (#st-<st>) listing its companies.
//   city post: the city has a hub page and clears TOW_CITY_MIN, a towing-only bar looser than the city x cargo
//     posts' CITY_CARGO_MIN (owner 2026-12-16, about 24 cities instead of 8): 50+ towing companies, and the
//     25 listed have 10+ inspected, 100+ inspections and 5+ with a vehicle rate of their own; dropped when its top rows share
//     DUP_OVERLAP with the state post (a one-city state). Other cities are in the state post's city table.
//   safest table (national, state, city): only with 10+ fleets meeting the safest minimums
//     (meta.thresholds.safest: 10 trucks, 20 driver and 20 vehicle inspections, not Unsatisfactory, no
//     active out-of-service order).
import fs from 'node:fs';
import path from 'node:path';
import { CARRIER_FIELDS, carrierShardPath, slugify } from '../assets/js/datalayout.js';
import { towMatch } from './towing-match.mjs';
import { parseNoAddress } from './no-address.mjs';
import { PLACE_MIN, PLACE_FEW, placeRate, rankStates, rankedAsState, isTerritory, statesWord } from '../assets/js/place-rate.js';

export const TOW_SLUG = 'towing-companies';
export const TOW_STATE_MIN = { companies: 25, vi: 20 }; // plus MIN_ROWS listed fleets
// Towing city posts only (owner 2026-12-16: loosen for towing, about 24 cities); other city posts keep CITY_CARGO_MIN.
export const TOW_CITY_MIN = { carriers: 50, inspected: 10, insp: 100, rated: 5 };
const GROUP_VI = PLACE_MIN; // vehicle inspections a group (a state's or city's towing companies) needs before its rate is shown or compared (owner 2026-12-17, place minimum)
const PER_K_MIN = 1000; // carriers, for "share of carriers" comparisons (tiny territories would swing them)
// The sentence every towing post carries, in its intro and its method line (owner 2026-12-16).
export const TOW_NOTE = 'Picked by company name (towing, wrecker, roadside). FMCSA has no tow-truck category, and many local tow companies work only within one state and some states do not require them to register with FMCSA, so this lists only registered companies whose names say towing.';
const F = Object.fromEntries(CARRIER_FIELDS.map((k, i) => [k, i]));

/** Every active carrier whose name or DBA says towing, from the release's carrier shards, or null. */
export function loadTowing(DATA, meta) {
  if (!meta || meta.layout !== 2 || !Number.isInteger(meta.carrierShards)) return null;
  const rows = [];
  for (let i = 0; i < meta.carrierShards; i++) {
    const f = path.join(DATA, carrierShardPath(i, meta).replace(/^data\//, ''));
    if (!fs.existsSync(f)) return null; // a partial release would undercount: no posts rather than wrong ones
    const shard = parseNoAddress(fs.readFileSync(f, 'utf8'));
    for (const [dot, r] of Object.entries(shard)) {
      if (!Array.isArray(r)) continue;
      const m = towMatch(r[F.name], r[F.dba] || '');
      if (!m) continue;
      const ins = r[F.insp] || [], cr = r[F.crash] || [];
      rows.push({ dot: Number(dot), name: m.shown, rule: m.rule, city: r[F.city] || '', slug: slugify(r[F.city]), st: r[F.st], op: r[F.op] || '',
        pu: r[F.pu] || 0, drv: r[F.drv] || 0, n: ins[0] || 0, di: ins[2] || 0, do: ins[3] || 0, vi: ins[4] || 0, vo: ins[5] || 0,
        crashes: cr[0] || 0, rating: r[F.rating] || '', oos: !!r[F.oos] });
    }
  }
  return rows.sort((a, b) => a.dot - b.dot);
}

export function createTowing(h) {
  const { DATA, meta, NAT, YEAR, MIN_ROWS, RANK_ROWS, DUP_OVERLAP, ORIGIN, esc, int, pct, plural, list3, noDash, nice, rate, delta,
    ordinal, placeName, page, section, prose, article, itemList, advice, band, LINK, asOf, heads, statePagesBuilt, states, suspectSize,
    statePagePath, cityPagePath, rankingPagePath, STATES_HUB, NEIGHBORS } = h;
  const badgeMark = h.badgeMark || (() => ''), badgeLegend = h.badgeLegend || (() => '');
  const t0 = Date.now();
  const all = loadTowing(DATA, meta);
  const loadMs = Date.now() - t0;
  const cut = { stateThin: 0, stateNoHub: 0, cityThin: 0, cityDupState: 0 };
  if (!all) {
    console.log('towing: no carrier shards in this release (data layout 2 needed), towing posts skipped');
    return { ok: false, hubLinks: () => '', cityLink: () => '', pickCities: () => {}, pages: () => [], natLi: () => '', usPath: null };
  }
  const SAFE = meta.thresholds.safest;
  const fine = (r) => r.pu > 0 && !suspectSize(r.pu, r.drv, r.vi + r.di);
  const safeOk = (r) => fine(r) && r.pu >= SAFE.minPowerUnits && r.di >= SAFE.minDriverInsp && r.vi >= SAFE.minVehicleInsp && r.rating !== 'U' && !r.oos;
  const comb = (r) => (r.vo + r.do) / (r.vi + r.di);
  const biggest = (rows) => rows.filter(fine).sort((a, b) => b.pu - a.pu || b.n - a.n || a.dot - b.dot);
  const safest = (rows) => rows.filter(safeOk).sort((a, b) => comb(a) - comb(b) || (b.vi + b.di) - (a.vi + a.di) || b.pu - a.pu || a.dot - b.dot);
  const sum = (rows) => rows.reduce((s, r) => {
    s.n++; if (r.op === 'A') s.inter++; else if (r.op) s.intra++;
    if (r.n) s.inspected++;
    s.insp += r.n; s.vi += r.vi; s.vo += r.vo; s.di += r.di; s.do += r.do; s.crashes += r.crashes;
    if (fine(r)) s.pu += r.pu;
    return s;
  }, { n: 0, inter: 0, intra: 0, inspected: 0, insp: 0, vi: 0, vo: 0, di: 0, do: 0, crashes: 0, pu: 0 });
  const grp = (s) => (s.vi >= GROUP_VI ? s.vo / s.vi : null);
  const US = sum(all);
  const usCarriers = states.reduce((a, st) => a + (heads[st]?.summary?.carriers || 0), 0);
  const byState = new Map();
  for (const r of all) { if (!byState.has(r.st)) byState.set(r.st, []); byState.get(r.st).push(r); }
  const usPath = rankingPagePath('US', TOW_SLUG);
  const statePath = (st) => rankingPagePath(st, TOW_SLUG);
  const cityPath = (st, slug) => `${cityPagePath(st, slug)}${TOW_SLUG}/`;

  // Which states get a post (decided now, so hubs and links only point at posts that exist).
  const posts = new Map(); // st -> { rows, s, big, safe }
  for (const st of states) {
    const rows = byState.get(st) || [];
    if (!rows.length) continue;
    const s = sum(rows), big = biggest(rows);
    if (!statePagesBuilt.has(st)) { cut.stateNoHub++; continue; }
    if (s.n < TOW_STATE_MIN.companies || big.length < MIN_ROWS || s.vi < TOW_STATE_MIN.vi) { cut.stateThin++; continue; }
    posts.set(st, { rows, s, big: big.slice(0, RANK_ROWS), safe: safest(rows) });
  }
  const ranked = states.filter((st) => byState.has(st)).sort((a, b) => byState.get(b).length - byState.get(a).length || a.localeCompare(b));
  // "States" rankings number the 50 states and DC only; territories are listed after them, unranked.
  const rankedSt = ranked.filter(rankedAsState);
  const stRank = (st) => rankedSt.indexOf(st) + 1;
  const cityPosts = new Map(); // st -> Map slug -> { c, rows, s, big }
  const hubCities = new Map(); // st -> [city objects with a hub page], biggest first

  /** Decide the city posts of one state (called by build-pages once its city hubs are known). */
  function pickCities(st, cities) {
    hubCities.set(st, cities);
    const sp = posts.get(st);
    const m = new Map();
    if (sp) {
      const byCity = new Map();
      for (const r of sp.rows) { if (!byCity.has(r.slug)) byCity.set(r.slug, []); byCity.get(r.slug).push(r); }
      const top = new Set(sp.big.map((r) => r.dot));
      for (const c of cities) {
        const rows = byCity.get(c.slug);
        if (!rows) continue;
        const big = biggest(rows).slice(0, RANK_ROWS);
        const ins = big.filter((r) => r.vi + r.di > 0).length, n = big.reduce((a, r) => a + r.vi + r.di, 0), rated = big.filter((r) => r.vi >= 5).length;
        if (rows.length < TOW_CITY_MIN.carriers || big.length < MIN_ROWS || ins < TOW_CITY_MIN.inspected || n < TOW_CITY_MIN.insp || rated < TOW_CITY_MIN.rated) { cut.cityThin++; continue; }
        if (big.filter((r) => top.has(r.dot)).length / Math.min(big.length, top.size) >= DUP_OVERLAP) { cut.cityDupState++; continue; }
        m.set(c.slug, { c, rows, s: sum(rows), big, safe: safest(rows) });
      }
    }
    cityPosts.set(st, m);
  }

  // ---------------------------------------------------------------- markup
  const opWord = (op) => (op === 'A' ? 'Interstate' : op ? 'Intrastate' : 'Not given');
  const vCell = (r) => (r.vi >= 5 ? `${pct(r.vo / r.vi)} ${delta(r.vo / r.vi, NAT.vehicleOosRate, { arrow: true })}<br><small>of ${int(r.vi)}</small>` : `<small>${r.vi ? 'Too few' : 'None'}</small>`);
  const nameCell = (r) => `<a rel="nofollow" href="/carrier/?dot=${r.dot}">${esc(nice(r.name))}</a>${badgeMark(r.dot)}<br><small>USDOT ${r.dot}</small>`;
  function companyTable(rows, caption, { city = true, safe = false } = {}) {
    const cols = [
      ['Company', nameCell, 'name'],
      city && ['City', (r) => esc(nice(r.city)), 'l'],
      ['Trucks', (r) => int(r.pu)],
      ['Drivers', (r) => int(r.drv)],
      ['Inspections', (r) => int(r.n)],
      safe && ['Out of service', (r) => `${pct(comb(r))}<br><small>of ${int(r.vi + r.di)} checks</small>`],
      ['Vehicle OOS', vCell],
      ['Operates', (r) => opWord(r.op), 'l'],
    ].filter(Boolean);
    const th = cols.map(([l, , c]) => `<th${c ? ' class="l"' : ''}>${l}</th>`).join('');
    const body = rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(([, f, c]) => `<td${c ? ` class="${c}"` : ''}>${f(r)}</td>`).join('')}</tr>`).join('\n');
    return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th>#</th>${th}</tr></thead><tbody>\n${body}\n</tbody></table></div>${badgeLegend(rows.map((r) => r.dot))}</div>`;
  }
  const TBL_NOTE = '<p class="muted tbl-foot">Trucks and drivers are self-reported on the MCS-150. Inspections: roadside inspections in 24 months. Vehicle OOS: share of vehicle inspections that ended with the truck out of service (5+ needed for a rate); ▲ above the national rate for all carriers (worse), ▼ below it (better). Interstate: may cross state lines; intrastate: registered to work inside one state.</p>';
  const note = `<p class="muted tow-note"><b>${esc(TOW_NOTE.split('. ')[0])}.</b> ${esc(TOW_NOTE.split('. ').slice(1).join('. '))}</p>`;
  const intro = `${asOf}\n${note}`;
  const list = (name, rows) => itemList(name, rows, (r) => `${ORIGIN}/carrier/?dot=${r.dot}`, (r) => nice(r.name));
  const method = (where) => `<p>${esc(TOW_NOTE)}</p><p>We match whole words in each active carrier's legal name and DBA (the name it does business under): TOW or TOWING (and common misspellings such as TOWNING), WRECKER, ROADSIDE ASSISTANCE or ROADSIDE SERVICE, and RECOVERY only next to a vehicle word such as AUTO, VEHICLE or HEAVY (on its own it mostly means debt or asset recovery firms). Words like TOWN, TOWER or TOWNSEND never count, and auto salvage yards ("auto wreckers") and towing equipment dealers are left out. The name shown is the one that says towing. A name is not proof of what a company does, and some towing companies have names that do not say so: they are not in these counts. ${where} Ranked by power units (trucks) each company reports; sizes that cannot be real (more than 20 trucks per driver, or 1,000+ trucks never inspected) and companies reporting no trucks are not ranked. <a href="/about/#towing">The full method</a>.</p>`;
  const safeMethod = `Lowest combined out-of-service rate (driver and vehicle inspections) over 24 months, among towing companies with at least ${SAFE.minPowerUnits} trucks, ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections, no Unsatisfactory rating and no active out-of-service order. A fact from public records, not a verdict.`;
  const share = (s, carriers) => (carriers ? s.n / carriers : null);
  const usShare = share(US, usCarriers);

  // Advice: a general paragraph, then for tow truck drivers and for anyone choosing a tow company.
  function towAdvice(where, s, { ref = null, refName = 'all carriers', safeN = 0 } = {}) {
    const vr = grp(s), W = esc(where);
    const intraShare = s.n ? s.intra / s.n : 0;
    const gen = [
      `These are companies registered with FMCSA whose names say towing. ${intraShare >= 0.5 ? `Most of them (${pct(intraShare)}) are registered to work only inside their state, so their trucks are inspected less often than long-haul fleets.` : `${pct(1 - intraShare)} of them may cross state lines.`}`,
      s.inspected < s.n / 4 ? `Only ${pct(s.inspected / s.n)} of them had a roadside inspection in 24 months, so for most there is no safety record to read either way.` : `${pct(s.inspected / s.n)} of them had a roadside inspection in 24 months.`,
      'Towing is also licensed and priced by many states and cities, outside FMCSA: those rules are not in this data.',
    ];
    const drv = [{
      'much-lower': `Tow trucks here were put out of service in ${pct(vr)} of vehicle inspections, well under the ${pct(ref)} for ${esc(refName)}.`,
      lower: `Tow trucks here did a little better at roadside checks than ${esc(refName)} (${pct(vr)} of vehicle inspections out of service, against ${pct(ref)}).`,
      same: `Tow trucks here are close to the vehicle out-of-service rate of ${esc(refName)} (${pct(vr)} against ${pct(ref)}).`,
      higher: `Tow trucks here were put out of service a little more often than ${esc(refName)} (${pct(vr)} against ${pct(ref)}), so ask about maintenance.`,
      'much-higher': `Tow trucks here were put out of service well above the rate for ${esc(refName)} (${pct(vr)} against ${pct(ref)}): ask how trucks and winches are maintained before you sign.`,
      none: `Too few of these companies were inspected for a group rate in ${W}, so read each company's own record.`,
    }[band(vr, ref)],
    'A heavy wrecker usually needs a CDL: Class B for a truck over 26,000 pounds, Class A when the combination is over 26,000 pounds and the towed vehicle over 10,000.',
    `Before you take a job, run the company's USDOT number through our ${LINK.offer}.`];
    const shp = [
      'Check the USDOT number on the company\'s live <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a> record, ask for proof of insurance, and check its state or city towing license where one is required.',
      'Ask for the price in writing before your vehicle is hooked up, and for an itemized receipt.',
      safeN ? `${plural(safeN, 'towing company meets', 'towing companies meet')} our minimums for a safety ranking here; the rest have too few inspections to rank.` : 'None of these companies has enough inspections for our safety ranking here, which is common for small tow operators.',
      `Crash counts do not show fault. See ${LINK.check}.`,
    ];
    return advice(gen, drv, shp, ['If you drive a tow truck', 'If you need a tow']);
  }

  // ---------------------------------------------------------------- national post
  function usPost() {
    const p = usPath, t = 'Towing companies in the U.S. by state';
    const top = rankedSt.slice(0, 3);
    const big = biggest(all).slice(0, RANK_ROWS), safe = safest(all);
    const vr = grp(US);
    const answer = `${int(US.n)} active carriers registered with FMCSA have towing, wrecker or roadside service in their name. ${esc(placeName(top[0]))} has the most (${int(byState.get(top[0]).length)}), then ${list3(top.slice(1).map((st) => `${esc(placeName(st))} (${int(byState.get(st).length)})`))}.`;
    const ps = [
      `That is ${pct(usShare)} of the ${int(usCarriers)} active U.S. carriers. ${int(US.intra)} of them (${pct(US.intra / US.n)}) are registered as intrastate, working only inside their state, and ${int(US.inter)} may cross state lines.`,
      `${int(US.inspected)} of them had at least one roadside inspection between ${esc(h.WIN_FROM)} and ${esc(h.WIN_TO)} (${int(US.insp)} inspections in all).${vr != null ? ` Their trucks were put out of service in ${pct(vr)} of ${int(US.vi)} vehicle inspections, against ${pct(NAT.vehicleOosRate)} for all carriers.` : ''}`,
      `They were in ${plural(US.crashes, 'reportable crash', 'reportable crashes')} in 24 months. Crash reports do not show who was at fault.`,
    ];
    const stRow = ({ st, rank }) => {
      const s = sum(byState.get(st)), r = grp(s), carriers = heads[st]?.summary?.carriers || 0;
      const link = posts.has(st) ? `<a href="${statePath(st)}">${esc(placeName(st))}</a>` : `<a href="${p}#st-${st.toLowerCase()}">${esc(placeName(st))}</a>`;
      return `<tr><td>${rank ?? ''}</td><td class="name">${link}${isTerritory(st) ? '<br><small>Territory</small>' : ''}</td><td>${int(s.n)}</td><td>${carriers >= PER_K_MIN ? pct(s.n / carriers) : 'n/a'}</td><td>${pct(s.inter / s.n)}</td><td>${int(s.insp)}</td><td>${r != null ? `${pct(r)} ${delta(r, NAT.vehicleOosRate, { arrow: true })}` : PLACE_FEW}</td></tr>`;
    };
    const usRow = `<tr data-pin><td></td><td class="name">United States</td><td>${int(US.n)}</td><td>${pct(usShare)}</td><td>${pct(US.inter / US.n)}</td><td>${int(US.insp)}</td><td>${vr != null ? pct(vr) : PLACE_FEW}</td></tr>`;
    const stTable = `<p class="muted">Share of carriers: towing companies among all active carriers based in the state (places with ${int(PER_K_MIN)}+ carriers). Interstate: share that may cross state lines. Vehicle OOS: towing companies' vehicle inspections ending out of service (${GROUP_VI}+ needed); ▲ above the national rate for all carriers (worse), ▼ below it (better).</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Towing companies by state</caption><thead><tr><th>#</th><th class="l">State</th><th>Towing companies</th><th>Share of carriers</th><th>Interstate</th><th>Inspections</th><th>Vehicle OOS</th></tr></thead><tbody>\n${rankStates(ranked).map(stRow).join('\n')}\n${usRow}\n</tbody></table></div></div>`;
    const small = ranked.filter((st) => !posts.has(st));
    const none = states.filter((st) => !byState.has(st));
    const smallHtml = small.length || none.length ? section('Which places have too few for a post of their own?', `<p>A state post needs at least ${int(TOW_STATE_MIN.companies)} towing companies, ${MIN_ROWS} with a truck count we can rank and ${TOW_STATE_MIN.vi} vehicle inspections between them. These places are below that, so their companies are listed here.</p>${small.map((st) => { const b = biggest(byState.get(st)), rest = byState.get(st).length - b.length;
      return `<h3 id="st-${st.toLowerCase()}">${esc(placeName(st))}: ${plural(byState.get(st).length, 'towing company', 'towing companies')}</h3>${b.length ? companyTable(b, `Towing companies in ${placeName(st)}`) : ''}${rest ? `<p class="muted">${plural(rest, 'more company reports', 'more companies report')} no truck count we can rank.</p>` : ''}`; }).join('\n')}${none.length ? `<p id="small">No active carrier with a towing name is registered in ${list3(none.map((st) => esc(placeName(st))))}.</p>` : ''}`, 'small') : '';
    const body = `${prose(ps)}
${section('Which states have the most towing companies?', stTable, 'states')}
${safe.length >= MIN_ROWS ? section('Which towing companies have the best inspection records?', `<p class="muted">${esc(safeMethod)}</p>${companyTable(safe.slice(0, RANK_ROWS), 'Safest towing companies in the U.S.', { safe: true })}${TBL_NOTE}`, 'safest') : ''}
${section('Which are the biggest towing companies in the U.S.?', companyTable(big, 'Biggest towing companies in the U.S.') + TBL_NOTE, 'list')}
${smallHtml}
${section('How were they picked?', method('Every active carrier in the 56 states and territories is checked.'), 'method')}
${towAdvice('the U.S.', US, { ref: NAT.vehicleOosRate, refName: 'all U.S. carriers', safeN: safe.length })}
${section('Towing companies by state', `<ul class="linklist">${ranked.filter((st) => posts.has(st)).map((st) => `<li><a href="${statePath(st)}">${esc(placeName(st))} <span>${int(byState.get(st).length)}</span></a></li>`).join('')}</ul>`, 'more')}`;
    const faq = [
      ['How many towing companies are in the U.S.?', `${int(US.n)} active carriers registered with FMCSA have towing, wrecker or roadside service in their name, as of ${esc(h.longDate(h.BUILT))}. Tow companies that work in one state and are not required to register with FMCSA are not counted.`],
      ['Which state has the most towing companies?', `${esc(placeName(top[0]))}, with ${int(byState.get(top[0]).length)}, then ${esc(placeName(top[1]))} (${int(byState.get(top[1]).length)}).`],
      ['What is the biggest towing company in the U.S.?', `${esc(nice(big[0].name))} (USDOT ${big[0].dot}), with ${int(big[0].pu)} trucks reported on its MCS-150. Truck counts are self-reported.`],
      vr != null ? ['How often are tow trucks put out of service?', `In ${pct(vr)} of ${int(US.vi)} vehicle inspections of these companies over 24 months, against ${pct(NAT.vehicleOosRate)} for all carriers.`] : null,
      ['Does FMCSA have a tow truck category?', 'No. The census has a "drive away or tow away" cargo box, but it means delivering vehicles, so we pick towing companies by name instead.'],
    ].filter(Boolean);
    const desc = noDash(`${int(US.n)} U.S. towing, wrecker and roadside companies registered with FMCSA (${YEAR}): ${placeName(top[0])} has the most. States ranked, biggest and safest towing fleets.`);
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro, nav: 'ranking',
      crumbs: [['Home', '/'], ['States', STATES_HUB], ['Towing companies']], body, faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), itemList('U.S. states by towing companies', rankedSt, (st) => `${ORIGIN}${posts.has(st) ? statePath(st) : `${p}#st-${st.toLowerCase()}`}`, (st) => placeName(st)),
        ...(safe.length >= MIN_ROWS ? [list('Safest towing companies in the U.S.', safe.slice(0, RANK_ROWS))] : []), list('Biggest towing companies in the U.S.', big)] });
  }

  // ---------------------------------------------------------------- state post
  function statePost(st) {
    const sp = posts.get(st), s = sp.s, where = placeName(st), W = esc(where), p = statePath(st);
    const t = `Towing companies in ${where}`;
    const carriers = heads[st].summary.carriers, sh = share(s, carriers);
    const vr = grp(s), stv = placeRate(heads[st].summary.vo, heads[st].summary.vi);
    const b0 = sp.big[0];
    const answer = `${W} has ${plural(s.n, 'active carrier', 'active carriers')} whose names say towing, wrecker or roadside service, ${pct(sh)} of its carriers (U.S.: ${pct(usShare)}). The biggest by trucks reported is ${esc(nice(b0.name))}.`;
    const pos = stRank(st);
    const ps = [
      `${pos ? `${W} has the ${pos === 1 ? 'most' : `${ordinal(pos)} most`} towing companies of the ${statesWord(rankedSt)} with any. ` : ''}${int(s.intra)} of them (${pct(s.intra / s.n)}) are registered as intrastate, working only inside ${W}, and ${int(s.inter)} may cross state lines.`,
      `${int(s.inspected)} had at least one roadside inspection in 24 months (${int(s.insp)} inspections).${vr != null ? ` Their trucks were put out of service in ${pct(vr)} of ${int(s.vi)} vehicle inspections, against ${stv != null ? `${pct(stv)} for all ${W} carriers and ` : ''}${pct(NAT.vehicleOosRate)} nationally.` : ''}`,
      `They were in ${plural(s.crashes, 'reportable crash', 'reportable crashes')} in 24 months. Crash reports do not show who was at fault.`,
    ];
    // Cities: the 15 with the most towing companies; post > city hub > plain name.
    const byCity = new Map();
    for (const r of sp.rows) { if (!r.slug) continue; if (!byCity.has(r.slug)) byCity.set(r.slug, { name: r.city, rows: [] }); byCity.get(r.slug).rows.push(r); }
    const hubs = new Set((hubCities.get(st) || []).map((c) => c.slug)), cp = cityPosts.get(st) || new Map();
    const topCities = [...byCity].sort((a, b) => b[1].rows.length - a[1].rows.length || a[0].localeCompare(b[0])).slice(0, 15);
    const cityA = ([slug, x]) => (cp.has(slug) ? `<a href="${cityPath(st, slug)}">${esc(nice(x.name))}</a>` : hubs.has(slug) ? `<a href="${cityPagePath(st, slug)}">${esc(nice(x.name))}</a>` : esc(nice(x.name)));
    if (topCities.length >= 3) ps.push(`Most are in ${list3(topCities.slice(0, 3).map((c) => `${cityA(c)} (${int(c[1].rows.length)})`))}.`);
    const cityRows = topCities.map((c, i) => { const cs = sum(c[1].rows), r = grp(cs); return `<tr><td>${i + 1}</td><td class="name">${cityA(c)}</td><td>${int(cs.n)}</td><td>${pct(cs.inter / cs.n)}</td><td>${int(cs.insp)}</td><td>${r != null ? `${pct(r)} ${delta(r, NAT.vehicleOosRate, { arrow: true })}` : PLACE_FEW}</td></tr>`; }).join('\n');
    const cityHtml = topCities.length >= 3 ? section(`Which ${W} cities have the most towing companies?`, `<p class="muted">Towing companies by the city of their main address. Vehicle OOS needs ${GROUP_VI}+ vehicle inspections. A linked city has a towing post or a city post of its own.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${W} cities by towing companies</caption><thead><tr><th>#</th><th class="l">City</th><th>Towing companies</th><th>Interstate</th><th>Inspections</th><th>Vehicle OOS</th></tr></thead><tbody>\n${cityRows}\n</tbody></table></div></div>`, 'cities') : '';
    const nb = (NEIGHBORS[st] || '').split(' ').filter((x) => posts.has(x));
    const more = [
      `<li><a href="${statePagePath(st)}">${esc(h.hubName(st))}</a></li>`,
      `<li><a href="${usPath}">Towing companies in the U.S. by state</a></li>`,
      ...[...cp.values()].map((x) => `<li><a href="${cityPath(st, x.c.slug)}">Towing companies in ${esc(nice(x.c.name))} <span>${int(x.s.n)}</span></a></li>`),
      ...nb.map((x) => `<li><a href="${statePath(x)}">Towing companies in ${esc(placeName(x))} <span>${int(posts.get(x).s.n)}</span></a></li>`),
    ].join('');
    const safeN = sp.safe.length;
    const body = `${prose(ps)}
${safeN >= MIN_ROWS ? section(`Which ${W} towing companies have the best inspection records?`, `<p class="muted">${esc(safeMethod)}</p>${companyTable(sp.safe.slice(0, RANK_ROWS), `Safest towing companies in ${where}`, { safe: true })}${TBL_NOTE}`, 'safest') : ''}
${section(`Which are the biggest towing companies in ${W}?`, companyTable(sp.big, t) + TBL_NOTE, 'list')}
${cityHtml}
${section('How were they picked?', method(`Every active carrier based in ${W} is checked.`), 'method')}
${towAdvice(where, s, { ref: stv ?? NAT.vehicleOosRate, refName: stv != null ? `all ${where} carriers` : 'all U.S. carriers', safeN })}
${section(`More on ${W}`, `<ul class="linklist lists-one-col">${more}</ul>`, 'more')}`;
    const faq = [
      [`How many towing companies are in ${where}?`, `${int(s.n)} active carriers based in ${W} have towing, wrecker or roadside service in their FMCSA name, as of ${esc(h.longDate(h.BUILT))}. Tow companies that work only in ${W} and are not required to register with FMCSA are not counted.`],
      [`What is the biggest towing company in ${where}?`, `${esc(nice(b0.name))} (USDOT ${b0.dot}), with ${int(b0.pu)} trucks reported on its MCS-150. Truck counts are self-reported.`],
      vr != null ? [`How often are ${where} tow trucks put out of service?`, `In ${pct(vr)} of ${int(s.vi)} vehicle inspections over 24 months, against ${stv != null ? `${pct(stv)} for all ${W} carriers and ` : ''}${pct(NAT.vehicleOosRate)} nationally.`] : null,
      topCities.length >= 3 ? [`Which ${where} city has the most towing companies?`, `${esc(nice(topCities[0][1].name))}, with ${int(topCities[0][1].rows.length)}.`] : null,
      ['How do I check a tow company?', 'Look up its USDOT number on FMCSA SAFER, ask for proof of insurance, and check its state or city towing license where one is required.'],
    ].filter(Boolean);
    const desc = noDash(`${t} (${YEAR}): ${int(s.n)} towing, wrecker and roadside companies registered with FMCSA, ${pct(sh)} of ${where} carriers${vr != null ? `; ${pct(vr)} of their vehicle inspections out of service` : ''}. Biggest fleets and cities.`);
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro, nav: 'ranking',
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], ['Towing companies']], body, faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), ...(safeN >= MIN_ROWS ? [list(`Safest towing companies in ${where}`, sp.safe.slice(0, RANK_ROWS))] : []), list(t, sp.big)] });
  }

  // ---------------------------------------------------------------- city post
  function cityPost(st, x) {
    const { c, s } = x, city = nice(c.name), C = esc(city), where = placeName(st), W = esc(where), p = cityPath(st, c.slug);
    const t = `Towing companies in ${city}, ${st}`;
    const sh = share(s, c.summary.carriers), ss = posts.get(st).s, stShare = share(ss, heads[st].summary.carriers);
    const vr = grp(s), cv = placeRate(c.summary.vo, c.summary.vi), tv = grp(ss);
    const b0 = x.big[0];
    const answer = `${C} has ${plural(s.n, 'active carrier', 'active carriers')} whose names say towing, wrecker or roadside service, ${pct(sh)} of the city's carriers (${W}: ${pct(stShare)}). The biggest by trucks reported is ${esc(nice(b0.name))}.`;
    const peers = [...(cityPosts.get(st) || new Map()).values()];
    const ps = [
      `That is ${pct(s.n / ss.n)} of the ${int(ss.n)} towing companies in ${W}. ${int(s.intra)} of them (${pct(s.intra / s.n)}) are registered as intrastate and ${int(s.inter)} may cross state lines.`,
      `${int(s.inspected)} had at least one roadside inspection in 24 months (${int(s.insp)} inspections).${vr != null ? ` Their trucks were put out of service in ${pct(vr)} of ${int(s.vi)} vehicle inspections, against ${tv != null ? `${pct(tv)} for ${W} towing companies, ` : ''}${cv != null ? `${pct(cv)} for all ${C} carriers and ` : ''}${pct(NAT.vehicleOosRate)} nationally.` : ''}`,
      `They were in ${plural(s.crashes, 'reportable crash', 'reportable crashes')} in 24 months. Crash reports do not show who was at fault.`,
    ];
    const safeN = x.safe.length;
    const others = peers.filter((y) => y.c.slug !== c.slug);
    const more = [
      `<li><a href="${statePath(st)}">Towing companies in ${W} <span>${int(ss.n)}</span></a></li>`,
      `<li><a href="${cityPagePath(st, c.slug)}">Trucking companies in ${C}, ${st}</a></li>`,
      ...others.map((y) => `<li><a href="${cityPath(st, y.c.slug)}">Towing companies in ${esc(nice(y.c.name))} <span>${int(y.s.n)}</span></a></li>`),
      `<li><a href="${usPath}">Towing companies in the U.S. by state</a></li>`,
    ].join('');
    const body = `${prose(ps)}
${safeN >= MIN_ROWS ? section(`Which ${C} towing companies have the best inspection records?`, `<p class="muted">${esc(safeMethod)}</p>${companyTable(x.safe.slice(0, RANK_ROWS), `Safest towing companies in ${city}`, { city: false, safe: true })}${TBL_NOTE}`, 'safest') : ''}
${section(`Which are the biggest towing companies in ${C}?`, companyTable(x.big, t, { city: false }) + TBL_NOTE, 'list')}
${section('How were they picked?', method(`Every active carrier whose main address is in ${C} is checked.`), 'method')}
${towAdvice(city, s, { ref: cv ?? NAT.vehicleOosRate, refName: cv != null ? `all ${city} carriers` : 'all U.S. carriers', safeN })}
${section(`More on ${C}`, `<ul class="linklist lists-one-col">${more}</ul>`, 'more')}`;
    const faq = [
      [`How many towing companies are in ${city}, ${st}?`, `${int(s.n)} active carriers based in ${C} have towing, wrecker or roadside service in their FMCSA name, as of ${esc(h.longDate(h.BUILT))}, ${pct(sh)} of the city's carriers.`],
      [`What is the biggest towing company in ${city}?`, `${esc(nice(b0.name))} (USDOT ${b0.dot}), with ${int(b0.pu)} trucks reported on its MCS-150. Truck counts are self-reported.`],
      vr != null ? [`How often are ${city} tow trucks put out of service?`, `In ${pct(vr)} of ${int(s.vi)} vehicle inspections over 24 months, against ${pct(NAT.vehicleOosRate)} for all U.S. carriers.`] : null,
      ['Why is my tow company not listed?', 'Only companies registered with FMCSA whose name says towing, wrecker or roadside service are listed. Many local tow companies work only in one state and do not have to register with FMCSA.'],
    ].filter(Boolean);
    const desc = noDash(`${t} (${YEAR}): ${int(s.n)} towing, wrecker and roadside companies registered with FMCSA, ${pct(sh)} of the city's carriers${vr != null ? `; ${pct(vr)} of their vehicle inspections out of service` : ''}. The biggest fleets.`);
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro, nav: 'ranking',
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city, cityPagePath(st, c.slug)], ['Towing companies']], body, faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), ...(safeN >= MIN_ROWS ? [list(`Safest towing companies in ${city}`, x.safe.slice(0, RANK_ROWS))] : []), list(t, x.big)] });
  }

  // ---------------------------------------------------------------- links for the hubs
  /** "Towing" block for a state hub's "More lists" section. */
  const hubLinks = (st) => {
    const n = byState.get(st)?.length || 0;
    if (!n) return '';
    const li = posts.has(st) ? `<a href="${statePath(st)}">Towing companies in ${esc(placeName(st))} <span>${int(n)}</span></a>` : `<a href="${usPath}#st-${st.toLowerCase()}">${plural(n, 'towing company', 'towing companies')} in ${esc(placeName(st))}</a>`;
    return `<h3>Towing</h3><ul class="linklist lists-one-col"><li>${li}</li></ul>`;
  };
  /** A city hub's link to its towing post, or ''. */
  const cityLink = (st, slug) => { const x = cityPosts.get(st)?.get(slug); return x ? `<a href="${cityPath(st, slug)}">Towing companies in ${esc(nice(x.c.name))}</a>` : ''; };
  /** "National lists" entry for home and /states/. */
  const natLi = () => `<li><a href="${usPath}">Towing companies by state <span>${int(US.n)}</span></a></li>`;
  /** Every towing post, [path, html, kind]; call after every state's pickCities. */
  function pages() {
    const outp = [[usPath, usPost(), 'towingUs']];
    for (const st of states) {
      if (!posts.has(st)) continue;
      outp.push([statePath(st), statePost(st), 'towing']);
      for (const x of (cityPosts.get(st) || new Map()).values()) outp.push([cityPath(st, x.c.slug), cityPost(st, x), 'towingCity']);
    }
    const rules = all.reduce((m, r) => (m[r.rule] = (m[r.rule] || 0) + 1, m), {});
    const nCity = [...cityPosts.values()].reduce((a, m) => a + m.size, 0);
    console.log(`towing: ${int(all.length)} companies by name (${Object.entries(rules).map(([k, v]) => `${k} ${int(v)}`).join(', ')}), ${posts.size} state posts, ${nCity} city posts; cut ${JSON.stringify(cut)}; shards read in ${loadMs} ms`);
    return outp;
  }
  return { ok: true, hubLinks, cityLink, pickCities, pages, natLi, usPath, statePath, cityPath, count: US.n, countOf: (st) => byState.get(st)?.length || 0 };
}
