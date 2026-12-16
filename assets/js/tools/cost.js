import { $, layout } from '../core.js';
import { parseNum, usd } from './rate-calc.js';
import { runningCost } from './cost-calc.js';
import { bindForm, tile, trackCalc } from './common.js';

layout('tools');
const out = $('#out'), sum = $('#sum');
const v = (id) => parseNum(document.getElementById(id).value);
const perMi = (n) => `${usd(n)}<small>/mi</small>`;
const cents = (n) => `${(n * 100).toFixed(1)}¢ per mile`;

function render() {
  const r = runningCost({
    miles: v('miles'), payment: v('payment'), insurance: v('insurance'), maintenance: v('maintenance'), tires: v('tires'),
    other: v('other'), permitsYear: v('permits'), fuelPrice: v('fuel'), mpg: v('mpg'), deadheadPct: v('deadhead'), ownerPay: v('pay'),
  });
  if (!r.ok) {
    sum.textContent = '';
    out.innerHTML = r.error === 'miles' ? '<p class="muted hint">Enter your miles per month, then your costs.</p>'
      : r.error === 'fuel-pair' ? '<p class="muted hint">Add both diesel price and miles per gallon to count fuel.</p>'
      : '<div class="alert warn"><strong>Check your numbers</strong>Use digits only, like 1200 or 6.5. Miles per gallon must be more than 0 and empty miles under 100%.</div>';
    return;
  }
  trackCalc('cost', { break_even: Math.round(r.perMile * 100) / 100, has_fuel: !!r.hasFuel, with_pay: !!r.withPay });
  sum.innerHTML = `Break-even <b>${usd(r.perMile)}/mi</b> · ${usd(r.total, 0)}/mo`;
  const L = r.lines;
  const rows = [['Truck payment', L.payment], ['Insurance', L.insurance], ['Maintenance', L.maintenance], ['Tires', L.tires], ['Permits and fees (÷ 12)', L.permits], ['Other', L.other], ['Fuel', L.fuel]]
    .filter(([, x]) => x > 0);
  out.innerHTML = `
    <div class="tiles">${tile('Break-even', perMi(r.perMile), `${cents(r.perMile)}, every mile driven`, 'wide hl')}</div>
    <div class="tiles">
      ${tile('Cost per month', usd(r.total, 0), `${usd(r.fixed, 0)} fixed + ${usd(L.fuel, 0)} fuel`)}
      ${tile('Fixed per mile', perMi(r.fixedPerMile), 'Before fuel')}
      ${r.hasFuel ? tile('Fuel per mile', perMi(r.fuelPerMile), 'Diesel ÷ mpg') : ''}
      ${r.perLoadedMile != null ? tile('Per loaded mile', perMi(r.perLoadedMile), `With ${v('deadhead')}% empty`) : ''}
      ${r.withPay ? tile('With your pay', perMi(r.withPay.perMile), r.withPay.perLoadedMile != null ? `${usd(r.withPay.perLoadedMile)} per loaded mile` : `${usd(r.withPay.total, 0)} per month`, 'hl') : ''}
    </div>
    ${rows.length ? `<div class="card"><h2>Per month</h2><div class="table-wrap" tabindex="0" role="region" aria-label="Costs per month"><table data-sort><thead><tr><th><button type="button">Cost</button></th><th class="num"><button type="button">Month</button></th><th class="num"><button type="button">Per mile</button></th></tr></thead><tbody>
      ${rows.map(([k, x]) => `<tr><td>${k}</td><td class="num">${usd(x, 0)}</td><td class="num">${usd(x / v('miles'))}</td></tr>`).join('')}
      <tr class="total" data-pin><td><b>Total</b></td><td class="num"><b>${usd(r.total, 0)}</b></td><td class="num"><b>${usd(r.perMile)}</b></td></tr>
    </tbody></table></div></div>` : ''}`;
}

const ids = ['miles', 'payment', 'insurance', 'maintenance', 'tires', 'permits', 'other', 'fuel', 'mpg', 'deadhead', 'pay'];
const { els } = bindForm('cost', ids, render);
if (els[9].value || els[10].value) $('#more').open = true;
$('#form').addEventListener('reset', () => setTimeout(() => els.forEach((el) => el.dispatchEvent(new Event('input')))));
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
