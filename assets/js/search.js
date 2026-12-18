import { $, params, layout, fail, getMeta, parseQuery, resolveNumber, esc, nice, date, track, queryInfo } from './core.js';
import { sourceText } from './source.js';
import { attachAutocomplete, suggest, displayName, trucksText, placeText, recentLookups, rememberLookup, clearRecentLookups } from './autocomplete.js';
import { coveragePhrase, placeName } from './coverage.js';

const MAX_RESULTS = 60;

layout('search');
const form = $('#search-form'), input = $('#q'), out = $('#results'), recentBox = $('#recent');
const q = params.get('q') || '';
input.value = q;
// Arriving with ?q= already shows full results, so don't pop the suggestions over them on autofocus.
if (q) input.dataset.acSkipFocus = '1';
input.addEventListener('input', () => { delete input.dataset.acSkipFocus; }, { once: true });

const ac = attachAutocomplete(input); // picking a suggestion opens that company's report
let multiState = false; // show state codes in recent lookups only when the site covers more than one
getMeta().then((m) => { multiState = m.states.length > 1; renderRecent(); }).catch(() => renderRecent());
if (q) run(q).catch(fail);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  ac.close();
  const v = input.value.trim();
  history.replaceState(null, '', v ? `${location.pathname}?q=${encodeURIComponent(v)}` : location.pathname);
  run(v).catch(fail);
});

// Remember a company when its result row is opened.
let shown = [];
let lastTerm = '';
// Analytics gets the typed text only when it can't be contact details: anything shaped like an email,
// a phone number or a long ID number is sent as "[redacted]".
const safeTerm = (q) => { const t = q.trim().slice(0, 80); return /@|\d{9,}|\d{3}\D{0,2}\d{3}\D?\d{4}/.test(t) ? '[redacted]' : t; };
out.addEventListener('click', (e) => {
  const a = e.target.closest('a.result[data-dot]');
  if (a) rememberLookup(shown.find((r) => r.dot === Number(a.dataset.dot)));
});
// State filter: filters the results already on screen (no extra download).
out.addEventListener('change', (e) => {
  if (e.target.id !== 'st-filter') return;
  const st = e.target.value;
  let n = 0;
  for (const a of out.querySelectorAll('a.result[data-st]')) { const on = !st || a.dataset.st === st; a.hidden = !on; if (on) n++; }
  out.querySelector('#st-count').textContent = st ? `${n} in ${placeName(st)}` : '';
  track('search', { search_term: lastTerm, ...queryInfo(lastTerm), results: n, state_filter: st || 'all' });
});
recentBox.addEventListener('click', (e) => {
  if (e.target.closest('#recent-clear')) { clearRecentLookups(); renderRecent(); input.focus(); }
});
// Coming back with the browser's Back button: show the lookup just made.
window.addEventListener('pageshow', (e) => { if (e.persisted) renderRecent(); });

function renderRecent() {
  const list = recentLookups();
  recentBox.hidden = !list.length;
  recentBox.innerHTML = list.length ? `
    <div class="recent-head"><h2 id="recent-title">Recent lookups</h2><button type="button" class="linkish" id="recent-clear">Clear</button></div>
    <ul class="recent-list" aria-labelledby="recent-title">${list.map((r) => `<li><a class="chip" rel="nofollow" href="/carrier/?dot=${r.dot}"><b>${esc(nice(r.name))}</b> <span>USDOT ${r.dot}${r.city ? ` · ${esc(nice(r.city))}${multiState && r.st ? `, ${esc(r.st)}` : ''}` : ''}</span></a></li>`).join('')}</ul>
    <p class="src">Kept only in this browser, on this device.</p>` : '';
}

async function run(q) {
  if (!q.trim()) { out.innerHTML = ''; document.title = 'Search carriers | DOTDecoded'; return; }
  document.title = `“${q}” | DOTDecoded search`;
  out.innerHTML = '<p class="loading">Searching…</p>';
  const p = parseQuery(q);
  const meta = await getMeta();
  if (p.type !== 'name') {
    const c = await resolveNumber(p);
    lastTerm = safeTerm(q);
    track('search', { search_term: lastTerm, ...queryInfo(lastTerm), results: c ? 1 : 0, state_filter: 'all' });
    if (!c) track('search_no_results', { search_term: lastTerm, ...queryInfo(lastTerm) });
    if (c) { rememberLookup(c); location.replace(`/carrier/?dot=${c.dot}`); return; }
    if (p.type === 'mc') { const { mcMissingHtml } = await import('./carriercodec.js'); out.innerHTML = `<p>${mcMissingHtml(p.n, date(meta.builtAt.slice(0, 10)))}</p>`; return; }
    out.innerHTML = `<p>No active carrier with USDOT or MC number <b>${p.n}</b> among companies based in ${esc(coveragePhrase(meta.states.map((s) => s.st)))}. Try the official <a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">FMCSA SAFER snapshot</a>.</p>`;
    return;
  }
  if (q.trim().length < 2) { out.innerHTML = '<p>Type at least two letters.</p>'; return; }
  shown = await suggest(q, MAX_RESULTS);
  lastTerm = safeTerm(q);
  track('search', { search_term: lastTerm, ...queryInfo(lastTerm), results: shown.length, state_filter: 'all' });
  if (!shown.length) track('search_no_results', { search_term: lastTerm, ...queryInfo(lastTerm) });
  const states = [...new Set(shown.map((r) => r.st).filter(Boolean))].sort();
  out.innerHTML = shown.length
    ? `<div class="results-head"><p class="muted">${shown.length >= MAX_RESULTS ? `Top ${MAX_RESULTS} matches, closest names first. Add a word to narrow it down.` : `${shown.length} match${shown.length === 1 ? '' : 'es'}, closest names first.`}</p>
       ${states.length > 1 ? `<label class="st-filter">State <select id="st-filter"><option value="">All (${states.length})</option>${states.map((s) => `<option value="${esc(s)}">${esc(placeName(s))} (${shown.filter((r) => r.st === s).length})</option>`).join('')}</select></label><span class="muted" id="st-count" role="status"></span>` : ''}</div>
       <div class="results">${shown.map((r) => `<a class="result" rel="nofollow" href="/carrier/?dot=${r.dot}" data-dot="${r.dot}"${r.st ? ` data-st="${esc(r.st)}"` : ''}>
         <b>${esc(displayName(r))}</b>${r.dba ? ` <small class="muted">(${esc(nice(r.name))})</small>` : ''}
         <span class="meta">USDOT ${r.dot} · ${esc(placeText(r))} · ${esc(trucksText(r))}</span></a>`).join('')}</div>
       <p class="src">Truck counts are reported by each company and not checked by FMCSA. Counts that cannot be right are shown as “unclear”.
         ${esc(sourceText(date(meta.builtAt.slice(0, 10))))}</p>`
    : `<p>No carriers named “${esc(q)}” among companies based in ${esc(coveragePhrase(meta.states.map((s) => s.st)))}. Check the spelling, try fewer words, or search by USDOT or MC number.</p>`;
}
