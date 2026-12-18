// Driver tools, loaded by core.js (setupDriver) the first time a driver button is used: the drawer
// (state size and weight limits, G.O.A.L.), and the entry points of the axle-fix helper (driver-axle.js)
// and "Near me" (driver-near.js). Its stylesheet and the limits file (assets/driver/truck-limits.json)
// load here too, so pages where nobody opens them pay nothing.
import { $, $$, esc, int, date, track, asset } from './core.js';
import './modal-lock.js';

const KEY = 'dd-driver-st';
let cssP = null;
/** driver.css, once; resolves when loaded (or failed) so a dialog never opens unstyled. */
export const loadCss = () => (cssP ||= new Promise((res) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: asset('/assets/css/driver.css') });
  l.onload = l.onerror = res;
  document.head.append(l);
}));
let limitsP = null;
export const getLimits = () => (limitsP ||= fetch(asset('/assets/driver/truck-limits.json')).then((r) => {
  if (!r.ok) throw new Error(`Could not load the state limits (HTTP ${r.status})`);
  return r.json();
}).catch((e) => { limitsP = null; throw e; }));

/** The state of the page being read (/state/ga/..., /city/ga/..., ?st=GA), else ''. */
export function pageState() {
  const m = /^\/(?:state|city)\/([a-z]{2})\//.exec(location.pathname);
  const st = (m?.[1] || new URLSearchParams(location.search).get('st') || '').toUpperCase();
  return /^[A-Z]{2}$/.test(st) ? st : '';
}
export function chosenState() { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } }
export function setState(st) {
  try { localStorage.setItem(KEY, st); } catch { /* private mode: this page only */ }
  document.dispatchEvent(new CustomEvent('dd-driver-st', { detail: st }));
}
/** The page's state on a state or city page, else the one the visitor picked last time. */
export const startState = () => pageState() || chosenState();

export const stateOptions = (names, sel) => `<option value="">Pick a state</option>${Object.entries(names).sort((a, b) => a[1].localeCompare(b[1]))
  .map(([k, n]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;

/** A modal dialog in the driver style. Escape, the close button and a click outside close it; focus
 *  goes back to the button that opened it, whose aria-expanded follows. */
export function makeDialog(cls, title, body) {
  document.body.insertAdjacentHTML('beforeend', `<dialog class="drv-dlg ${cls}" aria-labelledby="${cls}-t"><header><h2 id="${cls}-t">${title}</h2><button class="close" type="button" aria-label="Close">×</button></header><div class="drv-body">${body}</div></dialog>`);
  const d = $(`dialog.${cls}`);
  $('.close', d).addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => { if (d.opener) { d.opener.setAttribute('aria-expanded', 'false'); if (d.opener.isConnected && d.opener.getClientRects().length) d.opener.focus(); } });
  return d;
}
export function show(d, opener) {
  for (const o of $$('dialog.drv-dlg[open]')) if (o !== d) o.close();
  d.opener = opener || null;
  opener?.setAttribute('aria-expanded', 'true');
  if (!d.open) d.showModal();
}

// ---------------------------------------------------------------- drawer

const lb = (n) => `${int(n)} lb`;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };

/** One state's limits card. Figures as the law sets them; a null is "not confirmed", never a guess. */
export function limitsCard(L, st) {
  const s = L.states[st];
  if (!s) return `<p class="drv-muted">No limits on file for this place. Check with its department of transportation.</p>`;
  const nc = '<b>Not confirmed</b><small>Check with the state before you go.</small>';
  const kp = s.kp === 'none' ? `<b>No kingpin rule for a 53 ft trailer</b>${s.kpWhere ? `<small>${esc(s.kpWhere)}</small>` : ''}`
    : `<b>${esc(s.kp)}</b><small>${s.kpTo ? `Measured to the ${esc(s.kpTo)}. ` : ''}${s.kpWhere ? `Where: ${esc(s.kpWhere)}` : ''}</small>`;
  const off = (k) => (s.off?.[k] ? `<small>Interstate figure. State law sets ${lb(s.off[k])} off the Interstate; see the notes.</small>` : '');
  const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const verify = s.conf === 'high' ? '<span class="drv-conf">Checked</span>'
    : '<span class="drv-verify" title="Medium confidence: some figures could not be read from the official text in full. Verify with the state.">Verify<span class="sr-only">: medium confidence, verify with the state</span></span>';
  return `<div class="drv-card-h"><b>${esc(s.n)}</b>${verify}</div>
<dl class="drv-rows">
${row('Kingpin to rear axle', kp)}
${row('Steer axle', `<b>${esc(s.steer)}</b>${s.steerNote ? `<small>${esc(s.steerNote)}</small>` : ''}`)}
${row('Single axle', s.single == null ? nc : `<b>${lb(s.single)}</b>${off('single')}`)}
${row('Tandem', s.tandem == null ? nc : `<b>${lb(s.tandem)}</b>${off('tandem')}`)}
${row('Gross', s.grossText ? `<b>${esc(s.grossText)}</b>` : s.gross == null ? nc : `<b>${lb(s.gross)}</b>`)}
</dl>
${s.note ? `<details class="drv-notes"><summary>Notes for ${esc(s.n)}</summary><p>${esc(s.note)}</p></details>` : ''}
<p class="drv-src">Source: ${s.src.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(host(u))}${i && host(u) === host(s.src[0]) ? ` (${i + 1})` : ''}</a>`).join(', ')}. Checked ${date(L.checked)}.</p>`;
}

const GOAL = `<section class="drv-sec" id="drv-goal" aria-labelledby="drv-goal-h"><h3 class="drv-h" id="drv-goal-h">G.O.A.L.: Get Out And Look</h3>
<p>Before you back up, or pull into a spot you can't fully see, stop and look with your own eyes. Mirrors and cameras miss things.</p>
<svg class="goal-svg" viewBox="0 0 240 100" role="img" aria-label="A driver walking all the way around a parked tractor-trailer">
<rect class="goal-route" x="10" y="14" width="220" height="72" rx="6"/>
<rect class="goal-trl" x="22" y="32" width="146" height="36"/>
<rect class="goal-cab" x="172" y="35" width="44" height="30" rx="3"/>
<line class="goal-ws" x1="207" y1="38" x2="207" y2="62"/>
<g class="goal-walker"><circle r="6"/><circle class="goal-eye" r="2" cx="3"/></g>
</svg>
<ol class="goal-list">
<li><b>Stop.</b> Set the brakes and turn on your flashers.</li>
<li><b>Get out</b> of the cab.</li>
<li><b>Walk all the way around</b> the truck and trailer.</li>
<li><b>Look up</b> for wires, branches, awnings and overhangs.</li>
<li><b>Look low</b> for posts, curbs, rocks, ditches, people and pets.</li>
<li><b>Check the blind side</b>, the side you can't see in your mirror.</li>
<li><b>Back slowly</b> with your flashers on, and use a spotter if you have one.</li>
<li><b>In doubt? Get out</b> and look again. As many times as it takes.</li>
</ol></section>`;

let drawer = null;
async function buildDrawer() {
  drawer = makeDialog('drv-drawer', 'Driver desk', `<nav class="drv-jump" aria-label="Driver desk">
<button type="button" data-go="drv-limits">Limits</button><button type="button" data-go="drv-goal">G.O.A.L.</button><button type="button" data-open="axle">Axle fix</button><button type="button" data-open="near">Near me</button></nav>
<section class="drv-sec" id="drv-limits" aria-labelledby="drv-limits-h"><h3 class="drv-h" id="drv-limits-h">State size and weight limits</h3>
<label class="drv-lbl" for="drv-st">State</label><select id="drv-st" class="drv-sel"><option>Loading</option></select>
<div class="drv-card" aria-live="polite"><p class="drv-muted">Loading the state limits.</p></div>
<p class="drv-fine" id="drv-basis"></p>
<p class="drv-fine" id="drv-disc"></p></section>
${GOAL}`);
  drawer.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-go], button[data-open]');
    if (!b) return;
    if (b.dataset.go) document.getElementById(b.dataset.go).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    else if (b.dataset.open === 'axle') openAxle($('.edge-l'));
    else openNear($('.hdr-near'));
  });
  const sel = $('#drv-st', drawer), card = $('.drv-card', drawer);
  try {
    const L = await getLimits();
    sel.innerHTML = stateOptions(Object.fromEntries(Object.entries(L.states).map(([k, v]) => [k, v.n])), startState());
    $('#drv-basis', drawer).textContent = L.basis;
    $('#drv-disc', drawer).textContent = L.disclaimer;
    const paint = () => { card.innerHTML = sel.value ? limitsCard(L, sel.value) : '<p class="drv-muted">Pick a state to see its limits.</p>'; };
    sel.addEventListener('change', () => { setState(sel.value); track('driver_limits_state', { state: sel.value }); paint(); });
    document.addEventListener('dd-driver-st', (e) => { if (sel.value !== e.detail) { sel.value = e.detail; paint(); } });
    paint();
  } catch (err) {
    card.innerHTML = `<p class="drv-muted">${esc(err.message)}. Try again later.</p>`;
  }
}

export async function openDrawer(opener) {
  await loadCss();
  if (!drawer) await buildDrawer();
  track('driver_drawer_open', { state: startState() || undefined });
  show(drawer, opener);
}

export async function openAxle(opener) {
  const [m] = await Promise.all([import('./driver-axle.js'), loadCss()]);
  m.open(opener);
}

export async function openNear(opener) {
  const [m] = await Promise.all([import('./driver-near.js'), loadCss()]);
  m.open(opener);
}
