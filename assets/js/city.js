import { $, $$, params, layout, fail, getMeta, getState, getJSON, esc, int, nice, plural } from './core.js';
import { goToPage } from './paths.js';
import { placeRate } from './place-rate.js';

// Modules load in two steps, so a visit that forwards to a pre-rendered city post or ends at "City not found"
// downloads only what it uses: the data paths to find the city, then the view's modules once it is found.
let suspectSize, ROW, cityDirectPath, cityFilePath, cityFromFile, cityCargoPath, cityWithCargo, stateIsHead, compareRates, sortTable, carrierCols, sourceLine;
const loadPaths = () => import('./datapaths.js').then((m) => ({ cityDirectPath, cityFilePath, cityFromFile, cityCargoPath, cityWithCargo, stateIsHead } = m));
const loadView = () => Promise.all([import('./safety.js'), import('./carrier-row.js'), import('./charts.js'), import('./lists.js')]).then(([a, b, d, e]) => {
  ({ suspectSize } = a); ({ ROW } = b); ({ compareRates } = d); ({ sortTable, carrierCols, sourceLine } = e);
});

layout('state');
main().catch(fail);

const PAGE = 50;
const shortLabel = (l) => l.replace(/ \(.*\)$/, '');
// Heading noun for "<X> companies in <city>"; falls back to the short cargo label.
const HEADING = { movers: 'Moving', passengers: 'Bus and passenger', 'car-haulers': 'Car hauling and tow-away', log: 'Log and lumber', 'grain': 'Grain, feed and hay', 'dump': 'Dump truck and construction', 'garbage': 'Garbage and refuse', 'tanker': 'Tanker', 'flatbed': 'Flatbed freight', 'intermodal': 'Intermodal container' };

async function main() {
  const st = (params.get('st') || 'GA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  const slug = (params.get('city') || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  // A cargo view goes on to its post when one was built (most city/cargo pairs have none: then it stays here).
  const cargoQ = (params.get('cargo') || '').toLowerCase().replace(/[^a-z-]/g, '');
  if (slug && await goToPage(st, cargoQ ? { city: slug, cargo: cargoQ } : { city: slug })) return;
  const [meta] = await Promise.all([getMeta(), loadPaths()]);
  const c = await loadCity(meta, st, slug).catch(() => null);
  if (!c) {
    document.title = 'City not found | DOTDecoded';
    $('#main').innerHTML = `<h1>City not found</h1><p>We list cities with at least 3 active carriers. <a href="/state/?st=${st}">See all ${st} cities</a>.</p>`;
    return;
  }
  await loadView();
  const city = nice(c.name), sum = c.summary, nat = meta.national;
  const fine = (r) => !suspectSize(r[ROW.pu], r[ROW.drv], r[ROW.vi] + r[ROW.di]);
  const biggest = c.biggest.filter(fine);
  const hidden = c.biggest.length - biggest.length;
  let cargoLists = c.cargo || [];
  let pool = [...c.biggest, ...(c.cargoRows || [])];
  // v2: cargo lists load from a shared bundle the first time a cargo chip is used.
  let cargoReady = !cityCargoPath(st, c);
  const loadCargo = async () => {
    if (cargoReady) return;
    const full = cityWithCargo(c, await getJSON(cityCargoPath(st, c)));
    cargoLists = full.cargo; pool = [...full.biggest, ...(full.cargoRows || [])];
    if (cargo) cargo = cargoLists.find((k) => k.slug === cargo.slug) || null;
    cargoReady = true;
  };
  const minCargo = meta.thresholds.cityCargo?.minCarriers || 20;
  let cargo = cargoLists.find((k) => k.slug === params.get('cargo')) || null;

  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/state/?st=${st}">${st}</a> › ${esc(city)}</nav>
    <h1 id="title"></h1>
    <div class="tiles">
      <div class="tile"><div class="label">Active carriers</div><div class="value">${int(sum.carriers)}</div><div class="note">${int(sum.inspected)} inspected in 24 months</div></div>
      <div class="tile"><div class="label">Drivers</div><div class="value">${int(sum.drivers)}</div><div class="note">self-reported</div></div>
      <div class="tile"><div class="label">Inspections</div><div class="value">${int(sum.insp)}</div><div class="note">last 24 months</div></div>
      <div class="tile"><div class="label">Crashes</div><div class="value">${int(sum.crashes)}</div><div class="note">${int(sum.killed)} killed, ${int(sum.injured)} injured; not a measure of fault</div></div>
    </div>
    <section class="card"><h2>Out-of-service rates</h2><p class="muted">All ${esc(city)} carriers combined vs the national average.</p><div id="oos"></div></section>
    ${c.safest.length ? `<section class="card"><h2>Safest fleets in ${esc(city)}</h2>
      <p class="muted">Lowest combined out-of-service rate. Fleets with ${meta.thresholds.safest.minPowerUnits}+ trucks and ${meta.thresholds.safest.minDriverInsp}+ driver and vehicle inspections, no Unsatisfactory rating and no out-of-service order. Bus and charter companies are not included.</p>
      <div id="safest"></div></section>` : ''}
    <section class="card" id="list-card"><h2 id="list-title"></h2>
      ${cargoLists.length ? `<div class="lists-filter" role="group" aria-label="Filter by cargo">
        <span class="lists-filter-label">Cargo</span>
        <ul class="chips">${[{ slug: '', label: 'All', carriers: sum.carriers }, ...cargoLists].map((k) => `<li><a class="chip" data-cargo="${k.slug}" href="/city/?st=${st}&city=${slug}${k.slug ? `&cargo=${k.slug}` : ''}">${esc(shortLabel(k.label))} <span class="num">${int(k.carriers)}</span></a></li>`).join('')}</ul>
      </div>` : ''}
      <p class="muted" id="list-note"></p>
      <label class="sr-only" for="f">Filter by name</label>
      <div class="searchbar lists-namefilter"><input id="f" placeholder="Filter by name or USDOT…" autocomplete="off"></div>
      <div id="biggest"></div></section>
    ${sourceLine(meta, { extra: `Cargo lists are shown when ${esc(city)} has at least ${minCargo} carriers that tick that cargo box on their MCS-150; carriers tick these boxes themselves.` })}`;

  compareRates($('#oos'), {
    caption: `${city} out-of-service rates vs national averages`,
    rows: [
      { label: `Vehicle (${plural(sum.vi, 'inspection')})`, value: placeRate(sum.vo, sum.vi), ref: nat.vehicleOosRate, refLabel: 'National' },
      { label: `Driver (${plural(sum.di, 'inspection')})`, value: placeRate(sum.do, sum.di), ref: nat.driverOosRate, refLabel: 'National' },
    ],
  });
  if (c.safest.length) sortTable($('#safest'), c.safest, carrierCols(meta, { city: false }), { rank: true, caption: `Safest fleets in ${city}` });

  let table = null;
  const nameFilter = () => {
    const f = $('#f').value.trim().toLowerCase();
    return f ? (r) => r[ROW.name].toLowerCase().includes(f) || String(r[ROW.dot]).startsWith(f) : null;
  };
  const draw = async () => {
    if (cargo && !cargoReady) {
      $('#list-note').textContent = 'Loading…';
      try { await loadCargo(); } catch { $('#list-note').textContent = 'Could not load this cargo list. Try again.'; return; }
    }
    const label = cargo ? shortLabel(cargo.label) : '';
    $('#title').textContent = cargo ? `${HEADING[cargo.slug] || label} companies in ${city}, ${st}` : `Trucking companies in ${city}, ${st}`;
    document.title = `${$('#title').textContent} | DOTDecoded`;
    $('#list-title').textContent = cargo ? `${label}: carriers by fleet size` : 'All carriers by fleet size';
    $$('.lists-filter .chip').forEach((a) => a.setAttribute('aria-current', String(a.dataset.cargo === (cargo ? cargo.slug : ''))));
    const rows = cargo ? cargo.idx.map((i) => pool[i]).filter(fine) : biggest;
    const total = cargo ? cargo.carriers : sum.carriers;
    const notes = [];
    if (cargo) {
      notes.push(`${plural(total, 'carrier')} in ${esc(city)} list “${esc(cargo.label)}” as cargo.`);
      if (rows.length < total) notes.push(`The ${int(rows.length)} biggest are listed; carriers reporting no trucks or an implausible fleet size are left out.`);
    } else {
      if (c.truncated) notes.push(`The ${int(c.biggest.length)} biggest of ${int(total)}.`);
      if (hidden) notes.push(`${plural(hidden, 'listing')} hidden because the reported fleet size looks like a typo.`);
    }
    notes.push('Truck and driver counts are self-reported. Click a column to sort.');
    $('#list-note').innerHTML = notes.join(' ');
    table = sortTable($('#biggest'), rows, carrierCols(meta, { city: false }), { caption: $('#list-title').textContent, pageSize: PAGE });
    const f = nameFilter();
    if (f) table.filter(f);
  };
  $('#f').addEventListener('input', () => table && table.filter(nameFilter()));
  $$('.lists-filter .chip').forEach((a) => a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // let new-tab clicks through
    e.preventDefault();
    cargo = cargoLists.find((k) => k.slug === a.dataset.cargo) || null;
    history.replaceState(null, '', a.href);
    draw();
  }));
  draw();
}

/** A city's first screen. Layout 2 keeps small cities in shared bundles: the state file says which. */
async function loadCity(meta, st, slug) {
  if (!slug || !meta.states.some((x) => x.st === st)) return null; // a place we do not cover has no state file
  if (meta.layout !== 2) return cityFromFile(await getJSON(cityDirectPath(st, slug)), slug);
  const s = await getState(st);
  if (stateIsHead(s)) return cityFromFile(await getJSON(cityFilePath(st, slug, s)), slug);
  const entry = s.cities.find((x) => x.slug === slug);
  return entry ? cityFromFile(await getJSON(cityFilePath(st, entry)), slug) : null;
}
