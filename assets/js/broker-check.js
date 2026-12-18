// Broker check (/broker-check/): what the public FMCSA registration says about a freight broker.
// Same lookup flow as the job-offer check (check.js): USDOT, MC or a name through the shared search.
// Wording rule: "matches an active broker registration", never "safe", "legit" or "scam" about a company.
import { $, params, layout, fail, getMeta, getCarrier, parseQuery, resolveNumber, esc, int, date, monthsSince, nice, plural, track } from './core.js';
import { sourceText } from './source.js';
import { coveragePhrase } from './coverage.js';
import { rememberLookup } from './recent.js';
import { lazyAutocomplete } from './lazyac.js';
import { brokerFacts, brokerOutcome } from './broker.js';

layout('check');
const form = $('#bc-form'), input = $('#bc-q'), out = $('#bc-out');
let meta;

const saferDot = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;
const saferMc = (mc) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=MC_MX&query_string=${mc}`;
// FMCSA's licensing and insurance record of a USDOT number (the link SAFER itself gives since Motus).
const motusRecord = (dot) => `https://motus.dot.gov/customer/${dot}/account`;
const SAFER = 'https://safer.fmcsa.dot.gov/CompanySnapshot.aspx';
const badge = (cls, text) => `<span class="badge ${cls}">${esc(text)}</span>`; // same markup as safety.js badge()
const STATUS_BADGE = { Active: 'good', Pending: 'warn', Inactive: 'neutral', Withdrawn: 'neutral' };
const STATUS_WORD = { Active: 'Active', Pending: 'Application pending', Inactive: 'Not active', Withdrawn: 'Application withdrawn' };

main().catch(fail);

async function main() {
  meta = await getMeta();
  setSource();
  lazyAutocomplete(input, { onPick: (item) => { setUrl({ dot: item.dot }); showDot(item.dot, 'name').catch(fail); } });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return;
    setUrl({ q: v });
    run(v).catch(fail);
  });
  out.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-dot]');
    if (b) { setUrl({ dot: b.dataset.dot }); showDot(Number(b.dataset.dot), 'name').catch(fail); }
  });
  const dot = params.get('dot'), q = params.get('q');
  if (dot && /^\d{1,8}$/.test(dot)) await showDot(Number(dot));
  else if (q) { input.value = q; await run(q); }
}

/** Source line: "FMCSA data" and the build date (dataset names live on /about/ only). */
function setSource() {
  $('#bc-src').textContent = `${sourceText(date(meta.builtAt.slice(0, 10)))} Registrations change daily; SAFER and the FMCSA licensing record are the live record.`;
}

function setUrl(o) { history.replaceState(null, '', `${location.pathname}?${new URLSearchParams(o)}`); }

async function run(v) {
  out.innerHTML = '<p class="loading">Checking</p>';
  const p = parseQuery(v);
  if (p.type !== 'name') {
    const c = await resolveNumber(p);
    if (c) { setUrl({ dot: c.dot }); return result(c, p); }
    return notFoundNumber(p, p.type === 'mc' ? await import('./carriercodec.js') : null);
  }
  if (v.trim().length < 2) { out.innerHTML = '<p>Type at least two letters of the broker name, or its MC or USDOT number.</p>'; return; }
  const { suggest, placeText } = await import('./autocomplete.js');
  const list = await suggest(v, 12);
  if (!list.length) return notFoundName(v);
  if (list.length === 1) { setUrl({ dot: list[0].dot }); return showDot(list[0].dot, 'name'); }
  out.innerHTML = `<section class="card">
    <h2>${list.length >= 12 ? 'Many' : list.length} companies match that name</h2>
    <p>Pick the one on your rate confirmation or load offer. Compare the city and the MC number. Similar names are common, and fake brokers sometimes use a name close to a real broker's.</p>
    <div class="results">${list.map((r) => `<button type="button" class="result pick-row" data-dot="${r.dot}">
      <b>${esc(nice(r.name))}</b>${r.dba && r.dba !== r.name ? ` <small class="muted">doing business as ${esc(nice(r.dba))}</small>` : ''}
      <span class="meta">USDOT ${r.dot} · ${esc(placeText(r))}</span></button>`).join('')}</div>
    ${list.length >= 12 ? '<p class="src">Showing the 12 closest names. Add a word from the name, or use the MC number, to narrow it down.</p>' : ''}
  </section>`;
}

async function showDot(dot, via = 'dot') {
  out.innerHTML = '<p class="loading">Checking</p>';
  const c = await getCarrier(dot);
  if (c) { input.value = `USDOT ${c.dot}`; return result(c, { type: 'dot', n: dot }, via); }
  return notFoundNumber({ type: 'dot', n: dot });
}

const coverage = () => coveragePhrase(meta.states.map((s) => s.st));

function notFoundNumber(p, codec = null) {
  track('broker_check_result', { ...(p.type === 'mc' ? {} : { dot: p.n }), outcome: 'not_found', via: p.type === 'mc' ? 'mc' : 'dot' });
  const label = p.type === 'mc' ? `MC ${p.n}` : `USDOT ${p.n}`;
  document.title = `${label}: not in our data | DOTDecoded`;
  out.innerHTML = `<section class="card check-result">
    <h2>${esc(label)} is not in our data</h2>
    ${codec ? `<p>${codec.mcMissingHtml(p.n, date(meta.builtAt.slice(0, 10)))}</p>` : ''}
    <p>We cover companies based in ${esc(coverage())} with an active USDOT number. This number could belong to a broker with an inactive USDOT number, one registered too recently for our copy, or no company at all. We can’t tell which from our data, so check the live record before you book or haul.</p>
    <p><a class="btn" href="${p.type === 'mc' ? saferMc(p.n) : saferDot(p.n)}">Look up ${esc(label)} on FMCSA SAFER</a></p>
    <p class="src">SAFER is the official FMCSA record and covers every state. Its snapshot links to the broker’s licensing and insurance record.</p>
  </section>`;
}

function notFoundName(v) {
  track('broker_check_result', { outcome: 'not_found', via: 'name' });
  document.title = 'No matching broker | DOTDecoded';
  out.innerHTML = `<section class="card check-result">
    <h2>No company with that name in our data</h2>
    <p>We found no active registration named “${esc(v)}” among companies based in ${esc(coverage())}. The broker may use a different legal name, be based elsewhere, or the name may be misspelled. Use the MC number from the rate confirmation instead.</p>
    <p><a class="btn" href="${SAFER}">Search FMCSA SAFER</a></p>
  </section>`;
}

function span(months) {
  if (months == null) return null;
  if (months < 1) return 'less than a month';
  if (months < 24) return plural(months, 'month');
  return plural(Math.floor(months / 12), 'year');
}

const money = (n) => `$${int(n)}`;
const docketList = (list) => list.map((d) => esc(d.docket)).join(', ');

function result(c, p, via = p.type === 'mc' ? 'mc' : 'dot') {
  rememberLookup(c);
  const f = brokerFacts(c);
  const name = nice(c.dba || c.name);
  const built = date(meta.builtAt.slice(0, 10));
  const age = monthsSince(c.added);
  const motus = (c.auth || []).some((a) => Array.isArray(a.ops));
  document.title = `${name} (USDOT ${c.dot}): broker check | DOTDecoded`;
  track('broker_check_result', { dot: c.dot, outcome: brokerOutcome(f), bond: f.bondMissing.length ? 'missing' : 'ok', carrier: (f.carrier || 'none').toLowerCase(), via });
  const who = p.type === 'mc' ? `MC ${p.n} belongs to USDOT ${c.dot}, which` : `USDOT ${c.dot}`;
  const lead = {
    Active: [`${who} <b>matches an active broker registration</b> in FMCSA’s records.`, 'Broker registration found'],
    Pending: [`${who} has a broker application <b>pending</b> with FMCSA. The broker authority is not active yet.`, 'Broker application pending'],
    Inactive: [`${who} held broker authority before, but <b>none is active</b> in our data.`, 'No active broker authority'],
    Withdrawn: [`${who} applied for broker authority, but the application was <b>withdrawn</b> and none is active in our data.`, 'No active broker authority'],
  }[f.broker] || [`${who} is registered with FMCSA but holds <b>no broker authority</b> in our data.`, 'No broker authority on file'];

  // Facts worth a second look, stated as facts.
  const notes = [];
  if (c.oos) notes.push(['bad', 'Ordered out of service by FMCSA', `${esc(c.oos.reason || 'No reason given')}. Order dated ${date(c.oos.date)} and not lifted as of our data.`]);
  for (const b of f.bondMissing) notes.push(['bad', `Broker bond or trust fund not on file (${esc(b.docket)})`, `FMCSA’s record in our data says this broker authority requires a bond or trust fund (form BMC-84 or BMC-85, $75,000 minimum) and none is on file. One may have been filed since ${built}: check the live licensing record.`]);
  for (const b of f.suspended) notes.push(['warn', `Suspension notice served (${esc(b.docket)})`, `In our data, FMCSA served a notice on ${date(b.susp.served)} that this authority will be suspended on ${date(b.susp.effective)}. A common cause is a cancelled bond, trust fund or insurance filing; the company can still file a new one before that date.`]);
  for (const b of f.revPend) notes.push(['warn', `Authority revocation pending (${esc(b.docket)})`, 'FMCSA has started revoking this authority, often because a bond, trust fund or insurance filing was cancelled.']);
  if (f.broker === 'Active' && f.carrier === 'Active') notes.push(['info', 'Also holds motor-carrier authority', `The same USDOT number holds active motor-carrier authority (${docketList(f.carrierDockets.filter((d) => d.status === 'Active'))}), so this company can haul loads itself or broker them. Ask which role it plays on your load, and check that the rate confirmation names the same company and role.`]);
  if (!f.broker && f.carrier === 'Active') notes.push(['info', 'Registered as a motor carrier, not as a broker', 'Its active authority is to haul freight itself. FMCSA requires separate broker authority to arrange loads for other carriers to haul. If it offers a load it will not haul itself, ask about its broker authority.']);
  if (age != null && age < 18) notes.push(['info', 'Recently registered', `Registered with FMCSA ${span(age)} ago (${date(c.added)}).`]);

  const statusLines = (list, fn) => list.map((d) => `<span class="mono">${esc(d.docket)}</span> ${badge(STATUS_BADGE[d.status] || 'neutral', STATUS_WORD[d.status] || d.status)}${fn ? fn(d) : ''}`).join('<br>');
  const bondLine = (b) => (b.bond === 'filed' ? badge('good', 'On file') : b.bond === 'missing' ? badge(b.status === 'Active' ? 'bad' : 'neutral', 'Required, not on file') : '<span class="muted">Not required in the record</span>');
  const carrierActive = f.carrierDockets.filter((d) => d.status === 'Active');
  const suspNone = motus ? 'None in our data' : 'Not in this data release; see the live record';
  // Bond and insurance history and authority grant dates (#18, broker follow-up): the insurance file loads
  // with its card, when the card comes near the screen; releases without insurance files keep the old lines.
  const insOk = !!meta.insShards && (c.auth || []).length > 0;

  out.innerHTML = `<section class="card check-result">
    <h2>${lead[1]}</h2>
    <p class="match-line">${lead[0]}</p>
    <p class="muted">This tells you the registration exists. It does not prove the person you are dealing with works for this company: fake brokers copy real names, MC numbers and email signatures. Check that the name and city below match your rate confirmation, and call the broker on a number you find yourself.</p>
    ${notes.length ? `<div class="alerts">${notes.map(([cls, t, x]) => `<div class="alert ${cls}"><strong>${esc(t)}</strong>${x}</div>`).join('')}</div>` : ''}
    <dl class="facts">
      <dt>Official name</dt><dd>${esc(nice(c.name))}</dd>
      ${c.dba ? `<dt>Doing business as</dt><dd>${esc(nice(c.dba))}</dd>` : ''}
      <dt>USDOT number</dt><dd class="mono">${c.dot}</dd>
      <dt>Broker authority</dt><dd>${f.brokers.length ? statusLines(f.brokers) : '<span class="muted">None on file</span>'}</dd>
      ${f.brokers.length ? `<dt>Bond or trust fund <small class="muted">(BMC-84 or BMC-85)</small></dt><dd>${f.brokers.map((b) => `<span class="mono">${esc(b.docket)}</span> ${bondLine(b)}`).join('<br>')}</dd>` : ''}
      ${f.brokers.length ? `<dt>Pending suspension notice</dt><dd>${f.suspended.length ? f.suspended.map((b) => `<span class="mono">${esc(b.docket)}</span> ${badge('warn', `Served ${date(b.susp.served)}, effective ${date(b.susp.effective)}`)}`).join('<br>') : suspNone}</dd>` : ''}
      <dt>Motor-carrier authority <small class="muted">(same USDOT)</small></dt><dd>${f.carrierDockets.length ? statusLines(f.carrierDockets) : '<span class="muted">None on file</span>'}</dd>
      ${carrierActive.length ? `<dt>Carrier liability insurance</dt><dd>${carrierActive.map((d) => `<span class="mono">${esc(d.docket)}</span> ${d.bipdFile ? `${money(d.bipdFile)} on file` : 'None on file'}${d.bipdReq ? `, ${money(d.bipdReq)} required` : ''}`).join('<br>')}</dd>` : ''}
      ${f.forwarder ? `<dt>Freight forwarder</dt><dd>${badge('good', 'Active')}</dd>` : ''}
      ${insOk && f.brokers.length ? `<dt>Broker authority granted</dt><dd id="bc-granted"><span class="muted">Shown with the filings below</span></dd>` : ''}
      <dt>Registered with FMCSA</dt><dd>${c.added ? `${date(c.added)} <small class="muted">(USDOT number, ${span(age)} ago)</small>` : 'n/a'}</dd>
      <dt>Based in</dt><dd>${esc(nice(c.city))}, ${esc(c.st)}</dd>
      <dt>Out-of-service order</dt><dd>${c.oos ? badge('bad', `Yes, since ${date(c.oos.date)}`) : 'None on file'}</dd>
      <dt>Bond and insurance history</dt><dd id="bc-hist">${insOk ? 'Last 24 months, in the card below' : '<span class="muted">Not in our data. The licensing record lists each filing and cancellation with its date.</span>'}</dd>
    </dl>
    <div class="check-actions">
      <a class="btn" href="${saferDot(c.dot)}">Live FMCSA SAFER record</a>
      <a class="btn secondary" href="${motusRecord(c.dot)}">FMCSA licensing and insurance record</a>
      <a class="btn secondary" rel="nofollow" data-full href="/carrier/?dot=${c.dot}">Full company report</a>
    </div>
    <p class="src">From our copy of FMCSA data, built ${built}. ${insOk ? 'Grant dates come from FMCSA\'s authority history, which lacks them for some older authorities' : 'When the broker authority was granted is not in our data'}: the licensing record shows it. Status can change daily.</p>
  </section>${insOk ? '<section class="card" id="bc-ins"></section>' : ''}`;
  const ins = $('#bc-ins');
  if (ins) {
    new IntersectionObserver((e, io) => e[0].isIntersecting && (io.disconnect(), import('./insurance.js')
      .then((m) => m.mount(ins, c, meta, saferDot(c.dot), false, 'broker').then((rec) => showGranted(m, rec, f)))
      .catch(() => ins.remove())), { rootMargin: '200px' }).observe(ins);
  }
}

/** Fill "Broker authority granted" from the insurance record's grant dates (AuthHist), per broker docket. */
function showGranted(m, rec, f) {
  const hist = $('#bc-hist');
  if (!rec && hist) hist.innerHTML = '<span class="muted">Not in our data. The licensing record lists each filing and cancellation with its date.</span>';
  const dd = $('#bc-granted');
  if (!dd) return;
  const lines = f.brokers.map((b) => {
    const g = m.grantsOf(rec?.dockets.find((d) => d.docket === b.docket) || {}, /^Broker/i);
    const when = g.length ? g.map((x) => `${date(x.date)}${g.length > 1 ? ` <small class="muted">${esc(x.short)}</small>` : ''}`).join(', ') : '<span class="muted">Not in our data; the licensing record shows it</span>';
    return `<span class="mono">${esc(b.docket)}</span> ${when}`;
  });
  dd.innerHTML = lines.join('<br>');
}
