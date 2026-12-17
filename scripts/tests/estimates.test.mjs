// Tests for scripts/estimates.mjs (live estimates: rates, year-to-date ticking, predictions and their checks)
// and that assets/js/live-count.js ticks with the same math. No network, no data folder.
// Run: node scripts/tests/estimates.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAY, RATE_DAYS, integrate, valueAt, newCoEstimate, monthlyEstimate, makeEstimates, checkEstimates, historyEstimates, mergeChecks, offBy, browserSpec, estimateInputs, MONTHLY } from '../estimates.mjs';
import { CARRIER_FIELDS } from '../../assets/js/datalayout.js';
import { periodText, offText, latestChecks, liveBand, accuracyHtml, inlinePaint, fnSource, squeeze } from '../live-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const T = (s) => Date.parse(`${s}T00:00:00Z`);

// The browser copy of valueAt (live-count.js imports core.js, which needs a browser): taken from the file.
const src = readFileSync(path.join(ROOT, 'assets/js/live-count.js'), 'utf8');
const body = src.slice(src.indexOf('export function valueAt'), src.indexOf('\n}\n', src.indexOf('export function valueAt')) + 2).replace('export ', '');
const browserValueAt = new Function(`${body}; return valueAt;`)();

// integrate: piecewise constant daily rates.
const seg = [[T('2026-12-01'), 10], [T('2027-01-01'), 20]];
assert.equal(integrate(seg, T('2026-12-01'), T('2026-12-11')), 100);
assert.equal(integrate(seg, T('2026-12-31'), T('2027-01-02')), 10 + 20);
assert.equal(integrate(seg, T('2026-12-01'), T('2027-03-01'), T('2027-01-01')), 310); // stops at the end
assert.equal(integrate(seg, T('2026-11-01'), T('2026-12-01')), 0);                   // before the first segment

// valueAt: actual, then the estimate; January 1 starts again at 0; frozen after e; same in the browser copy.
const m = { b: 1000, y: 2026, t: T('2026-12-01'), e: T('2027-02-01'), r: seg };
assert.equal(valueAt(m, T('2026-11-20')), 1000);                 // clock before the anchor: the actual
assert.equal(valueAt(m, T('2026-12-11')), 1100);
assert.equal(valueAt(m, T('2026-12-31') + DAY / 2), 1000 + 305); // floor of 305
assert.equal(valueAt(m, T('2027-01-03')), 40);                   // new year: only 2027's estimate
assert.equal(valueAt(m, T('2027-06-01')), 620);                  // stopped at e (31 days x 20)
for (let i = 0; i < 500; i++) {
  const now = T('2026-11-25') + Math.random() * 90 * DAY;
  assert.equal(browserValueAt(m, now), valueAt(m, now), `browser and build agree at ${new Date(now).toISOString()}`);
}

// The inline script after the home band (first paint shows the estimate): the same functions as live-count.js,
// whitespace aside, and it writes the same numbers, tag and year as the module would.
const inline = inlinePaint(src);
assert.ok(inline.startsWith('<script>') && !/<\/script>[\s\S]/.test(inline.slice(0, -9)));
for (const f of ['valueAt', 'paint']) assert.ok(inline.includes(squeeze(fnSource(src, f))), `inline ${f} is the module's`);
assert.equal(squeeze("const a = 'x y' + `${b} c`;\n  if (a) { f(1, 2); }"), "const a='x y'+`${b} c`;if(a){f(1,2);}");
{
  const body2 = inline.slice('<script>(()=>{'.length, inline.indexOf('const e=document'));
  const [inlineValueAt, inlinePaintFn] = new Function(`${body2}; return [valueAt, paint];`)();
  for (let i = 0; i < 200; i++) { const now = T('2026-11-25') + Math.random() * 400 * DAY; assert.equal(inlineValueAt(m, now), valueAt(m, now)); }
  const cell = { textContent: '1,000', parentElement: { querySelector: () => yr } }, yr = { textContent: '2026' }, tag = { textContent: 'Actual' };
  const el = { querySelector: (q) => (q === '[data-id="x"]' ? cell : null), querySelectorAll: () => [tag] };
  inlinePaintFn(el, { m: [{ ...m, id: 'x' }] }, T('2026-12-11'));
  assert.deepEqual([cell.textContent, tag.textContent, yr.textContent], ['1,100', 'Estimate now', '2026']);
  inlinePaintFn(el, { m: [{ ...m, id: 'x' }] }, T('2027-01-03'));
  assert.deepEqual([cell.textContent, yr.textContent], ['40', '2027']);
}

// Monthly metrics: 24 months, the same month a year earlier times the trend.
const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(Date.UTC(2024, 11 + i, 1)); return d.toISOString().slice(0, 7); });
assert.equal(months[0], '2024-12'); assert.equal(months[23], '2026-11');
const series = months.map((mo) => (mo < '2025-12' ? 300 : 330)); // 10% up year over year
const inp = { builtAt: '2026-12-16T20:33:07.499Z', months, monthly: { insp: series, oos: series.map((x) => x / 3), crash: series.map((x, i) => (i >= 22 ? 100 : x)) }, added: null };
const ins = monthlyEstimate(inp, { id: 'insp', lag: 0 });
assert.equal(ins.trend, 1.1);
assert.equal(ins.through, '2026-11-30');
assert.equal(ins.b, 330 * 11);                           // January to November 2026
assert.equal(ins.y, 2026);
assert.equal(ins.t, T('2026-12-01'));
assert.deepEqual(Object.keys(ins.pred), ['2026-12', '2027-01', '2027-02']); // up to 60 days after the data date
assert.equal(ins.pred['2026-12'], 363);                  // December 2025 (330) x trend 1.1
const crash = monthlyEstimate(inp, { id: 'crash', lag: 2 });
assert.equal(crash.through, '2026-09-30');               // the two months still being reported are left out
assert.equal(crash.b, 330 * 9);
assert.ok(crash.pred['2026-10'] && crash.pred['2026-11'] && crash.pred['2026-12']);
assert.equal(monthlyEstimate({ ...inp, monthly: null }, { id: 'insp', lag: 0 }), null);
assert.equal(monthlyEstimate({ ...inp, months: months.slice(0, 12), monthly: { insp: series.slice(0, 12) } }, { id: 'insp', lag: 0 }), null); // no year back

// New registrations: actual through the data date minus 3 days, rate over the 13 weeks before.
const added = {};
for (let d = T('2025-01-01'); d <= T('2026-12-16'); d += DAY) added[new Date(d).toISOString().slice(0, 10).replace(/-/g, '')] = 10;
added['20261215'] = 1; added['20261214'] = 4; // filled in late: not counted
const nc = newCoEstimate({ builtAt: '2026-12-16T20:33:07.499Z', added });
assert.equal(nc.through, '2026-12-13');
assert.equal(nc.b, 347 * 10);                            // January 1 to December 13 2026
assert.equal(nc.perDay, 10);
assert.equal(nc.t, T('2026-12-14'));
assert.equal(RATE_DAYS, 91);
// Anchored on January 1: the year to date is 0, not last year's total.
const nc0 = newCoEstimate({ builtAt: '2027-01-03T01:00:00Z', added });
assert.equal(nc0.y, 2027); assert.equal(nc0.b, 0); assert.equal(nc0.through, '2026-12-31');

// Checks: the earlier estimate against later data.
const prev = historyEstimates({ ...inp, added }, null);
assert.deepEqual(prev.metrics.map((x) => x.id), ['newCo', 'insp', 'oos', 'crash']);
assert.deepEqual(prev.checks, []);
// A week later the census shows 12 a day between Dec 14 and Dec 20 (the old estimate said 10).
const added2 = { ...added };
for (let d = T('2026-12-14'); d <= T('2026-12-23'); d += DAY) added2[new Date(d).toISOString().slice(0, 10).replace(/-/g, '')] = 12;
const later = { builtAt: '2026-12-23T20:00:00Z', months, monthly: inp.monthly, added: added2 };
let ch = checkEstimates(prev, later);
assert.deepEqual(ch, [{ id: 'newCo', from: '2026-12-14', to: '2026-12-20', est: 70, act: 84, made: '2026-12-16' }]); // no month complete yet
assert.equal(offBy(ch[0]), 0.2);
assert.equal(offText(ch[0]), '20.0% more than estimated');
assert.equal(periodText(ch[0], (ym) => ym), 'Dec 14 to Dec 20, 2026');
// A month later the window has December: inspections and out-of-service months are checked, crashes not yet.
const months3 = [...months.slice(1), '2026-12'];
const jan = { builtAt: '2027-01-02T00:30:00Z', months: months3, monthly: { insp: [...series.slice(1), 350], oos: [...series.slice(1).map((x) => x / 3), 100], crash: [...series.slice(1), 90] }, added: added2 };
ch = checkEstimates(prev, jan);
const dec = ch.find((c) => c.id === 'insp');
assert.deepEqual(dec, { id: 'insp', from: '2026-12-01', to: '2026-12-31', est: prev.metrics[1].pred['2026-12'], act: 350, made: '2026-12-16' });
assert.equal(prev.metrics[1].pred['2026-12'], 363);       // December 2025 (330) x trend 1.1
assert.ok(ch.some((c) => c.id === 'crash' && c.from === '2026-10-01'));   // October is out of the lag now
assert.ok(!ch.some((c) => c.id === 'crash' && c.from === '2026-12-01'));  // December still being reported
assert.equal(periodText(dec, (ym) => `M${ym}`), 'M2026-12');
assert.equal(periodText({ from: '2026-12-13', to: '2026-12-13' }, (ym) => ym), 'Dec 13, 2026');
assert.equal(periodText({ from: '2026-12-27', to: '2027-01-02' }, (ym) => ym), 'Dec 27, 2026 to Jan 2, 2027');
// Merging: one check per counter and period, the latest estimate wins; latestChecks picks the newest period.
const merged = mergeChecks([{ ...dec, made: '2026-12-09', est: 1 }, dec]);
assert.equal(merged.length, 1); assert.equal(merged[0].made, '2026-12-16');
assert.equal(latestChecks([...ch, { id: 'insp', from: '2026-11-01', to: '2026-11-30', est: 1, act: 1, made: '2026-12-01' }]).insp.to, '2026-12-31');

// Same inputs, same output (history files must not change on a re-run).
assert.equal(JSON.stringify(historyEstimates(later, prev)), JSON.stringify(historyEstimates(later, prev)));

// The page markup: actual numbers in the static HTML, honest labels, the spec for the browser, no check line without a check.
const metrics = makeEstimates({ ...inp, added });
const spec = browserSpec(metrics, 'December 16, 2026', 'Source: FMCSA data, as of December 16, 2026.');
const nf = new Intl.NumberFormat('en-US');
const h = { esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'), int: (n) => nf.format(n), longDate: (d) => d, monthYear: (ym) => ym, src: spec.src };
let html = liveBand(metrics, [], spec, h);
assert.match(html, /<b>Actual<\/b><\/div><div class="note">Actual through 2026-12-13: 3,470\.<\/div>/);
assert.match(html, /data-id="newCo">3,470</);
assert.match(html, /ticking at the recent rate/);
assert.match(html, /Source: FMCSA data, as of December 16, 2026\./);
assert.match(html, /Crash reports do not show who was at fault\./);
assert.ok(!html.includes('lc-c'));
html = liveBand(metrics, ch, spec, h);
assert.match(html, /we estimated 363 on 2026-12-16; FMCSA data shows 350 \(3\.6% fewer than estimated\)/);
assert.equal(accuracyHtml([], h), '');
assert.match(accuracyHtml(ch, h), /<table class="t"><caption class="sr-only">Past estimates against FMCSA data<\/caption>/);
assert.ok(!/[–—]/.test(html + accuracyHtml(ch, h)), 'no dashes');

// estimateInputs on a tiny data folder: monthly sums over places and the added-date histogram from shards.
const dir = mkdtempSync(path.join(tmpdir(), 'est-'));
try {
  mkdirSync(path.join(dir, 'states')); mkdirSync(path.join(dir, 'carriers'));
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ builtAt: '2026-12-16T20:33:07.499Z', layout: 2, window: { months }, states: [{ st: 'VT' }, { st: 'DE' }] }));
  for (const st of ['VT', 'DE']) writeFileSync(path.join(dir, 'states', `${st}.json`), JSON.stringify({ st, monthly: months.map(() => ({ n: 2, oos: 1, crashes: 1 })) }));
  const rec = (added) => { const r = CARRIER_FIELDS.map(() => 0); r[CARRIER_FIELDS.indexOf('added')] = added; return r; };
  writeFileSync(path.join(dir, 'carriers', '0.json'), JSON.stringify({ 1: rec('20261201'), 2: rec('20261201'), 3: rec('20240105') }));
  const got = estimateInputs(dir, CARRIER_FIELDS);
  assert.deepEqual(got.monthly.insp, months.map(() => 4));
  assert.deepEqual(got.added, { 20261201: 2 });               // only from January 1 of the year before
  assert.equal(MONTHLY.length, 3);
} finally { rmSync(dir, { recursive: true, force: true }); }

console.log('estimates tests passed');
