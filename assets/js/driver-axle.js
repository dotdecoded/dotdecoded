// Axle-fix helper (opened from the "Axle fix" button, via driver.js). The driver types the scale ticket;
// the helper checks each axle group against the chosen state's limits and shows, on an animated side
// view, which slide moves weight where. Rules of thumb only, clearly labelled: one trailer tandem hole
// moves roughly 250 to 500 lb, one fifth wheel notch roughly 500 lb; it varies by equipment, so the
// driver re-scales after every move. Nothing typed here is sent anywhere (the form carries .tool-form,
// which core.js leaves out of analytics).
import { $, esc, int, track } from './core.js';
import { makeDialog, show, getLimits, startState, setState, stateOptions } from './driver.js';

const HOLE = [250, 500];      // lb per trailer tandem hole (low, high)
const NOTCH = 500;            // lb per fifth wheel notch
const HOLE_IN = 6;            // inches per hole, assumed for the kingpin check (often 4 to 6)
const FED = { single: 20000, tandem: 34000, gross: 80000, kpFt: null, n: 'Federal limits' };
const PRESETS = [
  ['Trailer tandems over', { steer: 11800, drives: 31400, trailer: 35600, kpra: 39 }],
  ['Drives over', { steer: 11600, drives: 35400, trailer: 32100 }],
  ['Steer over its rating', { steer: 12700, drives: 32300, trailer: 33400, rating: 12000 }],
  ['Gross over', { steer: 12000, drives: 34000, trailer: 35000 }],
];

const parse = (v) => { const s = String(v ?? '').replace(/[,\s]|lbs?$/gi, ''); return s === '' ? null : /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
const lb = (n) => `${int(Math.round(n))} lb`;
const up = (n, per) => Math.max(1, Math.ceil(n / per));

/** Which group is over, and the one move that fixes it if there is room for the weight to go. */
export function plan(v, L) {
  const steerLim = v.rating || L.single;
  const over = { steer: v.steer - steerLim, drives: v.drives - L.tandem, trailer: v.trailer - L.tandem };
  const gross = v.steer + v.drives + v.trailer;
  const grossOver = L.gross == null ? null : gross - L.gross;
  const lim = { steer: steerLim, drives: L.tandem, trailer: L.tandem, gross: L.gross };
  const base = { over, gross, grossOver, lim, after: null, move: null, notes: [] };
  if (grossOver > 0) return { ...base, kind: 'gross', title: `Gross is ${lb(grossOver)} over. No slide fixes that.`, text: 'Sliding only moves weight between axles; the total stays the same. Take weight off or have the load reworked, then scale again.' };
  if (over.drives > 0 && over.trailer > 0) return { ...base, kind: 'both', title: 'Drives and trailer tandems are both over.', text: 'There is nowhere on the truck for the extra weight to go. The load has to be reworked or lightened.' };
  if (over.trailer > 0) {
    const need = over.trailer, room = -over.drives;
    if (room < need) return { ...base, kind: 'noroom', title: `Trailer tandems are ${lb(need)} over, and the drives have no room for it.`, text: 'Sliding the tandems back would put the drives over. Ask to have freight moved forward in the trailer, or reworked.' };
    const holes = [up(need, HOLE[1]), up(need, HOLE[0])];
    if (L.kpFt && v.kpra) {
      const max = Math.floor(((L.kpFt - v.kpra) * 12) / HOLE_IN);
      if (max < holes[0]) return { ...base, kind: 'noroom', title: `Trailer tandems are ${lb(need)} over, but sliding back far enough would break the kingpin rule.`, text: `At ${v.kpra} ft now, ${esc(L.n)}'s ${L.kpFt} ft kingpin limit leaves about ${Math.max(0, max)} hole${max === 1 ? '' : 's'} of slide back (at ${HOLE_IN} in a hole), and this needs ${holes[0]} or more. Ask to have freight moved forward in the trailer, or reworked.` };
      base.notes.push(`Kingpin check: at ${v.kpra} ft now you can slide about ${max} holes back before ${esc(L.n)}'s ${L.kpFt} ft limit (at ${HOLE_IN} in a hole; measure after the move).`);
    } else if (L.kpFt) base.notes.push(`${esc(L.n)} limits kingpin to rear axle to ${L.kpFt} ft. Sliding back lengthens it: enter your measurement to check, or measure after the move.`);
    return { ...base, kind: 'fix', move: 'tt-back', title: `Slide the trailer tandems back about ${holes[0]} to ${holes[1]} holes.`, text: `That moves about ${lb(need)} off the trailer tandems onto the drives.`, after: { steer: v.steer, drives: v.drives + need, trailer: v.trailer - need } };
  }
  if (over.drives > 0) {
    const need = over.drives;
    if (-over.trailer >= need) {
      const holes = [up(need, HOLE[1]), up(need, HOLE[0])];
      return { ...base, kind: 'fix', move: 'tt-fwd', title: `Slide the trailer tandems forward about ${holes[0]} to ${holes[1]} holes.`, text: `That moves about ${lb(need)} off the drives onto the trailer tandems.`, after: { steer: v.steer, drives: v.drives - need, trailer: v.trailer + need } };
    }
    if (-over.steer >= need) {
      const n = up(need, NOTCH);
      return { ...base, kind: 'fix', move: 'fw-fwd', title: `Slide the fifth wheel forward about ${n} notch${n === 1 ? '' : 'es'}.`, text: `The trailer tandems have no room, so move about ${lb(need)} off the drives onto the steer axle instead. Check your steer tire rating first.`, after: { steer: v.steer + need, drives: v.drives - need, trailer: v.trailer } };
    }
    return { ...base, kind: 'noroom', title: `Drives are ${lb(need)} over, with no room on the steer or the trailer tandems.`, text: 'The load has to be reworked or lightened.' };
  }
  if (over.steer > 0) {
    const need = over.steer;
    if (-over.drives < need) return { ...base, kind: 'noroom', title: `Steer is ${lb(need)} over, and the drives have no room for it.`, text: 'Sliding the fifth wheel back would put the drives over. The load has to be reworked.' };
    const n = up(need, NOTCH);
    base.notes.push('Sliding the fifth wheel back makes the truck longer and changes how it turns; check overall length where that applies.');
    return { ...base, kind: 'fix', move: 'fw-back', title: `Slide the fifth wheel back about ${n} notch${n === 1 ? '' : 'es'}.`, text: `That moves about ${lb(need)} off the steer axle onto the drives.`, after: { steer: v.steer - need, drives: v.drives + need, trailer: v.trailer } };
  }
  return { ...base, kind: 'ok', title: 'Every axle group is within the limits.', text: 'No slide needed. Scales and roads differ, so keep a little margin.' };
}

const SVG = `<svg class="ax-svg" viewBox="0 0 420 150" role="img" aria-labelledby="ax-svg-t"><title id="ax-svg-t">Side view of a tractor and 53 ft trailer</title>
<line class="ax-ground" x1="0" y1="134" x2="420" y2="134"/>
<g class="ax-trl"><rect class="ax-box" x="110" y="18" width="300" height="82"/><rect class="ax-kp" x="131" y="100" width="5" height="7"/>
<g class="ax-holes">${Array.from({ length: 14 }, (_, i) => `<rect x="${300 + i * 8}" y="102" width="3" height="3"/>`).join('')}</g>
<g class="ax-tt ax-g"><rect class="ax-bogie" x="340" y="101" width="48" height="8"/><circle cx="352" cy="122" r="11"/><circle cx="377" cy="122" r="11"/></g></g>
<g class="ax-tractor"><rect class="ax-body" x="8" y="74" width="42" height="36"/><rect class="ax-body" x="48" y="38" width="48" height="72"/><line class="ax-ws" x1="60" y1="46" x2="60" y2="70"/><rect class="ax-body" x="8" y="108" width="152" height="6"/>
<g class="ax-steer ax-g"><circle cx="32" cy="122" r="11"/></g><g class="ax-drive ax-g"><circle cx="118" cy="122" r="11"/><circle cx="143" cy="122" r="11"/></g>
<g class="ax-fw"><rect x="116" y="101" width="38" height="6"/></g></g>
<g class="ax-arrow" aria-hidden="true"><line x1="-16" y1="0" x2="16" y2="0"/><path d="M16 -6 L24 0 L16 6 Z"/></g>
</svg>`;

let dlg = null;
function build() {
  dlg = makeDialog('drv-axle-dlg', 'Axle fix: what to slide', `<p class="ax-warn"><b>Approximate.</b> Re-scale after every move.</p>
${SVG}
<div class="ax-read" aria-live="polite"></div>
<div class="ax-out" aria-live="polite"><p class="drv-muted">Type your scale ticket below, or try an example.</p></div>
<form class="tool-form ax-form" novalidate>
<div class="ax-presets"><span>Examples</span>${PRESETS.map(([t], i) => `<button type="button" class="chip" data-p="${i}">${t}</button>`).join('')}</div>
<div class="ax-grid">
<label>State<select name="st" class="drv-sel"><option value="">Federal limits</option></select></label>
<label>Steer axle, lb<input name="steer" inputmode="numeric" autocomplete="off" placeholder="11,800"></label>
<label>Drive tandem, lb<input name="drives" inputmode="numeric" autocomplete="off" placeholder="31,400"></label>
<label>Trailer tandem, lb<input name="trailer" inputmode="numeric" autocomplete="off" placeholder="35,600"></label>
<label>Steer rating, lb <i>optional</i><input name="rating" inputmode="numeric" autocomplete="off" placeholder="tire or axle rating"></label>
<label>Kingpin to rear axle now, ft <i>optional</i><input name="kpra" inputmode="decimal" autocomplete="off" placeholder="e.g. 40.5"></label>
</div>
<button class="btn" type="submit">Check my weights</button>
</form>
<div class="ax-rules"><h3 class="drv-h">Rules of thumb</h3><ul>
<li>Trailer tandems back: weight moves from the trailer tandems to the drives. Forward: from the drives to the trailer tandems. One hole moves roughly ${int(HOLE[0])} to ${int(HOLE[1])} lb, depending on the trailer.</li>
<li>Fifth wheel forward: weight moves from the drives to the steer axle. Back: from the steer to the drives. One notch moves roughly ${int(NOTCH)} lb.</li>
<li>These numbers vary by equipment and load. Steer limits here are the state's single-axle limit; your steer tires' rating is often lower, so enter it.</li>
<li>Sliding never fixes an overweight gross. Assumes a 5-axle tractor and 53 ft trailer.</li>
</ul><p><a href="/tools/axle/">Full axle weight calculator</a></p></div>`);
  const form = $('.ax-form', dlg);
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  $('.ax-presets', dlg).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    const [name, p] = PRESETS[b.dataset.p];
    for (const k of ['steer', 'drives', 'trailer', 'rating', 'kpra']) form.elements[k].value = p[k] == null ? '' : k === 'kpra' ? p[k] : int(p[k]);
    track('axle_fix_example', { example: name });
    run();
  });
  form.elements.st.addEventListener('change', () => { if (form.elements.st.value) setState(form.elements.st.value); if (dlg.querySelector('.ax-read b')) run(); });
  document.addEventListener('dd-driver-st', (e) => { if (form.elements.st.value !== e.detail && [...form.elements.st.options].some((o) => o.value === e.detail)) form.elements.st.value = e.detail; });
  paintRead(null);
  getLimits().then((L) => {
    form.elements.st.innerHTML = stateOptions(Object.fromEntries(Object.entries(L.states).map(([k, v]) => [k, v.n])), startState()).replace('Pick a state', 'Federal limits');
    dlg.limits = L;
  }).catch(() => { /* federal limits still work */ });
}

function limitsFor(st) {
  const s = st && dlg.limits?.states[st];
  if (!s) return FED;
  return { n: s.n, single: s.single ?? FED.single, tandem: s.tandem ?? FED.tandem, gross: s.gross, kpFt: s.kpFt, grossUnknown: s.gross == null };
}

function paintRead(r, v, after) {
  const cells = [['Steer', 'steer'], ['Drives', 'drives'], ['Trailer tandems', 'trailer'], ['Gross', 'gross']];
  $('.ax-read', dlg).innerHTML = cells.map(([label, k]) => {
    if (!r) return `<div class="ax-t"><span class="k">${label}</span><b>-</b><span class="lim">limit -</span></div>`;
    const val = k === 'gross' ? r.gross : (after || v)[k];
    const lim = r.lim[k];
    const ov = lim == null ? null : val - lim;
    const st = lim == null ? '<span class="st">Limit not confirmed</span>' : ov > 0 ? `<span class="st bad">Over by ${int(Math.round(ov))}</span>` : '<span class="st ok">Within limit</span>';
    return `<div class="ax-t${ov > 0 ? ' over' : ''}"><span class="k">${label}</span><b>${after && k !== 'gross' ? 'about ' : ''}${int(Math.round(val))}</b><span class="lim">limit ${lim == null ? 'not confirmed' : int(lim)}</span>${st}</div>`;
  }).join('');
  const svg = $('.ax-svg', dlg);
  for (const [g, k] of [['.ax-steer', 'steer'], ['.ax-drive', 'drives'], ['.ax-tt', 'trailer']]) svg.querySelector(g).classList.toggle('over', !!r && (after || v)[k] > r.lim[k]);
}

function run() {
  const f = $('.ax-form', dlg).elements, out = $('.ax-out', dlg), svg = $('.ax-svg', dlg);
  const v = { steer: parse(f.steer.value), drives: parse(f.drives.value), trailer: parse(f.trailer.value), rating: parse(f.rating.value), kpra: parse(f.kpra.value) };
  svg.removeAttribute('data-move'); svg.classList.remove('fixed');
  if ([v.steer, v.drives, v.trailer].some((x) => x == null)) { out.innerHTML = '<p class="drv-muted">Type all three weights from your scale ticket.</p>'; paintRead(null); return; }
  if (Object.values(v).some((x) => Number.isNaN(x))) { out.innerHTML = '<p class="drv-muted">Weights are numbers in pounds, like 34,250.</p>'; paintRead(null); return; }
  const L = limitsFor(f.st.value);
  const r = plan(v, L);
  track('axle_fix_check', { result: r.kind, move: r.move || undefined, state: f.st.value || 'federal' });
  paintRead(r, v);
  if (r.move) svg.dataset.move = r.move;
  const notes = [...r.notes];
  if (L.grossUnknown) notes.push(`${esc(L.n)}'s gross limit is not confirmed here, so gross is not checked. Check with the state.`);
  out.innerHTML = `<div class="ax-verdict ${r.kind}"><b>${r.title}</b><p>${r.text}</p>${notes.map((n) => `<p class="ax-note">${n}</p>`).join('')}
${r.after ? '<p class="ax-actions"><button type="button" class="btn ax-show" aria-pressed="false">Show the fix</button></p>' : ''}
<p class="ax-small">Limits: ${esc(L.n)}${L === FED ? '' : ', from the Driver desk table'}. Approximate: re-scale after every move.</p></div>`;
  const btn = $('.ax-show', out);
  if (btn) btn.addEventListener('click', () => {
    const on = !svg.classList.contains('fixed');
    svg.classList.toggle('fixed', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Show before' : 'Show the fix';
    paintRead(r, v, on ? r.after : null);
  });
}

export function open(opener) {
  if (!dlg) build();
  track('axle_fix_open');
  show(dlg, opener);
}
