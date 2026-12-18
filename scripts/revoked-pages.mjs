// Authority that went inactive this week (ROADMAP #21): the national post /us/revoked-this-week/ and the
// state posts /state/<st>/revoked-this-week/, built by scripts/build-pages.mjs with its own helpers (page,
// section, advice, article, ...), passed in as `h`, so these posts look and check like every other post.
// Data: the release's states/<ST>-revoked.json (every place) and states/US-revoked-week*.json (national),
// written by build-data.mjs from FMCSA's Motus Complete AuthHist joined to each place's census by USDOT.
// Rules: a state post needs MIN_ROWS companies and a state hub; places below it get a section on the
// national post (#st-<st>) and a line on their hub. Wording: the dated status and FMCSA's reason as
// published, nothing about why beyond that reason (CLAUDE.md non-negotiables). Older releases without
// the files: no post, no link.
import fs from 'node:fs';
import path from 'node:path';
import { revokedHead, revokedRow, reasonShort, reasonKind, isBrokerType } from '../assets/js/revoked-week.js';
import { revokedPagePath } from '../assets/js/paths.js';
import { sourceText } from '../assets/js/source.js';

export const REVOKED_US_PATH = revokedPagePath('US');
const US_SHOW = 100;      // newest companies pre-rendered on the national post; the rest load on demand
const RATE_MIN = 1000;    // carriers, for "per 1,000 carriers" (tiny territories would swing it)
const BIG = 10;           // trucks, for "runs 10 or more trucks"
const reports = (k) => (k === 1 ? 'reports' : 'report');

/** YYYYMMDD + n days, through a real calendar (20261130 + 1 = 20261201). */
const addDays = (d, n) => { const s = String(d); const t = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) + n)); return t.toISOString().slice(0, 10).replace(/-/g, ''); };

export function revokedPosts(h) {
  const { DATA, states, meta, read, esc, nice, int, pct, plural, list3, ordinal, longDate, isoDay, placeName, page, section, prose, advice,
    article, itemList, ORIGIN, carrierUrl, statePagePath, cityPagePath, slugify, STATES_HUB, statePagesBuilt, hubNames, statePages, MIN_ROWS, cut, LINK, noDash } = h;
  const REV = {}; // st -> { n, ix, rows }
  for (const st of states) {
    const f = path.join(DATA, 'states', `${st}-revoked.json`);
    if (!fs.existsSync(f)) continue;
    const n = read(f);
    REV[st] = { n, ix: Object.fromEntries(n.cols.map((c, i) => [c, i])), rows: n.rows };
  }
  const usFile = path.join(DATA, 'states', 'US-revoked-week.json');
  const usHead = fs.existsSync(usFile) ? read(usFile) : null;
  const US = !!usHead && states.every((st) => REV[st]) && new Set(states.map((st) => `${REV[st].n.asOf} ${REV[st].n.from}`)).size === 1
    && usHead.asOf === REV[states[0]].n.asOf;
  const has = (st) => !!REV[st] && REV[st].rows.length >= MIN_ROWS && statePagesBuilt.has(st);
  for (const st of states) if (REV[st] && statePagesBuilt.has(st) && REV[st].rows.length < MIN_ROWS) cut.revokedThin++;
  const count = (st) => REV[st]?.rows.length || 0;
  const carriersOf = Object.fromEntries(meta.states.map((x) => [x.st, x.carriers]));
  const US_CARRIERS = meta.states.reduce((a, s) => a + s.carriers, 0);
  const per1k = (st) => (carriersOf[st] >= RATE_MIN ? count(st) / carriersOf[st] * 1000 : null);
  const rankOf = (st) => 1 + states.filter((x) => count(x) > count(st)).length;
  const anchor = (st) => `st-${st.toLowerCase()}`;
  const H = { esc, nice, int };
  const tableOf = (caption, items, state, reasons) => `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr>${revokedHead(state)}</tr></thead><tbody>\n${items.map(([st, r]) => revokedRow(r, REV[st].ix, st, reasons, H, state)).join('\n')}\n</tbody></table></div></div>`;
  const title = (where) => `Trucking authority revoked or inactive in ${where} this week`;
  const titleUs = 'Trucking authority revoked or inactive in the U.S. this week';

  /** Figures for a set of [st, row] items (one file's reasons, shared by every place of a release). */
  function facts(items, reasons) {
    const auths = items.flatMap(([st, r]) => r[REV[st].ix.auth]);
    const kinds = { involuntary: 0, voluntary: 0, other: 0 };
    const byCompanyKind = { involuntary: 0, voluntary: 0, other: 0 };
    for (const [st, r] of items) {
      const ks = new Set(r[REV[st].ix.auth].map((a) => reasonKind(reasons[a[3]])));
      for (const k of ks) byCompanyKind[k]++;
    }
    for (const a of auths) kinds[reasonKind(reasons[a[3]])]++;
    const byReason = new Map();
    for (const a of auths) byReason.set(a[3], (byReason.get(a[3]) || 0) + 1);
    const reasonRows = [...byReason].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    const byShort = new Map();
    for (const a of auths) { const s = reasonShort(reasons[a[3]]); byShort.set(s, (byShort.get(s) || 0) + 1); }
    const shortRows = [...byShort].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const insurance = auths.filter((a) => /insurance/i.test(reasons[a[3]])).length;
    const pu = (st, r) => r[REV[st].ix.powerUnits];
    const solo = items.filter(([st, r]) => pu(st, r) != null && pu(st, r) <= 1).length;
    const big = items.filter(([st, r]) => pu(st, r) != null && pu(st, r) >= BIG).length;
    const brokerOnly = items.filter(([st, r]) => r[REV[st].ix.auth].every((a) => isBrokerType(a[1]))).length;
    const byCity = new Map();
    for (const [st, r] of items) { const c = r[REV[st].ix.city]; if (c) { const k = `${st}|${c}`; byCity.set(k, (byCity.get(k) || 0) + 1); } }
    const cities = [...byCity].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, c]) => { const [st, city] = k.split('|'); return { st, city, c }; });
    const latest = items.reduce((m, [st, r]) => (r[REV[st].ix.date] > m ? r[REV[st].ix.date] : m), '');
    return { n: items.length, auths: auths.length, kinds, byCompanyKind, reasonRows, shortRows, insurance, solo, big, brokerOnly, cities, latest };
  }
  const cityPages = () => new Set(states.flatMap((st) => (statePages[st]?.cities || []).map((c) => cityPagePath(st, c.slug))));
  const cityName = (x, pages, withSt) => { const cp = cityPagePath(x.st, slugify(x.city)); const label = `${esc(nice(x.city))}${withSt ? `, ${x.st}` : ''}`; return pages.has(cp) ? `<a href="${cp}">${label}</a>` : label; };
  const reasonTable = (f, reasons, caption) => `<p class="muted">Each authority counts once (a company can hold more than one). The reason is FMCSA's own text, as published in its authority history; where it named the person who filed something, that name is left out.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">${esc(caption)}</caption><thead><tr><th class="l">In short</th><th>Authorities</th><th>Share</th><th class="l">Reason as published by FMCSA</th></tr></thead><tbody>\n${f.reasonRows.map(([i, k]) => `<tr><td class="l">${esc(reasonShort(reasons[i]))}</td><td>${int(k)}</td><td>${pct(k / f.auths)}</td><td class="l new-cargo"><small>${esc(reasons[i])}</small></td></tr>`).join('\n')}\n</tbody></table></div></div>`;
  const kindShort = (f) => list3([
    f.byCompanyKind.involuntary ? `${int(f.byCompanyKind.involuntary)} by FMCSA action` : '',
    f.byCompanyKind.voluntary ? `${int(f.byCompanyKind.voluntary)} by voluntary suspension` : '',
    f.byCompanyKind.other ? `${int(f.byCompanyKind.other)} for another reason` : '',
  ].filter(Boolean));
  const kindLine = (f) => list3([
    f.byCompanyKind.involuntary ? `${int(f.byCompanyKind.involuntary)} by FMCSA action (involuntary suspension, revocation or inactivation)` : '',
    f.byCompanyKind.voluntary ? `${int(f.byCompanyKind.voluntary)} by voluntary suspension` : '',
    f.byCompanyKind.other ? `${int(f.byCompanyKind.other)} for another reason FMCSA recorded` : '',
  ].filter(Boolean));
  const topReason = (f) => (f.shortRows.length ? `The most common reason FMCSA recorded was ${esc(f.shortRows[0][0].toLowerCase())} (${plural(f.shortRows[0][1], 'authority', 'authorities')})${f.shortRows[1] ? `, then ${esc(f.shortRows[1][0].toLowerCase())} (${int(f.shortRows[1][1])})` : ''}.` : '');

  function revAdvice(where, f, reasons) {
    const gen = [`An inactive authority is a dated status in FMCSA's records, not a verdict on the company. Operating authority is what FMCSA requires before a company may haul regulated freight or passengers across state lines for pay, or broker it (${LINK.authority}).`];
    const insTop = f.reasonRows.find(([i]) => /insurance/i.test(reasons[i]));
    const insEx = insTop ? `, for example “${esc(reasons[insTop[0]])}”` : '';
    if (f.insurance && f.insurance / f.auths >= 0.5) gen.push(`Most of this week's changes in ${esc(where)} (${int(f.insurance)} of ${int(f.auths)} authorities) name insurance in FMCSA's reason${insEx}.`);
    else if (f.insurance) gen.push(`${int(f.insurance)} of the ${int(f.auths)} authorities name insurance in FMCSA's reason${insEx}.`);
    if (f.byCompanyKind.voluntary) gen.push(`${plural(f.byCompanyKind.voluntary, 'company', 'companies')} had a voluntary suspension.`);
    gen.push('A status can change back once the missing filing is in place and FMCSA reinstates the authority, so use this list as a dated starting point, not as today\'s status.');
    const drv = [];
    drv.push(f.big ? `${plural(f.big, 'company', 'companies')} on this list ${reports(f.big)} ${BIG} or more trucks, and ${int(f.solo)} ${reports(f.solo)} one truck or none.` : `None of these companies reports ${BIG} or more trucks; ${int(f.solo)} ${reports(f.solo)} one truck or none.`);
    drv.push('If you drive for or lease onto a company listed here, ask whether its authority is active again before you take an interstate load for pay under it, and check it yourself.');
    drv.push(`Our ${LINK.offer} looks up any USDOT number.`);
    const shp = ['Confirm a carrier\'s or broker\'s authority is active on the day you book, on its live FMCSA record, not from a weekly list: FMCSA updates statuses every day.'];
    if (f.brokerOnly) shp.push(`${plural(f.brokerOnly, 'company', 'companies')} here held only broker or freight forwarder authority, which is the registration to arrange interstate loads, not to haul them.`);
    if (f.insurance) shp.push('Where the reason names insurance, ask the company for a current certificate and check that the insurance shows on its FMCSA record.');
    return advice(gen, drv, shp);
  }

  // Visible source lines say only "FMCSA data" with the date (owner, 2026-12-16); the dataset names are on /about/#revoked.
  const srcFor = (reasonsNote = true) => `<p class="src">${esc(sourceText(longDate(meta.builtAt.slice(0, 10))))} Each status change, its date and FMCSA's reason come from FMCSA's authority history${reasonsNote ? ' (where a reason names the person who filed something, that name is left out; internal ticket numbers are dropped)' : ''}; names, cities and trucks from FMCSA's company census, which each company reports itself. FMCSA labels its authority history a validation copy, not an official production publication. Statuses change daily: confirm a company's live record on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a> before you rely on it.</p>`;
  // Owner decision 2026-12-16: only companies in FMCSA's census of active carriers are counted (and listed);
  // the data build leaves the others out of every total, and the method line says so.
  const intro = (n) => `<p class="src">Status changes dated ${esc(longDate(addDays(n.from, 1)))} to ${esc(longDate(n.asOf))}. Counts cover companies in FMCSA's census of active carriers. ${esc(sourceText(longDate(meta.builtAt.slice(0, 10))))} <a href="/about/#revoked">How we build this list</a>.</p>`;
  const dates = (n, latest) => {
    const lastmod = isoDay(latest && latest <= n.asOf ? latest : n.asOf);
    const start = isoDay(addDays(n.from, 1));
    return { lastmod, published: start <= lastmod ? start : lastmod };
  };
  const faqWhat = (where, f) => [`Does an inactive authority mean ${where === 'the U.S.' ? 'a' : 'the'} company did something wrong?`, `This list gives the status and the reason as FMCSA published them, nothing more. ${f.byCompanyKind.voluntary ? `${plural(f.byCompanyKind.voluntary, 'company', 'companies')} had a voluntary suspension. ` : ''}${f.insurance ? `For ${plural(f.insurance, 'authority', 'authorities')}, FMCSA's reason names insurance.` : ''} We do not add reasons of our own.`];
  const faqHaul = ['Can a company with an inactive authority still haul freight across state lines for pay?', 'Not under that authority. Operating authority is what FMCSA requires to haul regulated freight or passengers across state lines for pay, or to broker it. FMCSA can reinstate it, so check the live status before you decide anything.'];
  const faqCheck = (n) => ['How can I check a company\'s authority today?', `Look up its USDOT or MC number on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a>. This list covers status changes dated ${esc(longDate(addDays(n.from, 1)))} to ${esc(longDate(n.asOf))}, and FMCSA updates statuses daily.`];

  function statePost(st) {
    if (!has(st)) return null;
    const { n, rows } = REV[st];
    const where = placeName(st), W = esc(where), p = revokedPagePath(st), t = title(where);
    const items = rows.map((r) => [st, r]);
    const f = facts(items, n.reasons);
    const pages = cityPages();
    const dateTo = esc(longDate(n.asOf));
    const answer = `${plural(f.n, 'trucking or bus company', 'trucking and bus companies')} based in ${W} had an FMCSA operating authority go inactive in the 7 days to ${dateTo}: ${kindShort(f)}.`;
    const rate = per1k(st), usRate = US ? usHead.total / US_CARRIERS * 1000 : null;
    const ps = [
      `${topReason(f)} ${f.brokerOnly ? `${int(f.brokerOnly)} of the companies held only broker or freight forwarder authority.` : ''}`,
      `${int(f.solo)} ${reports(f.solo)} one truck or none and ${int(f.big)} ${reports(f.big)} ${BIG} or more.${f.cities.length ? ` Most were based in ${list3(f.cities.slice(0, 3).map((x) => `${cityName(x, pages, false)} (${int(x.c)})`))}.` : ''}`,
      US ? `That is the ${rankOf(st) === 1 ? 'most' : `${ordinal(rankOf(st))} most`} of the ${states.length} states and territories this week${rate != null ? `, ${rate.toFixed(2)} for every 1,000 active carriers based in ${W} against ${usRate.toFixed(2)} nationally` : ''}. <a href="${REVOKED_US_PATH}">See every state.</a>` : '',
      'Statuses change daily, and some of these companies may have been reinstated since. The list states what FMCSA recorded and when, not why beyond FMCSA\'s reason.',
    ];
    const body = `${prose(ps)}
${section(`Which ${W} companies had an authority go inactive this week?`, `<p class="muted">All ${int(f.n)}, newest first. Effective is the date of FMCSA's status change. Trucks are self-reported.</p>${tableOf(t, items, false, n.reasons)}`, 'list')}
${section('What reasons did FMCSA give?', reasonTable(f, n.reasons, `FMCSA's reasons, ${where}, this week`), 'reasons')}
${revAdvice(where, f, n.reasons)}
<p><a href="${statePagePath(st)}">${esc(hubNames[st] || where)}</a>${US ? `<br><a href="${REVOKED_US_PATH}">${esc(titleUs)}</a>` : ''}</p>`;
    const faq = [
      [`How many trucking companies in ${where} had their authority revoked or go inactive this week?`, `${int(f.n)} in the 7 days to ${dateTo}: ${kindLine(f)}.`],
      f.shortRows.length ? [`What was the most common reason in ${where}?`, `${esc(f.shortRows[0][0])}, for ${plural(f.shortRows[0][1], 'authority', 'authorities')} of ${int(f.auths)}, in FMCSA's own words: “${esc(n.reasons[f.reasonRows[0][0]])}”.`] : null,
      faqWhat(where, f), faqHaul, faqCheck(n),
    ].filter(Boolean);
    const desc = noDash(`${t}: ${f.n} companies had an FMCSA operating authority go inactive in the 7 days to ${longDate(n.asOf)}${f.shortRows.length ? `, most often ${f.shortRows[0][0].toLowerCase()}` : ''}. Dates and FMCSA's reasons.`);
    const { lastmod, published } = dates(n, f.latest);
    const html = page({ path: p, title: `${t} | DOTDecoded`, description: desc, h1: t, answer, intro: intro(n), src: srcFor(),
      crumbs: [['Home', '/'], ['States', STATES_HUB], [where, statePagePath(st)], ['Authority this week']], body, nav: 'state', faq,
      jsonld: [article(t, desc, p, lastmod, published), itemList(t, rows, (r) => `${ORIGIN}${carrierUrl(r[REV[st].ix.dot])}`, (r) => nice(r[REV[st].ix.name]))] });
    return { p, html, lastmod, title: t, n: f.n };
  }

  function usPost() {
    if (!US) return null;
    const n0 = usHead, reasons = n0.reasons, p = REVOKED_US_PATH, t = titleUs;
    const all = states.flatMap((st) => REV[st].rows.map((r) => [st, r]));
    const dIx = (x) => x[1][REV[x[0]].ix.date];
    all.sort((a, b) => (dIx(a) < dIx(b) ? 1 : dIx(a) > dIx(b) ? -1 : 0)); // stable: place order, then the place's own order (as the data file)
    const f = facts(all, reasons);
    const total = f.n;
    const ranked = [...states].sort((a, b) => count(b) - count(a) || placeName(a).localeCompare(placeName(b)));
    const withAny = ranked.filter((st) => count(st) > 0), posts = ranked.filter(has);
    const thin = withAny.filter((st) => !has(st)), none = ranked.filter((st) => !count(st));
    const href = (st) => (has(st) ? revokedPagePath(st) : count(st) ? `${p}#${anchor(st)}` : statePagesBuilt.has(st) ? statePagePath(st) : null);
    const placeA = (st) => (href(st) ? `<a href="${href(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
    const dateTo = esc(longDate(n0.asOf));
    const top3 = withAny.slice(0, 3);
    const rateBy = ranked.filter((st) => per1k(st) != null && count(st) > 0).sort((a, b) => per1k(b) - per1k(a));
    const usRate = total / US_CARRIERS * 1000;
    const pages = cityPages();
    const answer = `${plural(total, 'trucking or bus company', 'trucking and bus companies')} in ${int(withAny.length)} of ${states.length} states and territories had an FMCSA operating authority go inactive in the 7 days to ${dateTo}: ${kindShort(f)}.${top3.length ? ` ${placeA(top3[0])} had the most (${int(count(top3[0]))}).` : ''}`;
    const kindOf = (st, k) => REV[st].rows.filter((r) => r[REV[st].ix.auth].some((a) => reasonKind(reasons[a[3]]) === k)).length;
    const ps = [
      `${topReason(f)} ${f.brokerOnly ? `${int(f.brokerOnly)} of the companies held only broker or freight forwarder authority.` : ''} ${int(f.solo)} ${reports(f.solo)} one truck or none and ${int(f.big)} ${reports(f.big)} ${BIG} or more.`,
      top3.length >= 3 ? `${list3(top3.map((st) => `${placeA(st)} (${int(count(st))})`))} had the most.${rateBy.length ? ` For its size, ${placeA(rateBy[0])} had the most: ${per1k(rateBy[0]).toFixed(2)} for every 1,000 active carriers based there, against ${usRate.toFixed(2)} nationally.` : ''}${f.cities.length ? ` The city with the most was ${cityName(f.cities[0], pages, true)} with ${int(f.cities[0].c)}.` : ''}` : '',
      n0.sameDay ? `${plural(n0.sameDay, 'more authority', 'more authorities')} had both an inactive and an active status change dated the same day (most often a suspension and a reinstatement). FMCSA's history does not give the order within a day, so they are not counted.` : '',
      `${int(posts.length)} places had ${MIN_ROWS} or more and have a post of their own.${thin.length ? ` ${int(thin.length)} had fewer: <a href="${p}#small">their companies are listed below</a>.` : ''}${none.length ? ` ${int(none.length)} had none.` : ''} Statuses change daily, and some of these companies may have been reinstated since.`,
    ];
    const rankHead = '<th>#</th><th class="l">Place</th><th>Companies</th><th>Share of U.S.</th><th>Per 1,000 carriers</th><th>FMCSA action</th><th>Voluntary</th>';
    const rankRow = (st) => `<tr><td>${rankOf(st)}</td><td class="name">${placeA(st)}</td><td>${int(count(st))}</td><td>${total ? pct(count(st) / total) : 'n/a'}</td><td>${per1k(st) == null ? 'Too few' : per1k(st).toFixed(2)}</td><td>${int(kindOf(st, 'involuntary'))}</td><td>${int(kindOf(st, 'voluntary'))}</td></tr>`;
    const usRow = `<tr data-pin><td></td><td class="name">United States</td><td>${int(total)}</td><td>100%</td><td>${usRate.toFixed(2)}</td><td>${int(f.byCompanyKind.involuntary)}</td><td>${int(f.byCompanyKind.voluntary)}</td></tr>`;
    const rankTbl = `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Trucking authority inactive this week by state</caption><thead><tr>${rankHead}</tr></thead><tbody>\n${ranked.map(rankRow).join('\n')}\n${usRow}\n</tbody></table></div></div>`;
    const cities = f.cities.slice(0, 15);
    const cityTbl = cities.length ? `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Cities with the most companies whose authority went inactive this week</caption><thead><tr><th>#</th><th class="l">City</th><th>Companies</th></tr></thead><tbody>\n${cities.map((x, i) => `<tr><td>${i + 1}</td><td class="name">${cityName(x, pages, true)}</td><td>${int(x.c)}</td></tr>`).join('\n')}\n</tbody></table></div></div>` : '';
    const shown = all.slice(0, US_SHOW);
    const more = total - shown.length;
    const loader = more > 0 ? `<p class="tbl-foot"><button class="btn" type="button" id="revoked-all" data-total="${total}">Show all ${int(total)} companies</button></p>
<noscript><p class="muted">Every company is also listed on its state's post (linked in the table of places above) or below.</p></noscript>
<script type="module">const b=document.getElementById('revoked-all');b.addEventListener('click',()=>import('/assets/js/revoked-us.js').then((m)=>m.showAll(b)),{once:true})</script>` : '';
    const small = thin.length || none.length ? section(`Which places had fewer than ${MIN_ROWS}?`, `<p class="muted">Too few for a post of their own, so their companies are listed here, place by place.</p>${thin.map((st) => `<h3 id="${anchor(st)}">${esc(placeName(st))}: ${plural(count(st), 'company', 'companies')}</h3>${tableOf(`${title(placeName(st))}`, REV[st].rows.map((r) => [st, r]), false, reasons)}${statePagesBuilt.has(st) ? `<p class="tbl-foot"><a href="${statePagePath(st)}">${esc(hubNames[st] || placeName(st))}</a></p>` : ''}`).join('\n')}${none.length ? `<p>No authority went inactive this week: ${list3(none.map((st) => esc(placeName(st))))}.</p>` : ''}`, 'small') : '';
    const body = `${prose(ps)}
${section('Where did the most trucking authorities go inactive this week?', `<p class="muted">Every state and territory by companies with an authority that went inactive in the 7 days to ${dateTo}. Only companies in FMCSA's census of active carriers are counted. Per 1,000 carriers compares with the active carriers based there (places with ${int(RATE_MIN)} or more). FMCSA action: involuntary suspension, revocation or inactivation; voluntary: a voluntary suspension. A company with both counts in both.</p>${rankTbl}`, 'states')}
${cityTbl ? section('Which cities had the most?', cityTbl, 'cities') : ''}
${section('What reasons did FMCSA give?', reasonTable(f, reasons, 'FMCSA\'s reasons this week'), 'reasons')}
${section('Which companies had an authority go inactive this week?', `<p class="muted">${more > 0 ? `The newest ${int(shown.length)} of ${int(total)}, newest first.` : `All ${int(total)}, newest first.`} Effective is the date of FMCSA's status change. Trucks are self-reported.</p>${tableOf(t, shown, true, reasons)}${loader}`, 'all')}
${small}
${revAdvice('the U.S.', f, reasons)}
<p><a href="/">National facts</a><br><a href="${STATES_HUB}">Trucking companies by state</a></p>`;
    const faq = [
      ['How many trucking companies had their authority revoked or go inactive this week?', `${int(total)} in the ${states.length} states and territories, in the 7 days to ${dateTo}: ${kindLine(f)}. The count covers companies in FMCSA's census of active carriers.`],
      top3.length ? ['Which state had the most?', `${esc(placeName(top3[0]))}, with ${int(count(top3[0]))}${top3.length > 1 ? `, then ${list3(top3.slice(1).map((st) => `${esc(placeName(st))} (${int(count(st))})`))}` : ''}.`] : null,
      f.shortRows.length ? ['What was the most common reason?', `${esc(f.shortRows[0][0])}, for ${plural(f.shortRows[0][1], 'authority', 'authorities')} of ${int(f.auths)}, in FMCSA's own words: “${esc(reasons[f.reasonRows[0][0]])}”.`] : null,
      faqWhat('the U.S.', f), faqHaul, faqCheck(n0),
    ].filter(Boolean);
    const desc = noDash(`${t}: ${int(total)} companies had an FMCSA operating authority go inactive in the 7 days to ${longDate(n0.asOf)}, every state ranked${top3.length ? `, most in ${list3(top3.map((st) => `${placeName(st)} (${int(count(st))})`))}` : ''}.`);
    const { lastmod, published } = dates(n0, f.latest);
    const html = page({ path: p, title: `${t} | DOTDecoded`, description: desc, h1: t, answer, intro: intro(n0), src: srcFor(),
      crumbs: [['Home', '/'], ['States', STATES_HUB], ['Authority this week']], body, nav: 'state', faq,
      jsonld: [article(t, desc, p, lastmod, published), itemList('States with the most trucking authorities inactive this week', withAny, (st) => `${ORIGIN}${href(st)}`, (st) => placeName(st))] });
    return { p, html, lastmod, total };
  }

  /** The "Operating authority" links on a state hub: its own post and the national post (or its section there). */
  function hubLinks(st) {
    if (!REV[st]) return '';
    const k = count(st), items = [];
    if (has(st)) items.push(`<a href="${revokedPagePath(st)}">${esc(title(placeName(st)))} <span>${int(k)}</span></a>`);
    if (US) items.push(has(st) ? `<a href="${REVOKED_US_PATH}">${esc(titleUs)}</a>`
      : k ? `<a href="${REVOKED_US_PATH}#${anchor(st)}">${plural(k, 'company', 'companies')} had an authority go inactive this week</a>`
        : `<a href="${REVOKED_US_PATH}#small">No authority went inactive this week</a>`);
    return items.length ? `<h3>Operating authority</h3><ul class="linklist lists-one-col">${items.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
  }

  // For the state compare box on /states/: the place's count (null without its file) and its week.
  const countOf = (st) => (REV[st] ? count(st) : null);
  const weekOf = (st) => (REV[st] ? { from: REV[st].n.from, asOf: REV[st].n.asOf } : null);
  return { US, has, statePost, usPost, hubLinks, countOf, weekOf };
}
