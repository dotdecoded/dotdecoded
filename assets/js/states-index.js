// states.html: every state we cover, with its company count. Reads only meta.json.
import { $, layout, fail, getMeta, esc, int, date } from './core.js';
import { STATE_NAMES } from './states.js';

layout('state');
main().catch(fail);

async function main() {
  const meta = await getMeta();
  const states = meta.states.map((s) => ({ ...s, label: STATE_NAMES[s.st] || s.st }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const total = states.reduce((n, s) => n + (s.carriers || 0), 0);
  document.title = 'Trucking companies by state | DOTDecoded';
  $('#main').innerHTML = `
    <nav class="crumbs" aria-label="Breadcrumb"><a href="./">Home</a> › <span>States</span></nav>
    <h1>Trucking companies by state</h1>
    <p class="lede">${states.length === 1
      ? `We cover ${esc(states[0].label)} so far. More states are being added.`
      : `${int(states.length)} states and territories, ${int(total)} active companies. Pick where the company is based.`}</p>
    <section class="card">
      <ul class="linklist">
        ${states.map((s) => `<li><a href="state.html?st=${esc(s.st)}">${esc(s.label)} <span>${int(s.carriers)}</span></a></li>`).join('')}
      </ul>
      <p class="src">Counts are companies with an active USDOT number based in each state. Source: FMCSA Company Census File, built ${date(meta.builtAt.slice(0, 10))}.</p>
    </section>`;
}
