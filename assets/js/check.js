// Job-offer check: what the public registration says about the company named in an offer.
// Wording rule: "matches an active registration", never "safe", "legit" or "scam" about a company.
import { $, params, layout, fail, getMeta, getCarrier, parseQuery, resolveNumber, esc, int, date, monthsSince, nice, plural, track } from './core.js';
import { badge, OPERATION, suspectSize } from './safety.js';
import { coveragePhrase } from './coverage.js';
import { rememberLookup } from './recent.js';
import { lazyAutocomplete } from './lazyac.js';
import { entryStatus, STATUS_BADGE, nonCarrierKind, authoritySummary, suspText } from './authority.js';

layout('check');
const form = $('#check-form'), input = $('#check-q'), out = $('#check-out');
let meta;

const saferDot = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;
const saferMc = (mc) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=MC_MX&query_string=${mc}`;
const SAFER = 'https://safer.fmcsa.dot.gov/CompanySnapshot.aspx';

main().catch(fail);

async function main() {
  meta = await getMeta();
  setSource(false);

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

/** Source line: census, every authority file in meta.sources (Motus since 2026-12-16; older releases name the legacy file and Motus only when used), OOS orders. */
function setSource(motus) {
  const link = (s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>${s.updated ? ` (updated ${date(s.updated)})` : ''}`;
  const s = meta.sources;
  const authFiles = s.suspensions ? [s.authority, s.motus, s.suspensions] : [s.authority, ...(motus && s.motus ? [s.motus] : [])];
  $('#check-src').innerHTML = `Source: ${[s.census, ...authFiles.filter(Boolean)].map(link).join(', ')} and ${link(s.oosOrders)}. Data built ${date(meta.builtAt.slice(0, 10))}. Registrations change daily; SAFER has the live record.`;
}

function setUrl(o) {
  const q = new URLSearchParams(o);
  history.replaceState(null, '', `${location.pathname}?${q}`);
}

async function run(v) {
  setSource(false);
  out.innerHTML = '<p class="loading">Checking</p>';
  const p = parseQuery(v);
  if (p.type !== 'name') {
    const c = await resolveNumber(p);
    if (c) { setUrl({ dot: c.dot }); return result(c, p); }
    return notFoundNumber(p);
  }
  if (v.trim().length < 2) { out.innerHTML = '<p>Type at least two letters of the company name, or its USDOT or MC number.</p>'; return; }
  const { suggest, placeText } = await import('./autocomplete.js');
  const list = await suggest(v, 12);
  if (!list.length) return notFoundName(v);
  if (list.length === 1) { setUrl({ dot: list[0].dot }); return showDot(list[0].dot, 'name'); }
  out.innerHTML = `<section class="card">
    <h2>${list.length >= 12 ? 'Many' : list.length} companies match that name</h2>
    <p>Pick the one in your offer. Compare the city and, if the offer gives one, the USDOT number. Similar names are common, and scammers sometimes pick a name close to a real company’s.</p>
    <div class="results">${list.map((r) => `<button type="button" class="result pick-row" data-dot="${r.dot}">
      <b>${esc(nice(r.name))}</b>${r.dba && r.dba !== r.name ? ` <small class="muted">doing business as ${esc(nice(r.dba))}</small>` : ''}
      <span class="meta">USDOT ${r.dot} · ${esc(placeText(r))}</span></button>`).join('')}</div>
    ${list.length >= 12 ? '<p class="src">Showing the 12 closest names. Add a word from the name, or use the USDOT number, to narrow it down.</p>' : ''}
  </section>`;
}

async function showDot(dot, via = 'dot') {
  setSource(false);
  out.innerHTML = '<p class="loading">Checking</p>';
  const c = await getCarrier(dot);
  if (c) { input.value = `USDOT ${c.dot}`; return result(c, { type: 'dot', n: dot }, via); }
  return notFoundNumber({ type: 'dot', n: dot });
}

function coverage() { return coveragePhrase(meta.states.map((s) => s.st)); }

function notFoundNumber(p) {
  track('check_result', { ...(p.type === 'mc' ? {} : { dot: p.n }), outcome: 'not_found', via: p.type === 'mc' ? 'mc' : 'dot' });
  const label = p.type === 'mc' ? `MC ${p.n}` : `USDOT ${p.n}`;
  document.title = `${label}: not in our data | DOTDecoded`;
  out.innerHTML = `<section class="card check-result">
    <h2>${esc(label)} is not in our data</h2>
    <p>We only cover carriers based in ${esc(coverage())} that have an active USDOT number. This number could belong to a company in another state, an inactive registration, or no company at all. We can’t tell which from our data.</p>
    <p><a class="btn" href="${p.type === 'mc' ? saferMc(p.n) : saferDot(p.n)}">Look up ${esc(label)} on FMCSA SAFER</a></p>
    <p class="src">SAFER is the official FMCSA record and covers every state.</p>
  </section>`;
}

function notFoundName(v) {
  track('check_result', { outcome: 'not_found', via: 'name' });
  document.title = 'No matching company | DOTDecoded';
  out.innerHTML = `<section class="card check-result">
    <h2>No company with that name in our data</h2>
    <p>We found no active registration named “${esc(v)}” among carriers based in ${esc(coverage())}. The company may be based in another state, use a different legal name, or the name may be misspelled. If the offer gives a USDOT or MC number, check that instead.</p>
    <p><a class="btn" href="${SAFER}">Search FMCSA SAFER</a></p>
  </section>`;
}

function span(months) {
  if (months == null) return null;
  if (months < 1) return 'less than a month';
  if (months < 24) return plural(months, 'month');
  const y = Math.floor(months / 12);
  return plural(y, 'year');
}

function result(c, p, via = p.type === 'mc' ? 'mc' : 'dot') {
  rememberLookup(c);
  const name = nice(c.dba || c.name);
  document.title = `${name} (USDOT ${c.dot}): job offer check | DOTDecoded`;
  // Every docket is shown with its raw prefix (MC, FF, or anything else); none is hidden.
  const mcs = c.auth || [];
  const allMc = mcs.every((a) => /^MC/i.test(a.docket || ''));
  const forHire = /AUTHORIZED FOR HIRE/.test(c.cls || '');
  const sum = authoritySummary(c); // covers both licensing-file and Motus shapes
  const age = monthsSince(c.added);
  track('check_result', { dot: c.dot, outcome: c.oos ? 'oos_order' : forHire && sum.carrierDocket && !sum.active && sum.pending ? 'pending' : sum.warnNoActive ? 'not_active' : 'active', via }); // same conditions as the notes below
  const matchedBy = p.type === 'mc' ? `MC ${p.n} belongs to USDOT ${c.dot}, which` : `USDOT ${c.dot}`;

  // Facts worth a second look, stated as facts.
  const notes = [];
  const authUnknown = !!c.authUnknown; // not in the licensing file (too recent), which is not the same as no authority
  if (c.oos) notes.push(['bad', 'Ordered out of service by FMCSA', `${esc(c.oos.reason || 'No reason given')}. Order dated ${date(c.oos.date)} and not lifted as of our data. A company under this order may not operate trucks until it is lifted.`]);
  if (age != null && age < 18) notes.push(['info', 'Recently registered', `Registered with FMCSA ${span(age)} ago (${date(c.added)}).`]);
  if (authUnknown) notes.push(['info', 'Operating authority not available', 'We can’t show this company’s operating authority. Check it on the live SAFER record.']);
  else if (forHire && sum.carrierDocket && !sum.active && sum.pending) notes.push(['info', 'Authority application pending', 'None of its operating authorities is active yet, and an application is pending with FMCSA. Until it is granted, the company can’t haul regulated freight across state lines for hire.']);
  else if (forHire && sum.carrierDocket && !sum.active && sum.withdrawn) notes.push(['info', 'Authority application withdrawn', `An application for operating authority (${mcs.map((a) => esc(a.docket)).join(', ')}) was withdrawn, and no authority is active in our data. For-hire companies need active authority to haul freight across state lines.`]);
  else if (sum.warnNoActive) notes.push(['warn', 'No active operating authority', 'Registered as for-hire, but none of its operating authorities is active in our data. For-hire companies need active authority to haul freight across state lines.']);
  if (!authUnknown && sum.brokerOnly) notes.push(['info', `Registered as ${sum.brokerOnly}, not as a motor carrier`, `Its active operating authority is as ${sum.brokerOnly}, which arranges freight for other companies to haul. It holds no active or pending motor-carrier authority in our data. Worth knowing if the offer is for a driving job.`]);
  if (!authUnknown) for (const a of mcs) if (a.revPend && !a.revUnknown) notes.push(['warn', `Authority revocation pending (${esc(a.docket)})`, 'FMCSA has started revoking this authority, often because insurance lapsed.']);
  for (const a of sum.suspended) notes.push(['warn', `Suspension notice served (${esc(a.docket)})`, esc(suspText(a, date))]);
  if (!c.insp) notes.push(['info', 'No roadside inspections in the last 24 months', 'Common for small and local companies. On its own it says little.']);

  setSource(sum.motus);
  out.innerHTML = `<section class="card check-result">
    <h2>Registration found</h2>
    <p class="match-line">${esc(matchedBy)} <b>matches an active registration</b> in the FMCSA company census.</p>
    <p class="muted">This tells you the company exists and is registered. It does not prove the job offer came from this company: scammers copy real company names and USDOT numbers. Check that the name and city below match your offer, then call the company on a number you find yourself.</p>
    ${notes.length ? `<div class="alerts">${notes.map(([cls, t, x]) => `<div class="alert ${cls}"><strong>${esc(t)}</strong>${x}</div>`).join('')}</div>` : ''}
    <dl class="facts">
      <dt>Official name</dt><dd>${esc(nice(c.name))}</dd>
      ${c.dba ? `<dt>Doing business as</dt><dd>${esc(nice(c.dba))}</dd>` : ''}
      <dt>USDOT number</dt><dd class="mono">${c.dot}</dd>
      <dt>${allMc ? 'MC number' : 'Authority number'}${mcs.length === 1 ? '' : 's'}</dt><dd>${authUnknown ? `<span class="muted">${esc(authGapText(meta))}</span>` : mcs.length ? mcs.map((a) => { const [cls, word] = STATUS_BADGE[entryStatus(a)]; const kind = nonCarrierKind(a); return `<span class="mono">${esc(a.docket)}</span> ${badge(cls, word)}${kind ? ` <small class="muted">${esc(kind)}</small>` : ''}`; }).join('<br>') : '<span class="muted">None on file</span>'}</dd>
      <dt>Based in</dt><dd>${esc(nice(c.city))}, ${esc(c.st)}</dd>
      <dt>USDOT status</dt><dd>${badge('neutral', 'Active')}</dd>
      <dt>Registered</dt><dd>${c.added ? `${date(c.added)} <small class="muted">(${span(age)} ago)</small>` : 'n/a'}</dd>
      <dt>Out-of-service order</dt><dd>${c.oos ? badge('bad', `Yes, since ${date(c.oos.date)}`) : 'None on file'}</dd>
      <dt>Operation</dt><dd>${esc(OPERATION[c.op] || 'n/a')}</dd>
      <dt>Size</dt><dd>${suspectSize(c.pu, c.drv, c.insp ? c.insp.di + c.insp.vi : 0) ? 'Truck count unclear' : plural(c.pu, 'truck')}, ${plural(c.drv, 'driver')} <small class="muted">(self-reported)</small></dd>
    </dl>
    <div class="check-actions">
      <a class="btn" href="${saferDot(c.dot)}">Live FMCSA SAFER record</a>
      <a class="btn secondary" rel="nofollow" href="/carrier/?dot=${c.dot}">Full company report</a>
      <a class="btn secondary" href="/compare/?a=${c.dot}">Compare with another offer</a>
    </div>
    <p class="src">From our copy of FMCSA data, built ${date(meta.builtAt.slice(0, 10))}. Status can change daily; SAFER shows the current record.</p>
  </section>${mcs.length && meta.insShards ? '<section class="card" id="check-ins"></section>' : ''}`;
  const ins = $('#check-ins');
  if (ins) new IntersectionObserver((e, io) => e[0].isIntersecting && (io.disconnect(), import('./insurance.js').then((m) => m.mount(ins, c, meta, saferDot(c.dot), 1))), { rootMargin: '200px' }).observe(ins);
}

/** Shared wording for carriers the licensing file doesn't cover yet (c.authUnknown, set by the build). */
function authGapText(meta) {
  const t = meta?.coverage?.authority?.throughAdded;
  return t ? `Not in the public licensing file we use (it has no records for companies registered after ${date(String(t).slice(0, 6))})`
    : 'Not in the public licensing file we use (it has no records for the most recently registered companies)';
}
