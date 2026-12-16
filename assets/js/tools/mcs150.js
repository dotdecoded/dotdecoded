import { $, layout, getCarrier, getMeta, esc, date, carrierName } from '../core.js';
import { parseDot, dueDates, updateStatus, fmtDate } from './mcs150-calc.js';
import { stampChecked, today, bindForm, tile, trackCalc } from './common.js';
import { coveragePhrase } from '../coverage.js';
import { sourceText } from '../source.js';

layout('tools');
stampChecked();

const input = $('#dot'), out = $('#out');
const fromUrl = new URLSearchParams(location.search).get('dot');
if (fromUrl) input.value = fromUrl;

let seq = 0;
async function render() {
  const raw = input.value.trim();
  const my = ++seq;
  if (!raw) { out.innerHTML = ''; return; }
  const dot = parseDot(raw);
  if (!dot) { out.innerHTML = '<div class="alert warn"><strong>Check the number</strong>A USDOT number is 1 to 8 digits, for example 1234521.</div>'; return; }
  const t = today();
  const due = dueDates(dot, t);
  if (!due) { out.innerHTML = '<div class="alert info"><strong>Too short to tell</strong>The year comes from the next-to-last digit, so we need at least two digits. Check the number on your truck door or on FMCSA SAFER.</div>'; return; }
  const when = due.daysLeft === 0 ? 'Due today' : `${due.daysLeft.toLocaleString('en-US')} days from today`;
  out.innerHTML = `
    <div class="tiles">
      ${tile('Month', esc(due.monthName), `Last digit ${dot % 10}`)}
      ${tile('Years', due.parity === 'odd' ? 'Odd' : 'Even', `Next-to-last digit ${Math.floor(dot / 10) % 10}`)}
      ${tile('Next due by', esc(fmtDate(due.next)), esc(when), 'wide')}
    </div>
    <div id="carrier" class="card"><p class="loading">Checking our copy of FMCSA data</p></div>`;
  let c = null, meta = null;
  try { [c, meta] = await Promise.all([getCarrier(dot), getMeta().catch(() => null)]); } catch { c = null; }
  if (my !== seq) return;
  trackCalc('mcs150', { found: !!c, dot, status: c ? updateStatus(dot, c.mcs150, t) : 'not-in-data' });
  const box = $('#carrier');
  const asOf = meta?.builtAt ? ` (data built ${date(meta.builtAt.slice(0, 10))})` : '';
  const safer = '<a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">FMCSA SAFER</a>';
  if (!c) {
    box.innerHTML = `<h2>Last update on file</h2><p>USDOT ${dot} isn’t in our data${asOf}. We only list active carriers based in ${meta?.states?.length ? esc(coveragePhrase(meta.states.map((x) => x.st))) : 'the places we cover'}. The due date above still applies; check your last update on ${safer}.</p>`;
    return;
  }
  const status = updateStatus(dot, c.mcs150, t);
  const last = c.mcs150 ? date(c.mcs150) : 'not on file';
  const msg = {
    'on-record': ['good', 'Update on record', `FMCSA’s file shows an MCS-150 update on ${last}, after the last deadline (${fmtDate(due.previous)}). Nothing here suggests a missed update.`],
    check: ['warn', 'Worth a check', `The last update on file is ${last}, more than two years ago. It was inside the last filing cycle, so it may be fine, but confirm on ${safer}.`],
    'may-be-overdue': ['warn', 'May be overdue', `The last update on file is ${last}, before the filing cycle that ended ${fmtDate(due.previous)}. If nothing was filed since, the update may be overdue. Our copy can lag behind FMCSA, so confirm on ${safer} before acting.`],
    unknown: ['info', 'No date on file', `We don’t have a usable MCS-150 date for this carrier. Check ${safer}.`],
  }[status];
  box.innerHTML = `<h2>Last update on file</h2>
    <p><a rel="nofollow" href="/carrier/?dot=${dot}">${esc(carrierName(c))}</a>, USDOT ${dot}</p>
    <div class="alert ${msg[0]}"><strong>${msg[1]}</strong>${msg[2]}</div>
    <p class="src">${esc(sourceText(meta?.builtAt ? date(meta.builtAt.slice(0, 10)) : ''))}</p>`;
}

bindForm('mcs150', ['dot'], render);
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
