// /us/new-this-week/: "Show all" loads every company of the week into the pre-rendered table, on demand
// only (the page ships the newest 100). Reads the national files (usNewWeekPath, one release-built list);
// an older release without them falls back to each place's own -new.json, filtered to the same week.
// Rows use the same markup as the build (new-week.js), so sorting and the sticky header work unchanged.
import { getJSON, getMeta, esc, nice, int, track } from './core.js';
import { usNewWeekPath } from './datalayout.js';
import { newRow } from './new-week.js';

async function national() {
  const head = await getJSON(usNewWeekPath(1));
  const rest = await Promise.all(Array.from({ length: head.parts - 1 }, (_, i) => getJSON(usNewWeekPath(i + 2))));
  const ix = Object.fromEntries(head.cols.map((c, i) => [c, i]));
  return { ix, rows: [head.rows, ...rest.map((p) => p.rows)].flat().map((r) => [r[ix.st], r]) };
}

async function perPlace(codes) {
  const files = await Promise.all(codes.map((st) => getJSON(`data/states/${st}-new.json`)));
  const all = [];
  let ix = null;
  files.forEach((n, i) => {
    ix = Object.fromEntries(n.cols.map((c, j) => [c, j]));
    for (const r of n.rows) if (r[ix.added] > n.from.week) all.push([codes[i], r]);
  });
  all.sort((a, b) => b[1][ix.added].localeCompare(a[1][ix.added])); // stable, as the build orders them
  return { ix, rows: all };
}

export async function showAll(btn) {
  const table = btn.closest('section').querySelector('table');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Loading...';
  try {
    const [meta, got] = await Promise.all([getMeta(), national().catch(() => perPlace(btn.dataset.states.split(',')))]);
    const cargo = Object.fromEntries(meta.cargo.map((k) => [k.slug, k.label.replace(/ \(.*\)$/, '')]));
    table.tBodies[0].innerHTML = got.rows.map(([st, r]) => newRow(r, got.ix, st, { esc, nice, int, cargo }, true)).join('');
    for (const th of table.tHead.rows[0].cells) th.removeAttribute('aria-sort');
    const note = btn.closest('section').querySelector('.muted');
    if (note) note.textContent = `All ${int(got.rows.length)}, newest first. Trucks, drivers and cargo are self-reported.`;
    btn.parentNode.remove();
    track('dd_new_us_all', { rows: got.rows.length });
  } catch (e) {
    btn.disabled = false;
    btn.textContent = label;
    btn.insertAdjacentHTML('afterend', ' <small>Could not load the full list. Try again, or open a state from the table above.</small>');
    btn.addEventListener('click', () => showAll(btn), { once: true });
  }
}
