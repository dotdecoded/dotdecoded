// State vs state compare, the box on /states/ (#compare; ideas PDF section 26, owner-approved 2026-12-18).
// Two places side by side from assets/live/state-compare.json (written by build-pages, stateCompareData): every
// figure is one the site already publishes. No winner: each row says which side is lower or higher ("lower
// out-of-service rate", "more companies") or "about the same" when the gap is tiny; a colour is only the second cue.
// Rates below PLACE_MIN inspections and crashes per 1,000 companies below 1,000 companies come as null: "Not enough
// data", never compared. The pick lives in the address (?a=GA&b=FL), which stays the same page (canonical /states/).
// Loaded by an inline module on /states/ when the box comes near the screen, a picker gets focus, or the address
// already has a pick.
import { $, esc, int, pct, date, track, asset } from './core.js';
import { sourceText } from './source.js';

const form = $('#sc-form'), out = $('#sc-out'), sel = { a: $('#sc-a'), b: $('#sc-b') };
const css = new Promise((done) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: asset('/assets/css/state-compare.css') });
  l.onload = l.onerror = done;
  document.head.append(l);
});
const dataP = fetch(asset('/assets/live/state-compare.json')).then((r) => { if (!r.ok) throw new Error(`state-compare ${r.status}`); return r.json(); });
const FEW = 'Not enough data';
let D;

const sub = (t) => `<small class="cell-note">${t}</small>`;
const few = (t) => `<span class="muted">${FEW}</span>${t ? sub(t) : ''}`;
const arrow = (r, nat) => {
  const d = (r - nat) * 100;
  if (Math.abs(d) < 0.1) return '';
  return ` <span class="dn ${d > 0 ? 'dn-bad' : 'dn-good'}"><span aria-hidden="true">${d > 0 ? '▲' : '▼'}</span> ${Math.abs(d).toFixed(1)} pts<span class="sr-only"> ${d > 0 ? 'above' : 'below'} national</span></span>`;
};
const list = (items, fmt) => (items?.length ? `<ol class="sc-list">${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ol>` : '<span class="muted">None listed</span>');
const name = (x) => esc(x.n);

/**
 * The rows: [label, note under the label, value of a place (HTML), number to compare or null, how to compare].
 * how: 'low' (lower rate), 'fewer' (fewer crashes per 1,000), 'more:<noun>' (counts), or '' (no verdict).
 */
function rows() {
  const on = new Set(D.rows), win = `${D.win[0]} to ${D.win[1]}`;
  const rateRow = (label, what, k, n, nat) => [label, `${what} ${win}; national ${pct(nat)}`,
    (x) => (x[k] == null ? few(`${int(x[n])} inspections; a rate needs ${int(D.min)}`) : `<b class="num">${pct(x[k])}</b>${arrow(x[k], nat)}${sub(`of ${int(x[n])} inspections`)}`),
    (x) => x[k], 'low'];
  const count = (label, note, k, noun, more = () => '') => [label, note, (x) => (x[k] == null ? '<span class="muted">n/a</span>' : `<b class="num">${int(x[k])}</b>${more(x)}`), (x) => x[k], `more:${noun}`];
  const share = (k) => (x) => (x.c && x[k] ? sub(`${pct(x[k] / x.c, 2)} of companies`) : '');
  const r = [
    count('Active trucking and bus companies', `Registered with FMCSA, as of ${date(D.asOf)}`, 'c', 'companies'),
    on.has('tr') && count('Trucks', 'Self-reported; filings that look impossible are left out', 'tr', 'trucks'),
    on.has('dv') && count('Drivers', 'Self-reported; filings that look impossible are left out', 'dv', 'drivers'),
    count('Roadside inspections', `${win}, by the company's home state`, 'i', 'inspections'),
    rateRow('Truck inspections ending out of service', 'Vehicle inspections,', 'vr', 'vi', D.nat.v),
    rateRow('Driver inspections ending out of service', 'Driver inspections,', 'dr', 'di', D.nat.d),
    ['Crashes per 1,000 companies', `${win}. Crash reports do not show fault`,
      (x) => (x.cpk == null ? few(`${int(x.cr)} crashes; a rate needs ${int(D.perMin)} companies`) : `<b class="num">${x.cpk.toFixed(1)}</b>${sub(`${int(x.cr)} crashes`)}`),
      (x) => x.cpk, 'fewer'],
    on.has('nw') && count('New companies this week', D.newWk ? `Registered ${date(D.newWk[0])} to ${date(D.newWk[1])}` : 'This week', 'nw', 'new companies'),
    on.has('rv') && count('Authority revoked or inactive this week', D.revWk ? `Status changed ${date(D.revWk[0])} to ${date(D.revWk[1])}; companies in FMCSA's census of active carriers` : 'This week', 'rv', 'companies listed'),
    ['Top cargo', 'Self-reported; a company can tick several boxes', (x) => list(x.cg, ([t, n]) => `${esc(t)} ${sub(int(n))}`), () => null, ''],
    on.has('vl') && ['Most common violations', `Share of violations written up at roadside inspections, ${win}`, (x) => list(x.vl, ([t, , s]) => `${esc(t)} ${sub(pct(s))}`), () => null, ''],
    on.has('bd') && count('Companies with our safety badge', '<a href="/about/#badge">Better than national out-of-service rates</a>', 'bd', 'badge holders', share('bd')),
    on.has('tw') && count('Towing companies', 'Picked by company name (towing, wrecker, roadside)', 'tw', 'towing companies'),
    on.has('sc') && count('CDL school locations', `Open to the public, FMCSA training registry as of ${date(D.sch)}`, 'sc', 'school locations'),
  ];
  return r.filter(Boolean);
}

/** Which side the row points at, and the words: { side: 'a'|'b'|null, text }. */
function verdict(how, va, vb, A, B) {
  if (!how) return null;
  if (va == null || vb == null) return { side: null, text: 'Not enough data to compare' };
  if (va === vb && va === 0) return { side: null, text: 'None in either' };
  const rate = how === 'low', d = va - vb, big = Math.max(Math.abs(va), Math.abs(vb));
  const same = rate ? Math.abs(d) < 0.005 : Math.abs(d) <= (how === 'fewer' ? 0.05 : 0.03) * big;
  if (same || d === 0) return { side: null, text: 'About the same' };
  if (rate) { const s = d < 0 ? 'a' : 'b'; return { side: s, text: `${name(s === 'a' ? A : B)}: lower out-of-service rate` }; }
  if (how === 'fewer') { const s = d < 0 ? 'a' : 'b'; return { side: s, text: `${name(s === 'a' ? A : B)}: fewer crashes per 1,000 companies` }; }
  const s = d > 0 ? 'a' : 'b';
  return { side: s, text: `${name(s === 'a' ? A : B)}: more ${how.slice(5)}` };
}

function head(x, side) {
  const tag = `<span class="side-tag">${side.toUpperCase()}</span>`;
  if (!x) return `${tag} <span class="muted">Pick a state</span>`;
  return `${tag} ${x.h ? `<a href="${x.h}">${name(x)}</a>` : name(x)}${x.t ? sub('Territory') : ''}`;
}

function render() {
  const a = sel.a.value, b = sel.b.value, A = D.p[a], B = D.p[b];
  if (!A && !B) { out.innerHTML = '<p class="muted">Pick two states above.</p>'; return; }
  const note = a && a === b ? '<p class="alert info">The same state is on both sides. Pick another state for one of them.</p>' : '';
  const body = rows().map(([label, n, val, num, how]) => {
    const v = A && B ? verdict(how, num(A), num(B), A, B) : null;
    const cell = (x, s) => `<td${v?.side === s ? ' class="sc-hi"' : ''}>${x ? val(x) : '<span class="muted">n/a</span>'}</td>`;
    return `<tr><th scope="row">${label}${sub(n)}${v ? `<span class="sc-v">${v.text}</span>` : ''}</th>${cell(A, 'a')}${cell(B, 'b')}</tr>`;
  }).join('');
  out.innerHTML = `${note}<div class="sc-wrap"><table class="sc-t"><caption class="sr-only">${A ? name(A) : 'State A'} compared with ${B ? name(B) : 'state B'}</caption>
<thead><tr><th scope="col"><span class="sr-only">Measure</span></th><th scope="col">${head(A, 'a')}</th><th scope="col">${head(B, 'b')}</th></tr></thead><tbody>${body}</tbody></table></div>
<p class="muted tbl-foot">Inspections and crashes are counted by the company's home state, not where the stop or crash happened. Territories are listed, never ranked as states.</p>
<p class="src">${esc(sourceText(date(D.asOf)))} Inspections and crashes from ${esc(D.win[0])} to ${esc(D.win[1])}.</p>`;
}

function sync(via) {
  const a = sel.a.value, b = sel.b.value, q = new URLSearchParams();
  if (a) q.set('a', a);
  if (b) q.set('b', b);
  const s = q.toString();
  history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}#compare`);
  render();
  if (via && a && b && a !== b) track('state_compare', { a, b, via });
}

async function main() {
  const q = new URLSearchParams(location.search);
  [D] = await Promise.all([dataP, css]);
  for (const s of ['a', 'b']) {
    const v = (q.get(s) || '').toUpperCase();
    if (D.p[v]) sel[s].value = v;
  }
  form.addEventListener('change', () => sync('pick'));
  form.addEventListener('submit', (e) => e.preventDefault());
  $('#sc-swap').addEventListener('click', () => { [sel.a.value, sel.b.value] = [sel.b.value, sel.a.value]; sync('swap'); });
  render();
  if (sel.a.value && sel.b.value && sel.a.value !== sel.b.value) track('state_compare', { a: sel.a.value, b: sel.b.value, via: 'link' });
}

main().catch(() => { out.innerHTML = '<p class="muted">The comparison could not load. Reload the page to try again.</p>'; });
