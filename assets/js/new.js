import { $, params, layout, fail, getMeta, getJSON, esc, int, nice, date, plural } from './core.js';
import { STATE_NAMES } from './states.js';
import { goToPage } from './paths.js';

layout('state');
main().catch(fail);

async function main() {
  const st = (params.get('st') || 'GA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  const span = params.get('span') === 'month' ? 'month' : 'week';
  if (span === 'week' && await goToPage(st, { list: 'new-this-week' })) return;
  // The table module loads only for the live view (most visits forward to the pre-rendered post above).
  const [meta, n, { sortTable, sourceLine }] = await Promise.all([getMeta(), st in STATE_NAMES ? getJSON(`data/states/${st}-new.json`).catch(() => null) : null, import('./lists.js')]);
  const name = STATE_NAMES[st] || st;
  if (!n) {
    $('#main').innerHTML = `<h1>State not covered yet</h1><p>We currently cover ${meta.states.map((x) => `<a href="/state/?st=${x.st}">${x.st}</a>`).join(', ')}.</p>`;
    return;
  }
  const ix = Object.fromEntries(n.cols.map((c, i) => [c, i]));
  const days = n.days[span];
  const rows = n.rows.filter((r) => r[ix.added] > n.from[span]);
  const cargoLabel = Object.fromEntries(meta.cargo.map((k) => [k.slug, k.label.replace(/ \(.*\)$/, '')]));
  const title = `New trucking companies in ${name}`;
  document.title = `${title}: last ${days} days | DOTDecoded`;

  const tab = (s, label) => `<a href="/new/?st=${st}${s === 'month' ? '&span=month' : ''}" ${s === span ? 'aria-current="page"' : ''}>${label}</a>`;
  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/state/?st=${st}">${esc(name)}</a> › New companies</nav>
    <h1>${esc(title)}</h1>
    <p class="lede">Carriers based in ${esc(name)} that FMCSA added to its company census in the last ${days} days, newest first. A new USDOT number is a registration, not proof the company is running trucks yet.</p>
    <nav class="lists-tabs" aria-label="Time span">${tab('week', `Last 7 days (${int(n.rows.filter((r) => r[ix.added] > n.from.week).length)})`)}${tab('month', `Last 30 days (${int(n.rows.length)})`)}</nav>
    <div class="tiles">
      <div class="tile"><div class="label">Registered</div><div class="value">${int(rows.length)}</div><div class="note">${date(addDay(n.from[span]))} to ${date(n.asOf)}</div></div>
      <div class="tile"><div class="label">Interstate</div><div class="value">${int(rows.filter((r) => r[ix.operation] === 'A').length)}</div><div class="note">may haul across state lines</div></div>
      <div class="tile"><div class="label">Stay in ${esc(st)}</div><div class="value">${int(rows.filter((r) => r[ix.operation] === 'B' || r[ix.operation] === 'C').length)}</div><div class="note">registered as intrastate</div></div>
      <div class="tile"><div class="label">Latest add date</div><div class="value lists-tile-date">${date(n.latestAdded)}</div><div class="note">the census can lag a few days</div></div>
    </div>
    <section class="card"><h2>Newest first <small>${plural(rows.length, 'carrier')}</small></h2>
      <label class="sr-only" for="f">Filter by name, city or USDOT</label>
      <div class="searchbar lists-namefilter"><input id="f" placeholder="Filter by name, city or USDOT…" autocomplete="off"></div>
      <div id="table"></div></section>
    ${sourceLine(meta, { safety: false, extra: 'Trucks, drivers and cargo are self-reported on the MCS-150 form. Operating authority is not shown: the FMCSA licensing file we use has no records yet for carriers this new. Check a carrier’s authority on its live SAFER record.' })}`;

  const cols = [
    { key: 'added', label: 'Added', num: true, val: (r) => r[ix.added], html: (r) => date(r[ix.added]) },
    { key: 'name', label: 'Carrier', asc: true, cls: 'name', val: (r) => r[ix.name], html: (r) => `<a rel="nofollow" href="/carrier/?dot=${r[ix.dot]}">${esc(nice(r[ix.name]))}</a><br><small>USDOT ${r[ix.dot]} · ${esc(nice(r[ix.city]))}</small>` },
    { key: 'pu', label: 'Trucks', num: true, val: (r) => r[ix.powerUnits], html: (r) => (r[ix.powerUnits] == null ? '<small class="muted" title="Reported fleet size looks like a typo">Unclear</small>' : int(r[ix.powerUnits])) },
    { key: 'drv', label: 'Drivers', num: true, val: (r) => r[ix.drivers], html: (r) => int(r[ix.drivers]) },
    { key: 'op', label: 'Operation', asc: true, val: (r) => r[ix.operation] || 'z', html: (r) => (r[ix.operation] === 'A' ? 'Interstate' : r[ix.operation] === 'B' || r[ix.operation] === 'C' ? `Stays in ${esc(st)}` : '<small class="muted">Not given</small>') + (r[ix.hazmat] ? '<br><small>Hazmat</small>' : '') },
    { key: 'cargo', label: 'Cargo', asc: true, cls: 'lists-wrap', val: (r) => (r[ix.cargo][0] || '~'), html: (r) => (r[ix.cargo].length ? `<small>${r[ix.cargo].filter((k) => k !== 'hazmat').map((k) => esc(cargoLabel[k] || k)).join(', ') || 'Hazmat'}</small>` : '<small class="muted">None listed</small>') },
  ];
  const t = sortTable($('#table'), rows, cols, { caption: `${title}, last ${days} days`, pageSize: 50 });
  $('#f').addEventListener('input', (e) => {
    const f = e.target.value.trim().toLowerCase();
    t.filter((r) => !f || r[ix.name].toLowerCase().includes(f) || r[ix.city].toLowerCase().includes(f) || String(r[ix.dot]).startsWith(f));
  });
}

const addDay = (d) => { const x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1)); return x.toISOString().slice(0, 10).replace(/-/g, ''); };
