import { $, layout } from '../core.js';
import { parseNum, ratePerMile, usd } from './rate-calc.js';
import { stampChecked, bindForm, tile, trackCalc } from './common.js';

layout('tools');
stampChecked();
const out = $('#out');
const v = (id) => parseNum(document.getElementById(id).value);
const miles = (n) => Math.round(n).toLocaleString('en-US');

function render() {
  const r = ratePerMile({ pay: v('pay'), loaded: v('loaded'), deadhead: v('deadhead'), fuelPrice: v('fuel'), mpg: v('mpg') });
  if (!r.ok) {
    out.innerHTML = r.error === 'missing' ? '<p class="muted hint">Enter what the load pays and the loaded miles.</p>'
      : r.error === 'loaded' ? '<div class="alert warn"><strong>Check loaded miles</strong>Loaded miles must be more than 0.</div>'
      : '<div class="alert warn"><strong>Check your numbers</strong>Use digits only, like 1500 or 6.5.</div>';
    return;
  }
  trackCalc('rate', { rate_per_mile: Math.round(r.advertised * 100) / 100, real_rate_per_mile: Math.round(r.real * 100) / 100, deadhead_pct: Math.round(r.deadheadShare * 100), has_fuel: !!r.fuel });
  const lost = r.lostPerMile > 0.0005 ? `${usd(r.lostPerMile)} less per mile once empty miles count` : 'No empty miles';
  let fuel = '';
  if (r.fuel) {
    const f = r.fuel;
    fuel = `<div class="tiles">
      ${tile('Fuel per mile', usd(f.perMile), `${f.gallons.toFixed(0)} gal for the trip`)}
      ${tile('Fuel for the trip', usd(f.total), `${miles(r.totalMiles)} mi`)}
      ${tile('Left after fuel', usd(f.left), `${usd(f.leftPerMile)} per mile driven`, f.left < 0 ? 'bad' : '')}
    </div>`;
  } else if (r.fuelError) {
    fuel = `<p class="muted hint">${r.fuelError === 'missing' ? 'Add both diesel price and miles per gallon to see fuel cost.' : 'Miles per gallon must be more than 0.'}</p>`;
  }
  out.innerHTML = `<div class="tiles">
      ${tile('Advertised', `${usd(r.advertised)}<small>/mi</small>`, 'Pay ÷ loaded miles')}
      ${tile('Real rate', `${usd(r.real)}<small>/mi</small>`, lost, 'hl')}
      ${tile('Miles driven', miles(r.totalMiles), `${Math.round(r.deadheadShare * 100)}% empty`)}
    </div>${fuel}`;
}

const { els } = bindForm('rate', ['pay', 'loaded', 'deadhead', 'fuel', 'mpg'], render);
if (els[3].value || els[4].value) $('#fuel-box').open = true;
$('#form').addEventListener('reset', () => setTimeout(() => els.forEach((el) => el.dispatchEvent(new Event('input')))));
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
