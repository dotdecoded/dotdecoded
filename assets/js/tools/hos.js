import { $, layout } from '../core.js';
import { hos, parseClock, parseHM, fmtClock, fmtDur, CYCLES } from './hos-calc.js';
import { stampChecked, bindForm, tile, trackCalc } from './common.js';

layout('tools');
stampChecked();
const out = $('#out'), nowEl = $('#now');
const val = (id) => document.getElementById(id).value;
const pad = (n) => String(n).padStart(2, '0');
const setNow = () => { const d = new Date(); nowEl.value = `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const REASON = {
  drive: '11-hour driving limit',
  window: '14-hour window',
  cycle: 'weekly limit',
  break: '30-minute break due',
};

function render() {
  const cycle = Number(val('cycle'));
  $('#cycle-legend').textContent = `On duty in the last ${CYCLES[cycle].days} days, today included`;
  const start = parseClock(val('start')), now = parseClock(val('now'));
  const driven = parseHM(val('dh'), val('dm'));
  const r = hos({ start, now, driven: driven ?? (start != null ? 0 : null), sinceBreak: parseHM(val('bh'), val('bm')), cycle, onDuty: parseHM(val('ch'), val('cm')) });
  if (!r.ok) {
    out.innerHTML = r.error === 'missing' ? '<p class="muted hint">Enter when you came on duty and how long you’ve driven.</p>'
      : '<div class="alert warn"><strong>Check your numbers</strong>Hours and minutes take whole numbers; minutes go up to 59.</div>';
    return;
  }
  const stops = [];
  if (r.over.window) stops.push(`Your 14-hour window closed at ${fmtClock(r.windowEnd)}. No more driving until you’ve had 10 hours off in a row.`);
  if (r.over.drive) stops.push(`You’re ${fmtDur(-r.driveLeft)} over the 11-hour driving limit.`);
  if (r.over.break) stops.push(`You’ve driven ${fmtDur(-r.untilBreak)} past 8 hours without a 30-minute break.`);
  if (r.over.cycle) stops.push(`You’re at or over ${cycle} hours. No driving until older days drop off, or after a 34-hour restart.`);
  const stopHtml = stops.length ? `<div class="alert bad"><strong>Stop driving</strong>${stops.join(' ')}</div>` : '';

  const n = r.nextStop;
  const at = fmtClock(now + n.left);
  let headline;
  if (stops.length) headline = '';
  else if (n.left === 0) headline = tile('Drive now', '0h 00m', n.reason === 'break' ? 'Take a 30-minute break before driving again' : `${REASON[n.reason]} reached`, 'wide hl');
  else headline = tile(n.reason === 'break' ? 'Drive before break' : 'Drive time left', fmtDur(n.left), `Then: ${REASON[n.reason]}. About ${at} if you drive straight through.`, 'wide hl');

  const after = r.withBreak != null && !stops.length
    ? `<p class="hint">After a 30-minute off-duty break: up to <b>${fmtDur(r.withBreak)}</b> more driving this shift.</p>` : '';
  const warn = [];
  if (r.warnings.includes('since-break')) warn.push('Driving since your break can’t be more than driving so far.');
  if (r.warnings.includes('driven-vs-clock')) warn.push(`You’ve entered more driving (${fmtDur(driven ?? 0)}) than time since you came on duty (${fmtDur(r.elapsed)}). Check the times.`);
  if (r.warnings.includes('cycle-vs-driven')) warn.push('Weekly on-duty hours should include today’s driving.');
  const warnHtml = warn.length ? `<div class="alert info"><strong>Check your entries</strong>${warn.join(' ')}</div>` : '';

  trackCalc('hos', { legal: !stops.length, hours_left: stops.length ? 0 : Math.round(n.left / 6) / 10, next_limit: stops.length ? 'stop' : n.reason, cycle });
  const left = (m) => (m <= 0 ? '0h 00m' : fmtDur(m));
  out.innerHTML = `${stopHtml}${warnHtml}
    ${headline ? `<div class="tiles">${headline}</div>` : ''}
    <div class="tiles">
      ${tile('11-hour driving', left(r.driveLeft), 'left to drive', r.over.drive ? 'bad' : '')}
      ${tile('14-hour window', left(r.windowLeft), `ends ${fmtClock(r.windowEnd)}${r.windowEndsNextDay ? ' (next day)' : ''}`, r.over.window ? 'bad' : '')}
      ${tile('Break due in', left(r.untilBreak), 'of driving', r.over.break ? 'bad' : '')}
      ${r.cycleLeft == null ? '' : tile(`${cycle}-hour cycle`, left(r.cycleLeft), 'on duty left', r.over.cycle ? 'bad' : '')}
    </div>${after}`;
}

const ids = ['start', 'dh', 'dm', 'bh', 'bm', 'cycle', 'ch', 'cm'];
const { els } = bindForm('hos', ids, render);
if (els[6].value || els[7].value) $('#cycle-box').open = true;
setNow();
nowEl.addEventListener('input', render);
$('#now-btn').addEventListener('click', () => { setNow(); render(); });
$('#cycle').addEventListener('change', () => els[0].dispatchEvent(new Event('input')));
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
