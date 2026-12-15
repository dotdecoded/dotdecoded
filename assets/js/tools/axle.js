import { $, layout } from '../core.js';
import { axles, parseLbs, LIMITS, DEFAULT_PER_HOLE } from './axle-calc.js';
import { stampChecked, bindForm, tile, trackCalc } from './common.js';

layout('tools');
stampChecked();
const out = $('#out');
const v = (id) => parseLbs(document.getElementById(id).value);
const lb = (n) => `${Math.round(n).toLocaleString('en-US')} lb`;

function group(name, w, limit) {
  const d = w - limit;
  return tile(name, lb(w), d > 0 ? `Over ${lb(limit)} by ${lb(d)}` : `${lb(-d)} under ${lb(limit)}`, d > 0 ? 'bad' : '');
}

function render() {
  const r = axles({ steer: v('steer'), drives: v('drives'), trailer: v('trailer'), perHole: v('perhole') ?? DEFAULT_PER_HOLE });
  if (!r.ok) {
    out.innerHTML = r.error === 'missing' ? '<p class="muted hint">Enter steer, drive and trailer weights.</p>'
      : '<div class="alert warn"><strong>Check your numbers</strong>Use whole pounds, like 34000. Pounds per hole must be more than 0.</div>';
    return;
  }
  const s = r.slide;
  trackCalc('axle', { over_limit: ['steer', 'drives', 'trailer', 'gross'].some((k) => r.over[k] > 0), axles: ['steer', 'drives', 'trailer', 'gross'].filter((k) => r.over[k] > 0).join(',') || 'none', slide: s.action, holes: s.holes ?? 0 });
  let advice;
  if (s.action === 'none') advice = '<div class="alert good"><strong>Tandems within 34,000 lb</strong>No slide needed for the tandems.</div>';
  else if (s.action === 'slide') {
    const from = s.dir === 'forward' ? 'drives to the trailer tandems' : 'trailer tandems to the drives';
    advice = `<div class="alert warn"><strong>Slide the trailer tandems ${s.dir} about ${s.holes} hole${s.holes === 1 ? '' : 's'}</strong>That moves about ${lb(s.moved)} from the ${from}: drives about ${lb(s.after.drives)}, trailer about ${lb(s.after.trailer)}. Re-weigh to confirm.</div>`;
  } else if (s.why === 'both') {
    advice = '<div class="alert bad"><strong>Sliding won’t fix this</strong>Both tandems are over 34,000 lb. The load has to be moved or reduced.</div>';
  } else {
    advice = `<div class="alert bad"><strong>Sliding alone won’t fix this</strong>Sliding ${s.dir} about ${s.holes} hole${s.holes === 1 ? '' : 's'} would leave drives about ${lb(s.after.drives)} and trailer about ${lb(s.after.trailer)}, still over. The load has to be moved or reduced.</div>`;
  }
  const gross = r.grossOver
    ? `<div class="alert bad"><strong>Gross over 80,000 lb by ${lb(r.over.gross)}</strong>Sliding doesn’t change gross weight. Weight has to come off, or you need a permit.</div>` : '';
  const steer = r.over.steer
    ? `<div class="alert bad"><strong>Steer axle over 20,000 lb by ${lb(r.over.steer)}</strong>That’s over the federal single-axle limit. Sliding the trailer tandems won’t fix it; the load has to move back or come off. Your tire and axle ratings or state may set a lower limit still.</div>` : '';
  out.innerHTML = `${steer}${gross}${advice}
    <div class="tiles">
      ${tile('Steer', lb(v('steer')), r.over.steer ? `Over 20,000 lb by ${lb(r.over.steer)}` : 'Under 20,000 lb single axle; check tire/axle rating and state', r.over.steer ? 'bad' : '')}
      ${group('Drive tandems', v('drives'), LIMITS.tandem)}
      ${group('Trailer tandems', v('trailer'), LIMITS.tandem)}
      ${group('Gross', r.gross, LIMITS.gross)}
    </div>`;
}

bindForm('axle', ['steer', 'drives', 'trailer', 'perhole'], render);
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
