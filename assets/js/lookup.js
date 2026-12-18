// Quick DOT lookup dialog. Loaded by core.js only when a "Quick DOT lookup" button (header on phones, floating on wide screens) is first
// used, so pages where nobody opens it don't download it. Markup and behaviour are unchanged from core.js.
import { $, esc, date, parseQuery, resolveNumber, getMeta, track } from './core.js';
import { mcMissingHtml } from './carriercodec.js';
import { companyCard, mountInsurance, cardCss } from './company-modal.js';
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
  input = $('#lookup-q'); dlg = input.closest('dialog'); // not $('dialog.lookup'): the company pop-up (.lookup.co-modal) may come first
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
      const [c, meta] = await Promise.all([resolveNumber(p), getMeta(), cardCss]);
      track('lookup_result', { kind: p.type, found: !!c, dot: c?.dot });
      out.innerHTML = c ? companyCard(c, meta) : p.type === 'mc' ? `<p>${mcMissingHtml(p.n, date(meta.builtAt.slice(0, 10)))}</p>` : `<p>No active carrier with USDOT ${p.n} in our data. We only list active carriers based in ${meta.states?.length ? esc(coveragePhrase(meta.states.map((s) => s.st))) : 'the places we cover'}. Check <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a>.</p>`;
      // Insurance filings (#18): module and data file load only now, after a company was found.
      if (c) mountInsurance(out, c, meta, 'lookup');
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
