import { $, $$, layout, fail, getMeta, getCarrier, esc, date, nice, track } from './core.js';
import { carrierTable } from './carrier-table.js';
import { sourceText } from './source.js';
import { getSaved, removeSaved, clearSaved, storageWorks } from './saved-store.js';

layout('saved');
main().catch(fail);

// Each saved company costs one data shard (up to about 30 KB gzipped on the national build) unless it shares
// a shard with another one, so load the newest PAGE first and the rest on request.
const PAGE = 5;
let shown = PAGE;

// Same compact row the city and ranking tables use (see ROW in carrier-row.js).
const row = (c) => [
  c.dot, c.dba || c.name, c.city, c.pu, c.drv,
  c.insp ? c.insp.vi : 0, c.insp ? c.insp.vo : 0,
  c.insp ? c.insp.di : 0, c.insp ? c.insp.do : 0,
  c.crash ? c.crash.n : 0, c.rating || '',
];

async function main() {
  const meta = await getMeta();
  const head = `
    <h1>My saved companies</h1>
    <p class="lede">Companies you saved with the ☆ Save button on a company page. The list is kept only in this browser on this device: there is no account, and clearing your browser data deletes it.</p>`;

  if (!storageWorks()) {
    $('#main').innerHTML = `${head}<div class="alert info"><strong>Saving is turned off in this browser</strong>This browser is blocking local storage (for example in a private window), so companies can't be saved here.</div>`;
    return;
  }
  const dots = getSaved();
  if (!main.viewed) { main.viewed = true; track('saved_list_view', { count: dots.length }); }
  if (!dots.length) {
    $('#main').innerHTML = `${head}<p class="nodata">You haven't saved any companies yet. Open a company page from <a href="/search/">search</a> and tap ☆ Save.</p>`;
    return;
  }

  const load = dots.slice(0, shown);
  const later = dots.slice(shown);
  $('#main').innerHTML = `${head}<p class="loading">Loading ${load.length} saved compan${load.length === 1 ? 'y' : 'ies'}…</p>`;
  const results = await Promise.all(load.map((d) => getCarrier(d).then((c) => [d, c], () => [d, undefined])));
  const found = results.filter(([, c]) => c).map(([, c]) => c);
  const missing = results.filter(([, c]) => !c).map(([d]) => d);
  const oos = found.filter((c) => c.oos);

  $('#main').innerHTML = `${head}
    ${oos.length ? `<div class="alerts">${oos.map((c) => `<div class="alert bad"><strong>Out-of-service order: ${esc(nice(c.dba || c.name))}</strong>FMCSA order dated ${date(c.oos.date)}. <a rel="nofollow" href="/carrier/?dot=${c.dot}">See the report</a>.</div>`).join('')}</div>` : ''}
    <section class="card">
      <h2>Saved <small class="muted">${dots.length} on this device</small></h2>
      <div id="saved-table"></div>
      ${later.length ? `<p class="saved-more"><button type="button" class="btn secondary" id="show-more">Show ${Math.min(PAGE, later.length)} more</button> <small class="muted">${later.length} not loaded yet, to save mobile data</small></p>` : ''}
      <p class="src">Out-of-service rates are shown only after 5 or more inspections. Crash counts include crashes where the company was not at fault; crash reports do not show fault. Inspections and crashes cover ${date(meta.window.start)} to ${date(meta.window.end)}. ${esc(sourceText(date(meta.builtAt.slice(0, 10))))}</p>
    </section>
    ${missing.length ? `<section class="card"><h2>Not found in our current data</h2><p>These saved USDOT numbers are no longer in our data. The company may have become inactive. Check the live record on FMCSA SAFER.</p><ul class="saved-missing">${missing.map((d) => `<li><a href="https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${d}">USDOT ${d}</a></li>`).join('')}</ul></section>` : ''}
    <section class="card">
      <h2>Manage</h2>
      <ul class="saved-manage">${dots.map((d) => {
        const c = found.find((x) => x.dot === d);
        const label = c ? `${esc(nice(c.dba || c.name))} <small class="muted">USDOT ${d}</small>`
          : missing.includes(d) ? `USDOT ${d} <small class="muted">not in our current data</small>`
          : `USDOT ${d} <small class="muted">not loaded yet</small>`;
        return `<li><span>${label}</span><button type="button" class="btn secondary" data-remove="${d}">Remove</button></li>`;
      }).join('')}</ul>
      <p><button type="button" class="btn secondary" id="clear-all">Remove all</button></p>
    </section>`;

  // Saved companies can come from different states, so the city column reads "City, ST".
  const stateOf = new Map(found.map((c) => [c.dot, c.st]));
  carrierTable($('#saved-table'), found.map(row), meta, { caption: 'Your saved companies', stateOf: (r) => stateOf.get(r[0]) });

  $('#show-more')?.addEventListener('click', () => { shown += PAGE; main().catch(fail); });
  $$('[data-remove]').forEach((b) => b.addEventListener('click', () => { removeSaved(b.dataset.remove); track('saved_remove', { dot: Number(b.dataset.remove) }); main().catch(fail); }));
  $('#clear-all').addEventListener('click', () => {
    if (confirm('Remove all saved companies from this device?')) { clearSaved(); main().catch(fail); }
  });
}
