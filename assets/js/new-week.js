// One table row for a newly registered carrier: the same markup on the pre-rendered posts
// (scripts/build-pages.mjs: /state/<st>/new-this-week/ and /us/new-this-week/) and on the rows the
// national post loads on demand (assets/js/new-us.js). Pure module: the caller passes its own helpers
// (esc, nice, int) and the cargo labels, so the build and the browser cannot drift apart.
// Rows are the data release's states/<ST>-new.json rows (cols named in the file), optionally with the
// place code in an "st" column (the national file states/US-new-week*.json).

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "20261212" -> "Dec 12" */
export const shortDate = (d) => { const s = String(d); return `${MON[Number(s.slice(4, 6)) - 1]} ${Number(s.slice(6, 8))}`; };

/** Header cells; state: add the State column (national post). */
export const newHead = (state) => `<th class="l" data-type="num">Added</th><th class="l">Carrier</th>${state ? '<th class="l">State</th>' : ''}<th>Trucks</th><th>Drivers</th><th class="l">Operation</th><th class="l">Cargo</th>`;

/**
 * r: a row; ix: column name -> index; st: the row's place code; h: { esc, nice, int, cargo: slug -> label };
 * state: write the State column.
 */
export function newRow(r, ix, st, h, state) {
  const { esc, nice, int, cargo } = h;
  const op = r[ix.operation];
  const kinds = (r[ix.cargo] || []).filter((k) => k !== 'hazmat').map((k) => esc(cargo[k] || k));
  return `<tr><td class="l nw" data-sort-value="${r[ix.added]}">${shortDate(r[ix.added])}</td>`
    + `<td class="name"><a rel="nofollow" href="/carrier/?dot=${r[ix.dot]}">${esc(nice(r[ix.name]))}</a><br><small>USDOT ${r[ix.dot]}, ${esc(nice(r[ix.city]))}</small></td>`
    + (state ? `<td class="l">${esc(st)}</td>` : '')
    + `<td>${r[ix.powerUnits] == null ? 'Unclear' : int(r[ix.powerUnits])}</td><td>${r[ix.drivers] == null ? 'Not given' : int(r[ix.drivers])}</td>`
    + `<td class="l">${op === 'A' ? 'Interstate' : op === 'B' || op === 'C' ? `Stays in ${esc(st)}` : 'Not given'}${r[ix.hazmat] ? '<br><small>Hazmat</small>' : ''}</td>`
    + `<td class="l new-cargo"><small>${kinds.length ? kinds.join(', ') : r[ix.hazmat] ? 'Hazmat' : 'None listed'}</small></td></tr>`;
}
