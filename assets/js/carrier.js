import {
  $, params, layout, fail, getMeta, resolveNumber, parseQuery, esc, int, pct, date, month, monthsSince,
  nice, carrierName, plural, track,
} from './core.js';
import { badge, oosVerdict, RATING, OPERATION, suspectSize } from './safety.js';
import { placeName } from './states.js';
import { isSaved, toggleSaved, storageWorks } from './saved-store.js';
import { isActive, entryStatus, authoritySummary, kinds as authKinds, STATUS_BADGE, suspText } from './authority.js';

layout('search');
main().catch(fail);

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BIENNIAL_URL = 'https://www.fmcsa.dot.gov/registration/updating-your-registration';
const saferUrl = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;

async function main() {
  const q = params.get('dot') || params.get('mc') || params.get('q') || '';
  // ?dot= is a USDOT number by definition: no MC fallback, so a miss doesn't download an MC file.
  // ?q= is free text and goes through parseQuery (which marks "DOT 123" as explicit itself).
  let p;
  if (params.get('mc')) p = { type: 'mc', n: Number(params.get('mc')) };
  else if (params.get('dot')) {
    const n = Number(String(params.get('dot')).replace(/^\s*(?:US\s*)?(?:DOT)?[\s#:-]*/i, ''));
    p = Number.isInteger(n) && n > 0 ? { type: 'dot', n, explicit: true } : { type: 'name' };
  } else p = parseQuery(q);
  const [meta, c] = await Promise.all([getMeta(), p.type === 'name' ? null : resolveNumber(p)]);
  if (!c) { track('company_not_found', p.type === 'dot' ? { dot: p.n } : {}); return notFound(q, meta); }
  document.title = `${carrierName(c)} (USDOT ${c.dot}) safety record | DOTDecoded`;
  render(c, meta);
}

async function notFound(q, meta) {
  document.title = 'Company not found | DOTDecoded';
  const codes = meta.states.map((s) => s.st);
  const where = await import('./coverage.js').then((m) => m.coveragePhrase(codes), () => codes.map(placeName).join(', '));
  $('#main').innerHTML = `
    <h1>Company not found</h1>
    <p>We couldn't find an active company with number <b>${esc(q || '(none)')}</b>. We currently cover companies based in ${esc(where)}, and only those with an active USDOT number.</p>
    <p>Try a <a href="/search/">name search</a>, or check the official <a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">FMCSA SAFER snapshot</a>.</p>`;
}

// ---------------------------------------------------------------- facts

/** Parse "YYYYMMDD" / "YYYY-MM-DD" to a Date (local), or null. */
function toDate(d) {
  if (!d) return null;
  const s = String(d).replace(/-/g, '');
  const y = Number(s.slice(0, 4)), m = Number(s.slice(4, 6)), day = Number(s.slice(6, 8)) || 1;
  return y && m ? new Date(y, m - 1, day) : null;
}

/** "3 months", "2 years", "4 years and 5 months" from a month count. */
function span(months) {
  if (months < 1) return 'less than a month';
  if (months < 24) return plural(months, 'month');
  const y = Math.floor(months / 12), m = months % 12;
  return m && y < 5 ? `${plural(y, 'year')} and ${plural(m, 'month')}` : plural(y, 'year');
}

/**
 * MCS-150 biennial update schedule (49 CFR 390.19T(b)(2)-(3); 390.19 itself is suspended):
 * last digit of the USDOT number = month (1 Jan ... 9 Sep, 0 Oct);
 * next-to-last digit odd/even = odd/even-numbered years. Due by the end of that month.
 * Returns the month, the year parity, the most recent deadline already passed (as of `now`)
 * and the next one.
 */
export function mcs150Schedule(dot, now = new Date()) {
  const s = String(dot);
  const last = Number(s.at(-1));
  const tens = s.length > 1 ? Number(s.at(-2)) : 0;
  const mon = last === 0 ? 9 : last - 1; // 0-based month index
  const odd = tens % 2 === 1;
  const fits = (y) => (y % 2 === 1) === odd;
  const endOf = (y) => new Date(y, mon + 1, 0, 23, 59, 59); // last day of due month
  let y = now.getFullYear() + 2;
  while (!(fits(y) && endOf(y) < now)) y--;
  const prevDue = endOf(y);
  const nextDue = endOf(y + 2);
  return { monthName: MONTH_NAMES[mon], parity: odd ? 'odd' : 'even', prevDue, nextDue };
}

const monthYear = (d) => `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;

/**
 * Rank hook (shape assumed until the data agent confirms):
 *   c.rank = { n: 3, of: 120, group: "safest fleets with 50 to 199 trucks in Georgia", href: "/rankings/?..." }
 * or an array of such objects. Anything else is ignored.
 */
function rankLines(rank, st) {
  const list = (Array.isArray(rank) ? rank : rank ? [rank] : []).filter((r) => r && Number.isInteger(r.n) && r.n > 0);
  return list.map((r) => {
    const of = Number.isInteger(r.of) && r.of >= r.n ? ` of ${int(r.of)}` : '';
    const us = r.st === 'US';
    let group = r.group || r.label || r.title || '';
    if (us && group && !/\b(in the US|nationwide|national)\b/i.test(group)) group += ' in the US';
    const place = !us && (r.st || st) ? placeName(r.st || st) : '';
    if (place && group && !group.includes(place) && !new RegExp(`\\bin ${r.st || st}\\b`).test(group)) group += ` in ${place}`;
    const href = typeof r.href === 'string' && /^\/[a-z0-9_/-]+\/(\?|$)/i.test(r.href) ? r.href
      : r.slug ? `/rankings/?st=${encodeURIComponent(r.st || st)}&r=${encodeURIComponent(r.slug)}` : null;
    const text = `Ranked #${int(r.n)}${of}${group ? `: ${group}` : ''}`;
    return href ? `<a href="${esc(href)}">${esc(text)}</a>` : esc(text);
  });
}

// ---------------------------------------------------------------- page

function render(c, meta) {
  const nat = meta.national;
  const i = c.insp, k = c.crash;
  const now = toDate(meta.builtAt?.slice(0, 10)) || new Date();
  const mcs = c.auth.filter((a) => /^MC/.test(a.docket)).map((a) => a.docket);
  // c.hasCityPage comes from the all-states decoder. The older layout has no such flag: link anyway (99% of
  // companies are in a city with a page, and /city/ explains when there isn't one) rather than download the state file.
  const cityKnown = Boolean(c.citySlug) && c.hasCityPage !== false && c.hasCityPage !== 0;
  const stName = placeName(c.st);
  const rating = RATING[c.rating];
  const forHire = /AUTHORIZED FOR HIRE/.test(c.cls || '');
  // Releases before 2026-12-16 used the legacy licensing file, which lagged: c.authUnknown marks companies past it.
  const authUnknown = Boolean(c.authUnknown) && !c.auth.length;
  const authThrough = meta.coverage?.authority?.throughAdded;
  const authSum = authoritySummary(c);
  const activeAuth = authSum.active;
  const activeDockets = new Set(c.auth.filter(isActive).map((a) => a.docket));
  const motus = c.auth.some((a) => a.src === 'motus') ? meta.sources?.motus : null;
  const sizeOdd = suspectSize(c.pu, c.drv, i ? i.di + i.vi : 0);
  const name = carrierName(c);
  const place = c.city ? `${nice(c.city)}, ${c.st}` : stName;
  const windowText = `${month(meta.window.months[0])} to ${month(meta.window.months.at(-1))}`;

  // ---------- alerts, most serious first (facts only)
  const alerts = [];
  if (c.oos) alerts.push(['bad', 'Ordered out of service by FMCSA', `${esc(c.oos.reason || 'No reason given')}. Order dated ${date(c.oos.date)} and not rescinded in our data. A company under this order may not operate until FMCSA lifts it.`]);
  if (c.rating === 'U') alerts.push(['bad', 'Unsatisfactory safety rating', `FMCSA rated this company Unsatisfactory after a compliance review on ${date(c.ratingDate)}.`]);
  // Same rules as the job-offer check and compare pages (authority.js): notes only for companies with a motor-carrier docket.
  if (!authUnknown && forHire && authSum.carrierDocket && !activeAuth && (authSum.pending || authSum.withdrawn)) {
    if (authSum.pending) alerts.push(['info', 'Authority application pending', 'This company has applied for operating authority. FMCSA has not granted it yet in our data.']);
    else if (authSum.withdrawn) alerts.push(['info', 'Authority application withdrawn', 'This company\'s application for operating authority was withdrawn. No authority is active in our data.']);
  }
  if (!authUnknown && authSum.warnNoActive) {
    alerts.push(['warn', 'No active operating authority', 'This company is registered as for-hire, but none of its operating authorities is active in our data. Interstate for-hire hauling of regulated freight requires active authority.']);
  }
  for (const a of c.auth) {
    // Insurance gaps only matter while an authority on that docket is active (pending or withdrawn with nothing on file is normal).
    if (activeDockets.has(a.docket) && a.bipdReq > 0 && a.bipdFile < a.bipdReq) alerts.push(['warn', `Insurance on file is below the required minimum (${esc(a.docket)})`, `Requires $${int(a.bipdReq)} liability coverage; $${int(a.bipdFile)} is on file.`]);
    if (a.revPend && !a.revUnknown) alerts.push(['warn', `Authority revocation pending (${esc(a.docket)})`, 'FMCSA has started revoking this authority. A common cause is lapsed insurance.']);
    if (a.susp && isActive(a)) alerts.push(['warn', `Suspension notice served (${esc(a.docket)})`, esc(suspText(a, date))]);
  }
  if (c.rating === 'C') alerts.push(['warn', 'Conditional safety rating', `FMCSA rated this company Conditional after a compliance review on ${date(c.ratingDate)}.`]);
  const age = monthsSince(c.mcs150);
  if (age != null && age > 24) alerts.push(['info', 'Registration last updated over two years ago', `The company last updated its MCS-150 registration on ${date(c.mcs150)}. Companies must update it every two years, so truck and driver counts may be old. <a href="${BIENNIAL_URL}">About the biennial update</a>.`]);
  const ageAdded = monthsSince(c.added);
  if (ageAdded != null && ageAdded < 18) alerts.push(['info', 'New company', `Registered with FMCSA on ${date(c.added)}, so there is little safety history yet.`]);
  if (sizeOdd) alerts.push(['info', 'Fleet size looks like a typo', `The company reported ${int(c.pu)} power units but only ${plural(c.drv, 'driver')}. Self-reported numbers aren't checked by FMCSA.`]);

  // ---------- status line: facts, not verdicts
  const vV = oosVerdict(i?.vo, i?.vi, nat.vehicleOosRate);
  const dV = oosVerdict(i?.do, i?.di, nat.driverOosRate);
  const warnCount = alerts.filter((a) => a[0] === 'warn').length;
  const highOos = [vV, dV].some((v) => v.cls === 'bad');
  let status;
  if (c.oos) status = ['bad', `FMCSA out-of-service order in effect since ${date(c.oos.date)}`];
  else if (c.rating === 'U') status = ['bad', `Unsatisfactory FMCSA safety rating since ${date(c.ratingDate)}`];
  else if (warnCount || highOos) {
    const parts = [];
    if (warnCount) parts.push(`${plural(warnCount, 'authority, insurance or rating issue')} on record`);
    if (highOos) parts.push('out-of-service rate over 1.5× the national average');
    status = ['warn', parts.join('; ').replace(/^./, (s) => s.toUpperCase())];
  } else if (vV.rate == null && dV.rate == null) status = ['neutral', 'Little inspection history'];
  else status = ['good', 'No out-of-service order or rating problems on record'];

  // ---------- lead sentence for search engines and AI answers
  const fleet = sizeOdd || !c.pu ? `is based in ${place}` : `runs ${plural(c.pu, 'truck')} from ${place}`;
  let rateClause;
  if (c.oos) rateClause = `is under an FMCSA out-of-service order dated ${date(c.oos.date)}`;
  else if (!i?.vi) rateClause = `had no vehicle inspections from ${windowText}`;
  else if (vV.rate == null) rateClause = `had too few vehicle inspections to compare its out-of-service rate (${plural(i.vi, 'inspection')} from ${windowText})`;
  else {
    const cmp = vV.rate < nat.vehicleOosRate ? 'below' : vV.rate > nat.vehicleOosRate ? 'above' : 'equal to';
    rateClause = `its vehicle out-of-service rate is ${cmp} the national average (${pct(vV.rate)} vs ${pct(nat.vehicleOosRate)}, ${windowText})`;
  }
  const lead = `${name} (USDOT ${c.dot}) ${fleet}, and ${rateClause}.`;
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', lead);

  // ---------- company age, driver ratio, miles per truck
  const ageText = ageAdded == null ? null : `Registered ${span(ageAdded)} ago, ${plural(i?.n || 0, 'inspection')} in the last 24 months`;
  const ratio = !sizeOdd && c.pu > 0 && c.drv > 0 ? c.drv / c.pu : null;
  const ratioNote = ratio == null ? (sizeOdd ? 'skipped: fleet size looks like a typo' : 'not reported')
    : ratio >= 1.3 ? 'more drivers than trucks; can mean team driving or shared trucks'
    : ratio <= 0.77 ? 'more trucks than drivers; can mean the company is hiring'
    : 'about one driver per truck';
  const milesYear = /^\d{4}$/.test(c.milesYear || '') ? c.milesYear : null;
  const milesOld = milesYear && now.getFullYear() - Number(milesYear) > 3;
  const mpt = c.miles > 1 && c.pu >= 5 && !sizeOdd ? c.miles / c.pu : null;
  const mptOk = mpt != null && mpt >= 1000 && mpt <= 250000; // a truck can't plausibly run more than ~250k miles a year
  const mptNote = mptOk ? `${milesYear ? `${milesYear} miles` : 'reported miles'} ÷ trucks${milesOld ? '; old figure' : ''}`
    : c.pu < 5 && c.pu > 0 ? 'skipped for fleets under 5 trucks'
    : mpt != null ? 'skipped: reported miles look impossible'
    : 'not reported';

  // ---------- MCS-150 schedule
  const sched = mcs150Schedule(c.dot, now);
  const lastUpd = toDate(c.mcs150);
  const cycleStart = new Date(sched.prevDue); cycleStart.setFullYear(cycleStart.getFullYear() - 2);
  const mayBeOverdue = lastUpd && lastUpd <= cycleStart; // no update during the cycle that ended at prevDue
  const mcsDue = `${sched.monthName} of ${sched.parity}-numbered years (next: ${monthYear(sched.nextDue)})`;

  const trend = c.trend || { dir: 'none' };
  const trendText = {
    better: `Down: ${pct(trend.recent)} of driver and vehicle inspections ended out of service in the last 12 months, down from ${pct(trend.prior)} the year before.`,
    worse: `Up: ${pct(trend.recent)} of driver and vehicle inspections ended out of service in the last 12 months, up from ${pct(trend.prior)} the year before.`,
    same: `Steady: about ${pct(trend.recent)} of driver and vehicle inspections ended out of service in each of the last two years.`,
    none: 'Not enough inspections in both years to show a trend.',
  }[trend.dir];

  const months = meta.window.months;
  const badgeOk = qualifiesForBadge(c, meta, vV, dV);
  const insOk = c.auth.length && meta.insShards;
  const ranks = rankLines(c.rank, c.st);
  const chartSrc = `Source: FMCSA Vehicle Inspection File, ${windowText}. Data built ${date(meta.builtAt.slice(0, 10))}.`;

  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/state/?st=${esc(c.st)}">${esc(stName)}</a> › ${cityKnown ? `<a href="/city/?st=${c.st}&city=${esc(c.citySlug)}">${esc(nice(c.city))}</a>` : esc(nice(c.city))} › USDOT ${c.dot}</nav>
    <section class="carrier-head">
      <div class="print-head" aria-hidden="true"><b>DOTDecoded</b> company report · Data built ${date(meta.builtAt.slice(0, 10))} · Live record: ${esc(saferUrl(c.dot))}</div>
      <div class="title-row">
        <h1>${esc(nice(c.name))}</h1>
        <div class="page-actions">
          ${storageWorks() ? `<button type="button" class="btn secondary save-btn" aria-pressed="false"><span class="star" aria-hidden="true">☆</span><span class="lbl">Save</span></button>` : ''}
          <button type="button" class="btn secondary print-btn">Print</button>
          <a class="btn secondary" href="/compare/?a=${c.dot}">Compare<span class="long"> with another company</span></a>
          ${storageWorks() ? '<a class="saved-link" href="/saved/">My saved companies</a>' : ''}
        </div>
      </div>
      ${c.dba ? `<p class="muted">Doing business as <b>${esc(nice(c.dba))}</b></p>` : ''}
      <p class="lead-fact">${esc(lead)}</p>
      <div class="ids"><span>USDOT ${c.dot}</span>${mcs.map((m) => `<span>${esc(m)}</span>`).join('')}<span>${esc(place)}</span><span>${esc(OPERATION[c.op] || 'Operation unknown')}</span></div>
      ${ageText || ranks.length ? `<ul class="head-facts">
        ${ageText ? `<li>${badge(ageAdded < 18 ? 'warn' : 'neutral', ageText)}</li>` : ''}
        ${ranks.map((r) => `<li class="rank">${r}</li>`).join('')}
      </ul>` : ''}
    </section>

    <p class="verdict-bar ${status[0]}"><span class="k">Status</span><span class="v">${esc(status[1])}</span>${rating ? badge(rating.cls, `${rating.word} rating`) : badge('neutral', 'Not rated (most companies are not)')}</p>

    ${alerts.length ? `<div class="alerts">${alerts.map(([cls, title, text]) => `<div class="alert ${cls}"><strong>${esc(title)}</strong>${text}</div>`).join('')}</div>` : ''}

    <div class="tiles">
      <div class="tile"><div class="label">Power units</div><div class="value">${int(c.pu)}</div><div class="note">trucks and tractors${sizeOdd ? ', likely a typo' : ''}</div></div>
      <div class="tile"><div class="label">Drivers</div><div class="value">${int(c.drv)}</div><div class="note">${int(c.cdl)} with a CDL</div></div>
      <div class="tile"><div class="label">Drivers per truck</div><div class="value">${ratio == null ? 'n/a' : ratio.toFixed(2)}</div><div class="note">${esc(ratioNote)}</div></div>
      <div class="tile"><div class="label">Inspections</div><div class="value">${int(i?.n || 0)}</div><div class="note">last 24 months${i?.last ? `, latest ${date(i.last)}` : ''}</div></div>
      <div class="tile"><div class="label">Crashes</div><div class="value">${int(k?.n || 0)}</div><div class="note">last 24 months${k?.killed ? `, ${plural(k.killed, 'death')}` : ''}; fault not shown</div></div>
      <div class="tile${milesOld && c.miles > 1 ? ' old' : ''}"><div class="label">Miles driven</div><div class="value${c.miles > 1 && int(c.miles).length > 9 ? ' long' : ''}">${c.miles && c.miles > 1 ? int(c.miles) : 'n/a'}</div><div class="note">${c.miles > 1 && milesYear ? `reported for ${esc(milesYear)}${milesOld ? ', more than 3 years old' : ''}` : 'not reported'}</div></div>
      <div class="tile"><div class="label">Miles per truck</div><div class="value">${mptOk ? int(Math.round(mpt)) : 'n/a'}</div><div class="note">${esc(mptNote)}</div></div>
    </div>
    <p class="src">Trucks, drivers and miles are self-reported by the company on its MCS-150 form (last updated ${date(c.mcs150)}) and are not checked by FMCSA.</p>

    <div class="grid two">
      <section class="card">
        <h2>Out-of-service rates</h2>
        <p class="muted">How often a roadside inspection found something serious enough to take the driver or truck off the road. Rates are compared only after 5 or more inspections.</p>
        ${vV.rate == null && dV.rate == null ? '' : '<div id="oos-chart" class="pending"></div>'}
        <p class="verdict">${badge(vV.cls, `Vehicles: ${vV.word}`)}</p><p>${esc(vV.text)}</p>
        <p class="verdict">${badge(dV.cls, `Drivers: ${dV.word}`)}</p><p>${esc(dV.text)}</p>
        <p><b>Trend.</b> ${esc(trendText)}</p>
        <p class="src">${esc(chartSrc)} National averages from the same file.</p>
        <p class="learn"><a href="/learn/out-of-service/">What does out-of-service mean?</a></p>
      </section>
      <section class="card">
        <h2>Crashes <small class="muted">last 24 months</small></h2>
        ${k ? `<dl class="facts">
          <dt>Reported crashes</dt><dd>${int(k.n)}</dd>
          <dt>Fatal crashes</dt><dd>${int(k.fatal)}${k.killed ? ` (${plural(k.killed, 'person', 'people')} killed)` : ''}</dd>
          <dt>People injured</dt><dd>${int(k.injured)}</dd>
          <dt>Vehicle towed away</dt><dd>${int(k.tow)}</dd>
          <dt>Last 12 months</dt><dd>${int(k.r)} (vs ${int(k.p)} the year before)</dd>
          <dt>Most recent</dt><dd>${date(k.last)}</dd>
        </dl>
        ${c.pu > 0 && !sizeOdd ? `<p class="per-unit">That is <b>${(k.n / c.pu).toFixed(2)}</b> crashes per power unit over two years.</p>` : ''}` : '<p class="nodata">No reportable crashes in the last 24 months.</p>'}
        <p class="src">Crash counts include crashes where the company was not at fault. FMCSA's crash file does not show fault. Source: FMCSA Crash File, ${esc(windowText)}.</p>
      </section>
    </div>

    <section class="card insp-card">
      <h2>Inspections by month</h2>
      ${i ? `<p class="muted">${plural(i.n, 'inspection')} from ${month(months[0])} to ${month(months[23])}.</p><div id="insp-chart" class="pending"></div><p class="src">${esc(chartSrc)}</p>` : '<p class="nodata">No roadside inspections in the last 24 months. Small or local companies often go years without one, so this says little on its own.</p>'}
    </section>

    <section id="violations-slot" aria-live="polite"></section>

    <div class="grid two">
      <section class="card">
        <h2>Operating authority &amp; insurance <small><a class="learn" href="/learn/operating-authority/">What is this?</a></small></h2>
        ${c.auth.length ? (authSum.brokerOnly ? `<p>Registered as ${esc(authSum.brokerOnly)}, not as a motor carrier.</p>` : '') + c.auth.map(authBlock).join('<hr>') + (c.auth.some((a) => a.src === 'motus') ? `<p class="src">${authSource(meta, c)} Check the <a href="${saferUrl(c.dot)}">live SAFER record</a> before you rely on it.</p>` : '') : authUnknown ? `<p class="nodata">Authority records for companies registered after ${authThrough ? esc(date(String(authThrough).slice(0, 6))) : 'early 2026'} are not in the public FMCSA licensing file we use. Check this company's authority on its <a href="${saferUrl(c.dot)}">live SAFER record</a>.</p>` : `<p class="nodata">No MC authority on file. ${forHire ? 'For-hire companies crossing state lines normally need one.' : 'Private and intrastate companies usually don\'t need one.'}</p>`}
      </section>
      <section class="card">
        <h2>Registration</h2>
        <dl class="facts">
          <dt>USDOT number</dt><dd>${c.dot} <a class="learn" href="/learn/usdot-number/">What is this?</a></dd>
          <dt>Legal name</dt><dd>${esc(c.name)}</dd>
          ${c.dba ? `<dt>DBA</dt><dd>${esc(c.dba)}</dd>` : ''}
          <dt>Operation</dt><dd>${esc(OPERATION[c.op] || 'n/a')}</dd>
          <dt>Classification</dt><dd>${esc((c.cls || 'n/a').split(';').map(nice).join(', '))}</dd>
          ${c.org ? `<dt>Business type</dt><dd>${esc(nice(c.org))}</dd>` : ''}
          <dt>Hazmat</dt><dd>${c.hm ? 'Yes' : 'No'}</dd>
          <dt>Safety rating</dt><dd>${rating ? `${rating.word} (${date(c.ratingDate)})` : 'Not rated. Most companies never get a compliance review, so this is not a bad mark.'}<br><a class="learn" href="/learn/safety-rating/">What does this mean?</a></dd>
          <dt>Registered</dt><dd>${date(c.added)}${ageAdded != null ? ` (${span(ageAdded)} ago)` : ''}</dd>
          <dt>MCS-150 updated</dt><dd>${date(c.mcs150)} <a class="learn" href="/learn/mcs-150/">What is the MCS-150?</a></dd>
          <dt>MCS-150 due</dt><dd><a href="/tools/mcs150/?dot=${c.dot}">${esc(mcsDue)}</a>${mayBeOverdue ? `<br><small class="overdue">No update in our data since the ${esc(monthYear(sched.prevDue))} due date, so it may be overdue. FMCSA's live record may be newer.</small>` : ''}</dd>
        </dl>
        <p class="src">Update schedule from the USDOT number under 49 CFR 390.19T(b). <a href="/tools/mcs150/?dot=${c.dot}">How the due date works</a>. <a href="${BIENNIAL_URL}">FMCSA: updating your registration</a>.</p>
        ${c.cargo.length ? `<h3 class="cargo-head">Cargo hauled</h3><ul class="chips">${c.cargo.map((s) => {
          const cg = meta.cargo.find((x) => x.slug === s);
          return `<li><a class="chip" href="/rankings/?st=${c.st}&r=cargo-${s}">${esc(cg ? cg.label : s)}</a></li>`;
        }).join('')}</ul>` : ''}
      </section>
    </div>

    ${insOk ? '<section class="card" id="insurance"></section>' : ''}

    ${badgeOk ? '<section class="card badge-card pending" id="badge-slot" aria-label="Show this on your website"></section>' : ''}

    <p class="src print-only">Printed from DOTDecoded. Charts and the full record are on the web page for USDOT ${c.dot}. Always confirm the live record on FMCSA SAFER (address at the top of this page).</p>
    <p class="src">Sources: ${Object.values(meta.sources).map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>${s.updated ? ` (updated ${date(s.updated)})` : ''}`).join(', ')}.
      Confirm on the official <a href="${saferUrl(c.dot)}">FMCSA SAFER snapshot</a>.</p>`;

  const drawOos = (charts) => charts.compareRates($('#oos-chart'), {
    caption: 'Out-of-service rates compared with national averages',
    rows: [
      { label: `Vehicle (${plural(i?.vi || 0, 'inspection')})`, value: vV.rate, ref: nat.vehicleOosRate, refLabel: 'National' },
      { label: `Driver (${plural(i?.di || 0, 'inspection')})`, value: dV.rate, ref: nat.driverOosRate, refLabel: 'National' },
    ],
  });
  const drawInsp = (charts) => charts.columns($('#insp-chart'), {
      caption: 'Inspections per month, split by outcome',
      labels: months.map((m) => month(m)),
      tickLabels: months.map((m) => (m.endsWith('-01') ? m.slice(0, 4) : month(m, false))),
      series: [
        { name: 'Passed (no out-of-service)', cls: 's1', values: i.m.map(([n, o]) => n - o) },
        { name: 'Out of service', cls: 's2', values: i.m.map(([, o]) => o) },
      ],
    });
  // Charts sit below the first screen on phones: fetch charts.js only when one is about to scroll into view.
  if ($('#oos-chart')) whenNear($('#oos-chart'), () => import('./charts.js').then(drawOos).then(() => $('#oos-chart').classList.remove('pending')));
  if (i) whenNear($('#insp-chart'), () => import('./charts.js').then(drawInsp).then(() => $('#insp-chart').classList.remove('pending')));

  const saveBtn = $('.save-btn');
  const paint = () => {
    const on = isSaved(c.dot);
    saveBtn.setAttribute('aria-pressed', String(on));
    $('.star', saveBtn).textContent = on ? '★' : '☆';
    $('.lbl', saveBtn).textContent = on ? 'Saved' : 'Save';
    saveBtn.title = on ? 'Remove from your saved companies' : 'Save to your list on this device (see /saved/)';
  };
  if (saveBtn) { paint(); saveBtn.addEventListener('click', () => { track(toggleSaved(c.dot) ? 'company_save' : 'company_unsave', { dot: c.dot }); paint(); }); }
  if (insOk) whenNear($('#insurance'), () => import('./insurance.js').then((m) => m.mount($('#insurance'), c, meta, saferUrl(c.dot))));
  if (badgeOk) whenNear($('#badge-slot'), () => import('./carrier-badge.js')
    .then((m) => m.renderBadge($('#badge-slot'), c, meta, vV, dV, windowText, saferUrl))
    .catch(() => $('#badge-slot').remove()));

  // Optional module from another workstream; the page must work without it. It is below the first screen, so it
  // starts right after the first screen has painted (not before it), so it is ready for printing.
  const slot = $('#violations-slot');
  let violations = null;
  const loadViolations = () => (violations ||= import('./violations.js')
    .then((m) => (typeof m.renderViolations === 'function' ? m.renderViolations(slot, c, meta) : null))
    .then(() => printCopyOfCategoryTable(slot))
    .catch((err) => { slot.replaceChildren(); console.info('violations module not available:', err?.message); })
    .finally(() => slot.classList.remove('pending')));
  slot.classList.add('pending');
  if ((i?.n || 0) >= 5) slot.classList.add('big'); // companies with inspections get the full violations card
  afterPaint(loadViolations);
  $('.print-btn').addEventListener('click', () => { track('company_print', { dot: c.dot }); loadViolations().then(() => window.print()); });
  $('.page-actions a[href^="/compare/"]')?.addEventListener('click', () => track('company_compare_start', { dot: c.dot }));
  // "Show as table" boxes come from charts.js and violations.js; toggle doesn't bubble, so listen in the capture phase.
  $('#main').addEventListener('toggle', (e) => { if (e.target.matches?.('details.table-view') && e.target.open) track('chart_table_open', { chart: e.target.closest('[id]')?.id || 'chart' }); }, true);
  track('company_view', { dot: c.dot, st: c.st, power_units: c.pu, has_oos_order: Boolean(c.oos), rating: c.rating || 'none', authority_active: authSum.active, rank_count: ranks.length });
}

/** Run fn once, when el comes within ~one screen of the viewport (immediately if IntersectionObserver is missing). */
function whenNear(el, fn) {
  if (!el) return;
  if (!('IntersectionObserver' in window)) { fn(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn(); }
  }, { rootMargin: '800px 0px' });
  io.observe(el);
}

/** Run fn once the browser has painted the current frame. */
function afterPaint(fn) {
  requestAnimationFrame(() => setTimeout(fn, 0));
}

/**
 * Website badge: offered only to companies that meet the "Safest fleets" minimums
 * (meta.thresholds.safest: trucks, driver and vehicle inspections), have no out-of-service order
 * and no Unsatisfactory rating, and whose vehicle AND driver out-of-service rates are at or below
 * the national averages.
 */
function qualifiesForBadge(c, meta, vV, dV) {
  const t = meta.thresholds?.safest || { minPowerUnits: 10, minDriverInsp: 20, minVehicleInsp: 20 };
  const i = c.insp;
  if (!i || c.oos || c.rating === 'U' || suspectSize(c.pu, c.drv, i.di + i.vi)) return false;
  if (c.pu < t.minPowerUnits || i.di < t.minDriverInsp || i.vi < t.minVehicleInsp) return false;
  return vV.rate != null && dV.rate != null && vV.rate <= meta.national.vehicleOosRate && dV.rate <= meta.national.driverOosRate;
}

/**
 * The violations module draws its category chart at a fixed height and keeps the numbers in a
 * closed "Show as table" element, which print can't open. Copy that table into a print-only block.
 */
function printCopyOfCategoryTable(slot) {
  const table = slot?.querySelector('.viol-cats table');
  if (!table || slot.querySelector('.viol-print-table')) return;
  const box = document.createElement('div');
  box.className = 'print-only viol-print-table';
  box.append(table.cloneNode(true));
  box.querySelector('caption')?.classList.remove('sr-only');
  slot.querySelector('.viol-cats').after(box);
}

/** Source line for Motus authority entries: the files, with their dates (meta.sources, written by build-data). */
function authSource(meta, c) {
  const s = meta.sources || {};
  const link = (x, fallback) => (x?.url ? `<a href="${esc(x.url)}">${esc(x.name || fallback)}</a>` : esc(fallback)) + (x?.updated ? ` (updated ${date(x.updated)})` : '');
  if (!c.auth.some((a) => a.ops)) { // releases before 2026-12-16: Motus rows filled companies past the legacy file
    return `Authority and insurance from ${link(s.motus, 'the FMCSA Motus carrier file')}. Revocation status is not in this file.`;
  }
  return `Authority and insurance from FMCSA's Motus registration files: ${link(s.authority, 'Motus Carrier')}, and ${link(s.motus, 'Motus Complete Carrier')} for companies that file does not list yet. Suspension notices from ${link(s.suspensions, 'Motus RevokeSuspend')}.`;
}

const STAT = { A: ['good', 'Active'], I: ['neutral', 'Inactive'], N: null };
function authBlock(a) {
  const st = entryStatus(a);
  const k = authKinds(a);
  // Licensing-file MC entries keep the common/contract split; Motus and FF entries use the normalised kinds.
  const rows = a.src === 'motus' || /^FF/i.test(a.docket || '')
    ? [['Motor carrier', k.carrier], ['Broker', k.broker], ['Freight forwarder', k.forwarder]]
    : [['Common carrier', a.common], ['Contract carrier', a.contract], ['Broker', a.broker]];
  const kinds = st === 'withdrawn' ? badge(...STATUS_BADGE.withdrawn)
    : rows.filter(([, s]) => STAT[s]).map(([label, s]) => badge(STAT[s][0], `${label}: ${STAT[s][1]}`)).join(' ');
  const hauls = [a.property && 'property', a.passenger && 'passengers', a.hhg && 'household goods'].filter(Boolean).join(', ');
  return `<h3>${esc(a.docket)}</h3>
    <p>${kinds || badge('neutral', 'No authority granted')}${a.appPend ? ` ${badge('warn', 'Application pending')}` : ''}${a.revPend && !a.revUnknown ? ` ${badge('bad', 'Revocation pending')}` : ''}${a.susp && isActive(a) ? ` ${badge('bad', 'Suspension notice')}` : ''}</p>
    <dl class="facts">
      ${a.src === 'motus' && a.status ? `<dt>FMCSA status</dt><dd>${esc(nice(a.status))}${a.type ? `: ${esc(a.type)}` : ''}</dd>` : ''}
      ${a.ops?.length ? `<dt>FMCSA status</dt><dd>${a.ops.map((o) => `${esc(o.type)}: ${esc(o.status)}`).join('<br>')}</dd>` : ''}
      ${a.susp && isActive(a) ? `<dt>Suspension notice</dt><dd>Served ${date(a.susp.served)}, takes effect ${date(a.susp.effective)}</dd>` : ''}
      ${hauls ? `<dt>Authorized for</dt><dd>${esc(hauls)}</dd>` : ''}
      ${a.bipdReq > 0 || a.bipdFile > 0 ? `<dt>Liability insurance</dt><dd>${a.bipdFile ? `$${int(a.bipdFile)} on file` : 'None on file'}${a.bipdReq ? ` (min. $${int(a.bipdReq)})` : ''}</dd>` : ''}
      ${a.cargoReq ? `<dt>Cargo insurance</dt><dd>${a.cargoFile ? 'On file' : 'Required but not on file'}</dd>` : ''}
      ${a.bondReq || a.bondFile ? `<dt>Broker bond</dt><dd>${a.bondFile ? 'On file' : 'Required but not on file'}</dd>` : ''}
    </dl>`;
}
