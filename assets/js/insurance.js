// Insurance filings and their last 24 months (ROADMAP #18), for the company view, the job-offer check, the
// broker check (with authority grant dates), the quick lookup pop-up and compare (the last two through
// insuranceBrief/insuranceCounts).
// Loaded only when its card comes near the screen, with its data file (datalayout-insurance.js), so the
// first view of either page is not heavier. Facts only: how and when a filing ended, never why, never a
// verdict about the company.
import { getJSON, esc, int, date, plural, track } from './core.js';
import { insurancePath, insuranceFromFile, INS_REASONS } from './datalayout-insurance.js';
import { sourceText } from './source.js';
import { MOTUS_TYPES } from './carriercodec.js';
import { typeShort } from './revoked-week.js';

const TYPE = { liability: 'Liability (BIPD)', cargo: 'Cargo', bond: 'Surety bond', trust: 'Trust fund', other: 'Other filing' };
const ENDED = { cancel: 'Cancelled', replaced: 'Replaced by a new filing', namechange: 'Ended with a name change', other: 'Ended, no reason given' };
const AHEAD = { cancel: 'cancellation', replaced: 'replacement', namechange: 'name change', other: 'end' };
const UNLISTED = { cancel: ['cancelled', 'cancelled'], replaced: ['replaced', 'replaced'], namechange: ['name change', 'name changes'], other: ['no reason given', 'no reason given'] };

/** The carrier's record ({ asOf, since, src, dockets }), or null when this release has no insurance files. */
export async function loadInsurance(dot, meta) {
  const p = insurancePath(dot, meta);
  return p ? insuranceFromFile(await getJSON(p), dot) : null;
}

const money = (n) => (n > 0 ? `$${int(n)}` : '');
const what = (p) => [TYPE[p.type] || TYPE.other, p.excess ? 'excess layer' : '', money(p.amount)].filter(Boolean).join(', ');
const insurer = (p) => (p.insurer ? esc(p.insurer) : 'insurer not given');

/** Totals over every docket: past ended filings by reason, and filings whose end date is still ahead. */
export function insuranceTotals(rec) {
  const counts = Object.fromEntries(INS_REASONS.map((r) => [r, 0]));
  const ahead = [];
  for (const d of rec.dockets) {
    for (const r of INS_REASONS) counts[r] += d.counts[r] || 0;
    for (const e of d.ev) if (e.end > rec.asOf) ahead.push({ ...e, docket: d.docket });
  }
  return { counts, ahead, onFile: rec.dockets.reduce((a, d) => a + d.cur.length, 0) };
}

/** The factual summary: "3 insurance cancellations in the last 24 months (Dec 16, 2024 to Dec 16, 2026)." and so on. */
export function insuranceSummary(rec) {
  const t = insuranceTotals(rec);
  const span = `(${date(rec.since)} to ${date(rec.asOf)})`;
  const parts = [`<b>${t.counts.cancel ? plural(t.counts.cancel, 'insurance cancellation') : 'No insurance cancellations'}</b> in the last 24 months ${span}.`];
  if (t.counts.replaced) parts.push(`${plural(t.counts.replaced, 'filing')} replaced by a new filing.`);
  if (t.counts.namechange) parts.push(`${plural(t.counts.namechange, 'filing')} ended with a name change.`);
  if (t.counts.other) parts.push(`${plural(t.counts.other, 'filing')} ended with no reason given.`);
  for (const e of t.ahead) parts.push(`A ${AHEAD[e.reason] || AHEAD.other} of the ${esc(TYPE[e.type] || TYPE.other)} filing on ${esc(e.docket || 'this number')} takes effect ${date(e.end)}.`);
  return parts.join(' ');
}

// Visible source line: just "FMCSA data" and the date (owner, 2026-12-16); the two Motus files are named on /about/#insurance.
function sourceLine(rec, saferUrl) {
  return `${esc(sourceText(date(rec.asOf)))} FMCSA labels its insurance history a validation copy, not an official production publication. The records do not say who ended a filing or why. Filings change daily: check the <a href="${saferUrl}">live SAFER record</a>.`;
}

/** A docket's grant dates (AuthHist), optionally only the types matching test: [{ type, short, date }]. */
export function grantsOf(d, test = null) {
  return (d.granted || []).filter((g) => !test || test.test(g.type))
    .map((g) => { const i = MOTUS_TYPES.indexOf(g.type); return { ...g, short: typeShort(i >= 0 ? i : g.type) }; });
}
const grantBlock = (d) => {
  const g = grantsOf(d);
  return g.length ? `<h3>Authority granted</h3><dl class="facts">${g.map((x) => `<dt>${date(x.date)}</dt><dd>${esc(x.short)}</dd>`).join('')}</dl>` : '';
};

function docketBlock(d, rec, compact) {
  const onFile = d.cur.length
    ? `<dl class="facts">${d.cur.map((p) => `<dt>${p.eff ? `${p.eff > rec.asOf ? 'Starts' : 'Since'} ${date(p.eff)}` : 'On file'}</dt><dd>${esc(what(p))}<br><small>${insurer(p)}</small></dd>`).join('')}</dl>`
    : '<p class="nodata">No insurance filing on file for this number.</p>';
  if (compact) return `<h3>${esc(d.docket || 'No docket number')}: on file</h3>${onFile}`;
  const past = d.ev.filter((e) => e.end <= rec.asOf);
  const unlisted = INS_REASONS.map((r) => [r, (d.counts[r] || 0) - past.filter((e) => e.reason === r).length]).filter(([, n]) => n > 0);
  const ended = d.ev.length
    ? `<dl class="facts">${d.ev.map((e) => `<dt>${e.end > rec.asOf ? `Ends ${date(e.end)}` : date(e.end)}</dt><dd>${esc(ENDED[e.reason] || ENDED.other)}: ${esc(what(e))}<br><small>${insurer(e)}${e.eff ? `, in effect since ${date(e.eff)}` : ''}</small></dd>`).join('')}</dl>`
      + (unlisted.length ? `<p class="muted">Also ended in these 24 months, not listed: ${unlisted.map(([r, n]) => `${int(n)} ${UNLISTED[r][n === 1 ? 0 : 1]}`).join(', ')}.</p>` : '')
    : '<p class="nodata">No filing ended in the last 24 months.</p>';
  return `<h3>${esc(d.docket || 'No docket number')}</h3>${grantBlock(d)}<h3>On file</h3>${onFile}<h3>Ended in the last 24 months</h3>${ended}`;
}

/** Per record: filings on file, past ended filings by reason, filings ending after the data date (compare). */
export function insuranceCounts(rec) {
  const t = insuranceTotals(rec);
  return { onFile: t.onFile, ...t.counts, ahead: t.ahead.length };
}

/**
 * Compare's "Insurance filings" card: both sides' counts as rows [label, A, B]; card(rows, note) is
 * compare.js's own table markup. live() is false once compare has redrawn, so a slow load writes nothing.
 */
export async function compareInsurance(slot, sides, meta, card, live) {
  const recs = await Promise.all(sides.map((c) => (c?.auth?.length ? loadInsurance(c.dot, meta).catch(() => null) : null)));
  if (!live() || !slot.isConnected) return;
  const any = recs.find(Boolean);
  if (!any) { slot.remove(); return; }
  const counts = recs.map((r) => (r ? insuranceCounts(r) : null));
  const sub = (t) => `<small class="cell-note">${t}</small>`;
  const cell = (fn) => sides.map((c, k) => (!c ? '<span class="muted">n/a</span>' : !c.auth?.length ? '<span class="muted">No MC authority on file</span>'
    : counts[k] ? fn(counts[k]) : '<span class="muted">Not in this data release</span>'));
  const rows = [
    ['Filings on file now', ...cell((n) => int(n.onFile))],
    ['Insurance cancellations', ...cell((n) => `${int(n.cancel)}${sub('last 24 months')}`)],
    ['Replaced by a new filing', ...cell((n) => int(n.replaced))],
    ['Other ended filings', ...cell((n) => `${int(n.namechange + n.other)}${sub('name change or no reason given')}`)],
    ['End date still ahead', ...cell((n) => (n.ahead ? `${int(n.ahead)}${sub(`announced, after ${date(any.asOf)}`)}` : '0'))],
  ];
  const note = `${esc(sourceText(date(any.asOf)))} Last 24 months: ${date(any.since)} to ${date(any.asOf)}. FMCSA labels its insurance history a validation copy, not an official production publication, and the records do not say who ended a filing or why. Each company's full report lists every filing with its insurer and dates.`;
  slot.innerHTML = card(rows, note);
  slot.classList.remove('pending');
  slot.removeAttribute('aria-busy');
  track('company_insurance_view', { via: 'compare', a: sides[0]?.dot ?? null, b: sides[1]?.dot ?? null });
}

/**
 * The quick lookup pop-up's short form: the summary sentence, what is on file, the source line and a link
 * to the full report's card. Removes the slot when the release has no insurance files.
 */
export async function insuranceBrief(slot, c, meta, via = 'lookup') {
  let rec = null;
  try { rec = await loadInsurance(c.dot, meta); } catch (err) { console.info('insurance not available:', err?.message); }
  if (!rec) { slot.remove(); return null; }
  const t = insuranceTotals(rec);
  const body = rec.dockets.length
    ? `${insuranceSummary(rec)} ${t.onFile ? `${plural(t.onFile, 'filing')} on file now.` : 'No filing on file now.'}`
    : `No insurance filing on file, and none ended in the last 24 months (${date(rec.since)} to ${date(rec.asOf)}).`;
  slot.innerHTML = `<h4>Insurance filings</h4><p>${body}</p><p class="src">${esc(sourceText(date(rec.asOf)))} <a rel="nofollow" data-full href="/carrier/?dot=${c.dot}">Every filing, with dates, on the full report</a></p>`;
  slot.hidden = false;
  track('company_insurance_view', { dot: c.dot, via, dockets: rec.dockets.length, cancellations: t.counts.cancel });
  return rec;
}

/**
 * Fill slot (a <section class="card">) with the carrier's insurance. compact: the job-offer check's short
 * form (summary and filings on file, link to the full report). Removes the slot when this release has no
 * insurance files or the file cannot be loaded.
 */
export async function renderInsurance(slot, c, meta, { saferUrl, compact = false } = {}) {
  let rec;
  try { rec = await loadInsurance(c.dot, meta); } catch (err) { console.info('insurance not available:', err?.message); }
  if (!rec) { slot.remove(); return null; }
  const head = `<h2>Insurance filings <small><a class="learn" href="/learn/operating-authority/">What is this?</a></small></h2>`;
  const body = rec.dockets.length
    ? `<p>${insuranceSummary(rec)}</p>${rec.dockets.map((d) => docketBlock(d, rec, compact)).join('<hr>')}`
    : `<p class="nodata">No insurance filing on file, and none ended in the last 24 months (${date(rec.since)} to ${date(rec.asOf)}), in FMCSA's Motus insurance files.</p>`;
  const more = compact && rec.dockets.some((d) => d.ev.length) ? `<p><a rel="nofollow" data-full href="/carrier/?dot=${c.dot}">Every ended filing, with dates, on the full company report</a></p>` : '';
  slot.innerHTML = `${head}${body}${more}<p class="src">${sourceLine(rec, saferUrl)}</p>`;
  slot.classList.remove('pending');
  return rec;
}

/**
 * Entry point for the company view (#insurance), the job-offer check (#check-ins, compact) and the broker
 * check (#bc-ins, via 'broker'): render and record the view; resolves to the record (null when none). The
 * slot goes away on any failure.
 */
export function mount(slot, c, meta, saferUrl, compact = false, via = compact ? 'check' : 'company') {
  return renderInsurance(slot, c, meta, { saferUrl, compact }).then((rec) => {
    if (!rec) return null;
    track('company_insurance_view', { dot: c.dot, via, dockets: rec.dockets.length, cancellations: insuranceTotals(rec).counts.cancel });
    return rec;
  }).catch(() => { slot.remove(); return null; });
}
