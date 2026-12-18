// The interactive state view (/state/?st=XX&live=1, and places without a hub post). Loaded by state.js only
// when it does not forward to the pre-rendered hub, so a forwarded visit never downloads this or its imports.
import { $, params, layout, fail, getMeta, getState, getJSON, esc, int, pct, month, nice, plural, date } from './core.js';
import { sourceText } from './source.js';
import { STATE_NAMES } from './states.js';
import { placeRate } from './place-rate.js';

layout('state');
main().catch(fail);

async function main() {
  const st = (params.get('st') || 'GA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  // state.js already forwarded to the pre-rendered hub when there is one: this is the live view (live=1), a place
  // without a hub, or an unknown code. Never ask for the data of a place we do not cover (that request would only 404).
  const known = st === 'US' || st in STATE_NAMES;
  const mods = known ? Promise.all([import('./charts.js'), import('./lists.js'), import('./datapaths.js')]) : null;
  const [meta, s] = await Promise.all([getMeta(), known ? getState(st).catch(() => null) : null]);
  if (!s) {
    document.title = 'State not covered | DOTDecoded';
    $('#main').innerHTML = `<h1>State not covered yet</h1><p>We currently cover ${meta.states.map((x) => `<a href="/state/?st=${x.st}">${x.st}</a>`).join(', ')}.</p>`;
    return;
  }
  // states/US.json is the national lists index, not a state: its page is /rankings/?st=US.
  if (s.national || !s.summary) { location.replace('/rankings/?st=US'); return; }
  const [{ columns, bars, compareRates }, { sourceLine }, { stateIsHead, stateCitiesPath }] = await mods;
  const name = STATE_NAMES[st] || st;
  document.title = `${name} trucking companies: safety data | DOTDecoded`;
  const sum = s.summary, nat = meta.national;
  // v2 state files carry only the top 10 cities; the full list is a second file, fetched when asked for.
  const head = stateIsHead(s);
  const cityCount = head ? s.cityCount : s.cities.length;
  let allCities = head ? null : s.cities;
  const loadAll = async () => { if (!allCities) allCities = (await getJSON(stateCitiesPath(st))).cities; return allCities; };
  const months = meta.window.months;

  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › ${esc(name)}</nav>
    <h1>${esc(name)} trucking companies</h1>
    <p class="muted">Active carriers based in ${esc(name)}, with their inspections and crashes from ${month(months[0])} to ${month(months[23])}.</p>
    <div class="tiles">
      <div class="tile"><div class="label">Active carriers</div><div class="value">${int(sum.carriers)}</div><div class="note">${int(cityCount)} cities with 3 or more</div></div>
      <div class="tile"><div class="label">Drivers</div><div class="value">${int(sum.drivers)}</div><div class="note">self-reported</div></div>
      <div class="tile"><div class="label">Inspections</div><div class="value">${int(sum.insp)}</div><div class="note">of ${int(sum.inspected)} carriers</div></div>
      <div class="tile"><div class="label">Crashes</div><div class="value">${int(sum.crashes)}</div><div class="note">${int(sum.killed)} killed, ${int(sum.injured)} injured</div></div>
    </div>

    <div class="grid two">
      <section class="card"><h2>Out-of-service rates</h2><p class="muted">${esc(name)} carriers vs the national average.</p><div id="oos"></div></section>
      <section class="card"><h2>Safety ratings</h2>
        <p class="muted">Most carriers are never rated: FMCSA only rates carriers it audits.</p>
        <div id="ratings"></div></section>
    </div>

    <section class="card"><h2>Inspections by month</h2><div id="monthly"></div></section>
    <section class="card"><h2>Crashes by month</h2><div id="crashes"></div></section>

    <div class="grid two">
      <section class="card"><h2>Fleet sizes</h2><p class="muted">Carriers by number of power units. Most are one-truck owner-operators.</p><div id="sizes"></div></section>
      <section class="card"><h2>Cargo types</h2><p class="muted">Carriers listing each cargo. Pick one to see its biggest fleets.</p><div id="cargo"></div></section>
    </div>

    <div class="grid two">
      <section class="card">
        <h2>Rankings <small><a href="/rankings/?st=${st}">All ${int(s.rankings.length)} lists</a></small></h2>
        <ul class="linklist lists-one-col">${s.rankings.filter((r) => r.group !== 'cargo' && r.count).map((r) => `<li><a href="/rankings/?st=${st}&r=${r.slug}">${esc(/stay in \w+$/.test(r.title) ? r.title : r.title.replace(` in ${st}`, ''))} <span>${int(r.count)}</span></a></li>`).join('')}</ul>
      </section>
      <div class="lists-stack">
      ${s.newCompanies ? `<section class="card">
        <h2>New companies</h2>
        <p class="muted">Carriers based in ${esc(name)} added to the FMCSA company census.</p>
        <div class="tiles lists-tiles-tight">
          <a class="tile lists-tile-link" href="/new/?st=${st}"><div class="label">Last 7 days</div><div class="value">${int(s.newCompanies.week)}</div><div class="note">See the list</div></a>
          <a class="tile lists-tile-link" href="/new/?st=${st}&span=month"><div class="label">Last 30 days</div><div class="value">${int(s.newCompanies.month)}</div><div class="note">See the list</div></a>
        </div>
        <p class="src">Built ${date(meta.builtAt.slice(0, 10))}, counting back from that day. ${esc(sourceText(''))}</p>
      </section>` : ''}
      <section class="card">
        <h2>Inspections</h2>
        <a class="result" href="/violations/?st=${st}"><b>What inspectors write up in ${esc(name)}</b><span class="meta">Most common violations and which ones put trucks out of service</span></a>
      </section>
      </div>
    </div>

    <section class="card">
      <h2>Cities <small class="muted">${int(cityCount)}</small></h2>
      <label class="sr-only" for="city-filter">Filter cities</label>
      <div class="searchbar" style="max-width:360px;margin-bottom:1rem"><input id="city-filter" placeholder="Filter cities…" autocomplete="off"></div>
      <ul class="linklist" id="cities"></ul>
    </section>
    ${sourceLine(meta)}`;

  compareRates($('#oos'), {
    caption: `${name} out-of-service rates vs national averages`,
    rows: [
      { label: `Vehicle (${plural(sum.vi, 'inspection')})`, value: placeRate(sum.vo, sum.vi), ref: nat.vehicleOosRate, refLabel: 'National' },
      { label: `Driver (${plural(sum.di, 'inspection')})`, value: placeRate(sum.do, sum.di), ref: nat.driverOosRate, refLabel: 'National' },
    ],
  });
  bars($('#ratings'), {
    caption: 'Carriers by safety rating',
    rows: [['Satisfactory', s.ratings.S], ['Conditional', s.ratings.C], ['Unsatisfactory', s.ratings.U], ['Not rated', s.ratings.none]].map(([label, value]) => ({ label, value })),
  });
  const labels = months.map((m) => month(m));
  const ticks = months.map((m) => (m.endsWith('-01') ? m.slice(0, 4) : month(m, false)));
  columns($('#monthly'), {
    caption: 'Inspections per month, split by outcome', labels, tickLabels: ticks,
    series: [
      { name: 'Passed (no out-of-service)', cls: 's1', values: s.monthly.map((x) => x.n - x.oos) },
      { name: 'Out of service', cls: 's2', values: s.monthly.map((x) => x.oos) },
    ],
  });
  columns($('#crashes'), {
    caption: 'Reportable crashes per month', labels, tickLabels: ticks,
    series: [{ name: 'Crashes', cls: 's1', values: s.monthly.map((x) => x.crashes) }],
  });
  bars($('#sizes'), { caption: 'Carriers by fleet size', rows: s.sizes.map((x) => ({ label: `${x.label.replace(/\u2013/g, " to ")} truck${x.label === '1' ? '' : 's'}`, value: x.carriers })) });
  bars($('#cargo'), {
    caption: 'Carriers by cargo type',
    rows: [...s.cargo].sort((a, b) => b.carriers - a.carriers).map((x) => ({ label: x.label.replace(/ \(.*\)$/, ''), value: x.carriers, href: `/rankings/?st=${st}&r=cargo-${x.slug}` })),
  });

  const list = $('#cities');
  let showAll = false;
  const drawCities = (f = '') => {
    const nf = f.trim().toLowerCase();
    const source = allCities || s.cities;
    const all = source.filter((c) => !nf || c.name.toLowerCase().includes(nf));
    const rows = showAll || nf ? all : all.slice(0, allCities === s.cities ? 48 : 10);
    list.innerHTML = rows.map((c) => `<li><a href="/city/?st=${st}&city=${c.slug}">${esc(nice(c.name))} <span>${int(c.carriers)}</span></a></li>`).join('') || '<li class="nodata">No cities match.</li>';
    $('#more-cities')?.remove();
    if (!nf && !showAll && rows.length < cityCount) {
      list.insertAdjacentHTML('afterend', `<p id="more-cities"><button class="btn secondary" type="button">Show all ${int(cityCount)} cities</button></p>`);
      $('#more-cities button').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { await loadAll(); } catch { e.target.disabled = false; e.target.textContent = 'Could not load the city list. Try again'; return; }
        showAll = true; drawCities($('#city-filter').value);
      });
    }
  };
  drawCities();
  $('#city-filter').addEventListener('input', async (e) => {
    if (e.target.value.trim() && !allCities) { try { await loadAll(); } catch { /* keep filtering the top cities */ } }
    drawCities(e.target.value);
  });
}
