// Company-name autocomplete (combobox + listbox) and the "recent lookups" store.
// Self-contained: attach it to any text input. It adds its own styles (theme variables only).
// Data comes through searchNames below (the one reader of the search range files, on either layout;
// its getJSON cache means repeated keystrokes don't refetch). On the new layout the dropdown answers
// short queries from the search index's top file (the biggest fleets) before reading a range file.
import { getJSON, getMeta, orEmpty, esc, int, nice, parseQuery, track } from './core.js';
import { searchIndexPath, searchTreePath, searchPlan, searchPlanTree, searchRow, searchGroupPath } from './datapaths.js';
import { recentLookups, rememberLookup } from './recent.js';

// ---------------------------------------------------------------- matching

const norm = (s) => (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Backstop: no real fleet is this big. The build already writes null for truck counts that fail
 * its plausibility check (and sorts those rows last); this catches anything that slips through.
 */
export const MAX_REAL_TRUCKS = 150000;
const believable = (pu) => Number.isFinite(pu) && pu >= 0 && pu <= MAX_REAL_TRUCKS;

/**
 * Ranked company-name suggestions. Rows come from searchNames ([dot, name, dba, city, pu, st]).
 * Order: exact name, name starts with the text, a word starts with it, contains it;
 * inside each group bigger fleets first; unclear truck counts (null in the data) sort last.
 * Returns [{ dot, name, dba, city, st, trucks }]: st is '' on the one-state layout,
 * trucks is null when the count is not believable.
 */
export async function suggest(q, limit = 8, { quick = false } = {}) {
  const nq = norm(q);
  if (!nq) return [];
  const tokens = nq.split(' ');
  let rows = null;
  if (quick) {
    // Dropdown only: one short word is answered from the top file alone; the range file comes once the
    // text is specific enough (6+ letters, or a second word, which narrows the range plan to one file)
    // or the top file can't fill the list.
    const top = tokens.length === 1 ? await topMatches(tokens).catch(() => null) : null;
    const letters = nq.replace(/ /g, '').length;
    if (top && top.length && (letters < 4 || (letters < 6 && top.length >= limit))) rows = top;
    else if (top && top.length) rows = [...top, ...(await searchNames(q, Math.max(200, limit * 4)))];
  }
  // Ask core for more than we show: we merge a carrier's legal-name and DBA rows and re-rank.
  if (!rows) rows = await searchNames(q, Math.max(200, limit * 4));
  const best = new Map();
  for (const r of rows) {
    const n = norm(r[1]), d = norm(r[2]);
    const hay = `${n} ${d}`;
    let score;
    if (n === nq || d === nq) score = 0;
    else if (n.startsWith(nq) || d.startsWith(nq)) score = 1;
    else if (` ${hay}`.includes(` ${nq}`) || tokens.every((t) => ` ${hay}`.includes(` ${t}`))) score = 2;
    else score = 3;
    const trucks = believable(r[4]) ? r[4] : null;
    const prev = best.get(r[0]);
    if (!prev || score < prev.score) best.set(r[0], { score, dot: r[0], name: r[1], dba: r[2] || '', city: r[3] || '', st: r[5] || '', trucks });
  }
  return [...best.values()]
    .sort((a, b) => a.score - b.score || (b.trucks ?? -1) - (a.trucks ?? -1) || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ score, ...item }) => item);
}

/**
 * New layout only: rows of the top file (biggest fleets nationally; index.quick names a smaller one if the build writes it) where every typed word starts a
 * word of the name or DBA, as [dot, name, dba, city, pu, st]. null on the old layout.
 */
async function topMatches(tokens) {
  const meta = await getMeta();
  const indexPath = searchTreePath(meta) || searchIndexPath(meta); // both name the top files
  if (!indexPath) return null;
  const index = await getJSON(indexPath);
  // index.quick: an optional smaller top file meant for the dropdown; else the full top file.
  const top = await getJSON(`data/search/${index.quick || index.top || 'top'}.json`);
  if (!Array.isArray(top)) return null;
  const out = [];
  for (const r of top) {
    const old = r.length < 6; // [dot, name, dba, city, pu] or [dot, name, dba, city, st, pu]
    const words = `${norm(r[1])} ${norm(r[2])}`.split(' ');
    if (tokens.every((t) => words.some((w) => w.startsWith(t)))) out.push([r[0], r[1], r[2], r[3], old ? r[4] : r[5], old ? undefined : r[4]]);
  }
  return out;
}

/** "Atlanta" on the one-state layout, "Atlanta, GA" when the row carries a state. */
export const placeText = (item) => `${nice(item.city)}${item.st ? `, ${item.st}` : ''}`;

/** "UPS" with the legal name alongside when the two differ. */
export const displayName = (item) => nice(item.dba || item.name);
export const trucksText = (item) => (item.trucks == null ? 'truck count unclear' : `${int(item.trucks)} truck${item.trucks === 1 ? '' : 's'}`);

// ---------------------------------------------------------------- recent lookups
// Kept in recent.js so pages can store a lookup without loading this module; re-exported for callers.
export { recentLookups, rememberLookup, clearRecentLookups } from './recent.js';

// ---------------------------------------------------------------- combobox

const CSS = `
.ac-list { position: fixed; z-index: 60; margin: 0; padding: 0; list-style: none; overflow-y: auto; overscroll-behavior: contain;
  background: var(--surface); color: var(--text); border: 1px solid var(--accent); border-radius: var(--radius); box-shadow: 0 10px 30px color-mix(in srgb, var(--bg) 70%, transparent); }
.ac-list[hidden] { display: none; }
.ac-opt { padding: .55rem .8rem; border-bottom: 1px solid var(--line); border-left: 3px solid transparent; cursor: pointer; }
.ac-opt:last-child { border-bottom: 0; }
.ac-opt[aria-selected="true"] { background: var(--surface-2); border-left-color: var(--accent-fill); }
.ac-name { display: block; font: 600 .95rem/1.3 var(--font); overflow-wrap: anywhere; }
.ac-name small { font-weight: 400; color: var(--text-2); }
.ac-name mark { background: none; color: var(--accent); }
.ac-meta { display: block; font: .72rem/1.4 var(--mono); letter-spacing: .03em; color: var(--text-2); margin-top: .1rem; }
.ac-note { padding: .55rem .8rem; font-size: .82rem; color: var(--text-2); }
.ac-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;
let uid = 0;
function ensureStyle() {
  if (document.getElementById('ac-style')) return;
  const s = document.createElement('style');
  s.id = 'ac-style';
  s.textContent = CSS;
  document.head.append(s);
}

function highlight(text, q) {
  const words = q.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return esc(text);
  const re = new RegExp(`(^|[^A-Za-z0-9])(${words.join('|')})`, 'gi');
  let out = '', last = 0, m;
  while ((m = re.exec(text))) {
    const start = m.index + m[1].length;
    out += `${esc(text.slice(last, start))}<mark>${esc(m[2])}</mark>`;
    last = start + m[2].length;
    if (!m[0].length) re.lastIndex++;
  }
  return out + esc(text.slice(last));
}

/**
 * Turn a text input into a company-name combobox.
 *
 * attachAutocomplete(input, {
 *   onPick(item, event),  // item: { dot, name, dba, city, trucks }. Default: open /carrier/?dot=…
 *   limit: 8,             // suggestions shown
 *   minChars: 2,          // letters before suggesting
 *   delay: 140,           // debounce, ms
 *   anchor: element,      // element the list lines up under. Default: the input's form, else the input
 *   remember: true,       // add picked companies to recent lookups
 * }) -> { close(), destroy() }
 *
 * Numbers (USDOT / MC) get no suggestions: Enter submits the form as before.
 * Enter with nothing highlighted also submits the form as before.
 */
export function attachAutocomplete(input, opts = {}) {
  const {
    onPick = (item) => { location.href = `/carrier/?dot=${item.dot}`; },
    limit = 8, minChars = 2, delay = 140, remember = true,
  } = opts;
  const anchor = opts.anchor || input.closest('form') || input;
  ensureStyle();

  const id = `ac-${++uid}`;
  const list = document.createElement('ul');
  list.className = 'ac-list';
  list.id = id;
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Matching companies');
  const status = document.createElement('div');
  status.className = 'ac-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const host = input.closest('dialog') || document.body; // a modal dialog sits above the page
  host.append(list, status);

  const prev = {};
  const attrs = { role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id, 'aria-haspopup': 'listbox', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' };
  for (const [k, v] of Object.entries(attrs)) { prev[k] = input.getAttribute(k); input.setAttribute(k, v); }

  let items = [], active = -1, timer = 0, seq = 0, open = false;

  const place = () => {
    const r = anchor.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 8;
    list.style.left = `${Math.max(4, r.left)}px`;
    list.style.width = `${Math.min(r.width, window.innerWidth - 8)}px`;
    list.style.top = `${r.bottom + 2}px`;
    list.style.maxHeight = `${Math.max(140, Math.min(420, below))}px`;
  };
  const setOpen = (v) => {
    if (v === open) { if (v) place(); return; }
    open = v;
    list.hidden = !v;
    input.setAttribute('aria-expanded', String(v));
    if (v) {
      place();
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
    } else {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      setActive(-1);
    }
  };
  function setActive(i) {
    active = i;
    [...list.children].forEach((li, n) => { if (li.matches('[role=option]')) li.setAttribute('aria-selected', String(n === i)); });
    if (i >= 0 && list.children[i]) {
      input.setAttribute('aria-activedescendant', list.children[i].id);
      list.children[i].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  }
  const close = () => { clearTimeout(timer); seq++; setOpen(false); };

  function render(q) {
    if (!items.length) {
      list.innerHTML = `<li class="ac-note" role="presentation">No company name starts like “${esc(q.trim())}”. Check the spelling, or search by USDOT or MC number.</li>`;
      status.textContent = 'No matching companies.';
    } else {
      list.innerHTML = items.map((it, i) => `<li class="ac-opt" role="option" id="${id}-${i}" aria-selected="false" data-i="${i}">
        <span class="ac-name">${highlight(displayName(it), q)}${it.dba ? ` <small>(${highlight(nice(it.name), q)})</small>` : ''}</span>
        <span class="ac-meta">USDOT ${it.dot} · ${esc(placeText(it))} · ${esc(trucksText(it))}</span></li>`).join('');
      status.textContent = `${items.length} matching compan${items.length === 1 ? 'y' : 'ies'}. Use the up and down arrow keys to choose.`;
    }
    active = -1;
    input.removeAttribute('aria-activedescendant');
    setOpen(true);
  }

  async function update() {
    const q = input.value;
    const mine = ++seq;
    if (norm(q).length < minChars || parseQuery(q).type !== 'name') { setOpen(false); status.textContent = ''; return; }
    let found;
    try { found = await suggest(q, limit, { quick: true }); } catch { found = null; }
    if (mine !== seq || document.activeElement !== input) return; // a newer keystroke or blur won
    if (!found) { setOpen(false); return; }
    items = found;
    render(q);
  }

  function pick(i, event) {
    const item = items[i];
    if (!item) return;
    close();
    track('suggestion_select', { dot: item.dot, position: i + 1, query_length: norm(input.value).length });
    input.value = displayName(item);
    if (remember) rememberLookup(item);
    onPick(item, event);
  }

  const onInput = () => {
    clearTimeout(timer);
    // Too short, or a USDOT/MC number: drop the old list right away instead of after the debounce.
    if (norm(input.value).length < minChars || parseQuery(input.value).type !== 'name') { seq++; setOpen(false); status.textContent = ''; return; }
    timer = setTimeout(update, delay);
  };
  const onKey = (e) => {
    if (e.isComposing) return;
    const n = items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open) { if (norm(input.value).length >= minChars) { e.preventDefault(); clearTimeout(timer); update(); } return; }
      if (!n) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(active < 0 ? (step > 0 ? 0 : n - 1) : (active + step + n) % n);
    } else if (e.key === 'Home' && open && active >= 0) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && open && active >= 0) { e.preventDefault(); setActive(n - 1); }
    else if (e.key === 'Enter') {
      if (open && active >= 0) { e.preventDefault(); pick(active, e); } else close();
    } else if (e.key === 'Escape') {
      if (open) { e.preventDefault(); e.stopPropagation(); close(); }
    } else if (e.key === 'Tab') close();
  };
  const onBlur = () => { setTimeout(() => { if (document.activeElement !== input) close(); }, 120); };
  const onFocus = () => { if (!open && norm(input.value).length >= minChars && input.dataset.acSkipFocus !== '1') onInput(); };
  // Keep focus in the input while the list is tapped or clicked; pick on click (mouse and touch).
  const onDown = (e) => e.preventDefault();
  const onClick = (e) => { const li = e.target.closest('.ac-opt'); if (li) pick(Number(li.dataset.i), e); };
  const onMove = (e) => { const li = e.target.closest('.ac-opt'); if (li && Number(li.dataset.i) !== active) setActive(Number(li.dataset.i)); };

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  input.addEventListener('blur', onBlur);
  input.addEventListener('focus', onFocus);
  list.addEventListener('mousedown', onDown);
  list.addEventListener('click', onClick);
  list.addEventListener('mousemove', onMove);

  return {
    close,
    destroy() {
      close();
      input.removeEventListener('input', onInput);
      input.removeEventListener('keydown', onKey);
      input.removeEventListener('blur', onBlur);
      input.removeEventListener('focus', onFocus);
      list.remove(); status.remove();
      for (const [k, v] of Object.entries(prev)) { if (v == null) input.removeAttribute(k); else input.setAttribute(k, v); }
      input.removeAttribute('aria-activedescendant');
    },
  };
}

// ---------------------------------------------------------------- name search
// The one reader of the search range files on either data layout (was in core.js until 2026-12-16; here
// so pages that never search don't download it). Which files to read comes from datapaths.js.

/**
 * Name search. Returns rows [dot, name, dba, city, powerUnits, st] (st is undefined on the old
 * one-state layout). Which files to read comes from datapaths.js, so this works on both layouts.
 */
export async function searchNames(q, limit = 60) {
  const nq = norm(q);
  if (!nq) return [];
  const meta = await getMeta();
  const indexPath = searchIndexPath(meta), treePath = searchTreePath(meta);
  const tokens = nq.split(' ');
  if (!indexPath) {
    // Old layout: one file per first letter, sorted by fleet size.
    const rows = await orEmpty(getJSON(searchPlan(q, null).files[0]));
    if (!Array.isArray(rows)) return [];
    const scored = [];
    for (const r of rows) {
      const n = norm(r[1]), d = norm(r[2]);
      const hay = `${n} ${d}`;
      if (!tokens.every((t) => hay.includes(t))) continue;
      scored.push([n === nq || d === nq ? 0 : n.startsWith(nq) || d.startsWith(nq) ? 1 : 2, r]);
      if (scored.length > 5000) break;
    }
    scored.sort((a, b) => a[0] - b[0]); // stable: keeps fleet-size order within a score
    return scored.slice(0, limit).map((x) => x[1]);
  }
  // New layout: names sorted alphabetically and cut into equal-size files; read one or two of them. The
  // two-level index (newer builds) costs a query about 1 to 2 KB of index instead of the whole flat list.
  const plan = treePath ? await searchPlanTree(q, await getJSON(treePath), (g) => getJSON(searchGroupPath(g))) : searchPlan(q, await getJSON(indexPath));
  const files = await Promise.all(plan.files.map((f) => getJSON(f).catch((e) => { if (e.status === 404) return []; throw e; })));
  const seen = new Set(), scored = [];
  for (const raw of files.flat()) {
    const r = searchRow(raw);
    if (seen.has(r.dot)) continue;
    const n = norm(r.name), d = norm(r.dba);
    if (!plan.partial && plan.prefix && !n.startsWith(plan.prefix) && !d.startsWith(plan.prefix)) continue;
    const words = `${n} ${d}`.split(' ');
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) continue;
    seen.add(r.dot);
    scored.push([n === nq || d === nq ? 0 : n.startsWith(nq) || d.startsWith(nq) ? 1 : 2, r.pu == null ? -1 : r.pu, [r.dot, r.name, r.dba, r.city, r.pu, r.st]]);
  }
  scored.sort((a, b) => a[0] - b[0] || b[1] - a[1]); // best match first, then bigger fleets; unclear sizes last
  return scored.slice(0, limit).map((x) => x[2]);
}
