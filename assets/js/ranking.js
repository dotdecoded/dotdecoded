import { $, params, layout, fail, getMeta, getState, getJSON, esc, int, pct, plural } from './core.js';
import { placeName, STATE_NAMES } from './states.js';
import { goToPage } from './paths.js';

// The view's modules, loaded only when the page does not forward to a pre-rendered post (loadView).
let suspectSize, ROW, sortTable, carrierCols, nameCol, ratingCol, rateOf, rateCell, sourceLine, rankingPath, rankingFromFile, rankingMorePath, moreRows;
const loadView = () => Promise.all([import('./safety.js'), import('./carrier-row.js'), import('./lists.js'), import('./datapaths.js')]).then(([a, b, c, d]) => {
  ({ suspectSize } = a); ({ ROW } = b); ({ sortTable, carrierCols, nameCol, ratingCol, rateOf, rateCell, sourceLine } = c); ({ rankingPath, rankingFromFile, rankingMorePath, moreRows } = d);
});

// Breadcrumb link for a place: national lists have no state page.
const placeCrumb = (st) => (st === 'US' ? 'United States' : `<a href="/state/?st=${st}">${st}</a>`);

layout('ranking');
main().catch(fail);

const GROUPS = [
  { key: 'safety', title: 'Safest fleets', note: 'Ranked by how rarely inspectors put trucks or drivers out of service. Each list has minimum inspection counts.' },
  { key: 'work', title: 'By kind of work', note: 'Hazmat carriers, carriers that only haul inside the state, and bus and charter companies.' },
  { key: 'size', title: 'Size and miles', note: 'Fleet sizes and miles are self-reported by the carrier on its MCS-150 form.' },
  { key: 'cargo', title: 'Biggest fleets by cargo', note: 'Cargo boxes are ticked by the carrier itself on its MCS-150 form.' },
];

const isSafety = (kind) => kind === 'safest' || kind === 'improved';
const srcFor = (meta, kind) => sourceLine(meta, { safety: isSafety(kind) || kind === 'miles' });

async function main() {
  const st = (params.get('st') || 'GA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  const slug = (params.get('r') || '').replace(/[^a-z0-9-]/g, '');
  if (params.get('st') && await goToPage(st, slug ? { list: slug } : 'hub', slug || st === 'US' ? '' : '#rankings')) return;
  const known = st === 'US' || st in STATE_NAMES;
  const [meta, s] = await Promise.all([getMeta(), known ? getState(st).catch(() => null) : null, known && loadView()]);
  if (!s) {
    document.title = 'Rankings not found | DOTDecoded';
    $('#main').innerHTML = `<h1>Place not covered</h1><p>We have no rankings for “${esc(st)}”. We cover ${meta.states.map((x) => `<a href="/rankings/?st=${x.st}">${x.st}</a>`).join(', ')}.</p>`;
    return;
  }
  const info = s.rankings.find((r) => r.slug === slug);
  const short = (t) => (/stay in \w+$/.test(t) ? t : t.replace(` in ${st}`, ''));

  if (!info) return renderIndex(st, s, meta, slug, short);

  document.title = `${info.title} | DOTDecoded`;
  // The list's first view (v2: first rows + description; old layout: the whole list).
  const r = info.count ? rankingFromFile(await getJSON(rankingPath(st, slug, s)), slug) : null;
  const head = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › ${placeCrumb(st)} › <a href="/rankings/?st=${st}">Rankings</a> › ${esc(short(info.title))}</nav>
    <h1>${esc(info.title)}</h1>
    <p class="lede">${esc((r && r.description) || info.description || '')}</p>`;
  const switcher = `<div class="toolbar"><label for="switch">Other rankings</label>
    <select id="switch">${GROUPS.map((g) => `<optgroup label="${esc(g.title)}">${s.rankings.filter((x) => x.group === g.key).map((x) => `<option value="${x.slug}" ${x.slug === slug ? 'selected' : ''}>${esc(short(x.title))}</option>`).join('')}</optgroup>`).join('')}</select></div>`;

  if (!info.count) {
    $('#main').innerHTML = `${head}
      <div class="alert info"><strong>Not enough data</strong>No ${esc(st)} carrier meets the minimums for this list yet. We would rather show nothing than rank on too few inspections.</div>
      ${switcher}${srcFor(meta, info.kind)}`;
    bindSwitch(st);
    return;
  }

  const kind = r.kind || info.kind || 'size';
  // Size-ranked lists: drop self-reported fleet sizes that are obviously typos (the build already does; belt and braces).
  const keep = kind === 'size' || kind === 'miles' ? (x) => !suspectSize(x[ROW.pu], x[ROW.drv], x[ROW.vi] + x[ROW.di]) : () => true;
  const rows = r.rows.filter(keep);
  const hidden = r.rows.length - rows.length;
  const listed = r.listed || r.rows.length; // rows in the whole list (v2 first view holds the first few)
  const morePath = rankingMorePath(st, r);

  $('#main').innerHTML = `${head}
    <p class="muted">The top ${int(listed)} of ${plural(info.count, 'qualifying carrier')}.${hidden ? ` ${plural(hidden, 'listing')} hidden because the reported fleet size is implausible.` : ''} Click a column to sort.${isSafety(kind) ? '' : ' Trucks, drivers and miles are self-reported.'}</p>
    ${switcher}
    <section class="card"><div id="table"></div></section>
    ${srcFor(meta, kind)}`;
  bindSwitch(st);
  sortTable($('#table'), rows, columnsFor(kind, r.cols, meta), {
    rank: true, caption: r.title, pageSize: 50, total: listed,
    more: morePath ? async () => moreRows(await getJSON(morePath), slug).filter(keep) : null,
  });
}

function bindSwitch(st) {
  $('#switch').addEventListener('change', (e) => { location.href = `/rankings/?st=${st}&r=${e.target.value}`; });
}

function renderIndex(st, s, meta, missing, short) {
  document.title = `${st === 'US' ? 'National' : placeName(st)} trucking rankings | DOTDecoded`;
  const card = (r) => (r.count
    ? `<a class="result" href="/rankings/?st=${st}&r=${r.slug}"><b>${esc(short(r.title))}</b><span class="meta">${plural(r.count, 'carrier')} qualify</span></a>`
    : `<div class="result lists-empty"><b>${esc(short(r.title))}</b><span class="meta">Not enough data yet</span></div>`);
  const known = new Set(GROUPS.map((g) => g.key));
  const groups = [...GROUPS, { key: 'other', title: 'Other lists', note: '' }];
  const nc = s.newCompanies;
  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> › ${placeCrumb(st)} › Rankings</nav>
    <h1>${st === 'US' ? 'National' : esc(placeName(st))} trucking rankings</h1>
    ${st !== 'US' && meta.nationalRankings ? '<p class="muted"><a href="/rankings/?st=US">See the national lists</a></p>' : ''}
    <p class="lede">Lists built from public FMCSA records. Safety lists only include fleets with enough inspections to judge; everything else says “not enough data”.</p>
    ${missing ? `<div class="alert warn"><strong>Ranking not found</strong>There is no “${esc(missing)}” list for ${st}.</div>` : ''}
    ${groups.map((g) => {
      const list = s.rankings.filter((r) => (g.key === 'other' ? !known.has(r.group) : r.group === g.key));
      if (!list.length) return '';
      return `<section class="card"><h2>${esc(g.title)}</h2>${g.note ? `<p class="muted">${esc(g.note)}</p>` : ''}
        <div class="grid ${g.key === 'cargo' ? 'three' : 'two'} lists-grid">${list.map(card).join('')}</div></section>`;
    }).join('')}
    ${nc ? `<section class="card"><h2>New companies</h2><div class="grid two lists-grid">
      <a class="result" href="/new/?st=${st}"><b>Registered in the last 7 days</b><span class="meta">${plural(nc.week, 'carrier')}</span></a>
      <a class="result" href="/new/?st=${st}&span=month"><b>Registered in the last 30 days</b><span class="meta">${plural(nc.month, 'carrier')}</span></a>
    </div></section>` : ''}
    ${sourceLine(meta)}`;
}

// ---------------------------------------------------------------- columns per kind of list

function columnsFor(kind, cols, meta) {
  if (kind === 'size') return carrierCols(meta);
  const ix = Object.fromEntries(cols.map((c, i) => [c, i]));
  const nat = meta.national;
  const trucks = { key: 'pu', label: 'Trucks', num: true, val: (r) => r[ROW.pu], html: (r) => int(r[ROW.pu]) };
  const combined = (r) => rateOf(r[ROW.vo] + r[ROW.do], r[ROW.vi] + r[ROW.di]);
  const share = (a, b) => (b ? a / b : null);
  const vehicle = { key: 'vr', label: 'Vehicle OOS', num: true, asc: true, val: (r) => rateOf(r[ROW.vo], r[ROW.vi]), html: (r) => rateCell(r[ROW.vo], r[ROW.vi], nat.vehicleOosRate) };
  if (kind === 'improved') {
    const before = (r) => share(r[ix.priorOos], r[ix.priorChecks]);
    const after = (r) => share(r[ix.recentOos], r[ix.recentChecks]);
    return [
      nameCol(), trucks,
      { key: 'before', label: 'OOS 12 mo before', num: true, asc: true, val: before, html: (r) => `${pct(before(r))}<br><small>${int(r[ix.priorOos])} of ${int(r[ix.priorChecks])}</small>` },
      { key: 'after', label: 'OOS last 12 mo', num: true, asc: true, val: after, html: (r) => `${pct(after(r))}<br><small>${int(r[ix.recentOos])} of ${int(r[ix.recentChecks])}</small>` },
      { key: 'chg', label: 'Change', num: true, asc: true, val: (r) => after(r) - before(r), html: (r) => `<span class="lists-down">${((after(r) - before(r)) * 100).toFixed(1)} pts</span>` },
      { key: 'cr', label: 'Crashes (24 mo)', num: true, val: (r) => r[ROW.crashes], html: (r) => int(r[ROW.crashes]) },
      ratingCol(),
    ];
  }
  if (kind === 'miles') {
    return [
      nameCol(), trucks,
      { key: 'mpt', label: 'Miles per truck', num: true, val: (r) => r[ix.milesPerTruck], html: (r) => int(r[ix.milesPerTruck]) },
      { key: 'mi', label: 'Total miles', num: true, val: (r) => r[ix.miles], html: (r) => `${int(r[ix.miles])}<br><small>for ${esc(r[ix.milesYear])}</small>` },
      { key: 'drv', label: 'Drivers', num: true, val: (r) => r[ROW.drv], html: (r) => int(r[ROW.drv]) },
      vehicle,
    ];
  }
  return [
    nameCol(), trucks,
    { key: 'oos', label: 'Out of service', num: true, asc: true, val: combined, html: (r) => `${pct(combined(r))}<br><small>of ${int(r[ROW.vi] + r[ROW.di])} checks</small>` },
    vehicle,
    { key: 'dr', label: 'Driver OOS', num: true, asc: true, val: (r) => rateOf(r[ROW.do], r[ROW.di]), html: (r) => rateCell(r[ROW.do], r[ROW.di], nat.driverOosRate) },
    { key: 'clean', label: 'Clean inspections', num: true, val: (r) => share(r[ix.cleanInspections], r[ix.inspections]), html: (r) => `${pct(share(r[ix.cleanInspections], r[ix.inspections]), 0)}<br><small>${int(r[ix.cleanInspections])} of ${int(r[ix.inspections])}</small>` },
    { key: 'cr', label: 'Crashes', num: true, val: (r) => r[ROW.crashes], html: (r) => `${int(r[ROW.crashes])}${r[ix.crashesPerMillionMiles] != null ? `<br><small>${r[ix.crashesPerMillionMiles].toFixed(2)} per M mi</small>` : ''}` },
    ratingCol(),
  ];
}
