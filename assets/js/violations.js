// "What inspectors find" for one carrier. Called by carrier.js through a dynamic import:
//   renderViolations(host, carrier, meta)
// Fetches only data/viol/meta.json and the carrier's own shard. Fails quietly: if the
// data is missing, host is left empty (carrier.js keeps an empty slot hidden).
import { getJSON, esc, int, pct, plural, month, date } from './core.js';
import { STATE_NAMES } from './states.js';
import { coveragePhrase } from './coverage.js';

const NS = 'http://www.w3.org/2000/svg';
const MIN = 5;
/** Out-of-service share; never rounds a non-zero share down to 0% or a partial one up to 100%. */
export const share = (part, whole) => {
  if (!whole) return 'n/a';
  const r = part / whole;
  if (part && r < 0.005) return '<1%';
  if (part < whole && r >= 0.995) return r >= 0.9995 ? '>99.9%' : pct(r, 1);
  return pct(r, 0);
};

export const getViolMeta = () => getJSON('data/viol/meta.json');
export const getViolState = (st) => getJSON(`data/viol/${st}.json`);
/** Shard rule shared with the build: dot % count, zero-padded. Swap for WS1's helper when it exists. */
export const shardKey = (dot, count) => String(dot % count).padStart(String(count - 1).length, '0');
export const shardOf = (dot, count = 1000) => getJSON(`data/viol/carriers/${shardKey(dot, count)}.json`);

/**
 * The national hours-of-service comparison and how to label it.
 * exact: summed from every built state (new builds). Otherwise the old approximate figure.
 */
export function nationalHos(vmeta) {
  const h = vmeta?.national?.hos;
  if (!h || h.rate == null) return null;
  const exact = h.exact === true && Array.isArray(h.scope) && h.scope.length > 0;
  return { ...h, exact, phrase: exact ? coveragePhrase(h.scope) : null };
}
export const FOREIGN_NOTE = 'Carriers based outside the U.S. are not included.';
/** Smallest place (inspections, or driver inspections for hours of service) whose rates we show in the states table. */
export const minPlaceInsp = (vmeta) => vmeta?.minInspForStateRate || 1000;

/** Make sure violations.css is on the page (/carrier/ doesn't link it). */
export function ensureStyles() {
  if (document.querySelector('link[data-viol-css]')) return;
  const base = new URL('../css/violations.css', import.meta.url);
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = base.href; l.dataset.violCss = '';
  document.head.append(l);
}

/** Category rows [{ key, label, n, oos }] sorted by count, zero rows dropped. */
export function categoryRows(cats, vmeta) {
  return vmeta.categories
    .map((c, i) => { const x = cats[i]; return { key: c.key, label: c.label, n: x ? x[0] : 0, oos: x ? x[1] : 0 }; })
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n);
}

export function windowText(w) {
  return `${month(w.months[0])} to ${month(w.months[w.months.length - 1])}`;
}

export function sourceLine(vmeta, extra = '') {
  const s = vmeta.sources;
  return `Source: <a href="${esc(s.violations.url)}">${esc(s.violations.name)}</a> joined to the <a href="${esc(s.inspections.url)}">${esc(s.inspections.name)}</a> by inspection, ${esc(windowText(vmeta.window))}${s.violations.updated ? ` (data updated ${date(s.violations.updated)})` : ''}.${extra ? ` ${extra}` : ''}`;
}

export async function renderViolations(host, carrier, meta) {
  try {
    if (!host || !carrier?.dot) return;
    const vmeta = await getViolMeta();
    if (!vmeta) { host.replaceChildren(); return; }
    ensureStyles();
    // Under 5 inspections the shards carry no record: answer from the carrier record itself,
    // without fetching anything else.
    const n = carrier.insp?.n || 0;
    if (n < MIN) { host.innerHTML = cardHtml(carrier, { n }, vmeta, null); return; }
    const shard = await shardOf(carrier.dot, vmeta.shards || 1000);
    const v = shard?.[carrier.dot];
    if (!v) { host.replaceChildren(); return; }
    const state = vmeta.states.find((s) => s.st === carrier.st);
    host.innerHTML = cardHtml(carrier, v, vmeta, state);
    const chart = host.querySelector('.viol-cats');
    if (chart) catChart(chart, categoryRows(v.cats, vmeta), `Violations by category for USDOT ${carrier.dot}`);
  } catch (err) {
    host.replaceChildren();
    console.info('violations not available:', err?.message);
  }
}

function cardHtml(c, v, vmeta, state) {
  const win = windowText(vmeta.window);
  const head = `<h2>What inspectors find <small>${esc(win)}</small></h2>`;
  if (v.n < MIN) {
    return `<section class="card viol">${head}<p class="nodata">Not enough data: ${v.n ? plural(v.n, 'roadside inspection') : 'no roadside inspections'} in the last 24 months. We show violation patterns once a company has at least ${MIN}.</p><p class="src">${sourceLine(vmeta)}</p></section>`;
  }
  if (!v.v) {
    return `<section class="card viol">${head}<p>Inspectors recorded <b>no violations</b> in ${plural(v.n, 'inspection')}.</p><p class="src">${sourceLine(vmeta)}</p></section>`;
  }
  const stName = STATE_NAMES[c.st] || c.st;
  return `<section class="card viol">${head}
    <p class="muted">What roadside inspectors wrote up for this company, grouped by kind of problem. Counts, not a rating.</p>
    <div class="tiles">
      <div class="tile"><div class="label">Violations</div><div class="value">${int(v.v)}</div><div class="note">with details on file, from ${plural(v.n, 'inspection')}</div></div>
      <div class="tile"><div class="label">Clean inspections</div><div class="value">${pct((v.n - v.withViol) / v.n, 0)}</div><div class="note">${int(v.n - v.withViol)} of ${int(v.n)} had no violation</div></div>
      <div class="tile"><div class="label">Out-of-service violations</div><div class="value">${share(v.oos, v.v)}</div><div class="note">${int(v.oos)} of ${int(v.v)} serious enough to stop the truck or driver</div></div>
    </div>
    <h3 class="viol-sub">By category</h3>
    <div class="viol-cats"></div>
    <p class="src">Counts are violations; the out-of-service part is shown separately. ${sourceLine(vmeta)}</p>
    <h3 class="viol-sub">Hours of service</h3>
    ${hosBlock(v, state, stName, vmeta)}
  </section>`;
}

function hosBlock(v, state, stName, vmeta) {
  const ref = state?.hos?.rate;
  const nat = nationalHos(vmeta);
  const natLine = !nat ? '' : nat.exact
    ? `<p class="src">Across all carriers based in ${esc(nat.phrase)}: ${pct(nat.rate)} (${int(nat.withHos)} of ${int(nat.driverInsp)} driver inspections). ${FOREIGN_NOTE}</p>`
    : `<p class="src">Nationally about ${pct(nat.rate)}. That figure is approximate: FMCSA's violation file has no dates, so we match it to the 24 months by inspection number, which lets in about 2% of inspections from just outside the window.</p>`;
  if (v.hos.rate == null || v.di < MIN) {
    return `<p class="nodata">Not enough data: ${plural(v.di, 'driver inspection')}. We show an hours-of-service rate after ${MIN}.</p>`;
  }
  const max = Math.max(v.hos.rate, ref || 0, 0.05) * 1.25;
  const w = (r) => `${Math.min(100, (r / max) * 100).toFixed(2)}%`;
  return `<p>Share of driver inspections where the inspector wrote up at least one hours-of-service or logbook violation.</p>
    <div class="viol-meter" role="img" aria-label="Hours-of-service rate ${pct(v.hos.rate)} for this company vs ${pct(ref)} for ${esc(stName)} companies">
      <div class="row"><span class="k">This company</span><span class="bar"><i class="me" style="width:${w(v.hos.rate)}"></i></span><b>${pct(v.hos.rate)}</b></div>
      ${ref != null ? `<div class="row"><span class="k">${esc(stName)} average</span><span class="bar"><i class="ref" style="width:${w(ref)}"></i></span><b>${pct(ref)}</b></div>` : ''}
    </div>
    <p>${int(v.hos.insp)} of ${plural(v.di, 'driver inspection')}${ref != null ? `, compared with ${pct(ref)} across ${int(state.hos.driverInsp)} driver inspections of ${esc(stName)} companies` : ''}. This shows how often it happened, not why.</p>
    <p class="src">Hours-of-service rules are 49 CFR Part 395 (<a href="https://www.ecfr.gov/current/title-49/subtitle-B/chapter-III/subchapter-B/part-395">eCFR</a>). Driver inspections are levels 1, 2, 3 and 6. ${sourceLine(vmeta)}</p>
    ${natLine}`;
}

// ---------------------------------------------------------------- stacked category bars

function tableView(caption, rows, shares = true) {
  return `<details class="table-view"><summary>Show as table</summary><div class="table-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table data-sort>
    <caption class="sr-only">${esc(caption)}</caption>
    <thead><tr><th><button type="button">Category</button></th><th class="num"><button type="button">Violations</button></th><th class="num"><button type="button">Out of service</button></th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">${int(r.n)}</td><td class="num">${int(r.oos)}${shares ? ` (${share(r.oos, r.n)})` : ''}</td></tr>`).join('')}</tbody>
  </table></div></details>`;
}

/** Horizontal bars, each split into out-of-service (s2) and other (s1). rows: [{ label, n, oos, href? }] */
export function catChart(host, rows, caption, { shares = true } = {}) {
  host.classList.add('chart');
  host.innerHTML = `<div class="legend"><span><i class="viol-key s1"></i>Other violations</span><span><i class="viol-key s2"></i>Out of service</span></div><div class="plot"></div>${tableView(caption, rows, shares)}`;
  const plot = host.querySelector('.plot');
  plot.style.position = 'relative';
  const max = Math.max(...rows.map((r) => r.n), 1);
  let lastW = 0;
  const draw = () => {
    const W = Math.round(plot.clientWidth);
    if (!W || W === lastW) return;
    lastW = W;
    const stacked = W < 520; // phones: label above its bar
    const rowH = stacked ? 40 : 30, labelW = stacked ? 0 : Math.min(250, W * 0.44), right = 104;
    const pw = Math.max(20, W - labelW - right);
    const H = rows.length * rowH + 2;
    let s = `<svg xmlns="${NS}" width="${W}" height="${H}" role="img" aria-label="${esc(caption)}">`;
    rows.forEach((r, i) => {
      const y0 = 2 + i * rowH, bh = stacked ? 14 : 18;
      const by = stacked ? y0 + 20 : y0 + (rowH - bh) / 2;
      const ty = stacked ? y0 + 13 : y0 + rowH / 2 + 4;
      const text = stacked
        ? `<text class="label-text" x="0" y="${ty}">${esc(r.label)}</text>`
        : `<text class="label-text" x="${labelW - 8}" y="${ty}" text-anchor="end">${esc(r.label)}</text>`;
      s += r.href ? `<a href="${esc(r.href)}">${text}</a>` : text;
      const wAll = Math.max(2, (r.n / max) * pw);
      const wO = r.oos ? Math.max(1.5, (r.oos / max) * pw) : 0;
      if (wO > 0) s += `<rect class="s2" x="${labelW}" y="${by}" width="${wO}" height="${bh}"/>`;
      if (wAll - wO > 0.5) s += `<rect class="s1" x="${labelW + wO + (wO ? 1 : 0)}" y="${by}" width="${Math.max(0.5, wAll - wO - (wO ? 1 : 0))}" height="${bh}"/>`;
      s += `<text class="value-text" x="${labelW + wAll + 6}" y="${by + bh / 2 + 4}">${int(r.n)}${r.oos ? `<tspan class="axis-text"> · ${shares ? `${share(r.oos, r.n)} OOS` : `${int(r.oos)} OOS`}</tspan>` : ''}</text>`;
    });
    plot.innerHTML = `${s}</svg>`;
  };
  new ResizeObserver(draw).observe(plot);
  draw();
}
