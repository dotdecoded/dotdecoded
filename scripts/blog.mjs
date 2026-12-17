// The blog layer (CLAUDE.md "Blog layer"): national question posts, the /blog/ index (newest first, paginated
// plain HTML), topic hubs, "Related posts" at the bottom of every post, "Latest posts" on home and /feed.xml.
// Called once by build-pages.mjs after every other post is written (x: the helpers and figures of that build).
// Every number comes from the data; a question the data cannot answer honestly gets no post.
// Dates: datePublished from scripts/published.json (x.firstPublished), dateModified the data date. Never "today".
import fs from 'node:fs';
import path from 'node:path';
import { statePagePath, cityPagePath, rankingPagePath, crashPagePath, revokedPagePath } from '../assets/js/paths.js';
import { slugify } from '../assets/js/datalayout.js';
import { STATE_NAMES } from '../assets/js/states.js';
import { parseNoAddress } from './no-address.mjs';
import { PLACE_MIN, PLACE_FEW, placeRate, isTerritory, rankedAsState, statesWord, rankStates } from '../assets/js/place-rate.js';

export const BLOG = '/blog/';
export const FEED = '/feed.xml';
const PER_PAGE = 100;      // posts per index page (/blog/, /blog/page/2/, ...)
const FEED_ITEMS = 50;     // newest posts in /feed.xml
const RELATED = 4;         // links in "Related posts"
const EXCERPT = 170;       // characters of the answer line shown in lists
const FAULT = 'Crash reports do not show who was at fault.'; // kept on a cut crash excerpt (fault note under every crash number)
const TOPICS = {
  safety: ['Safety', 'Trucking safety posts: out-of-service rates, crashes and the safest fleets'],
  crashes: ['Crashes', 'Truck crash posts: where trucks and buses crash, by state and county'],
  fleets: ['Fleets', 'Trucking fleet posts: biggest fleets, miles and kinds of freight'],
  'new-companies': ['New companies', 'New trucking company posts: registrations by state and city'],
  authority: ['Authority', 'Operating authority posts: trucking authority revoked or inactive each week'],
  'cdl-schools': ['CDL schools', 'CDL school posts: where to train for a commercial license'],
  states: ['States', 'Trucking posts by state'],
  cities: ['Cities', 'Trucking posts by city'],
};
const topicPath = (t) => `${BLOG}${t}/`;
const pagePath = (n) => (n === 1 ? BLOG : `${BLOG}page/${n}/`);
// Which topic a generated post belongs to (one each), by its kind and, for lists, its slug.
const topicOf = (kind, slug) => ({
  state: 'states', hub: 'states', city: 'cities', cityList: 'safety', newWeek: 'new-companies', newUs: 'new-companies',
  schools: 'cdl-schools', schoolsCity: 'cdl-schools', schoolsHub: 'cdl-schools', cityCargo: 'fleets', towingUs: 'fleets', towing: 'fleets', towingCity: 'fleets',
  training: 'cdl-schools', trainingUs: 'cdl-schools',
  crash: 'crashes', crashCounty: 'crashes', crashUs: 'crashes', revokedWeek: 'authority', revokedUs: 'authority', calendar: 'safety',
}[kind] || ((kind === 'ranking' || kind === 'national') ? (/safest|improved/.test(slug) ? 'safety' : 'fleets') : null));
// Same-day order in lists: questions, national posts, weekly posts, state posts, then cities.
const PRIORITY = { question: 0, national: 1, newUs: 1, hub: 1, schoolsHub: 1, newWeek: 2, state: 3, ranking: 4, schools: 4, city: 5, cityList: 6, schoolsCity: 6, cityCargo: 6, towingUs: 1, towing: 4, towingCity: 6, trainingUs: 1, training: 4,
  crashUs: 1, crash: 4, crashCounty: 6, revokedUs: 1, revokedWeek: 2, calendar: 1 };

export function buildBlog(x) {
  const { ORIGIN, SITE, BUILT, YEAR, meta, NAT, states, heads, statePagesBuilt, statePages, NEIGHBORS, out, page, emit,
    article, itemList, esc, int, pct, plural, longDate, placeName, section, prose, advice, asOf, delta, rate, nice, list3,
    ordinal, noDash, plain, firstPublished, LINK, newUsPath, natSlugs, US_CARRIERS, HOME_STATE_MIN, WIN_FROM, WIN_TO } = x;
  fs.rmSync(path.join(SITE, 'blog'), { recursive: true, force: true });
  const DATE = esc(longDate(BUILT));
  const shortDate = (d) => longDate(d).replace(/^(\w{3})\w*/, '$1');
  const stateA = (st) => (statePagesBuilt.has(st) ? `<a href="${statePagePath(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
  const placed = states.filter((st) => heads[st]?.summary);
  const sumOf = (st) => heads[st].summary;
  // Place rates need PLACE_MIN inspections; "states" rankings number the 50 states and DC only (assets/js/place-rate.js).
  const vr = (st) => placeRate(sumOf(st).vo, sumOf(st).vi), dr = (st) => placeRate(sumOf(st).do, sumOf(st).di);
  const terr = (st) => (isTerritory(st) ? '<br><small>Territory</small>' : '');
  const tbl = (caption, head, rows, foot = '') => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${head}</tr></thead><tbody>\n${rows.join('\n')}${foot ? `\n${foot}` : ''}\n</tbody></table></div></div>`;
  const blogPosting = (headline, description, p, topic) => ({ ...article(headline, description, p), '@type': 'BlogPosting', articleSection: TOPICS[topic][0], isPartOf: { '@type': 'Blog', name: 'DOTDecoded blog', url: `${ORIGIN}${BLOG}` } });
  const method = (s) => `<p class="muted"><b>How we count.</b> ${s} Inspections and crashes are counted by the home state of the carrier on its FMCSA registration, not by where the truck was stopped or the crash happened.</p>`;
  const questions = [];

  // One question post: H1 the question, a direct answer with numbers and dates, a sortable table, method, advice, FAQ.
  function question({ slug, topic, q, short, answer, desc, body, faq, list }) {
    const p = `${BLOG}${slug}/`;
    const h1 = `${q} (${YEAR})`;
    const d = noDash(desc);
    const html = page({ path: p, title: `${h1} | DOTDecoded`, description: d, h1, answer, intro: asOf, nav: '', body, faq,
      crumbs: [['Home', '/'], ['Blog', BLOG], [TOPICS[topic][0], topicPath(topic)], [short]],
      jsonld: [blogPosting(h1, d, p, topic), ...(list ? [itemList(...list)] : [])] });
    emit(p, html, 'question');
    questions.push({ p, topic });
  }
  // The question posts answer national questions ("which state has the most ..."), so they need every place:
  // a partial data build (say STATES=VT,GA) writes no question posts instead of ranking two states as the U.S.
  const national = Object.keys(STATE_NAMES).every((st) => states.includes(st));
  if (!national) console.log(`blog: ${states.length} of ${Object.keys(STATE_NAMES).length} places in the data, national question posts skipped`);
  const placeLd = (name, sts) => [name, sts, (st) => `${ORIGIN}${statePagesBuilt.has(st) ? statePagePath(st) : `/state/?st=${st}`}`, (st) => placeName(st)];

  // ---------------------------------------------------------------- Which state has the most trucking companies?
  if (national) {
    const by = [...placed].sort((a, b) => sumOf(b).carriers - sumOf(a).carriers);
    const [a, b, c] = by.filter(rankedAsState);
    const one = (st) => (heads[st].sizes || []).find((z) => z.label === '1')?.carriers || 0;
    const top5 = by.slice(0, 5).reduce((s, st) => s + sumOf(st).carriers, 0);
    const big = by.filter((st) => rankedAsState(st) && sumOf(st).carriers >= HOME_STATE_MIN);
    const perOne = [...big].sort((m, n) => one(n) / sumOf(n).carriers - one(m) / sumOf(m).carriers);
    const answer = `${stateA(a)} has the most active trucking and bus companies: ${int(sumOf(a).carriers)}, or ${pct(sumOf(a).carriers / US_CARRIERS)} of the ${int(US_CARRIERS)} in the U.S. on ${DATE}. ${stateA(b)} (${int(sumOf(b).carriers)}) and ${stateA(c)} (${int(sumOf(c).carriers)}) come next.`;
    const rows = rankStates(by).map(({ st, rank }) => { const s = sumOf(st); return `<tr><td>${rank ?? ''}</td><td class="name">${stateA(st)}${terr(st)}</td><td>${int(s.carriers)}</td><td>${pct(s.carriers / US_CARRIERS)}</td><td>${s.carriers ? pct(one(st) / s.carriers) : 'n/a'}</td><td>${s.carriers ? pct(s.inspected / s.carriers) : 'n/a'}</td></tr>`; });
    const usOne = placed.reduce((s, st) => s + one(st), 0), usInsp = placed.reduce((s, st) => s + sumOf(st).inspected, 0);
    const foot = `<tr data-pin><td></td><td class="name">United States</td><td>${int(US_CARRIERS)}</td><td>100%</td><td>${pct(usOne / US_CARRIERS)}</td><td>${pct(usInsp / US_CARRIERS)}</td></tr>`;
    const body = `${prose([
      `The five biggest, ${list3(by.slice(0, 5).map(stateA))}, hold ${pct(top5 / US_CARRIERS)} of all U.S. carriers. At the other end, ${list3(by.filter(rankedAsState).slice(-3).reverse().map((st) => `${esc(placeName(st))} (${int(sumOf(st).carriers)})`))} have the fewest.`,
      `Most of these companies are small: ${pct(usOne / US_CARRIERS)} of U.S. carriers report a single truck. Among states with ${int(HOME_STATE_MIN)} or more carriers, ${stateA(perOne[0])} has the highest share of one-truck companies (${pct(one(perOne[0]) / sumOf(perOne[0]).carriers)}) and ${stateA(perOne[perOne.length - 1])} the lowest (${pct(one(perOne[perOne.length - 1]) / sumOf(perOne[perOne.length - 1]).carriers)}).`,
    ])}
${section('How many trucking companies does each state have?', method(`Active carriers in FMCSA's company census on ${DATE}, by the state of their main address. One truck: the share reporting a single power unit (self-reported). Inspected: the share with at least one roadside inspection from ${esc(WIN_FROM)} to ${esc(WIN_TO)}.`) + tbl('Trucking companies by state', '<th>#</th><th class="l">State</th><th>Carriers</th><th>Share of U.S.</th><th>One truck</th><th>Inspected</th>', rows, foot), 'states')}
${advice([`A state with many carriers is not riskier or safer for it: compare <a href="${BLOG}which-states-have-the-safest-trucking-companies/">out-of-service rates</a>, not counts.`, `Most companies are one-truck operations, so a big count mostly means many owner-operators.`],
      [`More carriers in ${esc(placeName(a))} means more choice of company. Read ${LINK.check} before you sign on with one.`],
      [`A big pool of carriers is not a vetted pool. Check each company's live authority and insurance; see ${LINK.authority}.`])}`;
    question({ slug: 'which-state-has-the-most-trucking-companies', topic: 'states', q: 'Which state has the most trucking companies?', short: 'Most trucking companies', answer, body,
      desc: `${placeName(a)} has the most trucking companies (${int(sumOf(a).carriers)}), then ${placeName(b)} and ${placeName(c)}. Every state and territory ranked by active FMCSA carriers on ${longDate(BUILT)}.`,
      faq: [
        ['Which state has the most trucking companies?', `${esc(placeName(a))}, with ${int(sumOf(a).carriers)} active carriers on ${DATE}, ${pct(sumOf(a).carriers / US_CARRIERS)} of the U.S. total.`],
        ['Which state has the fewest trucking companies?', (() => { const st = by.filter(rankedAsState).pop(), t = by[by.length - 1]; return `${esc(placeName(st))}, with ${int(sumOf(st).carriers)}.${isTerritory(t) ? ` Among the territories, ${esc(placeName(t))} has the fewest (${int(sumOf(t).carriers)}).` : ''}`; })()],
        ['How many trucking companies have only one truck?', `${int(usOne)} of ${int(US_CARRIERS)} U.S. carriers (${pct(usOne / US_CARRIERS)}) report a single truck. Fleet sizes are self-reported.`],
        [`How many trucking companies are in ${placeName(b)}?`, `${int(sumOf(b).carriers)} active carriers, ${ordinal(2)} most in the U.S.`],
      ],
      list: placeLd('States with the most trucking companies', by.filter(rankedAsState)) });
  }

  // ---------------------------------------------------------------- How many trucking companies are in the U.S.?
  if (national) {
    const bands = new Map();
    for (const st of placed) for (const z of heads[st].sizes || []) bands.set(z.label, (bands.get(z.label) || 0) + z.carriers);
    const sized = [...bands.values()].reduce((s, n) => s + n, 0);
    const none = US_CARRIERS - sized;
    const label = (l) => (l === '1' ? '1 truck' : `${l.replace(/[\u2013-]/, ' to ').replace('+', ' or more')} trucks`);
    const one = bands.get('1') || 0;
    const upTo10 = ['1', '2\u20135', '6\u201310'].reduce((s, l) => s + (bands.get(l) || 0), 0);
    const over100 = [...bands].filter(([l]) => /^(101|501)/.test(l)).reduce((s, [, n]) => s + n, 0);
    const R = { S: 0, C: 0, U: 0, none: 0 };
    for (const s of meta.states) for (const k of Object.keys(R)) R[k] += s.ratings?.[k] || 0;
    const rated = R.S + R.C + R.U;
    const insp = placed.reduce((s, st) => s + sumOf(st).inspected, 0);
    const answer = `There are ${int(US_CARRIERS)} active trucking and bus companies in the U.S., registered with FMCSA as of ${DATE}. ${pct(one / US_CARRIERS)} of them report a single truck.`;
    const sizeRows = [...bands].map(([l, n]) => `<tr><td class="l" data-sort-value="${parseInt(l, 10)}">${esc(label(l))}</td><td>${int(n)}</td><td>${pct(n / US_CARRIERS)}</td></tr>`);
    if (none > 0) sizeRows.push(`<tr data-pin><td class="l">None or not given</td><td>${int(none)}</td><td>${pct(none / US_CARRIERS)}</td></tr>`);
    const ratingRows = [['Satisfactory', R.S], ['Conditional', R.C], ['Unsatisfactory', R.U], ['Not rated', R.none]].map(([l, n]) => `<tr><td class="l">${l}</td><td>${int(n)}</td><td>${pct(n / US_CARRIERS)}</td></tr>`);
    const body = `${prose([
      `They are spread over ${placed.length} states and territories. ${int(upTo10)} (${pct(upTo10 / US_CARRIERS)}) run 10 trucks or fewer, and only ${int(over100)} report more than 100.`,
      `${int(insp)} of them (${pct(insp / US_CARRIERS)}) had at least one roadside inspection from ${esc(WIN_FROM)} to ${esc(WIN_TO)}: ${int(NAT.totalInsp)} inspections in all. FMCSA has given a safety rating to ${int(rated)} (${pct(rated / US_CARRIERS)}). The rest are not rated: FMCSA rates only the carriers it reviews, so no rating is normal and says nothing bad.`,
    ])}
${section('How big are U.S. trucking companies?', `<p class="muted">Active carriers by the number of power units (trucks, tractors, buses) they report on their MCS-150, as of ${DATE}. Self-reported.</p>` + tbl('U.S. trucking companies by fleet size', '<th class="l" data-type="num">Trucks</th><th>Companies</th><th>Share</th>', sizeRows), 'sizes')}
${section('How many have a safety rating?', `<p class="muted">FMCSA only rates the carriers it reviews. See ${LINK.rating}.</p>` + tbl('U.S. trucking companies by safety rating', '<th class="l">Rating</th><th>Companies</th><th>Share</th>', ratingRows), 'ratings')}
<p><a href="${BLOG}which-state-has-the-most-trucking-companies/">Which state has the most trucking companies?</a><br><a href="${BLOG}which-cities-have-the-most-trucking-companies/">Which cities have the most trucking companies?</a></p>
${advice([`Counts include every active registration, from one-truck owner-operators to the biggest fleets, and bus companies. A registration is not proof a company is running.`],
      [`Most companies are small. A small carrier can be a good place to drive, but check its record first with the ${LINK.offer}.`],
      [`With ${int(US_CARRIERS)} carriers, look-alike names are common: match the USDOT number, not the name. See ${LINK.check}.`])}`;
    question({ slug: 'how-many-trucking-companies-are-in-the-us', topic: 'states', q: 'How many trucking companies are in the U.S.?', short: 'How many trucking companies', answer, body,
      desc: `${int(US_CARRIERS)} active U.S. trucking and bus companies on ${longDate(BUILT)}: ${pct(one / US_CARRIERS)} with one truck, ${int(over100)} with over 100, ${int(rated)} with a safety rating. From FMCSA data.`,
      faq: [
        ['How many trucking companies are in the U.S.?', `${int(US_CARRIERS)} active trucking and bus companies are registered with FMCSA, as of ${DATE}.`],
        ['How many trucking companies have more than 100 trucks?', `${int(over100)} report more than 100 power units; ${int(bands.get('501+') || 0)} report more than 500.`],
        ['How many trucking companies have a safety rating?', `${int(rated)}: ${int(R.S)} Satisfactory, ${int(R.C)} Conditional and ${int(R.U)} Unsatisfactory. ${int(R.none)} are not rated.`],
        ['How many trucking companies were inspected?', `${int(insp)} had at least one roadside inspection from ${esc(WIN_FROM)} to ${esc(WIN_TO)}.`],
      ] });
  }

  // ---------------------------------------------------------------- Which states have the safest trucking companies?
  const ranked = placed.filter((st) => statePagesBuilt.has(st) && rankedAsState(st) && vr(st) != null).sort((a, b) => vr(a) - vr(b));
  if (national) {
    const [a, b, c] = ranked;
    const dBy = ranked.filter((st) => dr(st) != null).sort((m, n) => dr(m) - dr(n));
    const hi = ranked.slice(-3).reverse();
    const nSafe = (st) => heads[st].rankings?.find((r) => r.slug === 'safest')?.count || 0;
    const safeCell = (st) => { const n = nSafe(st); const p = rankingPagePath(st, 'safest'); return n >= 10 && out.some(([q]) => q === p) ? `<a href="${p}">${int(n)}</a>` : n ? int(n) : 'None'; };
    const answer = `By roadside inspections, ${stateA(a)} has the safest trucking companies: ${pct(vr(a))} of their vehicle inspections ended out of service from ${esc(WIN_FROM)} to ${esc(WIN_TO)}, against ${pct(NAT.vehicleOosRate)} nationally. ${stateA(b)} (${pct(vr(b))}) and ${stateA(c)} (${pct(vr(c))}) follow.`;
    const rc = (r, ref) => (r != null ? `${pct(r)} ${delta(r, ref, { arrow: true })}` : PLACE_FEW);
    // Territories with a state post follow the ranked states, labelled and unnumbered.
    const terrs = placed.filter((st) => statePagesBuilt.has(st) && isTerritory(st));
    const rows = [...ranked.map((st, i) => [st, i + 1]), ...terrs.map((st) => [st, ''])].map(([st, n]) => { const s = sumOf(st); return `<tr><td>${n}</td><td class="name">${stateA(st)}${terr(st)}</td><td>${rc(vr(st), NAT.vehicleOosRate)}</td><td>${rc(dr(st), NAT.driverOosRate)}</td><td>${int(s.insp)}</td><td>${safeCell(st)}</td></tr>`; });
    const foot = `<tr data-pin><td></td><td class="name">United States</td><td>${pct(NAT.vehicleOosRate)}</td><td>${pct(NAT.driverOosRate)}</td><td>${int(NAT.totalInsp)}</td><td>${natSlugs.has('safest') ? `<a href="${rankingPagePath('US', 'safest')}">List</a>` : 'n/a'}</td></tr>`;
    const better = ranked.filter((st) => vr(st) < NAT.vehicleOosRate).length;
    const body = `${prose([
      `For drivers, ${stateA(dBy[0])} is lowest: ${pct(dr(dBy[0]))} of driver inspections ended out of service, against ${pct(NAT.driverOosRate)} nationally. ${int(better)} of the ${statesWord(ranked)} compared here are below the national truck rate.`,
      `The highest truck rates are in ${list3(hi.map((st) => `${stateA(st)} (${pct(vr(st))})`))}. A state rate is an average over thousands of carriers: every state has fleets with strong and weak records, which is why each state post ranks its own safest fleets.`,
    ])}
${section('Which states have the lowest out-of-service rates?', method(`The share of roadside inspections from ${esc(WIN_FROM)} to ${esc(WIN_TO)} that ended with the truck (vehicle OOS) or the driver (driver OOS) taken off the road, for the ${statesWord(ranked)} with a state post (${int(x.STATE_MIN.carriers)}+ carriers and ${int(x.STATE_MIN.insp)}+ inspections) and ${PLACE_MIN}+ vehicle inspections; a driver rate needs ${PLACE_MIN} driver inspections. Territories are not ranked as states. Safest fleets: carriers on that state's safest list (10+ trucks, 20+ driver and 20+ vehicle inspections). ▲ is above the national rate (worse), ▼ below it (better).`) + tbl('States ranked by truck out-of-service rate', '<th>#</th><th class="l">State</th><th>Vehicle OOS</th><th>Driver OOS</th><th>Inspections</th><th>Safest fleets</th>', rows, foot), 'states')}
<p><a href="${BLOG}which-states-have-the-most-trucks-put-out-of-service/">Which states have the most trucks put out of service?</a><br><a href="${BLOG}which-states-have-the-most-truck-crashes/">Which states have the most truck crashes?</a></p>
${advice([`A low state rate means the carriers based there pass inspections more often on average; it does not rate any single company. See ${LINK.oos}.`],
      [`Wherever you live, compare a company's own out-of-service rate with its state's. Each state post lists its safest fleets.`],
      [`Use the state rate as a yardstick, not a filter: check each carrier's own record, and ${LINK.compare}.`])}`;
    question({ slug: 'which-states-have-the-safest-trucking-companies', topic: 'safety', q: 'Which states have the safest trucking companies?', short: 'Safest states', answer, body,
      desc: `${placeName(a)} has the lowest truck out-of-service rate (${pct(vr(a))}, national ${pct(NAT.vehicleOosRate)}), then ${placeName(b)} and ${placeName(c)}. ${statesWord(ranked)} ranked by FMCSA roadside inspections.`,
      faq: [
        ['Which state has the safest trucking companies?', `By roadside inspections, ${esc(placeName(a))}: ${pct(vr(a))} of vehicle inspections ended out of service, against ${pct(NAT.vehicleOosRate)} nationally.`],
        ['Which state has the lowest driver out-of-service rate?', `${esc(placeName(dBy[0]))}, at ${pct(dr(dBy[0]))} of driver inspections (national ${pct(NAT.driverOosRate)}).`],
        ['Which state has the highest truck out-of-service rate?', `${esc(placeName(hi[0]))}, at ${pct(vr(hi[0]))} of vehicle inspections.`],
        ['Does a safe state mean a safe company?', 'No. A state rate is an average over all its carriers. Check the company\'s own inspections and its live record on FMCSA SAFER.'],
      ],
      list: placeLd('States with the lowest truck out-of-service rates', ranked) });
  }

  // ---------------------------------------------------------------- Which states have the most trucks put out of service?
  if (national) {
    const by = placed.filter((st) => sumOf(st).vi >= 5).sort((a, b) => sumOf(b).vo - sumOf(a).vo);
    const [a, b, c] = by.filter(rankedAsState);
    const big = by.filter((st) => rankedAsState(st) && sumOf(st).carriers >= HOME_STATE_MIN);
    const per1k = (st) => sumOf(st).vo / sumOf(st).carriers * 1000;
    const perBy = [...big].sort((m, n) => per1k(n) - per1k(m));
    const answer = `Trucks from ${stateA(a)} companies were put out of service the most: ${int(sumOf(a).vo)} times in ${int(sumOf(a).vi)} vehicle inspections from ${esc(WIN_FROM)} to ${esc(WIN_TO)}. ${stateA(b)} (${int(sumOf(b).vo)}) and ${stateA(c)} (${int(sumOf(c).vo)}) follow; nationwide it was ${int(NAT.vehicleOos)}.`;
    const rows = rankStates(by).map(({ st, rank }) => { const s = sumOf(st); return `<tr><td>${rank ?? ''}</td><td class="name">${stateA(st)}${terr(st)}</td><td>${int(s.vo)}</td><td>${int(s.vi)}</td><td>${vr(st) != null ? pct(vr(st)) : PLACE_FEW}</td><td>${int(s.do)}</td><td>${s.carriers >= HOME_STATE_MIN ? per1k(st).toFixed(1) : 'Too few'}</td></tr>`; });
    const foot = `<tr data-pin><td></td><td class="name">United States</td><td>${int(NAT.vehicleOos)}</td><td>${int(NAT.vehicleInsp)}</td><td>${pct(NAT.vehicleOosRate)}</td><td>${int(NAT.driverOos)}</td><td>${(NAT.vehicleOos / US_CARRIERS * 1000).toFixed(1)}</td></tr>`;
    const body = `${prose([
      `Counts follow size: the states with the most carriers and inspections lead. For its size, ${stateA(perBy[0])} has the most trucks put out of service: ${per1k(perBy[0]).toFixed(1)} for every 1,000 carriers based there, against ${(NAT.vehicleOos / US_CARRIERS * 1000).toFixed(1)} nationally (states with ${int(HOME_STATE_MIN)}+ carriers).`,
      `Drivers were put out of service ${int(NAT.driverOos)} times in the same period, most often for ${esc(placeName([...placed].sort((m, n) => sumOf(n).do - sumOf(m).do)[0]))} carriers. For the share of inspections, the fairer comparison, see <a href="${BLOG}which-states-have-the-safest-trucking-companies/">which states have the safest trucking companies</a>.`,
    ])}
${section('How many trucks did each state\'s companies have put out of service?', method(`Vehicle inspections from ${esc(WIN_FROM)} to ${esc(WIN_TO)} that ended with the truck taken off the road until a problem was fixed (OOS), with the driver OOS count beside it. Per 1,000 carriers: vehicle OOS per 1,000 active carriers, for places with ${int(HOME_STATE_MIN)}+ carriers.`) + tbl('Trucks put out of service by state', '<th>#</th><th class="l">State</th><th>Trucks OOS</th><th>Vehicle inspections</th><th>OOS rate</th><th>Drivers OOS</th><th>Per 1,000 carriers</th>', rows, foot), 'states')}
${advice([`A big count mostly means many trucks on the road. The rate, out-of-service per inspection, is what compares states fairly. See ${LINK.oos}.`],
      [`Most out-of-service orders are for brakes, lights and tires, which a careful pre-trip catches. See the ${LINK.levels} inspectors use.`],
      [`An out-of-service order stops the load until the problem is fixed: a carrier's own out-of-service rate is worth checking before you book.`])}`;
    question({ slug: 'which-states-have-the-most-trucks-put-out-of-service', topic: 'safety', q: 'Which states have the most trucks put out of service?', short: 'Most trucks out of service', answer, body,
      desc: `${placeName(a)} companies had the most trucks put out of service (${int(sumOf(a).vo)}), then ${placeName(b)} and ${placeName(c)}. Counts, rates and per 1,000 carriers for every state, FMCSA inspections ${WIN_FROM} to ${WIN_TO}.`,
      faq: [
        ['Which state has the most trucks put out of service?', `${esc(placeName(a))}: trucks from carriers based there were put out of service ${int(sumOf(a).vo)} times from ${esc(WIN_FROM)} to ${esc(WIN_TO)}.`],
        ['How many trucks are put out of service in the U.S.?', `${int(NAT.vehicleOos)} of ${int(NAT.vehicleInsp)} vehicle inspections (${pct(NAT.vehicleOosRate)}) from ${esc(WIN_FROM)} to ${esc(WIN_TO)}.`],
        ['Which state has the most trucks out of service for its size?', `${esc(placeName(perBy[0]))}, with ${per1k(perBy[0]).toFixed(1)} per 1,000 carriers based there.`],
        ['Is this where the inspections happened?', 'No. Each inspection counts for the home state of the carrier, wherever the truck was stopped.'],
      ],
      list: placeLd('States with the most trucks put out of service', by.filter(rankedAsState)) });
  }

  // ---------------------------------------------------------------- Which states have the most truck crashes?
  if (national) {
    const by = placed.filter((st) => sumOf(st).crashes > 0).sort((a, b) => sumOf(b).crashes - sumOf(a).crashes);
    const [a, b, c] = by.filter(rankedAsState);
    const big = by.filter((st) => rankedAsState(st) && sumOf(st).carriers >= HOME_STATE_MIN);
    const per1k = (st) => sumOf(st).crashes / sumOf(st).carriers * 1000;
    const perBy = [...big].sort((m, n) => per1k(n) - per1k(m));
    const US = placed.reduce((s, st) => ({ crashes: s.crashes + sumOf(st).crashes, killed: s.killed + sumOf(st).killed, injured: s.injured + (sumOf(st).injured || 0) }), { crashes: 0, killed: 0, injured: 0 });
    const answer = `Carriers based in ${stateA(a)} had the most reportable crashes: ${int(sumOf(a).crashes)} from ${esc(WIN_FROM)} to ${esc(WIN_TO)}, of ${int(US.crashes)} nationwide. ${stateA(b)} (${int(sumOf(b).crashes)}) and ${stateA(c)} (${int(sumOf(c).crashes)}) follow. Crash reports do not show who was at fault.`;
    const rows = rankStates(by).map(({ st, rank }) => { const s = sumOf(st); return `<tr><td>${rank ?? ''}</td><td class="name">${stateA(st)}${terr(st)}</td><td>${int(s.crashes)}</td><td>${int(s.killed)}</td><td>${int(s.injured || 0)}</td><td>${s.carriers >= HOME_STATE_MIN ? per1k(st).toFixed(1) : 'Too few'}</td></tr>`; });
    const foot = `<tr data-pin><td></td><td class="name">United States</td><td>${int(US.crashes)}</td><td>${int(US.killed)}</td><td>${int(US.injured)}</td><td>${(US.crashes / US_CARRIERS * 1000).toFixed(1)}</td></tr>`;
    const body = `${prose([
      `Big states lead on counts. For their size, ${list3(perBy.slice(0, 3).map((st) => `${stateA(st)} (${per1k(st).toFixed(1)})`))} have the most crashes per 1,000 carriers, against ${(US.crashes / US_CARRIERS * 1000).toFixed(1)} nationally; ${list3(perBy.slice(-3).reverse().map((st) => `${stateA(st)} (${per1k(st).toFixed(1)})`))} the fewest (states with ${int(HOME_STATE_MIN)}+ carriers).`,
      `These crashes killed ${int(US.killed)} people and injured ${int(US.injured)}. A reportable crash is one with a death, an injury treated away from the scene, or a vehicle towed away. The reports do not say who caused the crash, and many are caused by other drivers. States also send their crash reports to FMCSA more or less completely, so a very low rate can reflect reporting.`,
    ])}
${section('How many crashes did each state\'s trucking companies have?', method(`Reportable crashes from ${esc(WIN_FROM)} to ${esc(WIN_TO)} involving a truck or bus of a carrier based in the state, with the people killed and injured. Per 1,000 carriers: crashes per 1,000 active carriers, for places with ${int(HOME_STATE_MIN)}+ carriers. Crash reports do not show who was at fault.`) + tbl('Truck crashes by state', '<th>#</th><th class="l">State</th><th>Crashes</th><th>Killed</th><th>Injured</th><th>Per 1,000 carriers</th>', rows, foot), 'states')}
${advice([`Crash counts are not a fault measure: a carrier is listed for every reportable crash its trucks were in, whoever caused it.`],
      [`Long hours raise crash risk for everyone: plan your rest with the ${LINK.hos}.`],
      [`Look at a carrier's crashes beside its miles and fleet size, and confirm its record on SAFER before you book.`])}`;
    question({ slug: 'which-states-have-the-most-truck-crashes', topic: 'safety', q: 'Which states have the most truck crashes?', short: 'Most truck crashes', answer, body,
      desc: `${placeName(a)} carriers had the most reportable crashes (${int(sumOf(a).crashes)}), then ${placeName(b)} and ${placeName(c)}. Crashes, deaths, injuries and per 1,000 carriers by state, ${WIN_FROM} to ${WIN_TO}. Not a measure of fault.`,
      faq: [
        ['Which state has the most truck crashes?', `${esc(placeName(a))}: carriers based there had ${int(sumOf(a).crashes)} reportable crashes from ${esc(WIN_FROM)} to ${esc(WIN_TO)}. Crash reports do not show fault.`],
        ['How many truck crashes are there in the U.S.?', `${int(US.crashes)} reportable crashes from ${esc(WIN_FROM)} to ${esc(WIN_TO)}, with ${int(US.killed)} people killed and ${int(US.injured)} injured.`],
        ['Which state has the most truck crashes for its size?', `${esc(placeName(perBy[0]))}, with ${per1k(perBy[0]).toFixed(1)} crashes per 1,000 carriers based there.`],
        ['Do these numbers show who caused the crash?', 'No. Every reportable crash is counted, whoever was at fault.'],
      ],
      list: placeLd('States with the most truck crashes', by.filter(rankedAsState)) });
  }

  // ---------------------------------------------------------------- Where are the most new trucking companies?
  const NEW = {};
  for (const st of states) {
    const f = path.join(SITE, 'data', 'states', `${st}-new.json`);
    if (fs.existsSync(f)) { const n = parseNoAddress(fs.readFileSync(f, 'utf8')); NEW[st] = { n, ix: Object.fromEntries(n.cols.map((c, i) => [c, i])) }; }
  }
  const newSts = states.filter((st) => NEW[st]);
  if (national && newSts.length === states.length && new Set(newSts.map((st) => `${NEW[st].n.asOf} ${NEW[st].n.from.month}`)).size === 1) {
    const n0 = NEW[states[0]].n;
    const month = (st) => NEW[st].n.rows.length;
    const week = (st) => NEW[st].n.rows.filter((r) => r[NEW[st].ix.added] > NEW[st].n.from.week).length;
    const total = newSts.reduce((s, st) => s + month(st), 0), wTotal = newSts.reduce((s, st) => s + week(st), 0);
    const carriersOf = Object.fromEntries(meta.states.map((s) => [s.st, s.carriers]));
    const per1k = (st) => (carriersOf[st] >= HOME_STATE_MIN ? month(st) / carriersOf[st] * 1000 : null);
    const by = [...newSts].sort((a, b) => month(b) - month(a) || placeName(a).localeCompare(placeName(b)));
    const perBy = by.filter((st) => rankedAsState(st) && per1k(st) != null).sort((a, b) => per1k(b) - per1k(a));
    const [a, b, c] = by.filter(rankedAsState);
    const next = (d) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1)).toISOString().slice(0, 10);
    const from = longDate(next(n0.from.month)), to = longDate(n0.asOf);
    const cityPages = new Set(states.flatMap((st) => (statePages[st]?.cities || []).map((cc) => cc.slug && `${st}|${cc.slug}`)));
    const cityCount = new Map();
    for (const st of newSts) for (const r of NEW[st].n.rows) { const k = `${st}|${r[NEW[st].ix.city]}`; cityCount.set(k, (cityCount.get(k) || 0) + 1); }
    const slug = slugify;
    const cities = [...cityCount].sort((m, n) => n[1] - m[1] || m[0].localeCompare(n[0])).slice(0, 25).map(([k, n]) => { const [st, city] = k.split('|'); return { st, city, n, href: cityPages.has(`${st}|${slug(city)}`) ? cityPagePath(st, slug(city)) : null }; });
    const cityName = (cc) => (cc.href ? `<a href="${cc.href}">${esc(nice(cc.city))}, ${cc.st}</a>` : `${esc(nice(cc.city))}, ${cc.st}`);
    const inter = newSts.reduce((s, st) => s + NEW[st].n.rows.filter((r) => r[NEW[st].ix.operation] === 'A').length, 0);
    const solo = newSts.reduce((s, st) => s + NEW[st].n.rows.filter((r) => r[NEW[st].ix.powerUnits] != null && r[NEW[st].ix.powerUnits] <= 1).length, 0);
    const answer = `${stateA(a)} had the most new trucking companies: ${int(month(a))} of the ${int(total)} registered with FMCSA in the 30 days from ${esc(from)} to ${esc(to)}. ${stateA(b)} (${int(month(b))}) and ${stateA(c)} (${int(month(c))}) follow. ${newUsPath ? `<a href="${newUsPath}">This week's ${int(wTotal)}</a> are listed company by company.` : ''}`;
    const rows = rankStates(by).map(({ st, rank }) => `<tr><td>${rank ?? ''}</td><td class="name">${stateA(st)}${terr(st)}</td><td>${int(month(st))}</td><td>${total ? pct(month(st) / total) : 'n/a'}</td><td>${per1k(st) == null ? 'Too few' : per1k(st).toFixed(1)}</td><td>${int(week(st))}</td></tr>`);
    const foot = `<tr data-pin><td></td><td class="name">United States</td><td>${int(total)}</td><td>100%</td><td>${(total / US_CARRIERS * 1000).toFixed(1)}</td><td>${int(wTotal)}</td></tr>`;
    const cityRows = cities.map((cc, i) => `<tr><td>${i + 1}</td><td class="name">${cityName(cc)}</td><td>${int(cc.n)}</td></tr>`);
    const body = `${prose([
      `For its size, ${stateA(perBy[0])} added the most: ${per1k(perBy[0]).toFixed(1)} new companies for every 1,000 carriers already there, against ${(total / US_CARRIERS * 1000).toFixed(1)} nationally (places with ${int(HOME_STATE_MIN)}+ carriers).`,
      `${int(inter)} of the ${int(total)} registered as interstate (they may haul across state lines), and ${int(solo)} report one truck or none. The busiest city was ${cityName(cities[0])} with ${int(cities[0].n)}.`,
    ])}
${section('Which states had the most new trucking companies this month?', method(`Carriers whose USDOT registration was added to FMCSA's company census in the 30 days from ${esc(from)} to ${esc(to)}, by the state of their address. Per 1,000 carriers compares with the active carriers already based there. This week: the last 7 of those days.`) + tbl('New trucking companies in the last 30 days by state', '<th>#</th><th class="l">State</th><th>Last 30 days</th><th>Share of U.S.</th><th>Per 1,000 carriers</th><th>This week</th>', rows, foot), 'states')}
${section('Which cities had the most new trucking companies?', `<p class="muted">The ${cities.length} cities with the most registrations in the same 30 days.</p>` + tbl('Cities with the most new trucking companies in the last 30 days', '<th>#</th><th class="l">City</th><th>Last 30 days</th>', cityRows), 'cities')}
${newUsPath ? `<p><a href="${newUsPath}">New trucking companies in the U.S. this week, every company listed</a></p>` : ''}
${advice([`A new USDOT number is a registration, not proof a company is running. New carriers get a safety audit within 12 months (120 days for passenger carriers).`],
      [`A new company has no inspection record yet. Before you sign on, check its authority and insurance with the ${LINK.offer}.`],
      [`New carriers have no track record: confirm active authority and insurance before you book. See ${LINK.authority}.`])}`;
    question({ slug: 'where-are-the-most-new-trucking-companies', topic: 'new-companies', q: 'Where are the most new trucking companies?', short: 'Most new companies', answer, body,
      desc: `${placeName(a)} had the most new trucking companies (${int(month(a))} of ${int(total)}) in the 30 days to ${to}, then ${placeName(b)} and ${placeName(c)}. Every state and the top cities, from FMCSA registrations.`,
      faq: [
        ['Which state has the most new trucking companies?', `${esc(placeName(a))}, with ${int(month(a))} registered in the 30 days to ${esc(to)}.`],
        ['How many new trucking companies start each month?', `${int(total)} registered with FMCSA in the 30 days from ${esc(from)} to ${esc(to)}, ${int(wTotal)} of them in the last 7 days.`],
        ['Which city has the most new trucking companies?', `${esc(nice(cities[0].city))}, ${cities[0].st}, with ${int(cities[0].n)} in the 30 days to ${esc(to)}.`],
        ['How many new trucking companies have one truck?', `${int(solo)} of the ${int(total)} report one truck or none.`],
      ],
      list: placeLd('States with the most new trucking companies', by.filter(rankedAsState)) });
  }

  // ---------------------------------------------------------------- Which cities have the most trucking companies?
  if (national) {
    const all = placed.flatMap((st) => (heads[st].cities || []).map((cc) => ({ st, cc })));
    const posts = new Map(states.flatMap((st) => (statePages[st]?.cities || []).map((cc) => [`${st}|${cc.slug}`, cc])));
    const top = all.sort((m, n) => n.cc.carriers - m.cc.carriers || m.cc.slug.localeCompare(n.cc.slug)).slice(0, 100);
    const sumC = (t) => posts.get(`${t.st}|${t.cc.slug}`)?.summary;
    const cityA = (t) => (posts.has(`${t.st}|${t.cc.slug}`) ? `<a href="${cityPagePath(t.st, t.cc.slug)}">${esc(nice(t.cc.name))}, ${t.st}</a>` : `${esc(nice(t.cc.name))}, ${t.st}`);
    const [a, b, c] = top;
    const inTop10 = top.slice(0, 10).reduce((s, t) => s + t.cc.carriers, 0);
    const stCount = {};
    for (const t of top) stCount[t.st] = (stCount[t.st] || 0) + 1;
    const stTop = Object.entries(stCount).sort((m, n) => n[1] - m[1])[0];
    const cvr = (t) => placeRate(sumC(t).vo, sumC(t).vi);
    const withRate = top.filter((t) => sumC(t) && cvr(t) != null);
    const lowest = [...withRate].sort((m, n) => cvr(m) - cvr(n))[0];
    const answer = `${cityA(a)} has the most active trucking and bus companies of any U.S. city: ${int(a.cc.carriers)} on ${DATE}. ${cityA(b)} (${int(b.cc.carriers)}) and ${cityA(c)} (${int(c.cc.carriers)}) come next.`;
    const rows = top.map((t, i) => { const s = sumC(t); const r = s ? cvr(t) : null; return `<tr><td>${i + 1}</td><td class="name">${cityA(t)}</td><td>${int(t.cc.carriers)}</td><td>${s ? int(s.insp) : 'n/a'}</td><td>${r != null ? `${pct(r)} ${delta(r, NAT.vehicleOosRate, { arrow: true })}` : s ? PLACE_FEW : 'n/a'}</td></tr>`; });
    const body = `${prose([
      `The ten biggest trucking cities hold ${int(inTop10)} carriers, ${pct(inTop10 / US_CARRIERS)} of the U.S. total. ${esc(placeName(stTop[0]))} has the most cities in the top 100 (${int(stTop[1])}).`,
      lowest ? `Among these 100 cities, ${cityA(lowest)} has the lowest truck out-of-service rate: ${pct(cvr(lowest))} of vehicle inspections, against ${pct(NAT.vehicleOosRate)} nationally.` : '',
    ])}
${section('What are the 100 biggest trucking cities?', method(`Active carriers in FMCSA's company census on ${DATE}, by the city of their main address. Inspections and vehicle OOS (share of vehicle inspections ending out of service, ${esc(WIN_FROM)} to ${esc(WIN_TO)}) are shown for cities with a post. ▲ is above the national rate (worse), ▼ below it (better).`) + tbl('The 100 U.S. cities with the most trucking companies', '<th>#</th><th class="l">City</th><th>Carriers</th><th>Inspections</th><th>Vehicle OOS</th>', rows), 'cities')}
<p><a href="${BLOG}which-state-has-the-most-trucking-companies/">Which state has the most trucking companies?</a><br><a href="${topicPath('cities')}">Every city post, state by state</a></p>
${advice([`A city's count includes every company with its main address there, from owner-operators to national fleets with a head office in town.`],
      [`Big trucking cities mean more companies to choose from. Each city post lists its biggest fleets and, where enough qualify, its safest.`],
      [`Local carriers can be easier to work with, but check each one: ${LINK.check}.`])}`;
    question({ slug: 'which-cities-have-the-most-trucking-companies', topic: 'cities', q: 'Which cities have the most trucking companies?', short: 'Biggest trucking cities', answer, body,
      desc: `${nice(a.cc.name)}, ${a.st} has the most trucking companies (${int(a.cc.carriers)}), then ${nice(b.cc.name)}, ${b.st} and ${nice(c.cc.name)}, ${c.st}. The 100 biggest U.S. trucking cities from FMCSA data, ${longDate(BUILT)}.`,
      faq: [
        ['What city has the most trucking companies?', `${esc(nice(a.cc.name))}, ${a.st}, with ${int(a.cc.carriers)} active carriers on ${DATE}.`],
        ['How many trucking companies are in the 10 biggest trucking cities?', `${int(inTop10)}, or ${pct(inTop10 / US_CARRIERS)} of all U.S. carriers.`],
        ['Which state has the most big trucking cities?', `${esc(placeName(stTop[0]))}, with ${int(stTop[1])} of the 100 biggest.`],
      ],
      list: ['U.S. cities with the most trucking companies', top, (t) => `${ORIGIN}${posts.has(`${t.st}|${t.cc.slug}`) ? cityPagePath(t.st, t.cc.slug) : statePagePath(t.st)}`, (t) => `${nice(t.cc.name)}, ${t.st}`] });
  }

  // ---------------------------------------------------------------- the post registry (every post on disk)
  const fileOf = (p) => path.join(SITE, p.endsWith('/') ? `${p}index.html` : p);
  const qTopic = Object.fromEntries(questions.map((q) => [q.p, q.topic]));
  const posts = [];
  for (const [p, lastmod, kind] of out) {
    if (p === '/' || !PRIORITY.hasOwnProperty(kind)) continue;
    const html = fs.readFileSync(fileOf(p), 'utf8');
    const seg = p.split('/').filter(Boolean);
    const st = seg[0] === 'state' || seg[0] === 'city' ? seg[1].toUpperCase() : 'US';
    const slug = seg[seg.length - 1];
    const topic = qTopic[p] || topicOf(kind, slug);
    if (!topic) continue;
    posts.push({
      p, kind, st, slug, topic, lastmod,
      city: seg[0] === 'city' ? seg[2] : null,
      title: plain(html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1] || ''),
      excerpt: (() => { const t = plain(html.match(/<p class="answer">([\s\S]*?)<\/p>/)?.[1] || ''); return t.length > EXCERPT ? `${t.slice(0, EXCERPT).replace(/[\s,;:.]+\S*$/, '')}…${t.includes(FAULT) ? ` ${FAULT}` : ''}` : t; })(),
      pub: html.match(/"datePublished":"(\d{4}-\d{2}-\d{2})"/)?.[1] || BUILT,
    });
  }
  posts.sort((a, b) => b.pub.localeCompare(a.pub) || PRIORITY[a.kind] - PRIORITY[b.kind] || b.lastmod.localeCompare(a.lastmod) || a.title.localeCompare(b.title));
  const byPath = new Map(posts.map((e) => [e.p, e]));
  const postLi = (e) => `<li><a href="${e.p}">${esc(e.title)}</a> <small>${esc(shortDate(e.pub))}</small>${e.excerpt ? `<br>${esc(e.excerpt)}` : ''}</li>`;
  const qPosts = questions.map((q) => byPath.get(q.p)).filter(Boolean);
  const topics = Object.keys(TOPICS).filter((t) => posts.some((e) => e.topic === t));
  const topicCount = (t) => posts.filter((e) => e.topic === t).length;

  // ---------------------------------------------------------------- /blog/ and /blog/page/N/
  const pages = Math.ceil(posts.length / PER_PAGE);
  const pager = (n) => `<nav class="pager" aria-label="Blog pages">${n > 1 ? `<a href="${pagePath(n - 1)}" rel="prev">Newer posts</a>` : ''}${Array.from({ length: pages }, (_, i) => i + 1).map((k) => (k === n ? `<b aria-current="page">${k}</b>` : `<a href="${pagePath(k)}">${k}</a>`)).join('')}${n < pages ? `<a href="${pagePath(n + 1)}" rel="next">Older posts</a>` : ''}</nav>`;
  const topicLis = topics.map((t) => `<li><a href="${topicPath(t)}">${TOPICS[t][0]} <span>${int(topicCount(t))}</span></a></li>`).join('');
  for (let n = 1; n <= pages; n++) {
    const p = pagePath(n), slice = posts.slice((n - 1) * PER_PAGE, n * PER_PAGE);
    const list = section(n === 1 ? 'Newest posts' : `Posts ${int((n - 1) * PER_PAGE + 1)} to ${int((n - 1) * PER_PAGE + slice.length)}`, `<ol class="posts">${slice.map(postLi).join('\n')}</ol>${pages > 1 ? pager(n) : ''}`, 'posts');
    if (n === 1) {
      const t = 'DOTDecoded blog: U.S. trucking data, state by state';
      const desc = noDash(`${int(posts.length)} posts on U.S. trucking companies from FMCSA data as of ${longDate(BUILT)}: questions answered with numbers, safety, fleets, new companies, states and cities.`);
      const body = `${prose([`Every post here answers one question from FMCSA's public records: how many trucking companies a place has, how often their trucks pass roadside inspections, which fleets rank safest, who registered this week. Each one shows its numbers, its dates and its sources. They are rebuilt every week from new data.`])}
${section('Which questions does the data answer?', `<ol class="posts">${qPosts.map(postLi).join('\n')}</ol>`, 'questions')}
${section('Topics', `<ul class="linklist">${topicLis}</ul>`, 'topics')}
${list}
<p><a href="${FEED}">Follow new posts by RSS</a></p>`;
      const blogLd = { '@context': 'https://schema.org', '@type': 'Blog', name: 'DOTDecoded blog', description: desc, url: `${ORIGIN}${BLOG}`, publisher: x.ORG, inLanguage: 'en-US',
        blogPost: slice.slice(0, 10).map((e) => ({ '@type': 'BlogPosting', headline: e.title, url: `${ORIGIN}${e.p}`, datePublished: e.pub })) };
      emit(p, page({ path: p, title: `Blog: U.S. trucking data posts (${YEAR}) | DOTDecoded`, description: desc, h1: t, nav: '', body, src: '',
        answer: `${int(posts.length)} posts from FMCSA data, newest first, as of ${DATE}.`, intro: asOf, crumbs: [['Home', '/'], ['Blog']], jsonld: [blogLd] }), 'blog');
    } else {
      // Older index pages: crawlable links, not search results of their own (noindex, never in the sitemap).
      emit(p, page({ path: p, title: `Blog, page ${n} of ${pages} | DOTDecoded`, description: `DOTDecoded blog posts ${(n - 1) * PER_PAGE + 1} to ${(n - 1) * PER_PAGE + slice.length}, newest first.`,
        h1: `Blog, page ${n} of ${pages}`, nav: '', noindex: true, crumbs: [['Home', '/'], ['Blog', BLOG], [`Page ${n}`]], body: list }));
    }
  }

  // ---------------------------------------------------------------- topic hubs /blog/<topic>/
  const LABEL = { safest: 'Safest', 'safest-10-49': '10 to 49 trucks', 'safest-50-199': '50 to 199 trucks', 'safest-200-plus': '200+ trucks', 'most-improved': 'Most improved',
    'hazmat-safest': 'Hazmat', 'intrastate-safest': 'In-state', 'bus-safest': 'Bus', biggest: 'Biggest', 'miles-per-truck': 'Miles per truck', intrastate: 'In-state',
    'new-this-week': 'New this week', 'cdl-schools': 'CDL schools', 'towing-companies': 'Towing', 'company-cdl-training': 'Company CDL training',
    'truck-crashes': 'Crashes', 'revoked-this-week': 'Authority this week' };
  const cityName = (e) => e.title.replace(/^.* in /, '').replace(/ \(\d{4}\)$/, '');
  const cap1 = (t) => t[0].toUpperCase() + t.slice(1);
  const shortLabel = (e) => (e.kind === 'crashCounty' ? e.title.replace(/ \(\d{4}\).*$/, '').replace(/^Truck crashes in /, '').replace(/, [^,]+$/, '') : e.kind === 'city' ? cityName(e) : e.kind === 'cityList' ? `Safest in ${cityName(e)}` : e.kind === 'cityCargo' || e.kind === 'towingCity' ? e.title.replace(/ \(\d{4}\)$/, '').replace(/, [A-Z]{2}$/, '') : e.kind === 'state' ? 'State post'
    : LABEL[e.slug] || (e.slug.startsWith('cargo-') ? cap1(e.title.replace(/^Biggest (.*?) (fleets|companies|carriers).*$/i, '$1').replace(/ in .*$/, '')) : e.title));
  // Order inside a state's cell: the state post, safety lists, work lists, cargo lists A to Z, then cities biggest first.
  const ORDER = ['safest', 'safest-10-49', 'safest-50-199', 'safest-200-plus', 'most-improved', 'hazmat-safest', 'intrastate-safest', 'bus-safest', 'biggest', 'miles-per-truck', 'intrastate', 'new-this-week', 'revoked-this-week', 'cdl-schools', 'towing-companies', 'company-cdl-training', 'truck-crashes'];
  const cityIx = (e) => { const i = (statePages[e.st]?.cities || []).findIndex((cc) => cc.slug === e.city); return i < 0 ? 1e6 : i; };
  const rank = (e) => (e.kind === 'state' ? -1 : e.kind === 'city' || e.kind === 'cityList' || e.kind === 'schoolsCity' ? 1000 + cityIx(e) : e.kind === 'cityCargo' || e.kind === 'towingCity' ? 1e7 + cityIx(e) : e.kind === 'crashCounty' ? 2e7 : ORDER.includes(e.slug) ? ORDER.indexOf(e.slug) : 100);
  for (const t of topics) {
    const p = topicPath(t), [label, h1] = TOPICS[t];
    const mine = posts.filter((e) => e.topic === t);
    const qs = mine.filter((e) => e.kind === 'question'), nat = mine.filter((e) => e.st === 'US' && e.kind !== 'question');
    const bySt = new Map();
    for (const e of mine) if (e.st !== 'US') { if (!bySt.has(e.st)) bySt.set(e.st, []); bySt.get(e.st).push(e); }
    const order = [...bySt.keys()].sort((a, b) => placeName(a).localeCompare(placeName(b)));
    const cap = t === 'cities' ? 12 : Infinity;
    const rows = order.map((st) => {
      const es = bySt.get(st).sort((a, b) => rank(a) - rank(b) || shortLabel(a).localeCompare(shortLabel(b)));
      const shown = es.slice(0, cap);
      const more = es.length - shown.length;
      const s = heads[st]?.summary;
      return `<tr><td class="name">${stateA(st)}</td><td>${int(es.length)}</td><td>${s ? int(s.carriers) : 'n/a'}</td><td class="l">${shown.map((e) => `<a href="${e.p}">${esc(shortLabel(e))}</a>`).join(', ')}${more > 0 ? `, <a href="${statePagePath(st)}#cities">${int(more)} more</a>` : ''}</td></tr>`;
    });
    const stN = order.length;
    const answer = `${int(mine.length)} posts${stN ? ` across ${stN} states and territories` : ''}, from FMCSA data as of ${DATE}.`;
    const note = t === 'crashes' ? `<p class="muted">${FAULT}</p>\n` : '';
    const body = `${note}${qs.length ? section('Questions answered', `<ol class="posts">${qs.map(postLi).join('\n')}</ol>`, 'questions') : ''}
${nat.length ? section('National posts', `<ol class="posts">${nat.map(postLi).join('\n')}</ol>`, 'national') : ''}
${rows.length ? section('Posts by state', `<p class="muted">${t === 'cities' ? 'The biggest cities of each state first; every city post is listed on its state post.' : 'Every post in this topic, state by state.'} Carriers: active carriers based in the state.</p>` + tbl(`${label} posts by state`, '<th class="l">State</th><th>Posts</th><th>Carriers</th><th class="l">Post links</th>', rows), 'states') : ''}
${section('Other topics', `<ul class="linklist">${topics.filter((o) => o !== t).map((o) => `<li><a href="${topicPath(o)}">${TOPICS[o][0]} <span>${int(topicCount(o))}</span></a></li>`).join('')}<li><a href="${BLOG}">All posts <span>${int(posts.length)}</span></a></li></ul>`, 'topics')}`;
    const desc = noDash(`${h1}: ${int(mine.length)} posts from FMCSA data as of ${longDate(BUILT)}${qs.length ? `, including ${qs.map((e) => e.title.replace(/ \(\d{4}\)$/, '').toLowerCase()).slice(0, 2).join(' and ')}` : ''}.`);
    const coll = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: h1, description: desc, url: `${ORIGIN}${p}`, isPartOf: { '@type': 'Blog', name: 'DOTDecoded blog', url: `${ORIGIN}${BLOG}` }, publisher: x.ORG, dateModified: BUILT };
    const listed = [...qs, ...nat, ...mine.filter((e) => e.st !== 'US')];
    emit(p, page({ path: p, title: `${h1} | DOTDecoded`, description: desc, h1, answer, intro: asOf, nav: '', body, src: '',
      crumbs: [['Home', '/'], ['Blog', BLOG], [label]],
      jsonld: [coll, itemList(h1, listed, (e) => `${ORIGIN}${e.p}`, (e) => e.title)] }), 'blogTopic');
  }

  // ---------------------------------------------------------------- related posts (bottom of every post) and home
  const nbOf = (st) => (NEIGHBORS[st] || '').split(' ').filter(Boolean);
  const qOf = (t) => qPosts.filter((e) => e.topic === t).map((e) => e.p);
  const CRASH_Q = `${BLOG}which-states-have-the-most-truck-crashes/`; // skipped like any link when not built
  const ofKind = (k) => posts.filter((o) => o.kind === k).map((o) => o.p); // newest first, the topic's fallback
  const cityOrder = {};
  for (const st of states) cityOrder[st] = (statePages[st]?.cities || []).map((cc) => cc.slug);
  const nearCities = (st, slug, k = 2) => { const l = cityOrder[st] || [], i = l.indexOf(slug); return [l[i - 1], l[i + 1], l[i + 2], l[i - 2]].filter(Boolean).slice(0, k); };
  function candidates(e) {
    const st = e.st, hub = statePagePath(st), nw = (s) => `${statePagePath(s)}new-this-week/`;
    switch (e.kind) {
      case 'question': return [...qOf(e.topic), ...qPosts.map((q) => q.p)];
      case 'state': return [...nbOf(st).map(statePagePath), ...qOf('states'), ...qOf('safety')];
      case 'ranking': return [...nbOf(st).map((n) => rankingPagePath(n, e.slug)), rankingPagePath('US', e.slug), ...qOf(e.topic), nw(st)];
      case 'national': return [...qOf(e.topic), ...posts.filter((o) => o.kind === 'national').map((o) => o.p)];
      case 'city': return [...nearCities(st, e.city).map((c) => cityPagePath(st, c)), ...qOf('cities'), rankingPagePath(st, 'safest')];
      case 'cityList': return [...nearCities(st, e.city, 4).map((c) => `${cityPagePath(st, c)}safest/`), rankingPagePath(st, 'safest'), ...qOf('safety')];
      case 'newWeek': return [...qOf('new-companies'), ...nbOf(st).map(nw), newUsPath, hub];
      case 'newUs': return [...qOf('new-companies'), ...posts.filter((o) => o.kind === 'newWeek').map((o) => o.p)];
      case 'hub': return [...qOf('states'), ...qOf('safety')];
      case 'schools': return [...nbOf(st).map((n) => rankingPagePath(n, 'cdl-schools')), hub, rankingPagePath('US', 'cdl-schools')];
      case 'cityCargo': return [...nearCities(st, e.city, 4).map((c) => `${cityPagePath(st, c)}${e.slug}/`), rankingPagePath(st, e.slug), cityPagePath(st, e.city), ...qOf('fleets')];
      case 'towingUs': return [...posts.filter((o) => o.kind === 'towing').map((o) => o.p), ...qOf('fleets')];
      case 'towing': return [...nbOf(st).map((n) => rankingPagePath(n, e.slug)), rankingPagePath('US', e.slug), hub, ...qOf('fleets')];
      case 'towingCity': return [...nearCities(st, e.city, 4).map((c) => `${cityPagePath(st, c)}${e.slug}/`), rankingPagePath(st, e.slug), cityPagePath(st, e.city), ...qOf('fleets')];
      case 'training': return [...nbOf(st).map((n) => rankingPagePath(n, 'company-cdl-training')), rankingPagePath(st, 'cdl-schools'), rankingPagePath('US', 'company-cdl-training'), hub];
      case 'crashUs': return [CRASH_Q, ...ofKind('crash'), ...qOf('safety')];
      case 'calendar': return [...qOf('safety'), ...ofKind('crashUs'), ...ofKind('national')];
      case 'crash': return [...nbOf(st).map(crashPagePath), crashPagePath('US'), CRASH_Q, hub, ...ofKind('crash')];
      case 'crashCounty': return [crashPagePath(st), ...nbOf(st).map(crashPagePath), crashPagePath('US'), CRASH_Q, ...ofKind('crash')];
      case 'revokedUs': return [...ofKind('revokedWeek'), newUsPath, ...qOf('new-companies'), ...ofKind('newWeek')];
      case 'revokedWeek': return [...nbOf(st).map(revokedPagePath), revokedPagePath('US'), nw(st), hub, newUsPath, ...ofKind('revokedWeek')];
      case 'schoolsCity': return [rankingPagePath(st, 'cdl-schools'), ...nearCities(st, e.city).map((c) => cityPagePath(st, c)), hub];
      default: return [...qOf(e.topic), ...qPosts.map((q) => q.p)];
    }
  }
  let relBytes = 0;
  for (const e of posts) {
    const file = fileOf(e.p);
    const html = fs.readFileSync(file, 'utf8');
    const pick = [];
    for (const c of [...candidates(e), ...qPosts.map((q) => q.p)]) {
      if (pick.length >= RELATED) break;
      if (!c || c === e.p || !byPath.has(c) || pick.includes(c) || html.includes(`href="${c}"`)) continue;
      pick.push(c);
    }
    if (!pick.length) continue;
    const block = section('Related posts', `<ul class="linklist lists-one-col">${pick.map((c) => `<li><a href="${c}">${esc(byPath.get(c).title)}</a></li>`).join('')}</ul>`, 'related');
    relBytes += Buffer.byteLength(block);
    fs.writeFileSync(file, html.replace('\n</main>', `\n${block}\n</main>`));
  }
  // Home: the newest posts, after the national facts.
  if (out.some(([p]) => p === '/')) {
    const file = fileOf('/');
    const html = fs.readFileSync(file, 'utf8');
    const block = section('Latest posts', `<ul class="linklist lists-one-col">${posts.slice(0, 5).map((e) => `<li><a href="${e.p}">${esc(e.title)}</a></li>`).join('')}<li><a href="${BLOG}">All ${int(posts.length)} posts</a></li></ul>`, 'latest');
    fs.writeFileSync(file, html.includes('<section class="sec" id="advice">') ? html.replace('<section class="sec" id="advice">', `${block}\n<section class="sec" id="advice">`) : html.replace('\n</main>', `\n${block}\n</main>`));
  }

  // ---------------------------------------------------------------- /feed.xml (RSS 2.0): the newest posts, honest dates
  const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const rfc822 = (d) => { const t = new Date(`${d}T00:00:00Z`); return `${DAYS[t.getUTCDay()]}, ${String(t.getUTCDate()).padStart(2, '0')} ${MON[t.getUTCMonth()]} ${t.getUTCFullYear()} 00:00:00 GMT`; };
  const items = posts.slice(0, FEED_ITEMS).map((e) => `<item><title>${xml(e.title)}</title><link>${xml(ORIGIN + e.p)}</link><guid isPermaLink="true">${xml(ORIGIN + e.p)}</guid><pubDate>${rfc822(e.pub)}</pubDate><category>${xml(TOPICS[e.topic][0])}</category>${e.excerpt ? `<description>${xml(e.excerpt)}</description>` : ''}</item>`);
  const feed = noDash(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>DOTDecoded</title>
<link>${ORIGIN}${BLOG}</link>
<atom:link href="${ORIGIN}${FEED}" rel="self" type="application/rss+xml"/>
<description>Who’s hauling America, and how safely. Posts built from FMCSA data.</description>
<language>en-us</language>
<lastBuildDate>${rfc822(BUILT)}</lastBuildDate>
${items.join('\n')}
</channel>
</rss>
`);
  fs.writeFileSync(path.join(SITE, FEED.slice(1)), feed);
  console.log(`blog: ${questions.length} question posts, ${posts.length} posts listed on ${pages} index pages, ${topics.length} topic hubs (${topics.map((t) => `${t} ${topicCount(t)}`).join(', ')}); related posts on ${posts.length} posts (+${(relBytes / 1e6).toFixed(2)} MB); feed ${items.length} items`);
  return { questions: questions.map((q) => q.p), posts: posts.length, pages };
}
