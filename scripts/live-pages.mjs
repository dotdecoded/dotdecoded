// Live estimates on the pages (scripts/estimates.mjs has the math): the home band and the /about/#estimates
// accuracy table. Pure string builders; build-pages.mjs hands in its formatting helpers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS, offBy } from './estimates.mjs';

const LIVE_JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/js/live-count.js');
/** The text of a top-level function of a module (from "export function name(" to its closing "\n}"), without "export ". */
export function fnSource(src, name) {
  const i = src.indexOf(`export function ${name}(`);
  const j = src.indexOf('\n}\n', i);
  if (i < 0 || j < 0) throw new Error(`live-count.js: no top-level function ${name}`);
  return src.slice(i + 7, j + 2);
}
/** Drops layout whitespace from simple JS (newlines, spaces around punctuation), never inside quoted strings. */
export function squeeze(code) {
  return code.split(/('[^'\n]*'|`[^`]*`|"[^"\n]*")/).map((part, i) => (i % 2 ? part : part.replace(/\n\s*/g, '').replace(/\s*([=+\-*/<>!?:;,(){}[\]&|])\s*/g, '$1'))).join('');
}
/**
 * The inline script that runs right after the band's tiles, before the first paint: the same valueAt and paint
 * as assets/js/live-count.js (copied as text, so the math cannot drift), writing the current estimate. The
 * module, loaded on idle, then keeps ticking from there. No-JS readers and crawlers keep the actual numbers.
 */
export function inlinePaint(src = fs.readFileSync(LIVE_JS, 'utf8')) {
  const fns = squeeze(`${fnSource(src, 'valueAt')}${fnSource(src, 'paint')}`);
  return `<script>(()=>{${fns}const e=document.getElementById('live-tiles');try{paint(e,JSON.parse(e.dataset.spec),Date.now())}catch(x){}})()</script>`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;
/** "December 2026" for a whole month, else "Dec 14 to Dec 23, 2026". */
export function periodText(c, longMonth) {
  const whole = c.from.endsWith('-01') && Number(c.to.slice(8, 10)) >= 28 && c.from.slice(0, 7) === c.to.slice(0, 7);
  if (whole) return longMonth(c.from.slice(0, 7));
  if (c.from === c.to) return `${short(c.from)}, ${c.from.slice(0, 4)}`;
  return `${short(c.from)}${c.from.slice(0, 4) !== c.to.slice(0, 4) ? `, ${c.from.slice(0, 4)}` : ''} to ${short(c.to)}, ${c.to.slice(0, 4)}`;
}
/** "4.3% more than estimated" / "within 0.1%". */
export function offText(c) {
  const o = offBy(c);
  if (o == null) return '';
  if (Math.abs(o) < 0.001) return 'within 0.1% of the estimate';
  return `${(Math.abs(o) * 100).toFixed(1)}% ${o > 0 ? 'more' : 'fewer'} than estimated`;
}
/** The newest check per metric: the latest period, then the latest estimate. */
export function latestChecks(checks) {
  const by = {};
  for (const c of checks) {
    const b = by[c.id];
    if (!b || c.to > b.to || (c.to === b.to && c.made > b.made)) by[c.id] = c;
  }
  return by;
}

/**
 * The home band. metrics: makeEstimates(); checks: every check known (merged); spec: browserSpec().
 * h: { esc, int, longDate, monthYear, src } (src: the sourceText line).
 */
export function liveBand(metrics, checks, spec, h) {
  if (!metrics.length) return '';
  const { esc, int, longDate, monthYear } = h;
  const last = latestChecks(checks);
  const tile = (m) => {
    const L = LABELS[m.id], c = last[m.id];
    const rate = m.id === 'newCo' ? `about ${int(Math.round(m.perDay))} a day (last 13 weeks)` : `about ${int(Math.round(m.perDay))} a day (${esc(MONTHS[new Date(m.r[0][0]).getUTCMonth()])} a year earlier, with the trend)`;
    const chk = c ? `<div class="note lc-c">${esc(periodText(c, monthYear))}: we estimated ${int(c.est)} on ${esc(longDate(c.made))}; FMCSA data shows ${int(c.act)} (${offText(c)}).</div>` : '';
    return `<div class="tile"><div class="label">${esc(L.label)}, <span class="lc-y">${m.y}</span></div><div class="value" data-id="${m.id}">${int(m.b)}</div><div class="note lc-s"><b>Actual</b></div><div class="note">Actual through ${esc(longDate(m.through))}: ${int(m.b)}.</div><div class="note">Rate: ${rate}.</div><div class="note">${esc(L.note)}</div>${chk}</div>`;
  };
  // Labels and notes are for the bar's compact line only (assets/live/estimates.json). (The escaping used to sit
  // after this comment on one line, so it never ran; the spec has no & or ' today, so the output is the same.)
  const json = JSON.stringify({ ...spec, m: spec.m.map(({ l, s, q, ...m }) => m) }).replace(/&/g, '&amp;').replace(/'/g, '&#39;');
  return `<section class="sec live" id="live"><h2>How many so far this year?</h2>
<p class="muted">Each number starts as the latest actual count in FMCSA data, then (with JavaScript on) moves forward in real time: an estimate, ticking at the recent rate, until new data shows the real figure.</p>
<div class="tiles lc" id="live-tiles" data-spec='${json}'>${metrics.map(tile).join('')}</div>${inlinePaint()}
<p class="muted">How we estimate, and how close past estimates were: <a href="/about/#estimates">live estimates method</a>.</p>
<p class="src">${esc(h.src)}</p>
<script type="module">const e=document.getElementById('live-tiles');const go=()=>import('/assets/js/live-count.js').then((m)=>m.mountLiveCounters(e));'IntersectionObserver' in window?new IntersectionObserver((x,o)=>{if(x.some((i)=>i.isIntersecting)){o.disconnect();go()}}).observe(e):go()</script></section>`;
}

/** The /about/#estimates table: every checked estimate, newest first (empty string when none). */
export function accuracyHtml(checks, h) {
  const { esc, int, longDate, monthYear } = h;
  if (!checks.length) return '';
  const rows = [...checks].sort((a, b) => b.to.localeCompare(a.to) || a.id.localeCompare(b.id)).slice(0, 60);
  const o = (c) => { const x = offBy(c); return x == null ? 'n/a' : `${x > 0 ? '+' : x < 0 ? '-' : ''}${(Math.abs(x) * 100).toFixed(1)}%`; };
  return `<div class="tbl"><div class="table-wrap"><table class="t"><caption class="sr-only">Past estimates against FMCSA data</caption><thead><tr><th class="l">Counter</th><th class="l">Period</th><th>Estimated</th><th>FMCSA data</th><th>Off by</th><th class="l">Estimated on</th></tr></thead><tbody>
${rows.map((c) => `<tr><td class="name">${esc(LABELS[c.id].short)}</td><td class="l" data-sort-value="${c.to.replace(/-/g, '')}">${esc(periodText(c, monthYear))}</td><td>${int(c.est)}</td><td>${int(c.act)}</td><td>${o(c)}</td><td class="l" data-sort-value="${c.made.replace(/-/g, '')}">${esc(longDate(c.made))}</td></tr>`).join('\n')}
</tbody></table></div></div><p class="src">${esc(h.src)} Crash reports do not show who was at fault.</p>`;
}
