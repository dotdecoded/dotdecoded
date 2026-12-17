// Company pop-up and company summary (owner decision 2026-12-16: no single-company pages; company facts open
// in a pop-up). core.js loads this module on the first click on a company link (/carrier/?dot=N) or when a page
// opens with #dot=N; lookup.js uses companyCard() for the quick lookup's result, so the two never differ. Pages
// where nobody opens either never download it, nor the carrier file behind it. One module, not two, to keep the
// import map every page carries short.
// The pop-up is a native modal <dialog>: the rest of the page is inert (focus stays inside), Esc and the close
// button close it, and it adds a history entry with #dot=N so Back closes it and the address can be shared. The
// hash is never indexed (fragments are not separate pages, and /carrier/ itself is noindex). The full view stays
// /carrier/?dot=N: links marked data-full open it (core.js leaves them alone).
import { $, esc, date, carrierName, nice, plural, pct, int, asset, getCarrier, getMeta, track } from './core.js';
import { oosVerdict, RATING } from './safety.js';
import { authoritySummary, isActive } from './authority.js';
import { carrierBadge, BADGE_TITLE } from './badge-rule.js';
import { sourceText } from './source.js';

// ---------------------------------------------------------------- the summary (also the quick lookup's result)

/** company-modal.css, added once when this module loads; resolves when it is in (or failed), so a card never shows unstyled. */
export const cardCss = new Promise((done) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: asset('/assets/css/company-modal.css') });
  l.onload = l.onerror = done;
  document.head.append(l);
});

export const saferUrl = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;

/** The badge line: a theme-coloured mark, the honest wording and the rule's link. '' when not qualified. */
export const badgeLine = (c, meta) => (carrierBadge(c, meta)
  ? `<p class="sb-line"><span class="sb" aria-hidden="true">✓</span> ${esc(BADGE_TITLE)}. <a href="/about/#badge">The rule</a> (not an FMCSA endorsement).</p>` : '');

/** One rate cell: the rate, then the national figure it is compared with. */
function rateBox(v, label, national) {
  const vs = v.rate == null ? v.word : `${v.rate <= national ? 'At or below' : 'Above'} national ${pct(national)}`;
  return `<div><b>${v.rate == null ? 'n/a' : pct(v.rate)}</b><span>${label}</span><small>${esc(vs)}</small></div>`;
}

/** Operating authority in one line, facts only (the same summary the company view and check use). */
function authorityLine(c) {
  if (!c.auth?.length) return /AUTHORIZED FOR HIRE/.test(c.cls || '') ? 'No MC authority on file.' : 'No MC authority on file (private and intrastate companies usually need none).';
  const s = authoritySummary(c);
  const dockets = c.auth.filter(isActive).map((a) => a.docket);
  let t = s.active ? `Active${s.brokerOnly ? ` as ${s.brokerOnly}` : ''} (${dockets.slice(0, 3).join(', ')}).`
    : s.pending ? 'Application pending, nothing active yet.' : s.withdrawn ? 'Application withdrawn, nothing active.' : 'None active.';
  if (s.suspended.length) t += ` Suspension notice served, takes effect ${date(s.suspended[0].susp.effective)}.`;
  return t;
}

/**
 * The summary as HTML. opts.h: heading tag ('h3' in the lookup, 'h2' in the pop-up), opts.id: the heading's id.
 * Insurance fills the .mini-ins slot later (mountInsurance), only for a company with a docket.
 */
export function companyCard(c, meta, { h = 'h3', id = '' } = {}) {
  const i = c.insp || {}, k = c.crash, nat = meta.national;
  const v = oosVerdict(i.vo, i.vi, nat.vehicleOosRate);
  const d = oosVerdict(i.do, i.di, nat.driverOosRate);
  const rating = RATING[c.rating];
  const alerts = [
    c.oos && `<div class="alert bad"><strong>Ordered out of service</strong>${esc(c.oos.reason || 'No reason given')} (${date(c.oos.date)})</div>`,
    c.rating === 'U' && `<div class="alert bad"><strong>Unsatisfactory safety rating</strong>Rated on ${date(c.ratingDate)}.</div>`,
  ].filter(Boolean).join('');
  const built = date(meta.builtAt.slice(0, 10));
  return `<div class="mini">
    ${alerts}
    <${h}${id ? ` id="${id}"` : ''}>${esc(carrierName(c))}</${h}>
    ${c.dba ? `<div class="muted">Legal name ${esc(nice(c.name))}</div>` : ''}
    <div class="muted">USDOT ${c.dot} · ${esc(nice(c.city))}, ${esc(c.st)} · ${plural(c.pu || 0, 'truck')}, ${plural(c.drv || 0, 'driver')} (self-reported)</div>
    ${badgeLine(c, meta)}
    <div class="mini-stats">
      <div><b>${int(i.n || 0)}</b><span>Inspections (24 mo)</span></div>
      ${rateBox(v, 'Vehicle out of service', nat.vehicleOosRate)}
      ${rateBox(d, 'Driver out of service', nat.driverOosRate)}
      <div><b>${int(k?.n || 0)}</b><span>Crashes (24 mo)</span><small>${k?.killed ? `${plural(k.killed, 'death')}; ` : ''}fault not shown</small></div>
    </div>
    <dl class="mini-facts">
      <dt>Operating authority</dt><dd>${esc(authorityLine(c))}</dd>
      <dt>Safety rating</dt><dd>${rating ? `${rating.word} (${date(c.ratingDate)})` : 'Not rated (most companies are not)'}</dd>
    </dl>
    ${c.auth?.length && meta.insShards ? '<div class="mini-ins" hidden></div>' : ''}
    <p class="mini-links"><a class="btn" rel="nofollow" data-full href="/carrier/?dot=${c.dot}">Full report</a> <a href="${saferUrl(c.dot)}">Live SAFER record</a></p>
    <p class="src">${esc(sourceText(built))} Crash reports do not show fault. Rates need 5+ inspections.</p>
  </div>`;
}

/** Insurance short form (#18): module and data file load only now, after a company was shown. */
export function mountInsurance(root, c, meta, via) {
  const ins = root.querySelector('.mini-ins');
  if (ins) import('./insurance.js').then((m) => m.insuranceBrief(ins, c, meta, via)).catch(() => ins.remove());
}

// ---------------------------------------------------------------- the pop-up

let dlg = null, body = null, opener = null, current = 0, fromPop = false, seq = 0;
const HASH = /^#dot=(\d{1,8})$/;
const bare = () => location.pathname + location.search;

function build() {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog class="lookup co-modal" aria-labelledby="co-title">
      <header><p class="co-kicker" aria-hidden="true">Company summary</p><button class="close" type="button" aria-label="Close" autofocus>×</button></header>
      <div class="co-body" aria-live="polite"></div>
    </dialog>`);
  dlg = $('dialog.co-modal');
  body = $('.co-body', dlg);
  $('.close', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // backdrop
  dlg.addEventListener('close', () => {
    current = 0;
    // Closed by the button, Esc or the backdrop: drop the history entry we added (Back is then the page itself).
    if (!fromPop && HASH.test(location.hash)) {
      if (history.state?.ddCompany) history.back();
      else history.replaceState(history.state, '', bare());
    }
    fromPop = false;
    if (opener?.isConnected) opener.focus();
    opener = null;
  });
  addEventListener('popstate', () => {
    const m = HASH.exec(location.hash);
    if (m && Number(m[1]) !== current) show(Number(m[1]), 'history');
    else if (!m && dlg.open) { fromPop = true; dlg.close(); }
  });
}

async function show(dot, via) {
  if (!dlg) build();
  current = dot;
  const n = ++seq;
  body.innerHTML = `<h2 id="co-title" class="sr-only">USDOT ${dot}</h2><p class="loading">Loading…</p>`;
  if (!dlg.open) dlg.showModal();
  try {
    const [meta, c] = await Promise.all([getMeta(), getCarrier(dot), cardCss]);
    if (n !== seq) return; // another company was opened meanwhile
    const ctx = window.dataLayer?.find?.((e) => e?.event === 'dd_page') || {}; // the page's context, as core.js sent it
    track('company_modal_open', { dot, found: !!c, via, page_kind: ctx.page_kind, page_st: ctx.page_st });
    if (!c) {
      body.innerHTML = `<h2 id="co-title">USDOT ${dot}</h2><p>No active company with this number in our data. <a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">Check FMCSA SAFER</a>.</p>`;
      return;
    }
    body.innerHTML = companyCard(c, meta, { h: 'h2', id: 'co-title' });
    mountInsurance(body, c, meta, 'modal');
  } catch (err) {
    if (n === seq) body.innerHTML = `<h2 id="co-title">USDOT ${dot}</h2><p class="nodata">${esc(err.message)} <a rel="nofollow" data-full href="/carrier/?dot=${dot}">Open the full report</a>.</p>`;
  }
}

/** Open the pop-up for a USDOT number. el: the link clicked (focus returns to it); via: 'link' or 'hash'. */
export function openCompany(dot, el, via = 'link') {
  opener = el || null;
  if (via === 'link') {
    // One history entry per open pop-up: a second company replaces the first's entry.
    const state = { ...(history.state || {}), ddCompany: dot };
    if (HASH.test(location.hash) && history.state?.ddCompany) history.replaceState(state, '', `${bare()}#dot=${dot}`);
    else history.pushState(state, '', `${bare()}#dot=${dot}`);
  }
  return show(dot, via);
}
