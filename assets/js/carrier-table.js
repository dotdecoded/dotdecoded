// Sortable carrier table and the compact-row columns, used by the city, ranking, list and saved pages.
// Moved out of core.js so other pages don't download it. Code unchanged.
import { $, $$, esc, int, pct, nice } from './core.js';
import { RATING, badge } from './safety.js';
import { ROW } from './carrier-row.js';

export { ROW };
const C = ROW;

const rateOf = (oos, insp) => (insp >= 5 ? oos / insp : null);

/**
 * Sortable carrier table. rows: compact rows. opts.rank shows a # column.
 */
export function carrierTable(host, rows, meta, opts = {}) {
  const cols = [
    ...(opts.rank ? [{ key: 'rank', label: '#', num: true, val: (r, i) => i, html: (r, i) => i + 1 }] : []),
    { key: 'name', label: 'Carrier', val: (r) => r[C.name], html: (r) => `<a rel="nofollow" href="/carrier/?dot=${r[C.dot]}">${esc(nice(r[C.name]))}</a><br><small>USDOT ${r[C.dot]}${opts.city === false ? '' : ` · ${esc(nice(r[C.city]))}${opts.stateOf && opts.stateOf(r) ? `, ${esc(opts.stateOf(r))}` : ''}`}</small>`, cls: 'name' },
    { key: 'pu', label: 'Trucks', num: true, val: (r) => r[C.pu], html: (r) => int(r[C.pu]) },
    { key: 'drv', label: 'Drivers', num: true, val: (r) => r[C.drv], html: (r) => int(r[C.drv]) },
    { key: 'vr', label: 'Vehicle OOS', num: true, val: (r) => rateOf(r[C.vo], r[C.vi]), html: (r) => rateCell(r[C.vo], r[C.vi], meta.national.vehicleOosRate) },
    { key: 'dr', label: 'Driver OOS', num: true, val: (r) => rateOf(r[C.do], r[C.di]), html: (r) => rateCell(r[C.do], r[C.di], meta.national.driverOosRate) },
    { key: 'cr', label: 'Crashes', num: true, val: (r) => r[C.crashes], html: (r) => int(r[C.crashes]) },
    { key: 'rt', label: 'Rating', val: (r) => r[C.rating] || 'z', html: (r) => (RATING[r[C.rating]] ? badge(RATING[r[C.rating]].cls, RATING[r[C.rating]].word) : '<small class="muted">None</small>') },
  ];
  let order = rows.map((r, i) => [r, i]);
  let sortKey = null, dir = 1;
  const render = () => {
    host.innerHTML = `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(opts.caption || 'Table')}"><table${opts.rank ? ' class="rk"' : ''}>
      ${opts.caption ? `<caption class="sr-only">${esc(opts.caption)}</caption>` : ''}
      <thead><tr>${cols.map((c) => `<th scope="col" class="${c.num ? 'num' : ''}" ${sortKey === c.key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-k="${c.key}">${c.label}</button></th>`).join('')}</tr></thead>
      <tbody>${order.map(([r, i]) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.html(r, i)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="nodata">No carriers match.</td></tr>`}</tbody>
    </table></div>`;
    $$('th button', host).forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k;
      dir = sortKey === k ? -dir : (k === 'rank' || k === 'name' || k === 'rt' || k === 'vr' || k === 'dr' ? 1 : -1);
      sortKey = k;
      const col = cols.find((c) => c.key === k);
      order.sort((a, b) => {
        const x = col.val(a[0], a[1]), y = col.val(b[0], b[1]);
        if (x == null && y == null) return 0;
        if (x == null) return 1; // missing data always last
        if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
      render();
      $(`th button[data-k="${k}"]`, host)?.focus();
    }));
  };
  render();
  return {
    filter(fn) { order = rows.map((r, i) => [r, i]).filter(([r]) => fn(r)); sortKey = null; render(); },
  };
}

function rateCell(oos, insp, national) {
  const r = rateOf(oos, insp);
  if (r == null) return `<small class="muted" title="${int(insp)} inspections">${insp ? 'Too few' : 'None'}</small>`;
  const mark = r <= national ? '' : r <= national * 1.5 ? ' <span class="flag" aria-label="above average" title="Above national average">▲</span>' : ' <span class="flag hi" aria-label="well above average" title="Well above national average">▲▲</span>';
  return `${pct(r)}${mark}<br><small>${int(insp)} insp.</small>`;
}
