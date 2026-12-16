// violations.html: "What inspectors write up" for one state, or for all built states (?st=US).
// Counts only: no company or driver names anywhere on this page.
import { $, $$, params, layout, getMeta, esc, int, pct, month, date } from './core.js';
import { getViolMeta, getViolState, catChart, sourceLine, windowText, share, ensureStyles, nationalHos, FOREIGN_NOTE, minPlaceInsp } from './violations.js';
import { placeName } from './states.js';
import { coveragePhrase } from './coverage.js';


// Plain-English lines, in our own words. Not legal advice; each links to the official rule.
const PLAIN = {
  '396.17C-PI': 'No proof the truck or trailer passed its annual (periodic) inspection. Keep the report or decal with the vehicle.',
  '392.2-SLLSR': 'State registration or tag problem: expired, missing or wrong plate registration.',
  '392.16-D': 'Driver not wearing a seat belt.',
  '391.41APC': 'Driving without a valid medical certificate: none on file with the state and none in hand. This is the out-of-service version.',
  '391.41A-MCPC': 'Valid medical certificate, but the driver could not show proof of it at the inspection. Usually not out of service.',
  '393.75A3-TAOL': 'A tire that is flat, leaking, or below half its maximum rated pressure. Check pressures on the pre-trip.',
  '390.21TB2-DOT': 'USDOT number missing from the side of the power unit, or not shown with the letters "USDOT".',
  '392.2-SLLUCR': 'Unified Carrier Registration (UCR) fee not paid for the year.',
  '392.2-SLLTCD': 'Did not obey a traffic control device: sign, signal or officer.',
  '393.9A-LIL': 'Identification lamps (the three-light bar) not working.',
  '395.24': 'ELD record problem: the driver did not enter required information or use the device as required.',
  '392.2-SLLLR': 'Broke a lane restriction, such as trucks barred from the left lane.',
  '393.47E': 'Brake out of adjustment (pushrod stroke too long). Out of service only when enough brakes are out.',
  '390.21TB1-MC': 'Company name not displayed on the side of the power unit.',
  '392.2-SLLS3': 'Speeding 11 to 14 mph over the limit.',
  '395.30B1-ELDDFR': 'Driver did not review and certify the ELD record.',
  '392.2-SLL': 'A state or local law violation recorded without more detail in the federal file.',
  '393.78A-WS': 'Windshield washers not working.',
  '395.8E-HOSPD': 'False log: the record of duty status does not match what happened.',
  '393.9A-LTSI': 'A turn signal on the back of the rearmost vehicle not working.',
  '393.9A-LFTSI': 'A front turn signal not working.',
  '393.75C-TAOTD-LT2/32': 'Tire tread under 2/32 inch (non-steer tires).',
  '395.8A1-HOSP': 'No record of duty status at all, or not kept the required way (usually the ELD).',
  '395.8A': 'Log not kept in the required form and manner.',
  '393.95A1': 'No fire extinguisher, or one that is not properly rated.',
  '393.9A-LCL': 'Clearance lamps not working.',
  '392.2-SLLIRP': 'IRP apportioned registration problem for interstate travel.',
  '393.95F': 'Warning triangles (stopped-vehicle warning devices) missing or not right.',
  '393.95A4-EEUS': 'Fire extinguisher not secured.',
  '383.23A2-LCDLN': 'Driving a CMV without a valid CDL.',
  '393.45B2-B-AIR': 'Air brake hose or tubing damaged or not secured.',
  '396.3A1-BOS': 'Defective brakes on 20% or more of the service brakes. Always out of service.',
  '393.9A-LSML': 'Side marker lamps not working.',
  '393.9A-LSLI': 'A stop (brake) lamp not working.',
  '392.2-SLLTL': 'Other traffic law violation.',
  '392.2-SLLS2': 'Speeding 6 to 10 mph over the limit.',
  '392.2-SLLS4': 'Speeding 15 mph or more over the limit.',
  '393.53B-B': 'Automatic slack adjuster not keeping the brake in adjustment.',
  '393.45D-B': 'Audible air leak at a brake connection.',
  '393.9A-LHWS': 'Hazard (four-way) flashers not working.',
  '393.60D': 'Window tint lets through less than 70% of light.',
  '392.2-SLLCP': 'Using a cell phone while driving, under state law.',
  '392.2-SLLML': 'Failed to stay in the lane.',
  '392.2-INAT': 'Inattentive or distracted driving.',
  '392.82DUMT': 'Holding a mobile phone while driving.',
  '393.9A-LSLIWR': 'Both stop (brake) lamps out when they should be on.',
  '393.100B-C': 'Cargo not secured, so it could leak, spill, blow or fall off.',
  '393.43DBMA': 'Trailer breakaway brake not hooked up to the towing vehicle.',
  '393.45B2-BHTD': 'Air hose or tubing worn or damaged into the outer reinforcement layer.',
  '392.9A2-C': 'Truck parts or dunnage not secured.',
  '393.75C-TAOTD-LT1/32': 'Tire tread under 1/32 inch in several places.',
  '393.75A3-TAOLTIS': 'Tire leaking in the tread area and below half its rated pressure.',
  '391.11B2-Q': 'Driver could not meet the English-language proficiency requirement at the inspection.',
  '393.43D-B': 'Trailer or dolly breakaway braking system missing or not working.',
  '393.75A3': 'Flat tire or audible air leak.',
  '393.41-BNPB': 'Parking brake on the power unit not working or missing.',
  '392.4A-DOSP': 'Drugs or other prohibited substances in the driver\'s possession while on duty.',
  '396.3A1-HCM': 'Hub bearing cap, plug or filler plug missing or broken.',
  '393.23-LEU': 'Trailer lights all dead because the electrical line is not connected.',
};

const ecfr = (code) => {
  const m = /^(\d{2,3})\.(\d+)/.exec(code);
  return m ? { sec: `${m[1]}.${m[2]}`, url: `https://www.ecfr.gov/current/title-49/section-${m[1]}.${m[2]}` } : null;
};
const official = (d) => d.replace(/^[A-Za-z ()/-]+ - /, '').replace(/\s+Explain$/, '').trim();

layout('state');
main().catch((err) => {
  console.error(err);
  document.title = 'Not covered yet | DOTDecoded';
  $('#main').innerHTML = `<h1>Not covered yet</h1>
    <p>Violation data for this page isn't available right now. Try the <a href="/violations/">violations page</a> or a <a href="/states/">state page</a>.</p>`;
});

async function main() {
  const vmeta = await getViolMeta().catch(() => null);
  if (!vmeta?.states?.length) throw new Error('No violation data (data/viol/meta.json missing or empty)');
  const built = vmeta.states.map((x) => x.st);
  const nat = nationalHos(vmeta);
  // meta.us: US.json was written (every place is published). Older builds: implied by an exact figure.
  const hasUS = typeof vmeta.us === 'boolean' ? vmeta.us : !!nat?.exact;
  const st = (params.get('st') || (hasUS ? 'US' : built[0] || 'GA')).toUpperCase();
  const isUS = st === 'US';
  const s = (isUS && !hasUS) ? null : await getViolState(st).catch(() => null);
  ensureStyles();
  const picker = placePicker(built, hasUS, st);
  if (!s) {
    document.title = 'Not covered yet | DOTDecoded';
    $('#main').innerHTML = `<h1>Not covered yet</h1>${picker}<p>We have violation data for ${built.map((x) => `<a href="/violations/?st=${x}">${esc(placeName(x))}</a>`).join(', ')}${hasUS ? ', and <a href="/violations/?st=US">all of them together</a>' : ''}.</p>`;
    wirePicker();
    return;
  }
  const scope = isUS ? coveragePhrase(s.scope || built) : '';
  // "the U.S. Virgin Islands", "the Northern Mariana Islands"; states and Puerto Rico stay bare.
  const name = isUS ? 'the United States' : /^(U\.S\.|Northern )/.test(placeName(st)) ? `the ${placeName(st)}` : placeName(st);
  const basedIn = isUS ? `carriers based in ${scope}` : `trucking companies based in ${name}`;
  document.title = `What inspectors write up in ${name} | DOTDecoded`;
  // Below the minimum, a place's own page gives counts only: no place-wide rates or comparisons.
  const min = minPlaceInsp(vmeta);
  const smallInsp = !isUS && s.inspections < min;
  const smallHos = !isUS && s.hos.driverInsp < min;
  const tooFew = (n, what) => `Not enough data to give a rate (${int(n)} ${what}; we need ${int(min)})`;
  const labels = Object.fromEntries(vmeta.categories.map((c) => [c.key, c.label]));
  const win = windowText(vmeta.window);
  const src = sourceLine(vmeta);
  const medA = s.topCodes.concat(s.driverLeaders, s.oosLeaders).find((r) => r.code === '391.41APC');
  const medB = s.topCodes.concat(s.driverLeaders, s.oosLeaders).find((r) => r.code === '391.41A-MCPC');

  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › ${isUS ? '' : `<a href="/state/?st=${st}">${esc(placeName(st))}</a> › `}Violations</nav>
    <h1>What inspectors write up in ${esc(name)}</h1>
    ${picker}
    <p class="lede">Every violation recorded at roadside inspections of ${esc(basedIn)}, ${esc(win)}.${isUS ? ` ${FOREIGN_NOTE}` : ''} Use it as a pre-trip checklist: these are the things inspectors find most, and the ones that most often stop a truck or a driver.</p>
    <p class="src">${src} Data built ${date(vmeta.builtAt.slice(0, 10))}, covering inspections from ${date(vmeta.window.start)} to ${date(vmeta.window.end)}.</p>

    <div class="tiles">
      <div class="tile"><div class="label">Inspections</div><div class="value">${int(s.inspections)}</div><div class="note">of companies based in ${isUS ? 'the U.S.' : esc(name)}, anywhere in the US</div></div>
      <div class="tile"><div class="label">With a violation</div><div class="value">${smallInsp ? int(s.inspectionsWithViolations) : pct(s.inspectionsWithViolations / s.inspections, 0)}</div><div class="note">${smallInsp ? `of ${int(s.inspections)} inspections; too few for a rate` : `${int(s.inspectionsWithViolations)} inspections found at least one`}</div></div>
      <div class="tile"><div class="label">Violations</div><div class="value">${int(s.violations)}</div><div class="note">${int(s.driverViolations)} written against the driver</div></div>
      <div class="tile"><div class="label">Out of service</div><div class="value">${smallInsp ? int(s.oos) : share(s.oos, s.violations)}</div><div class="note">${smallInsp ? `of ${int(s.violations)} violations; too few for a rate` : `${int(s.oos)} violations stopped the truck or driver`}</div></div>
    </div>

    <section class="card">
      <h2>What most often puts a truck or driver out of service <small>${esc(win)}</small></h2>
      <p class="muted">Ranked by how many times each violation took a truck or driver off the road. The share shows how often that write-up ended in out-of-service.</p>
      ${medA && medB ? `<div class="alert info"><strong>Medical certificate: two different codes</strong>
        <b>${esc(medA.code)}</b> means there is no valid medical certificate at all, neither on file with the state nor in hand. It put the driver out of service ${share(medA.oos, medA.n)} of the time here (${int(medA.oos)} of ${int(medA.n)}).
        <b>${esc(medB.code)}</b> means the certificate is valid but the driver could not show proof of it. That one ended in out-of-service ${share(medB.oos, medB.n)} of the time (${int(medB.oos)} of ${int(medB.n)}).</div>` : ''}
      ${codeList(s.oosLeaders.slice(0, 15), labels, 'oos')}
      <p class="src">${src}</p>
    </section>

    <section class="card">
      <h2>Most common write-ups <small>${esc(win)}</small></h2>
      <p class="muted">The violations inspectors recorded most, whether or not they took anyone off the road.</p>
      ${codeList(s.topCodes.slice(0, 20), labels, 'n')}
      <p class="src">${src}</p>
    </section>

    <section class="card">
      <h2>Write-ups against the driver <small>${esc(win)}</small></h2>
      <p class="muted">Violations recorded against the driver rather than the truck or trailer: licence, medical card, logs, seat belt, phone and traffic. No drivers are named here or anywhere on this site.</p>
      ${codeList(s.driverLeaders.slice(0, 15), labels, 'driver')}
      <p class="src">${src}</p>
    </section>

    <section class="card">
      <h2>By category <small>${esc(win)}</small></h2>
      <p class="muted">All ${int(s.violations)} violations grouped by kind of problem. Hours of service: ${smallHos ? `${int(s.hos.withHos)} of ${int(s.hos.driverInsp)} driver inspections had at least one hours-of-service violation. ${tooFew(s.hos.driverInsp, 'driver inspections')}.` : `${pct(s.hos.rate)} of ${int(s.hos.driverInsp)} driver inspections had at least one hours-of-service violation${isUS ? `, across all ${esc(basedIn)}. ${FOREIGN_NOTE}` : nat?.exact ? `, compared with ${pct(nat.rate)} across all carriers based in ${esc(nat.phrase)}. ${FOREIGN_NOTE}` : '.'}`}</p>
      ${smallInsp ? `<p class="nodata">${tooFew(s.inspections, 'inspections')}. The bars show counts only.</p>` : ''}
      <div id="cats"></div>
      <p class="src">${src}</p>
    </section>

    ${isUS && s.states ? `<section class="card">
      <h2>By state <small>${esc(win)}</small></h2>
      <p class="muted">Counts and rates for carriers based in each place. Not a ranking: where carriers are based says little about any one company. Places with fewer than ${int(minPlaceInsp(vmeta))} inspections (or driver inspections, for hours of service) show "not enough data", and the count is shown beside every rate.</p>
      <div id="states"></div>
      <p class="src">${src}</p>
    </section>` : ''}

    <section class="card">
      <h2>By month <small>two years of data</small></h2>
      <p class="muted">Violations recorded each month, ${esc(win)}. That is only two years, so one unusual month can stand out. We only call a pattern seasonal when both years show it.</p>
      <div class="toolbar viol-pick" role="group" aria-label="Category">
        <button type="button" class="chip" data-k="" aria-pressed="true">All violations</button>
        ${vmeta.categories.filter((c) => s.categories.find((x) => x.key === c.key)?.n >= 1000).map((c) => `<button type="button" class="chip" data-k="${c.key}" aria-pressed="false">${esc(c.label)}</button>`).join('')}
      </div>
      <div id="months"></div>
      <div id="season"></div>
      <p class="src">Counts by month of inspection. ${src}</p>
    </section>

    <section class="card">
      <h2>About this page</h2>
      <ul>
        <li>These are counts of what inspectors recorded, not a rating of any company. No company or driver is named on this page.</li>
        <li>The plain-English lines are our own summaries. They are <b>not legal advice</b>. Each code links to the official rule on eCFR, and the exact rule and any exceptions are there.</li>
        <li>Out-of-service means the inspector stopped the truck or driver until the problem was fixed. Many common violations, like seat belts or paperwork, never take anyone off the road.</li>
        <li>${isUS ? `Covers ${esc(basedIn)}. ${FOREIGN_NOTE}` : `Inspections of ${esc(name)}-based companies can happen in any state.`}</li>
        ${s.violTotalInInspectionFile > s.violations ? `<li>The inspection records count ${int(s.violTotalInInspectionFile)} violations; FMCSA's violation file has details for ${int(s.violations)} of them. The ${int(s.violTotalInInspectionFile - s.violations)} without details can't be sorted by code, so they are left out.</li>` : ''}
      </ul>
      <p class="src">${src}</p>
    </section>`;

  catChart($('#cats'), vmeta.categories
    .map((c) => { const x = s.categories.find((y) => y.key === c.key); return { label: c.label, n: x?.n || 0, oos: x?.oos || 0 }; })
    .filter((r) => r.n).sort((a, b) => b.n - a.n), `Violations by category, ${name}`, { shares: !smallInsp });

  const ks = vmeta.categories.map((c) => c.key);
  // charts.js loads on first draw; only the latest requested category is drawn, so a click
  // made before the module arrives is not overwritten by the initial "all violations" draw.
  let wantKey = '';
  const drawMonths = async (key) => {
    wantKey = key;
    const { columns } = await import('./charts.js');
    if (key !== wantKey) return;
    const i = key ? ks.indexOf(key) : -1;
    const series = key
      ? [{ name: labels[key], cls: 's1', values: s.months.map((m) => m.cats[i]) }]
      : [{ name: 'Other violations', cls: 's1', values: s.months.map((m) => m.n - m.oos) }, { name: 'Out of service', cls: 's2', values: s.months.map((m) => m.oos) }];
    columns($('#months'), {
      caption: key ? `${labels[key]} violations per month` : 'Violations per month, split by outcome',
      labels: s.months.map((m) => month(m.month)),
      tickLabels: s.months.map((m) => (m.month.endsWith('-01') ? m.month.slice(0, 4) : month(m.month, false))),
      series, total: 'All violations',
    });
  };
  const monthsHost = $('#months');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); drawMonths(wantKey); } }, { rootMargin: '600px 0px' });
    io.observe(monthsHost);
  } else drawMonths('');
  $$('.viol-pick button').forEach((b) => b.addEventListener('click', () => {
    $$('.viol-pick button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawMonths(b.dataset.k);
  }));
  $('#season').innerHTML = smallInsp ? `<p class="src">${tooFew(s.inspections, 'inspections')}, so we don't look for seasonal patterns here.</p>` : seasonText(s, vmeta, labels);
  if (isUS && s.states) statesTable($('#states'), s.states, minPlaceInsp(vmeta));
  wirePicker();
}

function codeItem(r, labels, rank) {
  const e = ecfr(r.code);
  const plain = PLAIN[r.code];
  const n = rank === 'oos' ? r.oos : rank === 'driver' ? r.driver : r.n;
  const unit = rank === 'oos' ? 'times out of service' : rank === 'driver' ? 'against the driver' : 'times';
  return `<li>
    <div class="vc-head"><code>${esc(r.code)}</code><span class="vc-cat">${esc(labels[r.cat] || '')}</span></div>
    <p class="vc-plain">${esc(plain || official(r.desc) || 'No description in the FMCSA file.')}</p>
    <p class="vc-stats"><b>${int(n)}</b> ${unit}${rank !== 'n' ? ` · ${int(r.n)} write-ups` : ''} · out of service ${share(r.oos, r.n)}${e ? ` · <a href="${e.url}">49 CFR ${e.sec}</a>` : ''}</p>
    ${plain && r.desc ? `<details class="vc-official"><summary>FMCSA wording</summary>${esc(r.desc)}</details>` : ''}
  </li>`;
}

/** First `show` items, the rest behind a "Show more". Numbering continues. */
function codeList(rows, labels, rank, show = 10) {
  const head = rows.slice(0, show), rest = rows.slice(show);
  return `<ol class="viol-codes">${head.map((r) => codeItem(r, labels, rank)).join('')}</ol>${rest.length ? `<details class="vc-more"><summary>Show ${rest.length} more</summary><ol class="viol-codes" start="${show + 1}" style="counter-reset: vc ${show}">${rest.map((r) => codeItem(r, labels, rank)).join('')}</ol></details>` : ''}`;
}

/**
 * Seasonal notes. Year 1 = first 12 months of the window, year 2 = the last 12.
 * For each category with 1,000+ violations, compare its share of all violations in
 * Dec to Feb with Jun to Aug. Call it seasonal only if both years lean the same way by 15%+.
 */
function seasonText(s, vmeta, labels) {
  const ks = vmeta.categories.map((c) => c.key);
  const winter = new Set(['12', '01', '02']), summer = new Set(['06', '07', '08']);
  const shareIn = (yr, set, i) => {
    const ms = s.months.slice(yr * 12, yr * 12 + 12).filter((m) => set.has(m.month.slice(5)));
    const all = ms.reduce((a, m) => a + m.n, 0);
    return all ? ms.reduce((a, m) => a + m.cats[i], 0) / all : null;
  };
  const notes = [];
  s.categories.forEach((c) => {
    if (c.n < 1000) return;
    const i = ks.indexOf(c.key);
    const r = [0, 1].map((y) => { const w = shareIn(y, winter, i), su = shareIn(y, summer, i); return w && su ? { w, su, ratio: w / su } : null; });
    if (r.some((x) => !x)) return;
    const dir = r.every((x) => x.ratio >= 1.15) ? 'winter' : r.every((x) => x.ratio <= 1 / 1.15) ? 'summer' : null;
    if (dir) notes.push({ label: labels[c.key], dir, r });
  });
  const yr = (y) => `${month(s.months[y * 12].month)} to ${month(s.months[y * 12 + 11].month)}`;
  if (!notes.length) return '<p class="src">No category made up a clearly bigger share of violations in winter than in summer (or the reverse) in both years.</p>';
  return `<h3 class="viol-sub">Seen in both years</h3><ul>${notes.map((n) => `<li><b>${esc(n.label)}</b> made up a bigger share of violations in ${n.dir === 'winter' ? 'winter (Dec to Feb)' : 'summer (Jun to Aug)'} than in ${n.dir === 'winter' ? 'summer (Jun to Aug)' : 'winter (Dec to Feb)'}, in both years: ${n.r.map((x, y) => `${pct(x.w)} vs ${pct(x.su)} in ${yr(y)}`).join('; ')} (winter vs summer).</li>`).join('')}</ul>
    <p class="src">Share of each season's violations, so busier inspection months don't skew it. Two years is a short record; treat these as patterns to watch, not rules.</p>`;
}

// ---------------------------------------------------------------- place picker

function placePicker(built, hasUS, current) {
  if (built.length < 2 && !hasUS) return '';
  const opts = [...(hasUS ? [['US', 'United States']] : []), ...built.map((x) => [x, placeName(x)]).sort((a, b) => a[1].localeCompare(b[1]))];
  return `<form class="toolbar viol-place" action="/violations/">
    <label for="viol-st">Show</label>
    <select id="viol-st" name="st">${opts.map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <noscript><button class="btn secondary">Go</button></noscript>
  </form>`;
}
function wirePicker() {
  const sel = $('#viol-st');
  if (sel) sel.addEventListener('change', () => { location.search = `?st=${encodeURIComponent(sel.value)}`; });
}

// ---------------------------------------------------------------- states table (US view)

const nd = (n, what) => `<small class="muted">Not enough data</small><br><small>${int(n)} ${what}</small>`;

/** Sortable; rates under the minimum show "not enough data" and always sort last. No colours, no ranks. */
function statesTable(host, rows, min) {
  const r = (part, whole, ok) => (ok ? part / whole : null);
  const cols = [
    { key: 'name', label: 'Place', val: (x) => placeName(x.st), html: (x) => `<a href="/violations/?st=${x.st}">${esc(placeName(x.st))}</a>` },
    { key: 'insp', label: 'Inspections', num: true, val: (x) => x.inspections, html: (x) => int(x.inspections) },
    { key: 'wv', label: 'With a violation', num: true, val: (x) => r(x.inspectionsWithViolations, x.inspections, x.inspections >= min),
      html: (x) => (x.inspections >= min ? `${pct(x.inspectionsWithViolations / x.inspections, 0)}<br><small>${int(x.inspectionsWithViolations)} of ${int(x.inspections)}</small>` : nd(x.inspections, 'inspections')) },
    { key: 'oos', label: 'Out-of-service share', num: true, val: (x) => r(x.oos, x.violations, x.inspections >= min && x.violations > 0),
      html: (x) => (x.inspections >= min && x.violations ? `${share(x.oos, x.violations)}<br><small>${int(x.oos)} of ${int(x.violations)} violations</small>` : nd(x.inspections, 'inspections')) },
    { key: 'hos', label: 'Hours-of-service rate', num: true, val: (x) => r(x.hos.withHos, x.hos.driverInsp, x.hos.driverInsp >= min),
      html: (x) => (x.hos.driverInsp >= min ? `${pct(x.hos.rate)}<br><small>${int(x.hos.withHos)} of ${int(x.hos.driverInsp)} driver insp.</small>` : nd(x.hos.driverInsp, 'driver inspections')) },
  ];
  const byName = (a, b) => placeName(a.st).localeCompare(placeName(b.st));
  const order = [...rows].sort(byName);
  let sortKey = 'name', dir = 1;
  const render = () => {
    host.innerHTML = `<div class="table-wrap" tabindex="0" role="region" aria-label="Violation counts and rates by place"><table class="viol-states">
      <caption class="sr-only">Violation counts and rates by place</caption>
      <thead><tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}" ${sortKey === c.key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-k="${c.key}">${c.label}</button></th>`).join('')}</tr></thead>
      <tbody>${order.map((x) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''}">${c.html(x)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
    $$('th button', host).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k;
      dir = sortKey === k ? -dir : (k === 'name' ? 1 : -1);
      sortKey = k;
      const col = cols.find((c) => c.key === k);
      order.sort((a, b2) => {
        const x = col.val(a), y = col.val(b2);
        if (x == null && y == null) return byName(a, b2);
        if (x == null) return 1; // not enough data always last, whichever direction
        if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
      render();
      $(`th button[data-k="${k}"]`, host)?.focus();
    }));
  };
  render();
}
