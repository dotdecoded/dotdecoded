import { $, layout, esc } from '../core.js';
import { parseDot, dueDates, fromYmd, fmtDate, MONTH_NAMES } from './mcs150-calc.js';
import { nextIfta, next2290Annual, UCR, QUARTER_MONTHS, daysBetween, key } from './deadlines-calc.js';
import { stampChecked, today, bindForm, trackCalc } from './common.js';

layout('tools');
stampChecked();
const out = $('#out');
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const wd = (dt) => WD[new Date(Date.UTC(dt.y, dt.m - 1, dt.d)).getUTCDay()];
const IRS = '<a href="https://www.irs.gov/instructions/i2290">IRS</a>';
const IFTA = '<a href="https://www.iftach.org/manual2020.php">IFTA R960</a>';

function when(t, due) {
  const n = daysBetween(t, due);
  return n === 0 ? 'Due today' : n === 1 ? 'Tomorrow' : n > 0 ? `In ${n.toLocaleString('en-US')} days` : `${(-n).toLocaleString('en-US')} days ago`;
}
const movedNote = (r) => (r.moved ? ` Rule date ${fmtDate(r.rule)} is a ${r.why === 'Saturday' || r.why === 'Sunday' ? r.why : `holiday (${r.why})`}, so it moves to the next business day.` : '');

function render() {
  const t = today();
  const items = [];
  for (const r of nextIfta(t, 4)) {
    items.push({ due: r.due, title: `IFTA return, Q${r.q} ${r.y} (${QUARTER_MONTHS[r.q]})`, note: `Fuel tax return to your base state.${movedNote(r)}`, src: IFTA });
  }
  const f = next2290Annual(t);
  items.push({ due: f.due, title: `Form 2290, tax year July ${f.periodStart} – June ${f.periodStart + 1}`, note: `For trucks first used in July. A truck first used later is due the last day of the next month.${movedNote(f)}`, src: IRS });

  const dot = parseDot($('#dot').value);
  const dd = dot ? dueDates(dot, t) : null;
  if (dd) items.push({ due: dd.next, title: `MCS-150 update, USDOT ${dot}`, note: `Every two years in ${dd.monthName} of ${dd.parity} years.`, src: `<a href="tool-mcs150.html?dot=${dot}">Check it</a>` });
  else if ($('#dot').value.trim()) items.push({ due: null, title: 'MCS-150 update', note: 'Check the USDOT number: we need at least two digits.', src: '' });

  if (key(t) < key(UCR.enforcement)) {
    items.push({ due: UCR.enforcement, title: `UCR ${UCR.year}: enforcement begins`, note: `Registration has been open since ${fmtDate(UCR.opens)}. The UCR Board recommends states begin enforcement on this date.`, src: '<a href="https://plan.ucr.gov/">ucr.gov</a>' });
  } else if (t.y <= UCR.year) {
    items.push({ due: null, title: `UCR ${UCR.year}: enforcement under way since ${fmtDate(UCR.enforcement)}`, note: 'Register now if you haven’t.', src: '<a href="https://plan.ucr.gov/">ucr.gov</a>' });
  } else {
    items.push({ due: null, title: `UCR ${t.y + (t.m >= 10 ? 1 : 0)}`, note: 'Check ucr.gov for this year’s registration and enforcement dates.', src: '<a href="https://plan.ucr.gov/">ucr.gov</a>' });
  }

  const med = fromYmd($('#med').value);
  if (med) items.push({ due: med, title: 'Medical card expires', note: key(med) < key(t) ? 'This date has passed: you need a new exam before driving.' : 'Book your DOT physical before this date.', src: '<a href="https://www.ecfr.gov/current/title-49/subtitle-B/chapter-III/subchapter-B/part-391/subpart-E/section-391.45">391.45</a>', past: key(med) < key(t) });

  const dated = items.filter((i) => i.due).sort((a, b) => key(a.due) - key(b.due));
  const undated = items.filter((i) => !i.due);
  trackCalc('deadlines', { rows: items.length });
  const row = (i) => `<li class="${i.past ? 'past' : ''}">
      <div class="when">${i.due ? `<b>${MONTH_NAMES[i.due.m - 1].slice(0, 3)} ${i.due.d}</b><span>${wd(i.due)} ${i.due.y}</span>` : '<b>Now</b>'}</div>
      <div class="what"><b>${esc(i.title)}</b><span class="meta">${i.due ? `${when(t, i.due)}. ` : ''}${i.note}${i.src ? ` <small>${i.src}</small>` : ''}</span></div>
    </li>`;
  out.innerHTML = `<ol class="deadlines">${undated.map(row).join('')}${dated.map(row).join('')}</ol>
    <p class="src">Today is ${fmtDate(t)}. Dates update by themselves each time you open this page.</p>`;
}

bindForm('deadlines', ['dot', 'med'], render);
$('#med').addEventListener('change', render);
$('#form').addEventListener('submit', (e) => e.preventDefault());
render();
