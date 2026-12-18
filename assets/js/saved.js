import { $, $$, layout, fail, getMeta, getJSON, getCarrier, esc, date, nice, track } from './core.js';
import { sourceText } from './source.js';
import { getSaved, removeSaved, clearSaved, storageWorks, getWatch, setWatch, snapOf, exportData, importData, MAX } from './saved-store.js';

// The table, the change list and the file plan load only when the list has companies (an empty list, the first
// visit of most people, stays light).
let W = null;
const loadList = async () => (W ||= Object.assign({}, ...await Promise.all([import('./carrier-table.js'), import('./watch.js'), import('./datalayout-insurance.js')])));

layout('saved');
main().catch(fail);

// The table loads the newest PAGE companies first and the rest on request (one data file each, about 16 KB
// gzipped), unless a check for changes has just read them all.
const PAGE = 5;
let shown = PAGE;
// A check reads one carrier file per company (shared files once) plus insurance files for the grant dates:
// up to AUTO_FILES files it runs by itself, above that only on the button, with the download size shown.
const AUTO_FILES = 40;
const KB_PER_FILE = 17;
let wantCheck = false, checkedAll = false, reported = false, ioMsg = '';

// Same compact row the city and ranking tables use (see ROW in carrier-row.js).
const row = (c) => [
  c.dot, c.dba || c.name, c.city, c.pu, c.drv,
  c.insp ? c.insp.vi : 0, c.insp ? c.insp.vo : 0,
  c.insp ? c.insp.di : 0, c.insp ? c.insp.do : 0,
  c.crash ? c.crash.n : 0, c.rating || '',
];
const ymd = (s) => Number(String(s).slice(0, 10).replace(/-/g, ''));
const saferUrl = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;
const docket = (s) => String(s).replace(/\b([A-Z]+)-?(\d+)\b/g, '$1 $2');

/** Reads the newest data for these companies and stores their current snapshots. Returns how many were read. */
async function check(stale, meta, w, progress) {
  const plan = W.planFiles(stale, meta, w.c);
  let done = 0;
  const total = plan.carriers.length + plan.insurance.length;
  const tick = () => progress(++done, total);
  // Each carrier file once, a few at a time; getCarrier() below then reads them from core.js's cache.
  await W.pool(plan.carriers, 4, (p) => getJSON(p).catch(() => null).finally(tick));
  const got = await W.pool(stale, 8, (d) => getCarrier(d).then((c) => [d, c], () => [d, undefined]));
  const active = got.filter(([, c]) => c && c.auth?.length).map(([d]) => d);
  let grants = new Map();
  if (active.length && meta.insShards) {
    const { activeSince } = await import('./company-modal.js');
    const files = new Map();
    await W.pool([...new Set(active.map((d) => W.insurancePath(d, meta)))], 4, (p) => getJSON(p).then((j) => files.set(p, j), () => null).finally(tick));
    grants = new Map(got.filter(([d]) => files.get(W.insurancePath(d, meta))).map(([d, c]) => {
      const rec = W.insuranceFromFile(files.get(W.insurancePath(d, meta)), d);
      return [d, rec && activeSince(c, rec)];
    }));
  }
  let n = 0;
  for (const [d, c] of got) {
    if (c === undefined) continue; // the file did not load: keep the old snapshot, try again next visit
    const s = snapOf(c, meta, grants.get(d) || undefined);
    w.c[d] = s;
    // A company with no seen snapshot yet starts from this one; one with nothing changed moves on to it too.
    if (!w.s[d] || !W.diffSnaps(w.s[d], s).length) w.s[d] = s;
    n++;
  }
  setWatch(w);
  return n;
}

function changesHtml(dots, w, meta, checked) {
  const rows = [];
  for (const d of dots) {
    const ch = W.diffSnaps(w.s[d], w.c[d]);
    if (ch.length) rows.push({ d, ch, s: w.c[d], was: w.s[d] });
  }
  const dataDay = date(meta.builtAt.slice(0, 10));
  if (!rows.length) {
    const sp = W.span(dots.map((d) => w.s[d]));
    const line = !checked ? '' : sp && sp.from < sp.to
      ? `No changes in the facts we follow since your last visit (data ${W.day(sp.from)} to ${W.day(sp.to)}).`
      : `Watching ${dots.length === 1 ? 'this company' : `these ${dots.length} companies`} from the data of ${dataDay}. Changes show here after the next weekly update.`;
    return { html: line ? `<p class="wc-none">${line}</p>` : '', count: 0, companies: 0 };
  }
  const sp = W.span(rows.map((r) => r.was)), to = W.span(rows.map((r) => r.s));
  const count = rows.reduce((a, r) => a + r.ch.length, 0);
  const html = `<section class="card wc" aria-labelledby="wc-h">
    <h2 id="wc-h">Changes since your last visit</h2>
    <p class="muted">Data ${W.day(sp.from)} to ${W.day(to.to)}: ${count} change${count === 1 ? '' : 's'} at ${rows.length} compan${rows.length === 1 ? 'y' : 'ies'}. These come from our weekly copy of FMCSA data; check the live record before you act on one.</p>
    <ul class="wc-list">${rows.map(({ d, ch, s, was }) => `<li>
      <p class="wc-co"><a rel="nofollow" href="/carrier/?dot=${d}">${esc(nice(s.n || was.n || `USDOT ${d}`))}</a> <small class="muted">USDOT ${d}${s.st || was.st ? ` · ${esc(s.st || was.st)}` : ''}</small></p>
      <ul>${ch.map((c) => `<li class="wc-${c.k}">${esc(docket(c.t))}.</li>`).join('')}</ul>
      <p class="wc-links"><a rel="nofollow" href="/carrier/?dot=${d}">Company summary</a> <a href="${saferUrl(d)}">Check live on FMCSA</a></p>
    </li>`).join('')}</ul>
    <p class="wc-seen"><button type="button" class="btn" id="mark-seen">Mark as seen</button> <small class="muted">The changes stay on this page until you mark them as seen.</small></p>
  </section>`;
  return { html, count, companies: rows.length };
}

const ioCard = (n) => `<section class="card" id="keep">
    <h2>Keep a copy</h2>
    <p>The list lives only in this browser on this device: there is no account, and clearing your browser data deletes it. Download it as a file to keep a copy or to move it to another phone or computer, then load that file there.</p>
    <p class="watch-io">${n ? '<button type="button" class="btn" id="w-export">Download the list</button>' : ''}
      <button type="button" class="btn secondary" id="w-load">Load a list</button>
      <input type="file" id="w-file" accept=".json,application/json" hidden></p>
    <p class="watch-msg" role="status">${ioMsg}</p>
  </section>`;

function wireIo() {
  $('#w-export')?.addEventListener('click', () => {
    const data = exportData();
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })),
      download: `dotdecoded-watchlist-${data.exported}.json`,
    });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    track('watch_export', { count: data.dots.length });
    $('.watch-msg').textContent = `Downloaded a file with ${data.dots.length} compan${data.dots.length === 1 ? 'y' : 'ies'}.`;
  });
  $('#w-load')?.addEventListener('click', () => $('#w-file').click());
  $('#w-file')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    let r = null;
    try { r = f.size < 2e6 ? importData(JSON.parse(await f.text())) : null; } catch { r = null; }
    track('watch_import', { ok: !!r, added: r ? r.added : 0, already: r ? r.already : 0, over: r ? r.over : 0 });
    ioMsg = !r ? 'That file is not a DOTDecoded watchlist. Nothing was changed.'
      : `Added ${r.added} compan${r.added === 1 ? 'y' : 'ies'}${r.already ? `; ${r.already} already on your list` : ''}${r.over ? `; ${r.over} left out: the list holds at most ${MAX}` : ''}.`;
    main().catch(fail);
  });
}

async function main() {
  const meta = await getMeta();
  const dataDay = date(meta.builtAt.slice(0, 10));
  const head = `
    <h1>My saved companies</h1>
    <p class="lede">Companies you saved with Save on a company page or Watch in a company summary. On each visit we compare them with the newest data and list what changed: operating authority, insurance on file, out-of-service orders, safety rating, the safety badge, roadside inspections, out-of-service rates and trucks.</p>
    <p class="muted watch-date">Data as of <b>${dataDay}</b>. FMCSA data is updated here once a week.</p>`;

  if (!storageWorks()) {
    $('#main').innerHTML = `${head}<div class="alert info"><strong>Saving is turned off in this browser</strong>This browser is blocking local storage (for example in a private window), so companies can't be saved here.</div>`;
    return;
  }
  const dots = getSaved();
  if (!main.viewed) { main.viewed = true; track('saved_list_view', { count: dots.length }); }
  if (!dots.length) {
    $('#main').innerHTML = `${head}<p class="nodata">You haven't saved any companies yet. Open a company from <a href="/search/">search</a> and tap Watch, or Save on its full report.</p>${ioCard(0)}`;
    wireIo();
    return;
  }

  await loadList();
  // Which companies have not been compared with this data yet.
  const w = getWatch();
  const now = ymd(meta.builtAt);
  const stale = dots.filter((d) => w.c[d]?.d !== now);
  const plan = W.planFiles(stale, meta, w.c);
  const files = plan.carriers.length + plan.insurance.length;
  let checked = !stale.length;
  if (stale.length && (files <= AUTO_FILES || wantCheck)) {
    $('#main').innerHTML = `${head}<p class="loading" role="status">Checking ${stale.length} compan${stale.length === 1 ? 'y' : 'ies'} for changes…</p>`;
    const n = await check(stale, meta, w, (k, t) => { const p = $('#main .loading'); if (p) p.textContent = `Checking ${stale.length} compan${stale.length === 1 ? 'y' : 'ies'} for changes: ${k} of ${t} data files…`; });
    track('watch_check', { companies: stale.length, files, read: n, auto: !wantCheck });
    checked = true;
    checkedAll = true;
    wantCheck = false;
  }
  const changes = changesHtml(dots, w, meta, checked);
  if (changes.count && !reported) { reported = true; track('watch_changes_shown', { changes: changes.count, companies: changes.companies, watched: dots.length }); }
  const askCheck = !checked ? `<section class="card wc">
      <h2>Check for changes</h2>
      <p>${stale.length} of your companies have not been compared with the data of ${dataDay} yet. A check downloads about ${files} data files (about ${(files * KB_PER_FILE / 1024).toFixed(1)} MB), so it waits for you on a phone plan.</p>
      <p><button type="button" class="btn" id="run-check">Check ${stale.length} compan${stale.length === 1 ? 'y' : 'ies'} now</button></p>
    </section>` : '';

  if (checkedAll) shown = Math.max(shown, dots.length);
  const load = dots.slice(0, shown);
  const later = dots.slice(shown);
  if (!changes.count) $('#main').innerHTML = `${head}${askCheck}<p class="loading">Loading ${load.length} saved compan${load.length === 1 ? 'y' : 'ies'}…</p>`;
  const results = await Promise.all(load.map((d) => getCarrier(d).then((c) => [d, c], () => [d, undefined])));
  const found = results.filter(([, c]) => c).map(([, c]) => c);
  const missing = results.filter(([, c]) => !c).map(([d]) => d);
  const oos = found.filter((c) => c.oos);
  const full = dots.length >= MAX;

  $('#main').innerHTML = `${head}
    ${changes.count ? changes.html : ''}${askCheck}
    ${oos.length ? `<div class="alerts">${oos.map((c) => `<div class="alert bad"><strong>Out-of-service order: ${esc(nice(c.dba || c.name))}</strong>FMCSA order dated ${date(c.oos.date)}. <a rel="nofollow" href="/carrier/?dot=${c.dot}">See the summary</a>.</div>`).join('')}</div>` : ''}
    ${full ? `<div class="alert info"><strong>Your list is full</strong>It holds at most ${MAX} companies, so each check stays a reasonable download. Remove some to add others.</div>` : ''}
    <section class="card">
      <h2>Saved <small class="muted">${dots.length} of ${MAX} on this device</small></h2>
      ${changes.count ? '' : changes.html}
      <div id="saved-table"></div>
      ${later.length ? `<p class="saved-more"><button type="button" class="btn secondary" id="show-more">Show ${Math.min(PAGE, later.length)} more</button> <small class="muted">${later.length} not loaded yet, to save mobile data</small></p>` : ''}
      <p class="src">Out-of-service rates are shown only after 5 or more inspections. Crash counts include crashes where the company was not at fault; crash reports do not show fault. Inspections and crashes cover ${date(meta.window.start)} to ${date(meta.window.end)}. ${esc(sourceText(dataDay))}</p>
    </section>
    ${missing.length ? `<section class="card"><h2>Not found in our current data</h2><p>These saved USDOT numbers are no longer in our data. The company may have become inactive. Check the live record on FMCSA SAFER.</p><ul class="saved-missing">${missing.map((d) => `<li><a href="${saferUrl(d)}">USDOT ${d}</a></li>`).join('')}</ul></section>` : ''}
    ${ioCard(dots.length)}
    <section class="card">
      <h2>Manage</h2>
      <ul class="saved-manage">${dots.map((d) => {
        const c = found.find((x) => x.dot === d);
        const label = c ? `${esc(nice(c.dba || c.name))} <small class="muted">USDOT ${d}</small>`
          : missing.includes(d) ? `USDOT ${d} <small class="muted">not in our current data</small>`
          : `${w.c[d]?.n ? `${esc(nice(w.c[d].n))} ` : ''}<small class="muted">USDOT ${d}${w.c[d]?.n ? '' : ', not loaded yet'}</small>`;
        return `<li><span>${label}</span><button type="button" class="btn secondary" data-remove="${d}" aria-label="Remove USDOT ${d}">Remove</button></li>`;
      }).join('')}</ul>
      <p><button type="button" class="btn secondary" id="clear-all">Remove all</button></p>
    </section>`;

  // Saved companies can come from different states, so the city column reads "City, ST".
  const stateOf = new Map(found.map((c) => [c.dot, c.st]));
  W.carrierTable($('#saved-table'), found.map(row), meta, { caption: 'Your saved companies', stateOf: (r) => stateOf.get(r[0]) });

  $('#mark-seen')?.addEventListener('click', () => {
    const ww = getWatch();
    for (const d of dots) if (ww.c[d]) ww.s[d] = ww.c[d];
    setWatch(ww);
    track('watch_mark_seen', { changes: changes.count, companies: changes.companies });
    main().catch(fail);
  });
  $('#run-check')?.addEventListener('click', () => { wantCheck = true; main().catch(fail); });
  $('#show-more')?.addEventListener('click', () => { shown += PAGE; main().catch(fail); });
  $$('[data-remove]').forEach((b) => b.addEventListener('click', () => { removeSaved(b.dataset.remove); track('saved_remove', { dot: Number(b.dataset.remove) }); main().catch(fail); }));
  $('#clear-all').addEventListener('click', () => {
    if (confirm('Remove all saved companies from this device?')) { clearSaved(); main().catch(fail); }
  });
  wireIo();
}
