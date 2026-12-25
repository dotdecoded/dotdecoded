// Light Google Analytics 4 sender (since 2026-12-16, owner: "switch google tag to light version").
// Replaces Google Tag Manager and gtag.js (about 186 KB gz on a first visit) with this one small module, imported
// by core.js. It posts the same GA4 hits gtag.js would to GA4's collect endpoint, for the same measurement id, so
// reports keep going: page_view, user_engagement (engaged time), scroll (90%), view_search_results, and every
// track() event of the site with its parameters.
// - Client id: the first-party cookie `_ga` (GA1.1.<random>.<first seen>), the same cookie gtag.js reads and writes,
//   so returning visitors keep their id. Session: cookie `_ga_<id>` (GS1.1.<session start>.<session number>.
//   <engaged 0|1>.<last hit>), 30 minutes of inactivity start a new one, as in GA4.
// - Consent, same rules as the old head snippet: a saved choice (localStorage `dd-consent`) wins; without one,
//   visitors in the EEA, UK and Switzerland are asked first and nothing is sent or stored until they accept
//   (events of the page wait in memory and go out on Accept, or are dropped on Decline); everyone else is counted
//   unless they decline. Google judged the region by IP; a browser cannot, so it is judged by the time zone (every
//   Europe/* zone plus the Atlantic islands, Svalbard and Cyprus; unknown counts as Europe). Decline also deletes
//   the two cookies. No ads features: nothing here reads or sets an ads cookie.
const TID = 'G-47HTMM9Q9L';
const END = 'https://www.google-analytics.com/g/collect';
const SES = 'ga_' + TID.slice(2);
const HALF_HOUR = 18e5;
const ASKED = /^(Europe\/|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Arctic\/|Asia\/(Nicosia|Famagusta))/;
// Owner switch (owner 2026-12-25, CLAUDE.md "Owner switch (GA4)"): `?owner-gradi-7429` on any page saves localStorage
// `owner-gradi-7429` = '1' and from then on this browser sends nothing (no hit, no cookie); `?owner-gradi-7429=off`
// removes it. Hits also go out only on the live host (dotdecoded.com, www.dotdecoded.com), never on localhost or a
// copy, unless localStorage `ga-local` = '1' (browser tests that want hits). Checked once, before any hit.
const OWNER = 'owner-gradi-7429';
const LIVE = /^(www\.)?dotdecoded\.com$/.test(location.hostname);
/** True when this page must send nothing: the owner's own browser, or not the live site. Never throws. */
export function gaOff() {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has(OWNER)) { if (q.get(OWNER) === 'off') localStorage.removeItem(OWNER); else localStorage.setItem(OWNER, '1'); }
    if (localStorage.getItem(OWNER) === '1') return true;
    return !LIVE && localStorage.getItem('ga-local') !== '1';
  } catch { return !LIVE; }
}
const OFF = gaOff();
const P = Math.floor(Math.random() * 2147483647); // page load id
const host = location.hostname;
const DOMAIN = /(^|\.)dotdecoded\.com$/.test(host) ? ';domain=dotdecoded.com' : '';
let n = 0, mem = '', et = 0, since = document.visibilityState === 'visible' ? Date.now() : 0, seen = 0, queue = [];

/** True when the visitor's time zone is in the EEA, UK or Switzerland region (consent asked before counting). */
export function needsConsent() {
  try { return ASKED.test(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/'); } catch { return true; }
}
const saved = () => { try { return localStorage.getItem('dd-consent'); } catch { return null; } };
let consent = saved();
if (consent !== 'granted' && consent !== 'denied') consent = needsConsent() ? 'ask' : 'granted';

const getC = (k) => (document.cookie.match(new RegExp('(?:^|; )_' + k + '=([^;]*)')) || [])[1];
const setC = (k, v) => { document.cookie = `_${k}=${v};path=/;max-age=63072000;samesite=lax${DOMAIN}`; };
const engaged = () => et + (since ? Date.now() - since : 0);

function hit(en, params, first) {
  const now = Date.now();
  let cid = (getC('ga') || '').match(/^GA1\.\d\.(\d+\.\d+)$/)?.[1] || mem, fv = 0;
  if (!cid) { cid = `${Math.floor(Math.random() * 2147483647)}.${Math.floor(now / 1000)}`; fv = 1; }
  mem = cid; // cookies blocked: one id for this page at least
  const s = (getC(SES) || '').match(/^GS1\.1\.(\d+)\.(\d+)\.(\d)\.(\d+)/) || (getC(SES) || '').match(/^GS2\.1\.s(\d+)\$o(\d+)\$g(\d)\$t(\d+)/);
  let sid = +s?.[1], sct = +s?.[2] || 0, seg = +s?.[3] || 0, ss = 0;
  if (!s || now - s[4] * 1000 > HALF_HOUR) { sid = Math.floor(now / 1000); sct++; seg = 0; ss = 1; }
  if (en === 'page_view' && !ss) seg = 1; // a second page view in the session
  const ms = engaged(); if (ms >= 1e4) seg = 1;
  setC('ga', 'GA1.1.' + cid);
  setC(SES, `GS1.1.${sid}.${sct}.${seg}.${Math.floor(now / 1000)}.0.0.0`);
  const q = new URLSearchParams({ v: 2, tid: TID, _p: P, gcs: 'G111', cid, ul: (navigator.language || '').toLowerCase(), sr: `${screen.width}x${screen.height}`, _s: ++n, sid, sct, seg, dl: location.href, dr: document.referrer, dt: document.title, en });
  if (fv) q.set('_fv', 1);
  if (ss) q.set('_ss', 1);
  if (ms - seen > 0 && !first) q.set('_et', ms - seen);
  seen = ms;
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null || v === '') continue;
    if (typeof v === 'number' && isFinite(v)) q.set('epn.' + k, v);
    else q.set('ep.' + k, String(v).slice(0, 100));
  }
  const url = END + '?' + q;
  try { if (navigator.sendBeacon?.(url)) return; } catch { /* fall back below */ }
  fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => {});
}

/** Sends one GA4 event (or keeps it until the visitor answers the banner). Never throws. */
export function send(en, params) {
  if (OFF) return;
  try {
    if (consent === 'granted') hit(en, params, en === 'page_view' && !n);
    else if (consent === 'ask') queue.push([en, params]);
  } catch { /* analytics never breaks the page */ }
}

/** The banner's answer: 'granted' sends what the page queued, 'denied' drops it and deletes the cookies. */
export function setConsent(choice) {
  consent = choice === 'granted' ? 'granted' : 'denied';
  const q = queue; queue = [];
  if (consent === 'granted') q.forEach(([en, p]) => send(en, p));
  else for (const k of ['ga', SES]) for (const d of [DOMAIN, '']) document.cookie = `_${k}=;path=/;max-age=0${d}`;
}

// Engaged time: counted while the page is visible; sent as user_engagement when the page is hidden.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { since = Date.now(); return; }
  if (since) { et += Date.now() - since; since = 0; }
  if (n && consent === 'granted' && et - seen > 0) send('user_engagement');
});
// GA4 enhanced measurement, the parts this site uses: scroll depth (50% and 90%, read depth of posts) and site search.
let depth = 0;
const onScroll = () => {
  const d = document.documentElement, at = (scrollY + innerHeight) / d.scrollHeight;
  if (d.scrollHeight <= innerHeight * 1.25) return;
  for (const p of [50, 90]) if (depth < p && at >= p / 100) { depth = p; send('scroll', { percent_scrolled: p }); }
  if (depth >= 90) removeEventListener('scroll', onScroll);
};
addEventListener('scroll', onScroll, { passive: true });
