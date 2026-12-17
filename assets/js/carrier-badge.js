// "Show this on your website" card for the company page. Loaded only for companies that qualify,
// and only when the card is about to scroll into view (see carrier.js).
import { $, esc, int, pct, date, carrierName, track } from './core.js';
import { BADGE_TITLE } from './badge-rule.js';

// Public address of the site, used in the copy-paste badge (which runs on other people's websites).
const SITE_ORIGIN = 'https://dotdecoded.com';

/** The snippet itself: plain HTML, no colours of its own (it inherits the host site's text colour), no script. */
function badgeSnippet(c, meta, vV, dV, windowText, saferUrl) {
  const page = `${SITE_ORIGIN}/carrier/?dot=${c.dot}`;
  const built = date(meta.builtAt.slice(0, 10));
  return `<div style="display:inline-block;max-width:340px;padding:10px 12px;border:1px solid currentColor;border-radius:4px;font:13px/1.45 system-ui,-apple-system,'Segoe UI',Arial,sans-serif;text-align:left">
<a href="${esc(page)}" style="color:inherit;text-decoration:none"><strong>${esc(carrierName(c))}</strong> · USDOT ${c.dot}<br>
${esc(BADGE_TITLE)}<br>
Vehicle out-of-service rate: ${pct(vV.rate)} (national ${pct(meta.national.vehicleOosRate)})<br>
Driver out-of-service rate: ${pct(dV.rate)} (national ${pct(meta.national.driverOosRate)})<br>
<small>Roadside inspections ${esc(windowText)}. From FMCSA data, built ${esc(built)}.</small></a><br>
<small><a href="${esc(page)}" style="color:inherit">Full record on DOTDecoded</a> · <a href="${esc(saferUrl(c.dot))}" style="color:inherit">Live FMCSA SAFER record</a></small>
</div>`;
}

/** Fill the reserved card element; host is the <section class="card badge-card"> placeholder. */
export function renderBadge(host, c, meta, vV, dV, windowText, saferUrl) {
  const t = meta.thresholds?.safest || { minPowerUnits: 10, minDriverInsp: 20, minVehicleInsp: 20 };
  const code = badgeSnippet(c, meta, vV, dV, windowText, saferUrl);
  host.innerHTML = `
    <h2>Show this on your website</h2>
    <p>Companies can put these facts on their own website. Copy the code below into your page. It is a plain link with no tracking, and it takes its colour from your site's text.</p>
    <div class="badge-preview">${code}</div>
    <label for="badge-code">Badge code</label>
    <textarea id="badge-code" class="badge-code" readonly rows="7" spellcheck="false">${esc(code)}</textarea>
    <p class="badge-actions"><button type="button" class="btn secondary badge-copy">Copy code</button><span class="badge-status" role="status"></span></p>
    <p class="src">Offered to companies with at least ${int(t.minPowerUnits)} trucks, ${int(t.minDriverInsp)} driver inspections and ${int(t.minVehicleInsp)} vehicle inspections, vehicle and driver out-of-service rates at or below the national averages, no out-of-service order and no Unsatisfactory rating. The badge shows the numbers as of ${date(meta.builtAt.slice(0, 10))}; it does not update itself, so copy it again after a data update. It states public FMCSA facts and is not an endorsement by DOTDecoded or FMCSA. <a href="/about/#badge">The rule</a>.</p>`;
  host.classList.remove('pending');
  const ta = $('#badge-code', host), btn = $('.badge-copy', host), status = $('.badge-status', host);
  btn.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(ta.value); ok = true; } catch {
      try { ta.select(); ok = document.execCommand('copy'); } catch { ok = false; }
    }
    track('badge_snippet_copy', { dot: c.dot });
    status.textContent = ok ? 'Copied.' : 'Could not copy automatically: select the code and copy it.';
    if (!ok) { ta.focus(); ta.select(); }
  });
}
