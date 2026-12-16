// Shared pieces for the list pages (ranking, city, new companies): a sortable table that
// sorts the whole list and then shows it a page at a time, plus the standard carrier columns.
import { $, $$, esc, int, pct, nice, date } from './core.js';
import { badge, RATING } from './safety.js';
import { ROW } from './carrier-row.js';

export const rateOf = (oos, n) => (n >= 5 ? oos / n : null);

export function rateCell(oos, n, national) {
  const r = rateOf(oos, n);
  if (r == null) return `<small class="muted" title="${int(n)} inspections">${n ? 'Too few' : 'None'}</small>`;
  const mark = r <= national ? '' : r <= national * 1.5 ? ' <span class="flag" aria-label="above average" title="Above national average">▲</span>' : ' <span class="flag hi" aria-label="well above average" title="Well above national average">▲▲</span>';
  return `${pct(r)}${mark}<br><small>${int(n)} insp.</small>`;
}

/** Columns for the compact carrier rows (same as carrierTable in carrier-table.js). */
export function carrierCols(meta, { city = true } = {}) {
  const nat = meta.national;
  return [
    nameCol({ city }),
    { key: 'pu', label: 'Trucks', num: true, val: (r) => r[ROW.pu], html: (r) => int(r[ROW.pu]) },
    { key: 'drv', label: 'Drivers', num: true, val: (r) => r[ROW.drv], html: (r) => int(r[ROW.drv]) },
    { key: 'vr', label: 'Vehicle OOS', num: true, asc: true, val: (r) => rateOf(r[ROW.vo], r[ROW.vi]), html: (r) => rateCell(r[ROW.vo], r[ROW.vi], nat.vehicleOosRate) },
    { key: 'dr', label: 'Driver OOS', num: true, asc: true, val: (r) => rateOf(r[ROW.do], r[ROW.di]), html: (r) => rateCell(r[ROW.do], r[ROW.di], nat.driverOosRate) },
    { key: 'cr', label: 'Crashes', num: true, val: (r) => r[ROW.crashes], html: (r) => int(r[ROW.crashes]) },
    ratingCol(),
  ];
}

export function nameCol({ city = true } = {}) {
  return { key: 'name', label: 'Carrier', asc: true, cls: 'name', val: (r) => r[ROW.name],
    html: (r) => `<a rel="nofollow" href="/carrier/?dot=${r[ROW.dot]}">${esc(nice(r[ROW.name]))}</a><br><small>USDOT ${r[ROW.dot]}${city ? ` · ${esc(nice(r[ROW.city]))}` : ''}</small>` };
}

export function ratingCol() {
  return { key: 'rt', label: 'Rating', asc: true, val: (r) => r[ROW.rating] || 'z',
    html: (r) => (RATING[r[ROW.rating]] ? badge(RATING[r[ROW.rating]].cls, RATING[r[ROW.rating]].word) : '<small class="muted">None</small>') };
}

/**
 * Sortable, paged table. rows: arrays; cols: [{ key, label, num, asc, val(r), html(r, i), cls }].
 * opts: { caption, rank (show original position), pageSize (0 = all), noun,
 *   more: async () => the rows after `rows` (fetched once, only when the reader asks for more rows,
 *   sorts, or filters), total: how many rows there are in all }.
 * Returns { filter(fn) } to narrow the rows (resets to the first page, keeps the sort).
 */
export function sortTable(host, rows, cols, opts = {}) {
  const cs = [...(opts.rank ? [{ key: 'rank', label: '#', num: true, asc: true, val: (r, i) => i, html: (r, i) => i + 1 }] : []), ...cols];
  const step = opts.pageSize || 0;
  const noun = opts.noun || ['carrier', 'carriers'];
  let base = rows.map((r, i) => [r, i]);
  let order = base, sortKey = null, dir = 1, shown = step || Infinity;
  let pending = opts.more && opts.total > rows.length ? opts.more : null;
  let lastFilter = null;
  // Fetch the rest of the list once; keeps the current filter and sort.
  const ensureAll = async () => {
    if (!pending) return;
    const load = pending;
    pending = null;
    try { rows = rows.concat(await load()); } catch (err) { pending = load; throw err; }
    base = rows.map((r, i) => [r, i]).filter(([r]) => !lastFilter || lastFilter(r));
    sortNow();
  };

  const sortNow = () => {
    if (!sortKey) { order = base; return; }
    const col = cs.find((c) => c.key === sortKey);
    order = [...base].sort((a, b) => {
      const x = col.val(a[0], a[1]), y = col.val(b[0], b[1]);
      if (x == null && y == null) return a[1] - b[1];
      if (x == null) return 1; // missing data always last
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * dir || a[1] - b[1];
    });
  };

  const render = (focusKey) => {
    const vis = order.slice(0, shown);
    const all = pending ? opts.total : order.length;
    const left = all - vis.length;
    host.innerHTML = `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(opts.caption || 'Table')}"><table${opts.rank ? ' class="rk"' : ''}>
      ${opts.caption ? `<caption class="sr-only">${esc(opts.caption)}</caption>` : ''}
      <thead><tr>${cs.map((c) => `<th class="${c.num ? 'num' : ''}" ${sortKey === c.key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-k="${c.key}">${c.label}</button></th>`).join('')}</tr></thead>
      <tbody>${vis.map(([r, i]) => `<tr>${cs.map((c) => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.html(r, i)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cs.length}" class="nodata">No ${noun[1]} match.</td></tr>`}</tbody>
    </table></div>
    ${left > 0 ? `<div class="lists-more"><span class="muted">Showing ${int(vis.length)} of ${int(all)} ${noun[1]}</span>
      ${step ? `<button class="btn secondary" type="button" data-more>Show ${int(Math.min(step, left))} more</button>` : ''}
      ${!step || left > step ? `<button class="btn secondary" type="button" data-all>Show all ${int(all)}</button>` : ''}</div>` : ''}`;
    // Run fn once the rest of the list is loaded (if it is still pending).
    const withAll = async (btn, fn) => {
      if (pending && btn) { btn.disabled = true; btn.textContent = 'Loading…'; }
      try { await ensureAll(); } catch { if (btn) { btn.disabled = false; btn.textContent = 'Could not load. Try again'; } return; }
      fn();
    };
    $$('th button', host).forEach((b) => b.addEventListener('click', () => withAll(null, () => {
      const k = b.dataset.k;
      dir = sortKey === k ? -dir : cs.find((c) => c.key === k).asc ? 1 : -1;
      sortKey = k;
      sortNow();
      render(k);
    })));
    $('[data-more]', host)?.addEventListener('click', (e) => {
      const first = shown;
      const go = () => { shown += step; render(); $$('tbody tr', host)[first]?.querySelector('a')?.focus(); };
      if (pending && shown + step > order.length) withAll(e.currentTarget, go); else go();
    });
    $('[data-all]', host)?.addEventListener('click', (e) => withAll(e.currentTarget, () => {
      const first = shown;
      shown = Infinity;
      render();
      $$('tbody tr', host)[first]?.querySelector('a')?.focus();
    }));
    if (focusKey) $(`th button[data-k="${focusKey}"]`, host)?.focus();
  };
  sortNow();
  render();
  return {
    /** Narrow the rows (null or a falsy fn clears). Loads the rest of the list first, so a filter sees every row. */
    async filter(fn) {
      lastFilter = fn || null;
      if (lastFilter) { try { await ensureAll(); } catch { /* filter the rows that are loaded */ } }
      base = rows.map((r, i) => [r, i]).filter(([r]) => !lastFilter || lastFilter(r));
      shown = step || Infinity;
      sortNow();
      render();
    },
  };
}

/** "Built …. Sources: …" line for under a list. */
export function sourceLine(meta, { census = true, safety = true, extra = '' } = {}) {
  const s = meta.sources;
  const src = [census && s.census, ...(safety ? [s.inspections, s.crashes, s.oosOrders] : [])].filter(Boolean);
  return `<p class="src">Built ${date(meta.builtAt.slice(0, 10))}.${safety ? ` Inspections and crashes ${date(meta.window.start)} to ${date(meta.window.end)}.` : ''} Sources: ${src.map((x) => `<a href="${x.url}">${esc(x.name)}</a>`).join(', ')}.${safety ? ' Crash counts include every reportable crash and do not show who was at fault.' : ''}${extra ? ` ${extra}` : ''} <a href="/about/">How it works</a>.</p>`;
}
