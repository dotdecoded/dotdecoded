// "Fleets with their own CDL training" posts (ROADMAP #22, the book's "safest companies to start your career"):
// /us/company-cdl-training/ and /state/<st>/company-cdl-training/. Used by build-pages.mjs, which hands in its
// page helpers (h); this file only matches, picks and writes, so the shared build script changes little.
//
// What the data supports (checked 2026-12-16): FMCSA publishes no hiring data, so nothing here says a
// company hires new drivers or is "rookie-friendly". The fact used is FMCSA's own: a fleet registered on the
// Training Provider Registry to give entry-level driver training (ELDT), the training required before a
// first Class A or B CDL. Most such fleets train only their own people (private enrollment). The registry
// list has no USDOT number, so a provider is tied to a carrier by name only (scripts/trainers.mjs: exact
// name without company suffixes, one active carrier with that name, and a small fleet must be based in a
// state where the provider trains). Safety figures beside each fleet are the usual roadside inspection facts.
//
// Quality bar: a state post needs MIN_ROWS fleets with TRAIN_MIN_TRUCKS+ trucks tied to a registered
// program (cut.trainThin); the national post needs MIN_ROWS in all. Without data/schools/providers.json
// (an older data release) nothing is built.
import fs from 'node:fs';
import path from 'node:path';
import { decodeCarrier } from '../assets/js/datalayout.js';
import { rankingPagePath } from '../assets/js/paths.js';
import { sourceText } from '../assets/js/source.js';
import { matchTrainers, trainerKey, TRAINER_RULES } from './trainers.mjs';
import { parseNoAddress } from './no-address.mjs';

export const TRAIN_SLUG = 'company-cdl-training';
export const trainingPagePath = (st) => rankingPagePath(st, TRAIN_SLUG);
const TRAIN_MIN_TRUCKS = 10; // same floor as the safest lists: a fleet, not a one-truck school
const US_ROWS = 50;          // rows of each national table
const STATE_ROWS = 100;      // rows of a state post's full table (CA has about 385 fleets: page weight)
const TRAIN_MIN_TRUCKS_BIG = TRAINER_RULES.bigFleet; // below it, a fleet must be based where the provider trains

export function createDriverLists(h) {
  const { DATA, meta, NAT, SAFE, YEAR, BUILT, MIN_ROWS, R, cut, esc, int, pct, plural, list3, nice, noDash, longDate, placeName,
    table, columns, page, section, prose, article, itemList, advice, sources, OOS_NOTE, LINK, STATES_HUB, suspectSize } = h;
  const provFile = path.join(DATA, 'schools', 'providers.json');
  const schMeta = fs.existsSync(path.join(DATA, 'schools', 'meta.json')) ? JSON.parse(fs.readFileSync(path.join(DATA, 'schools', 'meta.json'), 'utf8')) : null;
  const on = fs.existsSync(provFile) && fs.existsSync(path.join(DATA, 'carriers')) && !!schMeta;
  const byState = {}; // st -> [row]
  let stats = null;
  let flags = [];
  if (on) {
    const t0 = Date.now();
    const providers = parseNoAddress(fs.readFileSync(provFile, 'utf8'));
    flags = providers.flags;
    const keys = new Set(providers.rows.map((r) => r[providers.cols.indexOf('key')]));
    const carriers = function* () {
      for (const f of fs.readdirSync(path.join(DATA, 'carriers'))) {
        if (!f.endsWith('.json')) continue;
        const j = parseNoAddress(fs.readFileSync(path.join(DATA, 'carriers', f), 'utf8'));
        // Decode only carriers whose legal name or DBA (the first two fields) has a provider's key.
        for (const [dot, rec] of Object.entries(j)) if (Array.isArray(rec) ? keys.has(trainerKey(rec[0])) || (rec[1] && keys.has(trainerKey(rec[1]))) : true) yield decodeCarrier(rec, meta, dot);
      }
    };
    const res = matchTrainers(providers, carriers(), (c) => suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0));
    stats = res.stats;
    stats.small = 0;
    for (const { c, p } of res.matched) {
      if (c.pu < TRAIN_MIN_TRUCKS) { stats.small++; continue; }
      const i = c.insp || { vi: 0, vo: 0, di: 0, do: 0 };
      const row = [c.dot, c.dba || c.name, c.city, c.pu, c.drv, i.vi, i.vo, i.di, i.do, c.crash ? c.crash.n : 0, c.rating || ''];
      row.train = { ...p, forHire: /AUTHORIZED FOR HIRE/.test(c.cls || ''), qualifies: !!c.insp && i.di >= SAFE.minDriverInsp && i.vi >= SAFE.minVehicleInsp && c.rating !== 'U' && !c.oos };
      (byState[c.st] ||= []).push(row);
    }
    console.log(`company CDL training: ${stats.matched} carriers tied to ${stats.providers} registered providers by name (${stats.ambiguous} names on two or more carriers, ${stats.otherState} small fleets based outside the provider's training states, ${stats.noTrucks} without trucks, ${stats.suspect} implausible sizes left out; ${stats.small} under ${TRAIN_MIN_TRUCKS} trucks); ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  const ASOF = schMeta ? schMeta.asOf : null;
  const bit = (k) => 1 << flags.indexOf(k);
  const hasF = (f, k) => (f & bit(k)) !== 0;
  const offers = (f, c) => hasF(f, `${c}T`) || hasF(f, `${c}R`) || hasF(f, `${c}P`);
  const classes = (f) => [['a', 'Class A'], ['b', 'Class B'], ['p', 'Passenger'], ['s', 'School bus']].filter(([c]) => offers(f, c)).map(([, l]) => l).concat(hasF(f, 'hT') ? ['Hazmat'] : []);
  const fullA = (f) => hasF(f, 'aT') && hasF(f, 'aR') && hasF(f, 'aP');
  const comb = (r) => (r[R.vi] + r[R.di] ? (r[R.vo] + r[R.do]) / (r[R.vi] + r[R.di]) : null);
  const natComb = (NAT.vehicleOos + NAT.driverOos) / (NAT.vehicleInsp + NAT.driverInsp);
  const safestSort = (a, b) => comb(a) - comb(b) || (b[R.vi] + b[R.di]) - (a[R.vi] + a[R.di]) || b[R.pu] - a[R.pu] || a[R.dot] - b[R.dot];
  const bySize = (a, b) => b[R.pu] - a[R.pu] || a[R.dot] - b[R.dot];
  for (const rows of Object.values(byState)) rows.sort(bySize);
  const pages = Object.keys(byState).filter((st) => placeName(st) !== st && byState[st].length >= MIN_ROWS).sort((a, b) => byState[b].length - byState[a].length);
  cut.trainThin = Object.keys(byState).length - pages.length;
  const all = Object.values(byState).flat().sort(bySize);
  const usOn = on && all.length >= MIN_ROWS;

  const enroll = (r) => (r.train.pub ? 'Open to the public' : 'Own people only');
  const trainCol = ['Training', (r) => `${esc(enroll(r))}<br><small>${esc(classes(r.train.f).join(', ') || 'Not given')}</small>`, 0];
  const sizeCols = (city) => { const c = columns('size', [], { city }); return [c[0], trainCol, ...c.slice(1)]; };
  const safeCols = (city) => { const c = columns('safest', [], { city }); return [c[0], trainCol, ...c.slice(1)]; };
  const summary = (rows) => {
    const q = rows.filter((r) => r.train.qualifies).sort(safestSort);
    const sum = rows.reduce((a, r) => ({ vi: a.vi + r[R.vi], vo: a.vo + r[R.vo], di: a.di + r[R.di], do: a.do + r[R.do] }), { vi: 0, vo: 0, di: 0, do: 0 });
    return { n: rows.length, q, below: q.filter((r) => comb(r) < natComb).length, pub: rows.filter((r) => r.train.pub).length,
      forHire: rows.filter((r) => r.train.forHire).length, fullA: rows.filter((r) => fullA(r.train.f)).length,
      trucks: rows.reduce((a, r) => a + r[R.pu], 0), drivers: rows.reduce((a, r) => a + r[R.drv], 0),
      combined: sum.vi + sum.di ? (sum.vo + sum.do) / (sum.vi + sum.di) : null, cond: rows.filter((r) => r[R.rating] === 'C').length };
  };
  // Visible source lines say only "FMCSA data" with the date (owner, 2026-12-16); the registry is named on /about/#training.
  const intro = () => `<p class="src">${esc(sourceText(longDate(BUILT)))} Training programs as registered with FMCSA as of ${esc(longDate(ASOF))}. Inspections and crashes over 24 months. <a href="/about/#training">How we tie the two</a>.</p>`;
  const src = () => sources.replace('</p>', ` Training programs as registered with FMCSA as of ${esc(longDate(ASOF))}. The registry has no USDOT numbers: a program is tied to a company only when the names match exactly and only one active company has that name, so a fleet can be missing here.</p>`);
  const WHAT = 'Since February 7, 2022, anyone getting a first Class A or Class B CDL must first finish entry-level driver training with a provider on FMCSA\'s Training Provider Registry.';
  const NOT_HIRING = 'The registry shows that a company trains new drivers. It does not say whether the company is hiring, who it accepts, or what the training costs.';

  function trainAdvice(where, s, national = false) {
    const W = esc(where);
    const gen = [
      `${s.n === 1 ? 'This fleet runs' : `These ${int(s.n)} fleets run`} their own registered program to train people for a first CDL. ${s.pub === 0 ? 'All of them train only their own people.' : s.pub === s.n ? 'All of them also take students from the public.' : `${int(s.n - s.pub)} train only their own people; ${int(s.pub)} also take students from the public.`}`,
      s.q.length ? `${int(s.q.length)} have enough roadside inspections to compare, and ${s.below === s.q.length ? 'all of them' : s.below ? `${int(s.below)} of them` : 'none of them'} had a lower combined out-of-service rate than the national ${pct(natComb)}.` : `None has enough roadside inspections (${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle) to compare fairly, so read each record yourself.`,
    ];
    const drv = [
      'Company-paid training often comes with a contract: if you leave before a set time, you may owe part of the cost back. Ask for the terms in writing, including how long you must stay and what you would owe, before you sign.',
      s.fullA < s.n ? `Read the training column: ${int(s.fullA)} of these fleets list the full Class A course (theory, range and road); others train Class B, buses or one part only.` : 'Every fleet here lists the full Class A course (theory, range and road).',
      s.cond ? `${plural(s.cond, 'fleet here has', 'fleets here have')} a Conditional safety rating (${LINK.rating}).` : '',
      `Before your skills test, <a href="https://tpr.fmcsa.dot.gov/Check">check that your training was reported</a>, and run any job offer through our ${LINK.offer}.`,
    ];
    const hirer = [
      national ? 'Any carrier can register its own training program on the registry, as these fleets did.' : `If you run a fleet in ${W}, you can register your own program on the registry, as these fleets did.`,
      `A low out-of-service rate is a fact about past inspections, not a promise. Compare fleets on their live records and ${LINK.oos}.`,
    ];
    return advice(gen, drv, hirer, ['If you want to drive', 'If you run a fleet']);
  }

  function statePost(st, hubHref) {
    const rows = byState[st], where = placeName(st), W = esc(where), p = trainingPagePath(st);
    const s = summary(rows);
    const t = `Fleets with their own CDL training in ${where}`;
    const top = s.q[0];
    const answer = `${int(s.n)} ${W} fleets with ${TRAIN_MIN_TRUCKS} or more trucks are registered with FMCSA to give entry-level CDL training${s.q.length ? `; of the ${int(s.q.length)} with enough inspections to compare, ${int(s.below)} had a lower out-of-service rate than the national ${pct(natComb)}` : ''}.`;
    const ps = [
      `${WHAT} These ${W} fleets registered programs of their own. ${s.pub ? `${int(s.pub)} also take students from the public; the other ${int(s.n - s.pub)} train only their own people.` : 'All of them train only their own people, usually new hires.'} ${NOT_HIRING}`,
      `Together they report ${int(s.trucks)} trucks and ${int(s.drivers)} drivers. ${s.forHire === s.n ? 'All of them are' : `${int(s.forHire)} are`} registered to haul for hire${s.forHire < s.n ? '; the rest move their own goods or passengers' : ''}.${s.combined != null ? ` Their combined out-of-service rate is ${pct(s.combined)}, against ${pct(natComb)} nationally.` : ''}`,
    ];
    const ranked = s.q.slice(0, 25);
    const desc = noDash(`${t} (${YEAR}): ${int(s.n)} fleets registered on FMCSA's Training Provider Registry, ${int(s.pub)} open to the public, ${int(s.fullA)} with the full Class A course${s.q.length ? `, ${int(s.below)} of ${int(s.q.length)} below the national out-of-service rate` : ''}.`);
    const body = `${prose(ps)}
${ranked.length ? section(`Which of them have the best inspection records?`, `<p class="muted">Fleets with at least ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections in 24 months, no Unsatisfactory rating and no active out-of-service order, lowest combined out-of-service rate first.</p>${table(ranked, safeCols(true), `${t}: inspection records`)}${OOS_NOTE.replace('muted', 'muted tbl-foot')}`, 'safest') : `<p>No fleet here has enough roadside inspections (${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle in 24 months) to rank fairly.</p>`}
${section(`Which ${W} fleets train their own drivers?`, `<p class="muted">${rows.length > STATE_ROWS ? `The ${STATE_ROWS} biggest of the ${int(rows.length)} fleets tied to a registered program; the other ${int(rows.length - STATE_ROWS)} have ${TRAIN_MIN_TRUCKS} to ${int(rows[STATE_ROWS][R.pu])} trucks.` : 'Every fleet tied to a registered program, biggest first.'} Training: who can enroll, and the courses the program lists. Trucks and drivers are self-reported.</p>${table(rows.slice(0, STATE_ROWS), sizeCols(true), t)}${OOS_NOTE.replace('muted', 'muted tbl-foot')}`, 'list')}
${section('How were they picked?', `<p>Every active training provider on FMCSA's Training Provider Registry, tied to an active ${W} carrier with ${TRAIN_MIN_TRUCKS} or more trucks when the provider's name and the carrier's legal or trade name match exactly (company suffixes such as Inc or LLC aside) and no other active carrier has that name. A fleet under ${TRAIN_MIN_TRUCKS_BIG} trucks, or with a one-word name, must also have a training location in ${W}. ${NOT_HIRING} <a href="/about/#training">The full method</a>.</p>`)}
${trainAdvice(where, s)}
${section(`More for new drivers in ${W}`, `<ul class="linklist lists-one-col">${h.schoolsHref(st) ? `<li><a href="${h.schoolsHref(st)}">CDL schools in ${W}</a></li>` : ''}${hubHref ? `<li><a href="${hubHref}">${esc(h.hubName(st))}</a></li>` : ''}<li><a href="${trainingPagePath('US')}">Fleets with their own CDL training in every state</a></li><li><a href="/check/">Job offer checker</a></li></ul>`)}`;
    const faq = [
      [`How many ${where} trucking companies have their own CDL training?`, `${int(s.n)} ${W} fleets with ${TRAIN_MIN_TRUCKS} or more trucks are tied to a program on FMCSA's Training Provider Registry, as of ${esc(longDate(ASOF))}. ${int(s.pub)} of them also train students from the public.`],
      top ? [`Which of them has the lowest out-of-service rate?`, `${esc(nice(top[R.name]))} (USDOT ${top[R.dot]}), with ${pct(comb(top))} of ${int(top[R.vi] + top[R.di])} checks out of service, among the ${int(s.q.length)} with enough inspections to compare.`] : null,
      ['Does a company with its own training hire new drivers?', `Not always. ${NOT_HIRING} Ask the company directly.`],
      ['Is company-paid CDL training free?', 'Often it comes with a work commitment: leave early and you may owe part of the cost. Get the terms in writing before you sign.'],
      ['Do crash counts show who was at fault?', 'No. Crash reports count every reportable crash and do not say who caused it.'],
    ].filter(Boolean);
    const lead = s.q.length ? s.q : rows;
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: intro(), src: src(), nav: 'ranking',
      crumbs: [['Home', '/'], ['States', STATES_HUB], ...(hubHref ? [[where, hubHref]] : []), ['Company CDL training']], body, faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), itemList(s.q.length ? `${t}: best inspection records` : t, lead)] });
  }

  function usPost(stateLink) {
    const p = trainingPagePath('US'), s = summary(all);
    const sts = Object.keys(byState).filter((st) => placeName(st) !== st).sort((a, b) => byState[b].length - byState[a].length || a.localeCompare(b));
    const t = 'Fleets with their own CDL training';
    const answer = `${int(s.n)} US fleets with ${TRAIN_MIN_TRUCKS} or more trucks are registered with FMCSA to give entry-level CDL training; ${stateLink(sts[0])} has the most (${int(byState[sts[0]].length)}).`;
    const ps = [
      `${WHAT} Most programs belong to schools, but these fleets registered programs of their own. ${int(s.pub)} of them also take students from the public; the other ${int(s.n - s.pub)} train only their own people. ${NOT_HIRING}`,
      `${int(s.forHire)} of them are registered to haul for hire; the rest move their own goods or passengers. ${s.q.length ? `${int(s.q.length)} have enough roadside inspections to compare, and ${int(s.below)} of those had a lower combined out-of-service rate than the national ${pct(natComb)}.` : ''} ${pages.length} states have ${MIN_ROWS} or more such fleets and a page of their own.`,
    ];
    const stRows = sts.map((st) => { const y = summary(byState[st]); return `<tr><td class="name">${stateLink(st)}</td><td>${int(y.n)}</td><td>${int(y.pub)}</td><td>${int(y.fullA)}</td><td>${int(y.q.length)}</td><td>${int(y.below)}</td></tr>`; }).join('\n');
    const desc = noDash(`${t} (${YEAR}): ${int(s.n)} US fleets registered on FMCSA's Training Provider Registry, ${int(s.pub)} open to the public, ${int(s.below)} below the national out-of-service rate, by state.`);
    const body = `${prose(ps)}
${s.q.length ? section('Which have the best inspection records?', `<p class="muted">Fleets with at least ${SAFE.minDriverInsp} driver and ${SAFE.minVehicleInsp} vehicle inspections in 24 months, no Unsatisfactory rating and no active out-of-service order, lowest combined out-of-service rate first. Top ${Math.min(US_ROWS, s.q.length)} of ${int(s.q.length)}.</p>${table(s.q.slice(0, US_ROWS), safeCols(true), `${t}: inspection records`)}${OOS_NOTE.replace('muted', 'muted tbl-foot')}`, 'safest') : ''}
${section('Which states have the most?', `<p class="muted">Fleets by the state they are registered in. Best record: enough inspections to compare and a combined out-of-service rate below the national ${pct(natComb)}.</p><div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Fleets with their own CDL training by state</caption><thead><tr><th class="l">State</th><th>Fleets</th><th>Open to the public</th><th>Full Class A</th><th>Enough inspections</th><th>Below national OOS</th></tr></thead><tbody>\n${stRows}\n</tbody></table></div></div>`, 'states')}
${section('Which are the biggest?', `<p class="muted">The ${US_ROWS} biggest fleets with a registered program, by trucks reported.</p>${table(all.slice(0, US_ROWS), sizeCols(true), `${t}: biggest`)}`, 'biggest')}
${section('How were they picked?', `<p>Every active training provider on FMCSA's Training Provider Registry, tied to an active carrier with ${TRAIN_MIN_TRUCKS} or more trucks when the names match exactly (company suffixes aside) and no other active carrier has that name. A fleet under ${TRAIN_MIN_TRUCKS_BIG} trucks, or with a one-word name, must also have a training location in its own state. ${int(stats.ambiguous)} provider names matched two or more carriers and were left out, so the list is a floor, not a full count. <a href="/about/#training">The full method</a>.</p>`)}
${trainAdvice('the US', s, true)}`;
    const faq = [
      ['How many trucking companies have their own CDL training?', `${int(s.n)} US fleets with ${TRAIN_MIN_TRUCKS} or more trucks are tied to a program on FMCSA's Training Provider Registry, as of ${esc(longDate(ASOF))}. ${int(s.pub)} also train students from the public.`],
      ['Which state has the most fleets with their own CDL training?', `${esc(placeName(sts[0]))}, with ${int(byState[sts[0]].length)}${sts[1] ? `, then ${esc(placeName(sts[1]))} (${int(byState[sts[1]].length)})` : ''}.`],
      ['Does a company with its own training hire new drivers?', `Not always. ${NOT_HIRING} Ask the company directly.`],
      ['Do crash counts show who was at fault?', 'No. Crash reports count every reportable crash and do not say who caused it.'],
    ];
    return page({ path: p, title: `${t} (${YEAR}) | DOTDecoded`, description: desc, h1: `${t} (${YEAR})`, answer, intro: intro(), src: src(), nav: 'ranking',
      crumbs: [['Home', '/'], ['States', STATES_HUB], ['Company CDL training']], body, faq,
      jsonld: [article(`${t} (${YEAR})`, desc, p), itemList(s.q.length ? `${t}: best inspection records` : t, s.q.length ? s.q : all)] });
  }

  return {
    on: usOn,
    pages,
    has: (st) => usOn && pages.includes(st),
    count: (st) => (byState[st] || []).length,
    total: () => all.length,
    /** Emits every post; emit(p, html, kind). hubHref(st): the state hub path when built, else null. */
    build(emit, hubHref) {
      if (!usOn) return;
      const stateLink = (st) => (pages.includes(st) ? `<a href="${trainingPagePath(st)}">${esc(placeName(st))}</a>` : esc(placeName(st)));
      emit(trainingPagePath('US'), usPost(stateLink), 'trainingUs');
      for (const st of pages) emit(trainingPagePath(st), statePost(st, hubHref(st)), 'training');
    },
  };
}
