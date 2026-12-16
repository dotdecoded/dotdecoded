// Click-to-sort for tables that opt in with <table data-sort> and a <button> in each header cell.
// core.js loads this on the first click of such a button (event delegation, so tables rendered later
// by page scripts work too). Rows move; their text never changes, so a "#" column keeps the published
// rank, and clicking "#" puts the published order back.
// Rules: a cell's value is its data-sort-value, else its first line (text before a <br> or <small>).
// Column type: the header's data-type ("num" or "text"), else text for class "l", numbers for class
// "num" or any column of a generated table (class "t"), else text. Numbers: the first figure in the text (commas, %, pts, arrows ignored). First click: numbers
// largest first, text A to Z; a header with data-sort-first="asc" starts smallest first. Cells with no
// figure ("Too few", "n/a", empty) always sort last. Rows with data-pin stay at the bottom, in order.
// Ties keep the published order.

const EMPTY = /^(|n\/a|none|not given|unclear|too few|not enough data)$/i;

function firstLine(td) {
  if (td.dataset.sortValue != null) return td.dataset.sortValue;
  let s = '';
  for (const n of td.childNodes) {
    if (n.nodeName === 'BR' || (n.nodeName === 'SMALL' && s.trim())) break;
    s += n.textContent;
  }
  return s.trim();
}

function num(s) {
  const m = s.replace(/,/g, '').match(/-?\d*\.?\d+/);
  return m ? parseFloat(m[0]) : null;
}

export function sortBy(btn) {
  const th = btn.closest('th');
  const table = th.closest('table');
  const tb = table.tBodies[0];
  if (!tb) return;
  const col = th.cellIndex;
  const rows = [...tb.rows];
  rows.forEach((r, i) => { if (r.dataset.i == null) r.dataset.i = i; });
  const rank = th.textContent.trim() === '#';
  const type = th.dataset.type || (th.classList.contains('l') ? 'text' : th.classList.contains('num') || table.classList.contains('t') ? 'num' : 'text');
  const prev = th.getAttribute('aria-sort');
  const first = rank || type === 'text' || th.dataset.sortFirst === 'asc' ? 'ascending' : 'descending';
  const dir = prev ? (prev === 'ascending' ? 'descending' : 'ascending') : first;
  const sign = dir === 'ascending' ? 1 : -1;

  const val = (r) => {
    if (rank) return +r.dataset.i;
    const cell = r.cells[col];
    const s = cell ? firstLine(cell) : '';
    if (EMPTY.test(s)) return null;
    return type === 'text' ? s : num(s);
  };
  const pinned = rows.filter((r) => r.hasAttribute('data-pin'));
  const keyed = rows.filter((r) => !r.hasAttribute('data-pin')).map((r) => [r, val(r), +r.dataset.i]);
  keyed.sort((a, b) => {
    const [, x, i] = a, [, y, j] = b;
    if (x == null || y == null) return x == null && y == null ? i - j : x == null ? 1 : -1;
    const c = type === 'text' && !rank ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : x - y;
    return c * sign || i - j;
  });
  tb.append(...keyed.map((k) => k[0]), ...pinned);

  for (const h of th.parentNode.cells) if (h !== th) h.removeAttribute('aria-sort');
  th.setAttribute('aria-sort', dir);
}
