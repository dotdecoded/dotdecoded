// "How it works": every threshold in the prose is filled from data/meta.json
// (and data/viol/meta.json for the violations figures), so the page always matches the build,
// whether it covers one state or every state. Elements with data-if stay hidden until their data exists.
import { $, $$, layout, getMeta, getJSON, esc, pct, int, date } from './core.js';
import { coveragePhrase, placeName } from './coverage.js';

layout('about');

const show = (key) => $$(`[data-if="${key}"]`).forEach((el) => { el.hidden = false; });

Promise.all([getMeta(), getJSON('data/viol/meta.json').catch(() => null)]).then(([m, v]) => {
  const t = m.thresholds;
  const now = new Date(m.builtAt);
  const codes = m.states.map((s) => s.st);
  const fill = {
    built: date(m.builtAt.slice(0, 10)),
    scope: coveragePhrase(codes),
    start: date(m.window.start),
    end: date(m.window.end),
    mintrend: String(t.minInspForTrend),
    deadband: String(Math.round(t.trendDeadband * 100)),
    minrate: String(t.minInspForRate),
    vnat: pct(m.national.vehicleOosRate),
    dnat: pct(m.national.driverOosRate),
    'safest-pu': int(t.safest.minPowerUnits),
    'safest-di': int(t.safest.minDriverInsp),
    'safest-vi': int(t.safest.minVehicleInsp),
  };
  if (codes.length > 6) show('manystates');
  if (t.sizeGroups) fill.bands = t.sizeGroups.map((g) => g.label).join(', ');
  if (t.improved) Object.assign(fill, { 'imp-pu': int(t.improved.minPowerUnits), 'imp-checks': int(t.improved.minChecksPerPeriod) });
  if (t.miles) Object.assign(fill, { 'miles-pu': int(t.miles.minPowerUnits), 'miles-max': int(t.miles.maxPerTruck), 'miles-year': String(now.getUTCFullYear() - t.miles.maxAgeYears) });
  if (t.cityCargo) Object.assign(fill, { 'cc-min': int(t.cityCargo.minCarriers), 'cc-max': int(t.cityCargo.maxRows) });
  if (t.newCompanies) Object.assign(fill, { 'new-week': String(t.newCompanies.week), 'new-month': String(t.newCompanies.month) });
  const through = m.coverage?.authority?.throughAdded;
  if (through) fill.auththrough = date(String(through).slice(0, 6));
  show(m.sources.motus ? 'motus' : 'no-motus');

  if (v) {
    // Per-state HOS figures are exact. With a handful of states, name them here; otherwise the violations page has them.
    const hosStates = (v.states || []).filter((s) => s.hos?.rate != null);
    if (hosStates.length && hosStates.length <= 6) {
      $('#hos-states').textContent = `: ${hosStates.map((s) => `${placeName(s.st, { inSentence: true })} ${pct(s.hos.rate)}`).join(', ')}`;
    }
    const nh = v.national?.hos;
    if (nh?.rate != null) {
      const approx = nh.approximate !== false; // WS3: national.hos.approximate (true = inspection-ID window)
      fill.nhos = approx ? `about ${pct(nh.rate)}` : pct(nh.rate);
      show(approx ? 'hos-approx' : 'hos-exact');
    }
  }
  $$('[data-fill]').forEach((el) => { if (fill[el.dataset.fill] != null) el.textContent = fill[el.dataset.fill]; });

  // Every source in meta (Motus included once the build adds it), plus the violations file.
  const sources = { ...m.sources, ...(v?.sources?.violations ? { violations: v.sources.violations } : {}) };
  // A source links only to an https address (the data is a downloaded release: never a javascript: link from it).
  const link = (s) => (/^https:\/\//i.test(s.url || '') ? `<a href="${esc(s.url)}">${esc(s.name)}</a>` : esc(s.name));
  $('#source-list').innerHTML = Object.values(sources).map((s) => `<li>${link(s)}${s.updated ? `, updated ${date(s.updated)}` : ''}</li>`).join('');
}).catch(console.error);
