import { STATE_NAMES } from './states.js';
import { $, layout, fail, getMeta, getState, esc, int, pct, date, nice } from './core.js';

layout('home');
main().catch(fail);

async function main() {
  const meta = await getMeta();
  const nat = meta.national;
  // With a handful of states, show each one's rankings and cities. With many, show a state picker
  // from meta.json alone, so the home page never downloads dozens of state files.
  const many = meta.states.length > 3;
  const states = many ? [] : await Promise.all(meta.states.map((s) => getState(s.st)));
  const picker = many ? `
    <section class="card">
      <h2>Pick a state <small class="muted">${int(meta.states.reduce((n, s) => n + (s.carriers || 0), 0))} active companies</small></h2>
      <ul class="linklist">
        ${meta.states.map((s) => ({ ...s, label: STATE_NAMES[s.st] || s.st })).sort((x, y) => x.label.localeCompare(y.label))
          .map((s) => `<li><a href="state.html?st=${esc(s.st)}">${esc(s.label)} <span>${int(s.carriers)}</span></a></li>`).join('')}
      </ul>
      <p><a href="ranking.html">Rankings</a> · <a href="violations.html">What inspectors write up</a> · <a href="check.html">Check a job offer</a></p>
    </section>` : '';
  $('#hero-board').innerHTML = `
    <h2 class="board-head">National yardsticks <span>24 months</span></h2>
    <dl>
      <div class="row"><dt>Vehicle out-of-service rate</dt><dd>${pct(nat.vehicleOosRate)}</dd></div>
      <div class="row"><dt>Driver out-of-service rate</dt><dd>${pct(nat.driverOosRate)}</dd></div>
      <div class="row"><dt>Vehicle inspections</dt><dd>${int(nat.vehicleInsp)}</dd></div>
      <div class="row"><dt>Driver inspections</dt><dd>${int(nat.driverInsp)}</dd></div>
      <div class="row"><dt>Roadside inspections</dt><dd>${int(nat.totalInsp)}</dd></div>
    </dl>
    <p class="foot">Every carrier report compares against these averages for all U.S. roadside inspections, ${date(meta.window.start)} to ${date(meta.window.end)}.</p>`;
  $('#main').innerHTML = `
    ${picker}

    ${states.map((s) => `
      <section class="card">
        <h2><a href="state.html?st=${s.st}">${esc(STATE_NAMES[s.st] || s.st)}</a> <small class="muted">${int(s.summary.carriers)} active carriers</small></h2>
        <div class="grid two">
          <div>
            <h3>Rankings</h3>
            <ul class="linklist" style="grid-template-columns:1fr">
              ${['safest', 'most-improved', 'intrastate', 'biggest'].map((slug) => s.rankings.find((r) => r.slug === slug && r.count)).filter(Boolean)
                .map((r) => `<li><a href="ranking.html?st=${s.st}&r=${r.slug}">${esc(r.title)}</a></li>`).join('')}
              <li><a href="ranking.html?st=${s.st}">All rankings <span>${s.rankings.filter((r) => r.count).length} lists</span></a></li>
            </ul>
          </div>
          <div>
            <h3>Busiest cities</h3>
            <ul class="linklist" style="grid-template-columns:1fr 1fr">
              ${s.cities.slice(0, 10).map((c) => `<li><a href="city.html?st=${s.st}&city=${c.slug}">${esc(nice(c.name))} <span>${int(c.carriers)}</span></a></li>`).join('')}
            </ul>
          </div>
        </div>
      </section>`).join('')}

    <section class="card">
      <h2>What's in a report</h2>
      <div class="grid three">
        <div><h3>Out-of-service rates</h3><p>How often inspectors pulled the carrier's trucks or drivers off the road, against the national average.</p></div>
        <div><h3>Crashes</h3><p>Every reportable crash in the last 24 months, with deaths, injuries and tow-aways.</p></div>
        <div><h3>Authority &amp; insurance</h3><p>Whether the MC authority is active and the required liability insurance is on file.</p></div>
      </div>
      <p><a href="about.html">How we calculate everything</a></p>
    </section>`;
}
