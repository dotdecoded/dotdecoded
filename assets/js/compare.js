// Company A vs Company B, for drivers weighing two job offers.
// Facts side by side; no winner, no colour that says one side is "better" than the other.
import {
  $, $$, params, layout, fail, getMeta, getCarrier, parseQuery, resolveNumber,
  esc, int, pct, date, monthsSince, nice, carrierName, plural, track,
} from './core.js';
import { sourceText } from './source.js';
import { badge, oosVerdict, RATING, OPERATION, suspectSize } from './safety.js';
import { compareRates } from './charts.js';
import { coveragePhrase } from './coverage.js';
import { rememberLookup } from './recent.js';
import { lazyAutocomplete } from './lazyac.js';
import { entryStatus, STATUS_BADGE, nonCarrierKind, authoritySummary, isActive } from './authority.js';

layout('compare');

const SIDES = ['a', 'b'];
const state = { a: null, b: null }; // { dot, c } | { dot, missing: true } | null
const safer = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;
let meta;

main().catch(fail);

async function main() {
  meta = await getMeta();
  for (const s of SIDES) setupPicker(s);
  $('#swap').addEventListener('click', () => {
    [state.a, state.b] = [state.b, state.a];
    for (const s of SIDES) fillInput(s);
    sync();
  });
  $('#copy-link').addEventListener('click', copyLink);
  await Promise.all(SIDES.map((s) => load(s, params.get(s))));
  for (const s of SIDES) fillInput(s);
  sync(false);
}

// ---------------------------------------------------------------- pickers

function setupPicker(side) {
  const form = $(`#pick-${side}`), input = $('input', form), clear = $('[data-clear]', form), msg = $('.picker-msg', form);
  lazyAutocomplete(input, {
    onPick: async (item) => { msg.textContent = ''; track('compare_pick', { slot: side, dot: item.dot }); await load(side, item.dot); fillInput(side); sync(); },
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = parseQuery(input.value);
    if (!input.value.trim()) return;
    if (p.type === 'name') { msg.textContent = 'Choose a company from the list, or type its USDOT or MC number.'; input.focus(); return; }
    msg.textContent = 'Looking it up…';
    const c = await resolveNumber(p);
    if (c) { msg.textContent = ''; state[side] = { dot: c.dot, c }; rememberLookup(c); track('compare_pick', { slot: side, dot: c.dot }); }
    else {
      msg.textContent = '';
      // An MC number gets the shared wording (carriercodec.js is already loaded by the lookup).
      const mcNote = p.type === 'mc' ? (await import('./carriercodec.js')).mcMissingHtml(p.n, date(meta.builtAt.slice(0, 10))) : '';
      state[side] = { dot: p.n, missing: true, kind: p.type, mcNote };
    }
    fillInput(side);
    sync();
  });
  clear.addEventListener('click', () => { state[side] = null; msg.textContent = ''; input.value = ''; fillInput(side); sync(); input.focus(); });
}

function fillInput(side) {
  const form = $(`#pick-${side}`), input = $('input', form), st = state[side];
  if (st?.c) input.value = `${carrierName(st.c)} (USDOT ${st.dot})`;
  else if (st?.missing) input.value = `${st.kind === 'mc' ? 'MC' : 'USDOT'} ${st.dot}`;
  else input.value = '';
  $('[data-clear]', form).hidden = !st;
}

async function load(side, raw) {
  const dot = Number(raw);
  if (!raw || !Number.isInteger(dot) || dot <= 0) { state[side] = null; return; }
  const c = await getCarrier(dot);
  state[side] = c ? { dot, c } : { dot, missing: true, kind: 'dot' };
}

/** Write ?a=&b= (shareable), then redraw. */
function sync(push = true) {
  const q = new URLSearchParams();
  for (const s of SIDES) if (state[s] && !(state[s].missing && state[s].kind === 'mc')) q.set(s, state[s].dot);
  const url = q.toString() ? `${location.pathname}?${q}` : location.pathname;
  if (push) history.replaceState(null, '', url);
  $('#tools').hidden = !(state.a || state.b);
  $('#copy-msg').textContent = '';
  if (state.a || state.b) track('compare_view', { a: state.a?.dot ?? null, b: state.b?.dot ?? null });
  render();
}

async function copyLink() {
  const msg = $('#copy-msg');
  try { await navigator.clipboard.writeText(location.href); msg.textContent = 'Link copied.'; track('share_copy', { page_type: 'compare', ok: true }); }
  catch { msg.textContent = `Copy this link: ${location.href}`; track('share_copy', { page_type: 'compare', ok: false }); }
}

// ---------------------------------------------------------------- facts per company

function span(months) {
  if (months == null) return null;
  if (months < 1) return 'less than a month';
  if (months < 24) return plural(months, 'month');
  return plural(Math.floor(months / 12), 'year');
}

/** Miles are self-reported; trust them only within the build's own thresholds. */
function milesOk(c) {
  const t = meta.thresholds?.miles;
  if (!c.miles || c.miles <= 1 || !c.pu) return false;
  if (!t) return true;
  const age = c.milesYear ? new Date().getFullYear() - Number(c.milesYear) : Infinity;
  return c.pu >= t.minPowerUnits && c.miles / c.pu <= t.maxPerTruck && age <= t.maxAgeYears;
}

const TREND = {
  better: (t) => `Fewer out of service: ${pct(t.recent)} in the last 12 months, ${pct(t.prior)} the year before`,
  worse: (t) => `More out of service: ${pct(t.recent)} in the last 12 months, ${pct(t.prior)} the year before`,
  same: (t) => `About the same: ${pct(t.recent)} in the last 12 months, ${pct(t.prior)} the year before`,
  none: () => 'Not enough inspections in both years to show a trend',
};

/** Each row: [label, html for A, html for B]. A section returns [title, rows, note]. */
function sections(A, B) {
  const nat = meta.national;
  const both = [A, B];
  const cell = (fn) => both.map((c) => (c ? fn(c) : '<span class="muted">n/a</span>'));
  const sub = (t) => `<small class="cell-note">${t}</small>`;

  const size = [
    ['Trucks (power units)', ...cell((c) => {
      const odd = suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0);
      return odd ? `<span class="muted">Unclear</span>${sub(`Reported ${int(c.pu)}, which looks like a typo`)}` : int(c.pu);
    })],
    ['Drivers', ...cell((c) => `${int(c.drv)}${sub(`${int(c.cdl)} with a CDL`)}`)],
    ['Drivers per truck', ...cell((c) => {
      if (!c.pu || !c.drv || suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0)) return '<span class="muted">Can’t tell</span>';
      return (c.drv / c.pu).toFixed(2);
    })],
    ['Miles driven in a year', ...cell((c) => (milesOk(c) ? `${int(c.miles)}${sub(`reported for ${esc(c.milesYear)}`)}` : '<span class="muted">Not reported or not usable</span>'))],
  ];

  const insp = [
    ['Roadside inspections', ...cell((c) => `${int(c.insp?.n || 0)}${c.insp?.last ? sub(`latest ${date(c.insp.last)}`) : ''}`)],
    ['Trucks put out of service', ...cell((c) => rateCell(c.insp?.vo, c.insp?.vi, nat.vehicleOosRate, 'vehicle'))],
    ['Drivers put out of service', ...cell((c) => rateCell(c.insp?.do, c.insp?.di, nat.driverOosRate, 'driver'))],
    ['Trend', ...cell((c) => esc((TREND[c.trend?.dir] || TREND.none)(c.trend || {})))],
  ];

  const crash = [
    ['Reported crashes', ...cell((c) => int(c.crash?.n || 0))],
    ['Fatal crashes', ...cell((c) => `${int(c.crash?.fatal || 0)}${c.crash?.killed ? sub(`${plural(c.crash.killed, 'person', 'people')} killed`) : ''}`)],
    ['People injured', ...cell((c) => int(c.crash?.injured || 0))],
    ['Last 12 months', ...cell((c) => (c.crash ? `${int(c.crash.r)}${sub(`${int(c.crash.p)} the year before`)}` : '0'))],
    ['Per 100 trucks', ...cell((c) => {
      if (!c.pu || suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0)) return '<span class="muted">Can’t tell</span>';
      return `${((c.crash?.n || 0) / c.pu * 100).toFixed(1)}${sub('over 24 months')}`;
    })],
  ];

  const auth = [
    ['Out-of-service order', ...cell((c) => (c.oos
      ? `${badge('bad', 'Ordered out of service')}${sub(`${esc(c.oos.reason || 'No reason given')}, ${date(c.oos.date)}`)}`
      : 'None on file'))],
    ['Operating authority', ...cell((c) => authorityText(c))],
    ['Liability insurance', ...cell((c) => insuranceText(c))],
    ['Safety rating', ...cell((c) => {
      const r = RATING[c.rating];
      return r ? `${badge(r.cls, r.word)}${sub(`rated ${date(c.ratingDate)}`)}` : `${badge('neutral', 'Not rated')}${sub('Most companies are never reviewed')}`;
    })],
  ];

  const reg = [
    ['Based in', ...cell((c) => `${esc(nice(c.city))}, ${esc(c.st)}`)],
    ['Operation', ...cell((c) => esc(OPERATION[c.op] || 'Unknown'))],
    ['Registered with FMCSA', ...cell((c) => (c.added ? `${date(c.added)}${sub(`${span(monthsSince(c.added))} ago`)}` : 'n/a'))],
    ['Registration last updated', ...cell((c) => {
      const age = monthsSince(c.mcs150);
      return c.mcs150 ? `${date(c.mcs150)}${age > 24 ? sub('More than 2 years ago, so counts may be out of date') : ''}` : 'n/a';
    })],
    ['Hazmat', ...cell((c) => (c.hm ? 'Yes' : 'No'))],
    ['Cargo hauled', ...cell((c) => (c.cargo?.length
      ? `<ul class="chips">${c.cargo.map((s) => `<li class="chip">${esc(meta.cargo.find((x) => x.slug === s)?.label || s)}</li>`).join('')}</ul>`
      : '<span class="muted">None listed</span>'))],
  ];

  return [
    ['Size', size, 'Truck, driver and mile counts are reported by each company on its MCS-150 form and are not checked by FMCSA.'],
    ['Inspections <small>last 24 months</small>', insp, `Out-of-service rates are shown only after 5 or more inspections. National averages: ${pct(nat.vehicleOosRate)} of trucks and ${pct(nat.driverOosRate)} of drivers inspected.`],
    ['Crashes <small>last 24 months</small>', crash, 'Crash counts include crashes where the company’s driver was not at fault. FMCSA does not publish fault in this file.'],
    ['Authority, insurance &amp; rating', auth, 'Insurance and authority change often. Check the live SAFER record before you sign anything.'],
    ['Registration', reg, ''],
  ];
}

function rateCell(oos, insp, national, what) {
  const v = oosVerdict(oos, insp, national);
  if (v.rate == null) return `<span class="muted">Not enough data</span>${`<small class="cell-note">${esc(v.text)}</small>`}`;
  // The badge compares each company with the national average (same wording as the company page), never A with B.
  return `<b class="num">${pct(v.rate)}</b> ${badge(v.cls, v.word)}<small class="cell-note">${int(oos)} of ${plural(insp, `${what} inspection`)}; national ${pct(national)}</small>`;
}

/** c.authUnknown (set by the build): the licensing file has no record yet, which is not the same as "no authority". */
function authGapText() {
  const t = meta?.coverage?.authority?.throughAdded;
  return t ? `Not in the public licensing file we use (it has no records for companies registered after ${date(String(t).slice(0, 6))})`
    : 'Not in the public licensing file we use (it has no records for the most recently registered companies)';
}

function authorityText(c) {
  if (c.authUnknown) return `<span class="muted">${esc(authGapText())}</span><small class="cell-note">Check it on the live SAFER record</small>`;
  if (!c.auth?.length) return `<span class="muted">No MC authority on file</span><small class="cell-note">${/AUTHORIZED FOR HIRE/.test(c.cls || '') ? 'For-hire companies crossing state lines normally need one' : 'Private and in-state companies usually don’t need one'}</small>`;
  const { brokerOnly } = authoritySummary(c);
  return c.auth.map((a) => {
    const st = entryStatus(a);
    const [cls, word] = STATUS_BADGE[st === 'pending' ? 'inactive' : st]; // pending keeps its own badge below, as before
    const kind = nonCarrierKind(a);
    return `<div class="auth-line"><span class="num">${esc(a.docket)}</span> ${badge(cls, word)}${a.revPend && !a.revUnknown ? ` ${badge('bad', 'Revocation pending')}` : ''}${a.susp && isActive(a) ? ` ${badge('bad', 'Suspension notice')} <small class="muted">takes effect ${date(a.susp.effective)}</small>` : ''}${a.appPend ? ` ${badge('warn', 'Application pending')}` : ''}${kind ? ` <small class="muted">${esc(kind)}</small>` : ''}</div>`;
  }).join('') + (brokerOnly ? `<small class="cell-note">Registered as ${esc(brokerOnly)}, not as a motor carrier</small>` : '');
}

function insuranceText(c) {
  if (c.authUnknown) return `<span class="muted">${esc(authGapText())}</span>`;
  const list = (c.auth || []).filter((a) => a.bipdReq || a.bipdFile);
  if (!list.length) return '<span class="muted">Nothing on file with an MC authority</span>';
  return list.map((a) => {
    // A shortfall only matters once authority on that docket is active (pending, withdrawn or lapsed dockets often have none filed).
    const short = a.bipdReq > 0 && a.bipdFile < a.bipdReq && isActive(a);
    return `<div>${a.bipdFile ? `$${int(a.bipdFile)} on file` : 'None on file'}${short ? ` ${badge('warn', 'Below required')}` : ''}<small class="cell-note">${a.bipdReq ? `Required minimum $${int(a.bipdReq)}` : 'No minimum listed'}${list.length > 1 ? ` (${esc(a.docket)})` : ''}</small></div>`;
  }).join('');
}

// ---------------------------------------------------------------- render

function cardBody(title, rows, note, i) {
  return `<h2 id="sec-${i}">${title}</h2>
      <div class="cmp-wrap"><table class="cmp" aria-labelledby="sec-${i}">
        <thead><tr><th scope="col"><span class="sr-only">Measure</span></th><th scope="col">${head('a')}</th><th scope="col">${head('b')}</th></tr></thead>
        <tbody>${rows.map(([label, a, b]) => `<tr><th scope="row">${label}</th><td data-side="A">${a}</td><td data-side="B">${b}</td></tr>`).join('')}</tbody>
      </table></div>
      ${note ? `<p class="src">${note}</p>` : ''}`;
}

// ---------------------------------------------------------------- insurance filings (#18), loaded on scroll

let insToken = 0;
/** The card exists only when this release has insurance files and a side has an authority docket. */
const insWanted = (A, B) => !!meta.insShards && [A, B].some((c) => c?.auth?.length);

/** Load both sides' insurance records (insurance.js and its data files, only now) and fill the card. */
function fillInsurance(slot, A, B, token) {
  return import('./insurance.js').then((m) => m.compareInsurance(slot, [A, B], meta,
    (rows, note) => cardBody('Insurance filings <small>on file and ended</small>', rows, note, 'ins'), () => token === insToken));
}

function head(side) {
  const st = state[side];
  const tag = `<span class="side-tag">${side.toUpperCase()}</span>`;
  if (!st) return `${tag} <span class="muted">Pick a company above</span>`;
  if (st.missing) return `${tag} ${st.kind === 'mc' ? 'MC' : 'USDOT'} ${st.dot}`;
  return `${tag} <a rel="nofollow" href="/carrier/?dot=${st.dot}">${esc(carrierName(st.c))}</a><small class="cell-note">USDOT ${st.dot}${st.c.dba ? ` · ${esc(nice(st.c.name))}` : ''}</small>`;
}

function missingNote(side) {
  const st = state[side];
  if (!st?.missing) return '';
  if (st.mcNote) return `<div class="alert info"><strong>${side.toUpperCase()}: MC ${st.dot} is not in our data</strong>${st.mcNote}</div>`;
  return `<div class="alert info"><strong>${side.toUpperCase()}: ${st.kind === 'mc' ? 'MC' : 'USDOT'} ${st.dot} is not in our data</strong>
    We only cover companies based in ${esc(coveragePhrase(meta.states.map((s) => s.st)))} with an active USDOT number. Look it up on the official
    <a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">FMCSA SAFER snapshot</a>.</div>`;
}

function render() {
  const out = $('#compare');
  const A = state.a?.c || null, B = state.b?.c || null;
  const names = SIDES.map((s) => (state[s]?.c ? carrierName(state[s].c) : null));
  document.title = A || B ? `${names[0] || 'Pick a company'} vs ${names[1] || 'Pick a company'} | DOTDecoded` : 'Compare two trucking companies | DOTDecoded';

  if (!state.a && !state.b) {
    out.innerHTML = `<section class="card compare-empty">
      <h2>How to use it</h2>
      <p>Type a company name, or the USDOT or MC number from the job offer, into each box and pick it from the list. You can share the page link with anyone.</p>
      <p>Example: <a href="/compare/?a=21800&b=29124">UPS vs Saia LTL Freight</a></p>
    </section>`;
    return;
  }

  const same = A && B && A.dot === B.dot ? '<div class="alert info"><strong>Same company on both sides</strong>A and B are the same USDOT number. Pick a different company for one side.</div>' : '';
  const secs = sections(A, B);
  out.innerHTML = `${missingNote('a')}${missingNote('b')}${same}
    ${A || B ? '<section class="card"><h2>Out-of-service rates <small>vs national average</small></h2><div id="cmp-chart"></div></section>' : ''}
    ${secs.map(([title, rows, note], i) => `<section class="card cmp-card">${cardBody(title, rows, note, i)}</section>${i === 3 && insWanted(A, B) ? '<section class="card cmp-card pending" id="cmp-ins" aria-busy="true"></section>' : ''}`).join('')}
    <section class="card">
      <h2>Before you decide</h2>
      <ul>
        <li>These numbers describe the company’s record, not the job. Ask each company about pay, home time and equipment.</li>
        <li>Call the company on a number you find yourself, not only the one in an ad.</li>
        ${SIDES.filter((s) => state[s]?.c).map((s) => `<li>Check ${esc(carrierName(state[s].c))} on its live <a href="${safer(state[s].dot)}">FMCSA SAFER record</a>.</li>`).join('')}
      </ul>
    </section>
    <p class="src">${esc(sourceText(date(meta.builtAt.slice(0, 10))))} Inspections and crashes from ${date(meta.window.start)} to ${date(meta.window.end)}.</p>`;

  const chart = $('#cmp-chart');
  if (chart) {
    // Only companies with at least one rate (5+ inspections) get bars; empty tracks say nothing
    // the table rows ("Not enough data") don't already say.
    const nat = meta.national, rows = [];
    const sides = [['A', A], ['B', B]].filter(([, c]) => c).map(([s, c]) => ({
      s, c,
      v: oosVerdict(c.insp?.vo, c.insp?.vi, nat.vehicleOosRate),
      d: oosVerdict(c.insp?.do, c.insp?.di, nat.driverOosRate),
    })).filter((x) => x.v.rate != null || x.d.rate != null);
    for (const { s, c, v } of sides) rows.push({ label: `${s} · ${carrierName(c)}: trucks (${plural(c.insp?.vi || 0, 'inspection')})`, value: v.rate, ref: nat.vehicleOosRate, refLabel: 'National' });
    for (const { s, c, d } of sides) rows.push({ label: `${s} · ${carrierName(c)}: drivers (${plural(c.insp?.di || 0, 'inspection')})`, value: d.rate, ref: nat.driverOosRate, refLabel: 'National' });
    if (rows.length) compareRates(chart, { caption: 'Share of inspections that ended out of service, compared with the national average', rows });
    else chart.closest('.card').remove();
  }
  const ins = $('#cmp-ins');
  if (ins) {
    const token = ++insToken;
    new IntersectionObserver((e, io) => {
      if (!e[0].isIntersecting) return;
      io.disconnect();
      fillInsurance(ins, A, B, token).catch(() => ins.remove());
    }, { rootMargin: '200px' }).observe(ins);
  }
  $$('.cmp a[href^="/carrier/"]').forEach((a) => a.addEventListener('click', () => {
    const s = state[SIDES.find((x) => String(state[x]?.dot) === new URL(a.href).searchParams.get('dot'))];
    if (s?.c) rememberLookup(s.c);
  }));
}
