// Quick DOT lookup dialog. Loaded by core.js only when a "Quick DOT lookup" button (header on phones, floating on wide screens) is first
// used, so pages where nobody opens it don't download it. Markup and behaviour are unchanged from core.js.
import { $, esc, parseQuery, resolveNumber, getMeta, date, carrierName, nice, plural, pct, int, track } from './core.js';
import { oosVerdict } from './safety.js';
import { coveragePhrase } from './coverage.js';

let dlg = null, input = null;

function build() {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog class="lookup" aria-labelledby="lookup-title">
      <form method="dialog" novalidate>
        <header><h2 id="lookup-title">Quick DOT lookup</h2><button class="close" type="button" aria-label="Close">×</button></header>
        <label class="sr-only" for="lookup-q">USDOT or MC number</label>
        <div class="searchbar"><input id="lookup-q" inputmode="text" autocomplete="off" placeholder="USDOT or MC number, e.g. 21800 or MC123456"><button class="btn" value="go">Check</button></div>
        <div class="lookup-result" aria-live="polite"></div>
      </form>
    </dialog>`);
  dlg = $('dialog.lookup'); input = $('#lookup-q');
  const out = $('.lookup-result', dlg);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('.close', dlg).addEventListener('click', () => dlg.close());
  $('form', dlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = parseQuery(input.value);
    if (!input.value.trim()) return;
    if (p.type === 'name') {
      out.innerHTML = `<p>That looks like a company name. <a href="/search/?q=${encodeURIComponent(p.q)}">Search for “${esc(p.q)}”</a>.</p>`;
      return;
    }
    out.innerHTML = '<p class="loading">Looking it up…</p>';
    try {
      const [c, meta] = await Promise.all([resolveNumber(p), getMeta()]);
      track('lookup_result', { kind: p.type, found: !!c, dot: c?.dot });
      out.innerHTML = c ? miniCard(c, meta) : `<p>No active carrier with ${p.type === 'mc' ? 'MC' : 'USDOT'} ${p.n} in our data. We only list active carriers based in ${meta.states?.length ? esc(coveragePhrase(meta.states.map((s) => s.st))) : 'the places we cover'}. Check <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a>.</p>`;
      // Insurance filings (#18): module and data file load only now, after a company was found.
      const ins = c && $('.mini-ins', out);
      if (ins) import('./insurance.js').then((m) => m.insuranceBrief(ins, c, meta)).catch(() => ins.remove());
    } catch (err) {
      out.innerHTML = `<p class="nodata">${esc(err.message)}</p>`;
    }
  });
}

/** Open the dialog (building it the first time), as the button's click did before. */
export function openLookup() {
  if (!dlg) build();
  track('lookup_open', { from: window.dataLayer?.find?.((e) => e?.event === 'dd_page')?.page_type || 'other' });
  dlg.showModal();
  input.select();
}

function miniCard(c, meta) {
  const i = c.insp || {};
  const v = oosVerdict(i.vo, i.vi, meta.national.vehicleOosRate);
  const d = oosVerdict(i.do, i.di, meta.national.driverOosRate);
  const flag = c.oos ? `<div class="alert bad"><strong>Ordered out of service</strong>${esc(c.oos.reason)} (${date(c.oos.date)})</div>` : '';
  return `<div class="mini">
    ${flag}
    <h3>${esc(carrierName(c))}</h3>
    <div class="muted">USDOT ${c.dot} · ${esc(nice(c.city))}, ${c.st} · ${plural(c.pu, 'truck')}</div>
    <div class="mini-stats">
      <div><b>${v.rate == null ? 'n/a' : pct(v.rate)}</b><span>Vehicle out of service</span></div>
      <div><b>${d.rate == null ? 'n/a' : pct(d.rate)}</b><span>Driver out of service</span></div>
      <div><b>${int(c.crash?.n || 0)}</b><span>Crashes (24 mo)</span></div>
    </div>
    ${c.auth?.length && meta.insShards ? '<div class="mini-ins" hidden></div>' : ''}
    <a class="btn" rel="nofollow" href="/carrier/?dot=${c.dot}">Full report</a>
  </div>`;
}
