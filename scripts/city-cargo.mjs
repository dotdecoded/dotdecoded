// City x cargo posts (ROADMAP #6): "Reefer trucking companies in Atlanta, GA (2026)" at
// /city/<st>/<city>/cargo-<cargo>/, one per city hub and cargo family that clears the quality bar.
// Built from the city x cargo lists build-data.mjs already writes (CITY_CARGO there: a list exists only
// with 20+ carriers of that cargo in the city, up to 200 ranked rows, in the shared cargo bundles
// data/cities/<ST>/_c<k>.json). Used by build-pages.mjs, which hands in its page helpers (h): this file
// only picks the lists and writes the posts, so the shared build script changes as little as possible.
//
// Quality bar (no thin pages), in this order, each cut counted for the build report:
//   - the city has a hub page (CITY_PAGE_MIN, and its biggest list kept);
//   - short: fewer than MIN_ROWS listed fleets after dropping implausible sizes (cut.cityCargoShort);
//   - thin (CITY_CARGO_MIN, cut.cityCargoThin): fewer than 100 carriers in the city tick the box, or the
//     fleets listed have fewer than 15 inspected, 300 inspections or 7 fleets with a vehicle rate of
//     their own (5+ vehicle inspections), so the page could not compare them with anything;
//   - same as the city: the top rows share DUP_OVERLAP or more with the city's biggest fleets, which
//     the hub already shows (cut.cityCargoDupCity), or with a cargo list kept before it in this city
//     (cut.cityCargoDupCargo; kept first: most carriers, general freight always last);
//   - same as the state: the top rows share DUP_OVERLAP or more with the state's post for that cargo
//     (cut.cityCargoDupState), so a one-city state does not get the state list twice.
import fs from 'node:fs';
import path from 'node:path';
import { cityWithCargo } from '../assets/js/datalayout.js';
import { cityCargoPagePath } from '../assets/js/paths.js';
import { parseNoAddress } from './no-address.mjs';
import { placeRate, placeCombined } from '../assets/js/place-rate.js';

// Headline noun per cargo family: "<noun> in Atlanta, GA". Kept close to what people search.
export const CITY_CARGO_TITLE = {
  'general-freight': 'General freight trucking companies', reefer: 'Reefer trucking companies', flatbed: 'Flatbed trucking companies',
  hazmat: 'Hazmat trucking companies', tanker: 'Tanker trucking companies', dump: 'Dump truck companies', 'dry-bulk': 'Dry bulk trucking companies',
  log: 'Log and lumber trucking companies', 'car-haulers': 'Car hauling companies', movers: 'Moving companies', intermodal: 'Intermodal trucking companies',
  livestock: 'Livestock hauling companies', grain: 'Grain hauling companies', produce: 'Produce trucking companies', beverages: 'Beverage trucking companies',
  oilfield: 'Oilfield trucking companies', garbage: 'Garbage and refuse haulers', passengers: 'Bus and passenger companies',
};
// What the carrier "says it hauls", for sentences ("582 Atlanta carriers say they haul ...").
const HAULS = {
  'general-freight': 'general freight', reefer: 'refrigerated food or meat', flatbed: 'metal, building materials or large machinery',
  hazmat: 'hazardous materials', tanker: 'liquids, gases or chemicals', dump: 'construction materials', 'dry-bulk': 'dry bulk',
  log: 'logs, poles or lumber', 'car-haulers': 'motor vehicles or drive-away and tow-away units', movers: 'household goods',
  intermodal: 'intermodal containers', livestock: 'livestock', grain: 'grain, feed or hay', produce: 'fresh produce', beverages: 'beverages',
  oilfield: 'oilfield equipment', garbage: 'garbage and refuse', passengers: 'passengers',
};
// MCS-150 cargo box names, for the method line.
const BOX = {
  crgo_genfreight: 'General Freight', crgo_coldfood: 'Refrigerated Food', crgo_meat: 'Meat', crgo_metalsheet: 'Metal: sheets, coils, rolls',
  crgo_bldgmat: 'Building Materials', crgo_machlrg: 'Machinery, Large Objects', crgo_liqgas: 'Liquids or Gases', crgo_chem: 'Chemicals',
  crgo_construct: 'Construction', crgo_drybulk: 'Dry Bulk', crgo_logpole: 'Logs, Poles, Beams, Lumber', crgo_motoveh: 'Motor Vehicles',
  crgo_drivetow: 'Drive Away or Towaway', crgo_household: 'Household Goods', crgo_intermodal: 'Intermodal Containers', crgo_livestock: 'Livestock',
  crgo_grainfeed: 'Grain, Feed, Hay', crgo_produce: 'Fresh Produce', crgo_beverages: 'Beverages', crgo_oilfield: 'Oilfield Equipment',
  crgo_garbage: 'Garbage, Refuse, Trash', crgo_passengers: 'Passengers',
};
/** Minimums for a city x cargo post (see the header). Same idea as CITY_PAGE_MIN for a city hub, at list scale. */
export const CITY_CARGO_MIN = { carriers: 100, inspected: 15, insp: 300, rated: 7 }; // owner 2026-12-16: the tighter bar, about 1,500 posts
const thin = (it, R) => it.carriers < CITY_CARGO_MIN.carriers || it.rows.filter((r) => r[R.vi] + r[R.di] > 0).length < CITY_CARGO_MIN.inspected
  || it.rows.reduce((a, r) => a + r[R.vi] + r[R.di], 0) < CITY_CARGO_MIN.insp || it.rows.filter((r) => r[R.vi] >= 5).length < CITY_CARGO_MIN.rated;
export const cityCargoSlug = (k) => `cargo-${k}`;

export function createCityCargo(h) {
  const { R, MIN_ROWS, DUP_OVERLAP, RANK_ROWS, DATA, meta, NAT, YEAR, BUILT, cut, fine, nice, esc, int, pct, plural, list3, noDash, rate, combined,
    rowSum, ordinal, longDate, placeName, table, columns, page, section, prose, article, itemList, advice, band, LINK, OOS_NOTE, asOf,
    cityPagePath, rankingPagePath, statePagePath, STATES_HUB } = h;
  const read = (f) => parseNoAddress(fs.readFileSync(f, 'utf8'));
  const CARGO = Object.fromEntries(meta.cargo.map((k) => [k.slug, k]));
  const path_ = cityCargoPagePath;
  const bundles = new Map();
  const bundle = (st, name) => {
    const f = path.join(DATA, 'cities', st, `${name}.json`);
    if (!bundles.has(f)) bundles.set(f, fs.existsSync(f) ? read(f) : null);
    return bundles.get(f);
  };
  const overlap = (a, b) => { const s = new Set(a.map((r) => r[R.dot])); let n = 0; for (const r of b) if (s.has(r[R.dot])) n++; return n / Math.min(s.size, b.length); };
  const title = (k, c, st) => `${CITY_CARGO_TITLE[k] || `${CARGO[k]?.label || k} companies`} in ${nice(c.name)}, ${st}`;

  /** Every cargo list of one city (hub-page cities only), resolved to rows, biggest first. */
  function candidates(st, c) {
    const full = c.cargoFile ? cityWithCargo(c, bundle(st, c.cargoFile)) : c;
    const pool = [...(full.biggest || []), ...(full.cargoRows || [])];
    return (full.cargo || []).filter((k) => k.idx).map((k) => {
      const all = k.idx.map((i) => pool[i]).filter((r) => r && fine(r));
      return { k: k.slug, label: k.label, carriers: k.carriers, ranked: k.ranked, all, rows: all.slice(0, RANK_ROWS) };
    });
  }

  /**
   * Pick the posts of one state. cities: [[city, keptCityLists]] (hub-page cities), stateLists: the state's
   * kept list posts. Returns Map city slug -> [items], and sets st-level lookups for links.
   */
  function pick(st, cities, stateLists) {
    const stateBy = Object.fromEntries(stateLists.map((l) => [l.slug, l]));
    const out = new Map();
    for (const [c, keep] of cities) {
      const big = keep.find((l) => l.slug === 'biggest');
      const kept = [];
      const order = candidates(st, c).sort((a, b) => (a.k === 'general-freight') - (b.k === 'general-freight') || b.carriers - a.carriers);
      for (const it of order) {
        if (it.rows.length < MIN_ROWS) { cut.cityCargoShort++; continue; }
        if (thin(it, R)) { cut.cityCargoThin++; continue; }
        if (big && overlap(big.rows, it.rows) >= DUP_OVERLAP) { cut.cityCargoDupCity++; continue; }
        if (kept.some((x) => overlap(x.rows, it.rows) >= DUP_OVERLAP)) { cut.cityCargoDupCargo++; continue; }
        const sl = stateBy[cityCargoSlug(it.k)];
        if (sl && overlap(sl.rows, it.rows) >= DUP_OVERLAP) { cut.cityCargoDupState++; continue; }
        it.title = title(it.k, c, st);
        it.path = path_(st, c.slug, it.k);
        kept.push(it);
      }
      if (kept.length) out.set(c.slug, kept);
    }
    return out;
  }

  /** "Reefer companies by city" block for the state's cargo list post, or ''. */
  function stateBlock(st, k, picked, cities) {
    const items = cities.map((c) => [c, (picked.get(c.slug) || []).find((x) => x.k === k)]).filter(([, x]) => x)
      .sort((a, b) => b[1].carriers - a[1].carriers);
    if (!items.length) return '';
    const noun = CITY_CARGO_TITLE[k] || 'Companies';
    return section(`Which ${esc(placeName(st))} cities have the most ${esc(noun[0].toLowerCase() + noun.slice(1))}?`, `<ul class="linklist">${items.map(([c, x]) => `<li><a href="${x.path}">${esc(nice(c.name))} <span>${int(x.carriers)}</span></a></li>`).join('')}</ul>`, 'by-city');
  }

  /** Cargo-specific advice, chosen by the cargo family and the list's own numbers. */
  function cargoAdvice(it, ctx) {
    const { k, rows } = it;
    const C = esc(ctx.city), Wn = esc(ctx.where);
    const lv = rate(rowSum(rows).vo, rowSum(rows).vi), cv = placeRate(ctx.sum.vo, ctx.sum.vi);
    const b = band(lv, cv);
    const cond = rows.filter((r) => r[R.rating] === 'C').length, unsat = rows.filter((r) => r[R.rating] === 'U').length;
    const rated = rows.filter((r) => r[R.rating]).length;
    const few = rows.filter((r) => r[R.vi] < 5).length;
    const gen = [
      `These are ${C} carriers that told FMCSA they haul ${esc(HAULS[k] || it.label.toLowerCase())}. The census has no equipment field, so the list says what a company hauls on paper, not which trailers it runs.`,
      ctx.shareCity != null && ctx.shareState != null ? (ctx.shareCity >= ctx.shareState * 1.25 ? `This kind of freight is more common here than across ${Wn}: ${pct(ctx.shareCity)} of ${C} carriers against ${pct(ctx.shareState)} statewide.`
        : ctx.shareCity <= ctx.shareState * 0.8 ? `This kind of freight is less common here than across ${Wn}: ${pct(ctx.shareCity)} of ${C} carriers against ${pct(ctx.shareState)} statewide.`
          : `About as many ${C} carriers haul this as across ${Wn} (${pct(ctx.shareCity)} here, ${pct(ctx.shareState)} statewide).`) : '',
    ];
    const drv = [];
    drv.push({
      'much-lower': `The fleets listed had their trucks put out of service in ${pct(lv)} of vehicle inspections, well under the ${C} figure of ${pct(cv)}.`,
      lower: `The fleets listed did a little better at roadside checks than ${C} carriers overall (${pct(lv)} of vehicle inspections out of service, against ${pct(cv)}).`,
      same: `The fleets listed are close to the ${C} vehicle out-of-service rate (${pct(lv)} against ${pct(cv)}).`,
      higher: `The fleets listed had trucks put out of service a little more often than ${C} carriers overall (${pct(lv)} against ${pct(cv)}), so compare their own rates.`,
      'much-higher': `The fleets listed had trucks put out of service well above the ${C} figure (${pct(lv)} against ${pct(cv)}): ask about maintenance before you sign.`,
      none: 'Too few of these fleets have inspections for a group rate, so read each record yourself.',
    }[b]);
    if (few) drv.push(`${plural(few, 'fleet')} on the list ${few === 1 ? 'has' : 'have'} fewer than 5 vehicle inspections, too few for a rate.`);
    const endorse = { hazmat: 'Hauling placarded hazmat needs the H endorsement on your CDL (X if it is also a tanker).', tanker: 'Pulling a tank of liquid or gas needs the N endorsement on your CDL (X with hazmat).',
      passengers: 'Driving a bus needs the P endorsement on your CDL, and a school bus the S endorsement as well.', livestock: 'Livestock loads cannot wait, so ask how the company plans hours around them.',
      reefer: 'Reefer loads run on appointment times and temperature checks; ask how detention and reefer fuel are handled.', flatbed: 'Flatbed work means securing your own loads; ask what straps, chains and tarps the company supplies.' };
    if (endorse[k]) drv.push(endorse[k]);
    drv.push(`Before you accept an offer, run the USDOT number through our ${LINK.offer}.`);
    const shp = [];
    const ask = { reefer: 'For a reefer load, ask for the unit\'s temperature record and who pays if the load is rejected for temperature.',
      produce: 'For produce, ask for the unit\'s temperature record and how the carrier handles a load rejected at delivery.',
      movers: 'For a move across state lines, the mover must give you FMCSA\'s booklet "Your Rights and Responsibilities When You Move" and a written estimate; check its household goods authority on the live record.',
      hazmat: 'For hazmat, check that the carrier\'s record shows hazmat operations and that its insurance covers the material you ship.',
      tanker: 'For tank loads, ask about tank wash records between products and that its insurance covers the commodity.',
      passengers: 'Booking a bus or charter? Check that its passenger authority is active on the live record before you pay.',
      'car-haulers': 'For vehicles, ask for cargo insurance that covers the value of the cars on the load.',
      intermodal: 'For containers, ask whether the carrier has the port and rail-yard access your load needs.' };
    shp.push(ask[k] || 'Check that the carrier lists your kind of freight on its record and that its cargo insurance covers it.');
    if (cond || unsat) shp.push(`${list3([cond && `${plural(cond, 'carrier')} on this list ${cond === 1 ? 'has' : 'have'} a Conditional rating`, unsat && `${plural(unsat, 'carrier')} ${unsat === 1 ? 'has' : 'have'} an Unsatisfactory rating`].filter(Boolean))} (${LINK.rating}).`);
    else if (!rated) shp.push('None of these carriers has an FMCSA safety rating, which is normal: FMCSA only rates the carriers it reviews.');
    shp.push(`Crash counts do not show fault. Confirm active ${LINK.authority} and insurance on the live FMCSA record, or ${LINK.compare} side by side.`);
    return advice(gen, drv, shp);
  }

  /** One post. ctx: { st, c, cityItems (this city's kept cargo posts), peers (hub cities with this cargo), stateList, safestPath, hubName } */
  function post(it, ctx) {
    const { st, c } = ctx;
    const city = nice(c.name), where = placeName(st), C = esc(city), W = esc(where);
    const sum = c.summary, s = ctx.stateSum;
    const p = it.path, t = it.title, rows = it.rows, k = it.k;
    const listed = rowSum(rows);
    const lc = combined(listed), cc = placeCombined(sum), sc = placeCombined(s), nc = (NAT.vehicleOos + NAT.driverOos) / (NAT.vehicleInsp + NAT.driverInsp);
    const stateN = ctx.stateCargo?.carriers || 0;
    const shareCity = sum.carriers ? it.carriers / sum.carriers : null, shareState = s.carriers && stateN ? stateN / s.carriers : null;
    const hauls = esc(HAULS[k] || it.label.toLowerCase());
    const top = rows.slice(0, 3).map((r) => esc(nice(r[R.name])));
    const answer = `${int(it.carriers)} ${C} carriers say they haul ${hauls}. The biggest are ${list3(top)}${lc != null ? `, and together the ${rows.length} fleets listed had ${pct(lc)} of their roadside checks end out of service, against ${pct(cc ?? nc)} for ${cc != null ? `all ${C} carriers` : 'the nation'}` : ''}.`;
    const ps = [];
    ps.push(`That is ${pct(shareCity)} of the ${int(sum.carriers)} active carriers based in ${C}${shareState != null ? `, against ${pct(shareState)} across ${W}` : ''}.${stateN ? ` ${C} is home to ${pct(it.carriers / stateN)} of the ${int(stateN)} ${W} carriers that haul this.` : ''}`);
    const pos = ctx.peers.findIndex((x) => x.c.slug === c.slug) + 1;
    if (pos && ctx.peers.length >= 3) ps.push(`Of the ${ctx.peers.length} ${W} cities with a page here and at least 20 such carriers, ${C} has the ${pos === 1 ? 'most' : `${ordinal(pos)} most`}${pos === 1 ? '' : `; <a href="${ctx.peers[0].x ? ctx.peers[0].x.path : cityPagePath(st, ctx.peers[0].c.slug)}">${esc(nice(ctx.peers[0].c.name))}</a> has the most (${int(ctx.peers[0].n)})`}.`);
    const pu = rows.reduce((a, r) => a + r[R.pu], 0);
    ps.push(`${it.ranked < it.carriers ? `${int(it.ranked)} of them report a truck count we can rank by. ` : ''}The ${rows.length} biggest listed below run ${int(pu)} trucks between them, from ${int(rows[0][R.pu])} down to ${int(rows[rows.length - 1][R.pu])}.${lc != null ? ` Their combined out-of-service rate of ${pct(lc)} compares with ${cc != null ? `${pct(cc)} for all ${C} carriers, ` : ''}${sc != null ? `${pct(sc)} for ${W} and ` : ''}${pct(nc)} nationally.` : ''}`);
    if (listed.vi === 0 && listed.di === 0) ps.push('None of the fleets listed was inspected in the last 24 months.');
    const crashes = rows.reduce((a, r) => a + r[R.crashes], 0);
    ps.push(crashes ? `They were in ${plural(crashes, 'reportable crash', 'reportable crashes')} in 24 months. Crash reports do not show who was at fault.` : 'None of them had a reportable crash in 24 months.');
    const fields = CARGO[k]?.hazmat ? 'the hazmat flag on its FMCSA census record' : `the MCS-150 cargo ${(CARGO[k]?.fields || []).length > 1 ? 'boxes' : 'box'} ${list3((CARGO[k]?.fields || []).map((f) => `"${BOX[f] || f}"`)).replace(/ and "/, ' or "')}`;
    const how = `Active carriers based in ${C} that tick ${esc(fields)}, ranked by power units (trucks and tractors) they report. Carriers tick these boxes themselves and can tick several, so one company can appear in more than one cargo list. Sizes that cannot be real (more than 20 trucks per driver, or 1,000+ trucks never inspected) and carriers reporting no trucks are left out. <a href="/about/">The full method</a>.`;
    // City comparison: hub-page cities of the state with this cargo, biggest first (top 10 + this one), and the state.
    const cmp = ctx.peers.slice(0, 10);
    if (!cmp.some((x) => x.c.slug === c.slug)) cmp.push(ctx.peers.find((x) => x.c.slug === c.slug));
    const cmpRows = cmp.filter(Boolean).map((x) => `<tr><td class="name">${x.c.slug === c.slug ? `<b>${esc(nice(x.c.name))}</b>` : `<a href="${x.x ? x.x.path : cityPagePath(st, x.c.slug)}">${esc(nice(x.c.name))}</a>`}</td><td>${int(x.n)}</td><td>${pct(x.n / x.c.summary.carriers)}</td><td>${int(x.c.summary.carriers)}</td></tr>`).join('\n');
    const stateRow = stateN ? `\n<tr data-pin><td class="name"><a href="${statePagePath(st)}">${W}</a></td><td>${int(stateN)}</td><td>${pct(shareState)}</td><td>${int(s.carriers)}</td></tr>` : '';
    const cmpHtml = ctx.peers.length >= 3 ? section(`Which ${W} cities have the most ${esc(lowerNoun(k))}?`, `<p class="muted">Cities with a page here and at least 20 carriers that haul ${hauls}. One carrier can haul several kinds of freight.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(`${where} cities by carriers hauling ${HAULS[k] || k}`)}</caption><thead><tr><th class="l">City</th><th>Carriers hauling this</th><th>Share of the city</th><th>All carriers</th></tr></thead><tbody>\n${cmpRows}${stateRow}\n</tbody></table></div></div>`, 'cities') : '';
    const others = ctx.cityItems.filter((x) => x.k !== k);
    const more = [
      `<li><a href="${cityPagePath(st, c.slug)}">Trucking companies in ${C}, ${st}</a></li>`,
      ctx.safestPath ? `<li><a href="${ctx.safestPath}">Safest trucking companies in ${C}, ${st}</a></li>` : '',
      ctx.stateList ? `<li><a href="${rankingPagePath(st, ctx.stateList.slug)}">${esc(ctx.stateList.title)}</a></li>` : '',
      ...others.map((x) => `<li><a href="${x.path}">${esc(x.title)} <span>${int(x.carriers)}</span></a></li>`),
    ].join('');
    const body = `${prose(ps)}
${section(`Which are the biggest ${esc(lowerNoun(k))} in ${C}?`, table(rows, columns('cargo', c.cols, { city: false }), t) + OOS_NOTE.replace('muted', 'muted tbl-foot') + `<p class="tbl-foot"><a href="/city/?st=${st}&amp;city=${c.slug}&amp;cargo=${k}&amp;live=1">Sort and filter all ${int(it.ranked)} ranked ${C} carriers hauling this</a></p>`, 'list')}
${cmpHtml}
${section('How were they picked?', `<p>${how}</p>`)}
${cargoAdvice(it, { city, where, sum, shareCity, shareState })}
${section(`More lists for ${C}`, `<ul class="linklist lists-one-col">${more}</ul>`, 'more')}`;
    const r1 = rows[0];
    const lv = rate(listed.vo, listed.vi);
    const faq = [
      [`How many ${lowerNoun(k)} are in ${city}, ${st}?`, `${int(it.carriers)} active carriers based in ${C} list ${hauls} as cargo with FMCSA, as of ${esc(longDate(BUILT))}. That is ${pct(shareCity)} of all ${C} carriers.`],
      [`What is the biggest ${singular(k)} in ${city}?`, `${esc(nice(r1[R.name]))} (USDOT ${r1[R.dot]}), with ${int(r1[R.pu])} trucks reported. Truck counts are self-reported on the MCS-150.`],
      lv != null ? [`How often are their trucks put out of service?`, `The ${rows.length} fleets listed had ${pct(lv)} of ${int(listed.vi)} vehicle inspections end out of service in 24 months, against ${cv(sum) != null ? `${pct(cv(sum))} for all ${C} carriers and ` : ''}${pct(NAT.vehicleOosRate)} nationally.`] : null,
      ctx.peers.length >= 3 ? [`Which ${where} city has the most of them?`, `${esc(nice(ctx.peers[0].c.name))}, with ${int(ctx.peers[0].n)} carriers that haul ${hauls}, among the ${ctx.peers.length} ${W} cities with a page here.`] : null,
      ['Do crash counts show who was at fault?', 'No. Crash reports count every reportable crash and do not say who caused it.'],
    ].filter(Boolean);
    const desc = noDash(`${t} (${YEAR}): ${int(it.carriers)} carriers haul ${HAULS[k] || k}, ${pct(shareCity)} of the city. The ${rows.length} biggest${lc != null ? `, ${pct(lc)} of their inspections out of service vs ${pct(cc ?? nc)} for ${cc != null ? city : 'the US'}` : ''}. FMCSA data.`);
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: asOf,
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], [city, cityPagePath(st, c.slug)], [CITY_CARGO_TITLE[k] || it.label]], body, nav: 'ranking', faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), itemList(t, rows)] });
  }
  const cv = (x) => placeRate(x.vo, x.vi); // a city's own rate: place minimum (assets/js/place-rate.js)
  const singular = (k) => lowerNoun(k).replace(/companies$/, 'company').replace(/haulers$/, 'hauler');
  const lowerNoun = (k) => { const n = CITY_CARGO_TITLE[k] || 'companies'; return n[0].toLowerCase() + n.slice(1); };

  /** Peers for one cargo family: hub-page cities of the state with that cargo list, most carriers first. */
  function peersOf(k, cities, picked) {
    return cities.map((c) => {
      const e = (c.cargo || []).find((x) => x.slug === k);
      return e ? { c, n: e.carriers, x: (picked.get(c.slug) || []).find((y) => y.k === k) || null } : null;
    }).filter(Boolean).sort((a, b) => b.n - a.n || a.c.slug.localeCompare(b.c.slug));
  }

  return { pick, post, stateBlock, peersOf, path: path_ };
}
