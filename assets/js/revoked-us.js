// /us/revoked-this-week/: "Show all" loads every company of the week into the pre-rendered table, on
// demand only (the page ships the newest 100). Reads the national files (usRevokedWeekPath); the button is
// only written when the release has them. Rows use the same markup as the build (revoked-week.js), so
// sorting and the sticky header work unchanged.
import { getJSON, esc, nice, int, track } from './core.js';
import { usRevokedWeekPath } from './datalayout.js';
import { revokedRow } from './revoked-week.js';

async function national() {
  const head = await getJSON(usRevokedWeekPath(1));
  const rest = await Promise.all(Array.from({ length: head.parts - 1 }, (_, i) => getJSON(usRevokedWeekPath(i + 2))));
  const ix = Object.fromEntries(head.cols.map((c, i) => [c, i]));
  return { ix, reasons: head.reasons, rows: [head.rows, ...rest.map((p) => p.rows)].flat() };
}

export async function showAll(btn) {
  const table = btn.closest('section').querySelector('table');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Loading...';
  try {
    const got = await national();
    table.tBodies[0].innerHTML = got.rows.map((r) => revokedRow(r, got.ix, r[got.ix.st], got.reasons, { esc, nice, int }, true)).join('');
    for (const th of table.tHead.rows[0].cells) th.removeAttribute('aria-sort');
    const note = btn.closest('section').querySelector('.muted');
    if (note) note.textContent = `All ${int(got.rows.length)}, newest first. Trucks are self-reported.`;
    btn.parentNode.remove();
    track('dd_revoked_us_all', { rows: got.rows.length });
  } catch (e) {
    btn.disabled = false;
    btn.textContent = label;
    btn.insertAdjacentHTML('afterend', ' <small>Could not load the full list. Try again, or open a state from the table above.</small>');
    btn.addEventListener('click', () => showAll(btn), { once: true });
  }
}
