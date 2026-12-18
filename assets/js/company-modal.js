// Company pop-up and company summary (owner decision 2026-12-16: no single-company pages; company facts open
// in a pop-up). core.js loads this module on the first click on a company link (/carrier/?dot=N) or when a page
// opens with #dot=N; lookup.js uses companyCard() for the quick lookup's result, so the two never differ. Pages
// where nobody opens either never download it, nor the carrier file behind it. One module, not two, to keep the
// import map every page carries short.
// The pop-up is a native modal <dialog>: the rest of the page is inert (focus stays inside), Esc and the close
// button close it, and it adds a history entry with #dot=N so Back closes it and the address can be shared. The
// hash is never indexed (fragments are not separate pages, and /carrier/ itself is noindex). The full view stays
// /carrier/?dot=N: links marked data-full open it (core.js leaves them alone).
import { $, esc, date, carrierName, nice, plural, pct, int, asset, getCarrier, getMeta, track } from './core.js';
import { oosVerdict, RATING } from './safety.js';
import { authoritySummary, isActive, entryStatus } from './authority.js';
import { motusKind } from './carriercodec.js';
import { carrierBadge, BADGE_LINE } from './badge-rule.js';
import { sourceText } from './source.js';
import { isSaved, isFull, toggleSaved, storageWorks, snapOf, MAX } from './saved-store.js';
import './edge-act.js'; // its modal lock: the page behind the pop-up stays still

// ---------------------------------------------------------------- the summary (also the quick lookup's result)

/** company-modal.css, added once when this module loads; resolves when it is in (or failed), so a card never shows unstyled. */
export const cardCss = new Promise((done) => {
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: asset('/assets/css/company-modal.css') });
  l.onload = l.onerror = done;
  document.head.append(l);
});

export const saferUrl = (dot) => `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${dot}`;

/** The badge line: the pill, the honest wording and the rule's link. '' when not qualified. */
export const badgeLine = (c, meta) => (carrierBadge(c, meta)
  ? `<p class="sb-line">${BADGE_LINE}</p>` : '');

/** One rate cell: the rate, then the national figure it is compared with. */
function rateBox(v, label, national) {
  const vs = v.rate == null ? v.word : `${v.rate <= national ? 'At or below' : 'Above'} national ${pct(national)}`;
  return `<div><b>${v.rate == null ? 'n/a' : pct(v.rate)}</b><span>${label}</span><small>${esc(vs)}</small></div>`;
}

/** Operating authority in one line, facts only (the same summary the company view and check use). */
function authorityLine(c) {
  if (!c.auth?.length) return /AUTHORIZED FOR HIRE/.test(c.cls || '') ? 'No MC authority on file.' : 'No MC authority on file (private and intrastate companies usually need none).';
  const s = authoritySummary(c);
  const dockets = c.auth.filter(isActive).map((a) => a.docket);
  let t = s.active ? `Active${s.brokerOnly ? ` as ${s.brokerOnly}` : ''} (${dockets.slice(0, 3).join(', ')}).`
    : s.pending ? 'Application pending, nothing active yet.' : s.withdrawn ? 'Application withdrawn, nothing active.' : 'None active.';
  if (s.suspended.length) t += ` Suspension notice served, takes effect ${date(s.suspended[0].susp.effective)}.`;
  return t;
}

// ---------------------------------------------------------------- top of the card: numbers, authority age, last inspection
// Owner batch 1 (2026-12-18, ideas PDF sections 37, 38, 31). Facts with dates only: the browser counts the
// days, so the lines stay right between weekly builds; colours are light hints by age, never a verdict.

const DAY = 864e5;
const utc = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8));
/** Whole days from a YYYYMMDD date to today (the visitor's calendar day). */
export const daysSince = (ymd, now = new Date()) => Math.max(0, Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - utc(ymd)) / DAY));
/** 47 -> "47 days", 200 -> "6 months", 900 -> "2 years". */
export function span(days) {
  if (days < 90) return plural(days, 'day');
  if (days < 730) return plural(Math.floor(days / 30.44), 'month');
  return plural(Math.floor(days / 365.25), 'year');
}
/** "3 days ago", "about 4 weeks ago", "about 5 months ago". */
export function ago(days) {
  if (days < 1) return 'today';
  if (days < 14) return `${plural(days, 'day')} ago`;
  if (days < 63) return `about ${plural(Math.round(days / 7), 'week')} ago`;
  if (days < 730) return `about ${plural(Math.round(days / 30.44), 'month')} ago`;
  return `about ${plural(Math.round(days / 365.25), 'year')} ago`;
}
/** Light colour hint class by age: under 90 days, 90 days to 6 months, older. */
export const ageClass = (days) => (days < 90 ? 'age-new' : days < 183 ? 'age-mid' : 'age-old');

const STATUS_WORD = { active: 'active', pending: 'application pending', withdrawn: 'withdrawn', inactive: 'not active' };
const docketText = (d) => String(d || '').replace(/^([A-Z]+)-?(\d+)$/i, '$1 $2');
const copyBtn = (value, what) => `<button type="button" class="co-copy" data-copy="${esc(value)}" data-kind="${what === 'USDOT' ? 'dot' : 'mc'}" aria-label="Copy ${what} number ${esc(value)}">Copy</button>`;

/** USDOT and the active docket with copy buttons; other dockets on the same USDOT in one line. */
export function idsBlock(c) {
  const list = c.auth || [];
  const main = list.find(isActive) || list[0];
  const others = list.filter((a) => a !== main);
  const mc = main ? docketText(main.docket) : '';
  const [pre, num] = mc.split(' ');
  return `<div class="co-ids">
      <span class="co-id">USDOT <b>${c.dot}</b> ${copyBtn(String(c.dot), 'USDOT')}</span>
      ${main && num ? `<span class="co-id">${esc(pre)} <b>${esc(num)}</b>${isActive(main) ? '' : ` <small>(${STATUS_WORD[entryStatus(main)]})</small>`} ${copyBtn(main.docket, pre)}</span>` : ''}
      <span class="sr-only" role="status"></span>
    </div>
    ${others.length ? `<p class="co-more">Also on this USDOT number: ${others.map((a) => `${esc(docketText(a.docket))} (${STATUS_WORD[entryStatus(a)]})`).join(', ')}.</p>` : ''}`;
}

/**
 * The authority age line before insurance loads: the no-authority text, or a holder that fillAge() completes
 * once the insurance file (which carries the grant dates) is in.
 */
function ageBlock(c, built) {
  if (!(c.auth || []).some(isActive)) {
    return `<p class="co-age age-none"><b>No active operating authority in our data</b> (as of ${built}). <a href="${saferUrl(c.dot)}">Check live on FMCSA</a>. <small>Private carriers (hauling their own goods) and intrastate-only carriers may not need one.</small></p>`;
  }
  return `<p class="co-age" data-age><b>Operating authority active</b> (as of ${built}).</p>`;
}

/** The authority's grant data as { since, first, again, reinstated, docket } for the longest running active authority, or null. */
export function activeSince(c, rec) {
  const live = (c.auth || []).filter(isActive);
  const picks = [];
  for (const a of live) {
    const d = rec?.dockets?.find((x) => x.docket === a.docket);
    if (!d?.granted?.length) continue;
    const types = (a.ops || []).filter((o) => o.status === 'Active').map((o) => o.type);
    for (const g of d.granted) {
      if (types.length && !types.includes(g.type)) continue;
      picks.push({ docket: a.docket, kind: motusKind(g.type), carrier: motusKind(g.type) === 'carrier', first: g.date, again: rec.re ? g.again || '' : '', reinstated: !!g.reinstated, since: rec.re && g.again ? g.again : g.date });
    }
  }
  // A company with active motor carrier authority is dated by that authority only (an old broker grant beside a
  // carrier authority with no date would read as the company's age); otherwise by its broker or forwarder authority.
  const carrierLive = live.some((a) => (a.ops || []).some((o) => o.status === 'Active' && motusKind(o.type) === 'carrier'));
  const pool = carrierLive ? picks.filter((p) => p.carrier) : picks;
  if (!pool.length) return null;
  return pool.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0))[0];
}

const KIND_WORD = { carrier: 'Authority', broker: 'Broker authority', forwarder: 'Freight forwarder authority' };

/** The authority age line's text (HTML) for activeSince()'s pick; rec.re says reinstatements are in the file. */
export function ageText(g, re, built, now = new Date()) {
  const days = daysSince(g.since, now);
  const yr = g.first.slice(0, 4);
  const on = `${esc(docketText(g.docket))}`;
  const what = KIND_WORD[g.kind] || 'Authority';
  const head = re
    ? `<b>${what} active ${span(days)}</b> (${g.again ? `${g.reinstated ? 'reinstated' : 'granted again'} ${date(g.since)}; first granted ${yr}` : `granted ${date(g.since)}`}, ${on})`
    : `<b>${what} granted ${days < 1 ? 'today' : `${span(days)} ago`}</b> (${date(g.since)}, ${on})`;
  return { days, html: `${head}. <small>Status as of ${built}.</small>` };
}

/** Complete the authority age line once the insurance record (grant dates) is in; rec null: not in our data. */
export function fillAge(root, c, meta, rec) {
  const el = root.querySelector('[data-age]');
  if (!el) return;
  const built = date(meta.builtAt.slice(0, 10));
  const g = rec && activeSince(c, rec);
  if (!g) { el.innerHTML = `<b>Operating authority active</b> (as of ${built}). <small>When it was granted is not in our data; FMCSA's history lacks it for some older authorities.</small>`; return; }
  const t = ageText(g, !!rec.re, built);
  el.innerHTML = t.html;
  el.classList.add(ageClass(t.days));
}

/** "Last roadside inspection: Nov 18, 2026 (about 4 weeks ago)." with the date the inspection data runs to. */
export function seenLine(c, meta) {
  const last = c.insp?.last, through = meta.window?.end;
  const tail = through ? ` <small>Inspection data through ${date(through)}.</small>` : '';
  return last
    ? `<p class="co-seen">Last roadside inspection: <b>${date(last)}</b> (${ago(daysSince(String(last)))}).${tail}</p>`
    : `<p class="co-seen">No roadside inspections in our data (last 24 months).${tail}</p>`;
}

/** Copy buttons (USDOT, MC): one listener for every card, the pop-up's and the quick lookup's. */
async function copyText(btn) {
  const v = btn.dataset.copy;
  let ok = false;
  try { await navigator.clipboard.writeText(v); ok = true; } catch {
    // No clipboard API (old browser, http): copy from a hidden field inside the dialog (the page behind is inert).
    const ta = Object.assign(document.createElement('textarea'), { value: v, readOnly: true, className: 'sr-only' });
    btn.parentNode.append(ta);
    try { ta.select(); ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  const status = btn.closest('.co-ids')?.querySelector('[role="status"]');
  if (ok) {
    btn.textContent = 'Copied';
    if (status) status.textContent = `Copied ${v}`;
    clearTimeout(btn.t);
    btn.t = setTimeout(() => { btn.textContent = 'Copy'; }, 2000);
  } else {
    // Select the number so a long press or Ctrl+C copies it.
    const b = btn.previousElementSibling?.tagName === 'B' ? btn.previousElementSibling : btn.parentNode.querySelector('b');
    if (b) getSelection().selectAllChildren(b);
    if (status) status.textContent = 'Could not copy automatically: the number is selected, copy it yourself.';
  }
  const ctx = window.dataLayer?.find?.((e) => e?.event === 'dd_page') || {};
  track('id_copy', { kind: btn.dataset.kind, ok, via: btn.closest('.co-modal') ? 'modal' : 'lookup', dot: Number(btn.closest('.mini')?.dataset.dot) || null, page_kind: ctx.page_kind });
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('.co-copy'); if (b) copyText(b); });

/**
 * The summary as HTML. opts.h: heading tag ('h3' in the lookup, 'h2' in the pop-up), opts.id: the heading's id.
 * Insurance fills the .mini-ins slot later (mountInsurance), only for a company with a docket.
 */
export function companyCard(c, meta, { h = 'h3', id = '' } = {}) {
  const i = c.insp || {}, k = c.crash, nat = meta.national;
  const v = oosVerdict(i.vo, i.vi, nat.vehicleOosRate);
  const d = oosVerdict(i.do, i.di, nat.driverOosRate);
  const rating = RATING[c.rating];
  const alerts = [
    c.oos && `<div class="alert bad"><strong>Ordered out of service</strong>${esc(c.oos.reason || 'No reason given')} (${date(c.oos.date)})</div>`,
    c.rating === 'U' && `<div class="alert bad"><strong>Unsatisfactory safety rating</strong>Rated on ${date(c.ratingDate)}.</div>`,
  ].filter(Boolean).join('');
  const built = date(meta.builtAt.slice(0, 10));
  return `<div class="mini" data-dot="${c.dot}">
    ${alerts}
    <${h}${id ? ` id="${id}"` : ''}>${esc(carrierName(c))}</${h}>
    ${c.dba ? `<div class="muted">Legal name ${esc(nice(c.name))}</div>` : ''}
    <div class="muted">${esc(nice(c.city))}, ${esc(c.st)} · ${plural(c.pu || 0, 'truck')}, ${plural(c.drv || 0, 'driver')} (self-reported)</div>
    ${idsBlock(c)}
    ${ageBlock(c, built)}
    ${seenLine(c, meta)}
    ${badgeLine(c, meta)}
    <div class="mini-stats">
      <div><b>${int(i.n || 0)}</b><span>Inspections (24 mo)</span></div>
      ${rateBox(v, 'Vehicle out of service', nat.vehicleOosRate)}
      ${rateBox(d, 'Driver out of service', nat.driverOosRate)}
      <div><b>${int(k?.n || 0)}</b><span>Crashes (24 mo)</span><small>${k?.killed ? `${plural(k.killed, 'death')}; ` : ''}fault not shown</small></div>
    </div>
    <dl class="mini-facts">
      <dt>Operating authority</dt><dd>${esc(authorityLine(c))}</dd>
      <dt>Safety rating</dt><dd>${rating ? `${rating.word} (${date(c.ratingDate)})` : 'Not rated (most companies are not)'}</dd>
    </dl>
    ${c.auth?.length && meta.insShards ? '<div class="mini-ins" hidden></div>' : ''}
    <p class="mini-links">${watchBtn(c, meta)}<a class="btn" rel="nofollow" data-full href="/carrier/?dot=${c.dot}">Full report</a> <a href="${saferUrl(c.dot)}">Live SAFER record</a></p>
    <p class="co-watch-msg" role="status"></p>
    <p class="src">${esc(sourceText(built))} Crash reports do not show fault. Rates need 5+ inspections.</p>
  </div>`;
}

// ---------------------------------------------------------------- Watch (the watchlist on /saved/, saved-store.js)
// The button stores the company and a snapshot of its key facts in this browser; /saved/ lists what changed later.
const seenCards = new Map(); // dot -> { c, meta, grant } of the cards shown, for the snapshot
const watchLabel = (on) => `<span aria-hidden="true">${on ? '★' : '☆'}</span> ${on ? 'Watching' : 'Watch'}`;
function watchBtn(c, meta) {
  if (!storageWorks()) return '';
  seenCards.set(c.dot, { c, meta, grant: undefined });
  const on = isSaved(c.dot);
  return `<button type="button" class="btn secondary co-watch" data-dot="${c.dot}" aria-pressed="${on}">${watchLabel(on)}</button> `;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('.co-watch');
  if (!b) return;
  const dot = Number(b.dataset.dot), card = seenCards.get(dot);
  const msg = b.closest('.mini')?.querySelector('.co-watch-msg');
  const via = b.closest('.co-modal') ? 'modal' : 'lookup';
  if (!isSaved(dot) && isFull()) {
    if (msg) msg.innerHTML = `Your list is full (${MAX} companies). <a href="/saved/">Remove some on the saved page</a> to add others.`;
    track('watch_add', { dot, ok: false, via });
    return;
  }
  const on = toggleSaved(dot, card ? snapOf(card.c, card.meta, card.grant) : undefined);
  b.setAttribute('aria-pressed', String(on));
  b.innerHTML = watchLabel(on);
  if (msg) msg.innerHTML = on ? 'Saved on this device. <a href="/saved/">My saved companies</a> shows what changes in the weekly data.' : 'Removed from your saved companies.';
  track(on ? 'watch_add' : 'watch_remove', { dot, ok: true, via });
});

/**
 * Insurance short form (#18) and the authority age line, whose grant dates ride in the same file: module and
 * data file load only now, after a company was shown.
 */
export function mountInsurance(root, c, meta, via) {
  const ins = root.querySelector('.mini-ins');
  if (!ins) { fillAge(root, c, meta, null); return; }
  import('./insurance.js').then((m) => m.insuranceBrief(ins, c, meta, via))
    .then((rec) => {
      fillAge(root, c, meta, rec);
      const card = seenCards.get(c.dot);
      if (card && rec) card.grant = activeSince(c, rec) || undefined; // the grant date for a Watch snapshot
    }, () => { ins.remove(); fillAge(root, c, meta, null); });
}

// ---------------------------------------------------------------- the pop-up

let dlg = null, body = null, opener = null, current = 0, fromPop = false, seq = 0;
const HASH = /^#dot=(\d{1,8})$/;
const bare = () => location.pathname + location.search;

function build() {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog class="lookup co-modal" aria-labelledby="co-title">
      <header><p class="co-kicker" aria-hidden="true">Company summary</p><button class="close" type="button" aria-label="Close" autofocus>×</button></header>
      <div class="co-body" aria-live="polite"></div>
    </dialog>`);
  dlg = $('dialog.co-modal');
  body = $('.co-body', dlg);
  $('.close', dlg).addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // backdrop
  dlg.addEventListener('close', () => {
    current = 0;
    // Closed by the button, Esc or the backdrop: drop the history entry we added (Back is then the page itself).
    if (!fromPop && HASH.test(location.hash)) {
      if (history.state?.ddCompany) history.back();
      else history.replaceState(history.state, '', bare());
    }
    fromPop = false;
    if (opener?.isConnected) opener.focus();
    opener = null;
  });
  addEventListener('popstate', () => {
    const m = HASH.exec(location.hash);
    if (m && Number(m[1]) !== current) show(Number(m[1]), 'history');
    else if (!m && dlg.open) { fromPop = true; dlg.close(); }
  });
}

async function show(dot, via) {
  if (!dlg) build();
  current = dot;
  const n = ++seq;
  body.innerHTML = `<h2 id="co-title" class="sr-only">USDOT ${dot}</h2><p class="loading">Loading…</p>`;
  if (!dlg.open) dlg.showModal();
  try {
    const [meta, c] = await Promise.all([getMeta(), getCarrier(dot), cardCss]);
    if (n !== seq) return; // another company was opened meanwhile
    const ctx = window.dataLayer?.find?.((e) => e?.event === 'dd_page') || {}; // the page's context, as core.js sent it
    track('company_modal_open', { dot, found: !!c, via, page_kind: ctx.page_kind, page_st: ctx.page_st });
    if (!c) {
      body.innerHTML = `<h2 id="co-title">USDOT ${dot}</h2><p>No active company with this number in our data. <a href="https://safer.fmcsa.dot.gov/CompanySnapshot.aspx">Check FMCSA SAFER</a>.</p>`;
      return;
    }
    body.innerHTML = companyCard(c, meta, { h: 'h2', id: 'co-title' });
    mountInsurance(body, c, meta, 'modal');
  } catch (err) {
    if (n === seq) body.innerHTML = `<h2 id="co-title">USDOT ${dot}</h2><p class="nodata">${esc(err.message)} <a rel="nofollow" data-full href="/carrier/?dot=${dot}">Open the full report</a>.</p>`;
  }
}

/** Open the pop-up for a USDOT number. el: the link clicked (focus returns to it); via: 'link' or 'hash'. */
export function openCompany(dot, el, via = 'link') {
  opener = el || null;
  if (via === 'link') {
    // One history entry per open pop-up: a second company replaces the first's entry.
    const state = { ...(history.state || {}), ddCompany: dot };
    if (HASH.test(location.hash) && history.state?.ddCompany) history.replaceState(state, '', `${bare()}#dot=${dot}`);
    else history.pushState(state, '', `${bare()}#dot=${dot}`);
  }
  return show(dot, via);
}
