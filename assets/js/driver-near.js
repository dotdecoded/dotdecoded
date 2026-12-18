// "Near me" (header button and the Driver desk, via driver.js). The browser's location is asked for only
// when the visitor taps "Use my location", never on page load. The nearest city with a page is worked
// out here, on the device, from assets/driver/near.json (written by scripts/build-pages.mjs); the
// coordinates are never sent anywhere or put in analytics. Denied or unavailable: a state picker.
// "CDL schools near you" (a button under a location result): the nearest public in-person training
// locations, from assets/driver/schools-near.json (school cities with coordinates, written by
// build-pages.mjs) and the data site's schools/<ST>.json for the names, both fetched only on that tap.
import { $, esc, int, nice, date, track, asset, getJSON } from './core.js';
import { makeDialog, show, startState, setState, stateOptions } from './driver.js';
import { statePagePath, cityPagePath, rankingPagePath, schoolsPagePath, schoolsCityPath } from './paths.js';
import { slugify } from './datapaths.js';
import { sourceText } from './source.js';

let nearP = null;
const getNear = () => (nearP ||= fetch(asset('/assets/driver/near.json')).then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}).catch((e) => { nearP = null; throw e; }));

let schoolsP = null;
const getSchools = () => (schoolsP ||= fetch(asset('/assets/driver/schools-near.json')).then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}).catch((e) => { schoolsP = null; throw e; }));
const SHOW_SCHOOLS = 5;

const title = (slug) => slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
/** near.json -> [{ st, slug, name, lat, lon }] */
const cities = (N) => Object.entries(N).flatMap(([st, [, , , rows]]) => rows.map(([slug, la, lo, name]) => ({ st, slug, name: name || title(slug), lat: la / 100, lon: lo / 100 })));
const miles = (a, b) => {
  const r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
};

const STATE_NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands' };

/** The links for one state: overview, safest, new this week (each only if built), then its biggest cities. */
function stateLinks(N, st, skip = '', lead = '') {
  const s = N?.[st];
  if (!s) return `<ul class="drv-links">${lead}<li><a href="/state/?st=${st}">${esc(STATE_NAMES[st] || st)} overview</a></li></ul>`;
  const [name, safest, fresh, rows, schools] = s;
  const n = esc(name);
  return `<ul class="drv-links">${lead}<li><a href="${statePagePath(st)}">${n} overview</a></li>
${safest ? `<li><a href="${rankingPagePath(st, 'safest')}">Safest companies in ${n}</a></li>` : ''}
${fresh ? `<li><a href="${statePagePath(st)}new-this-week/">New companies in ${n} this week</a></li>` : ''}
${schools ? `<li><a href="${schoolsPagePath(st)}">CDL schools in ${n}</a></li>` : ''}
${rows.filter((r) => r[0] !== skip).slice(0, 4).map(([slug, , , nm]) => `<li><a href="${cityPagePath(st, slug)}">Trucking companies in ${esc(nm || title(slug))}</a></li>`).join('')}</ul>`;
}

let dlg = null;
function build() {
  dlg = makeDialog('drv-near-dlg', 'Trucking companies near you', `<p>See the trucking companies in your city or state. What would you like to use?</p>
<p class="ax-actions"><button type="button" class="btn nr-loc">Use my location</button></p>
<p class="drv-fine">Your location stays on this device. Your browser works out the nearest city with a page here; the location is not sent to us and analytics does not record it. Analytics records which link you pick, like any click.</p>
<form class="tool-form nr-form" novalidate><label class="drv-lbl" for="nr-st">Or pick a state</label>
<div class="nr-row"><select id="nr-st" class="drv-sel"></select></div></form>
<div class="nr-out" aria-live="polite"></div>`);
  const sel = $('#nr-st', dlg), out = $('.nr-out', dlg), locBtn = $('.nr-loc', dlg);
  sel.innerHTML = stateOptions(STATE_NAMES, startState());
  getNear().then((N) => { sel.innerHTML = stateOptions(Object.fromEntries(Object.entries(N).map(([k, v]) => [k, v[0]])), startState()); }).catch(() => {});
  const pick = async () => {
    const st = sel.value;
    if (!st) { out.innerHTML = ''; return; }
    setState(st);
    let N = null; try { N = await getNear(); } catch { /* links fall back to the interactive state view */ }
    track('near_me_result', { method: 'state', state: st });
    out.innerHTML = `<h3 class="drv-h">${esc(N?.[st]?.[0] || STATE_NAMES[st] || st)}</h3>${stateLinks(N, st)}`;
  };
  sel.addEventListener('change', pick);
  $('.nr-form', dlg).addEventListener('submit', (e) => { e.preventDefault(); pick(); });
  locBtn.addEventListener('click', () => {
    const fail = (why) => {
      track('near_me_result', { method: 'location', found: false, reason: why });
      out.innerHTML = `<p class="drv-muted">${why === 'denied' ? 'Location is not allowed for this site.' : why === 'unsupported' ? 'This browser cannot share a location.' : 'Your location could not be found just now.'} Pick your state above instead.</p>`;
      sel.focus();
    };
    if (!('geolocation' in navigator)) { fail('unsupported'); return; }
    out.innerHTML = '<p class="drv-muted">Finding the nearest city…</p>';
    locBtn.disabled = true;
    getNear().catch(() => {});
    const slow = setTimeout(() => { if (locBtn.disabled) out.innerHTML = '<p class="drv-muted">Still waiting for your device to share its location. You can pick your state above meanwhile.</p>'; }, 4000);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      clearTimeout(slow);
      locBtn.disabled = false;
      let N;
      try { N = await getNear(); } catch { out.innerHTML = '<p class="drv-muted">The city list could not load. Pick your state above instead.</p>'; return; }
      const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      const list = cities(N).map((c) => ({ ...c, d: miles(me, c) })).sort((a, b) => a.d - b.d);
      const c = list[0];
      if (!c) { fail('none'); return; }
      track('near_me_result', { method: 'location', found: true });
      if (sel.value !== c.st) { sel.value = c.st; setState(c.st); }
      const others = list.slice(1, 4);
      out.innerHTML = `<h3 class="drv-h">Closest: ${esc(c.name)}, ${c.st}</h3>
${c.d > 100 ? `<p class="drv-muted">The closest city with a page here is about ${int(Math.round(c.d))} miles away.</p>` : ''}
${stateLinks(N, c.st, c.slug, `<li><a href="${cityPagePath(c.st, c.slug)}">Trucking companies in ${esc(c.name)}</a></li>`)}
${others.length ? `<h3 class="drv-h">Other cities nearby</h3><ul class="drv-links">${others.map((o) => `<li><a href="${cityPagePath(o.st, o.slug)}">${esc(o.name)}, ${o.st} <span>${int(Math.round(o.d))} mi</span></a></li>`).join('')}</ul>` : ''}
<div class="nr-sch"><p class="ax-actions"><button type="button" class="btn secondary nr-sch-btn">CDL schools near you</button></p></div>`;
      const box = $('.nr-sch', out);
      $('.nr-sch-btn', box).addEventListener('click', () => nearSchools(box, me, N));
    }, (err) => { clearTimeout(slow); locBtn.disabled = false; fail(err.code === 1 ? 'denied' : 'error'); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 1800000 });
  });
}

const mixedCase = (s) => /[a-z]/.test(s) && /[A-Z]/.test(s);
const tidy = (s) => (mixedCase(s) ? s : nice(s)); // the registry's own name, as the CDL school posts show it

/**
 * The SHOW_SCHOOLS public in-person training locations nearest to me (distance to their city's center),
 * with the state and city CDL posts that exist. The location never leaves the device: only the school
 * files of the states involved are fetched.
 */
async function nearSchools(box, me, N) {
  box.innerHTML = '<p class="drv-muted">Finding CDL schools near you…</p>';
  try {
    const S = await getSchools();
    const pts = Object.entries(S.st || {}).flatMap(([st, [, rows]]) => rows.map(([slug, la, lo, n, cityPost]) => ({ st, slug, n, cityPost, d: miles(me, { lat: la / 100, lon: lo / 100 }) })))
      .sort((a, b) => a.d - b.d);
    const pick = [];
    for (let k = 0, sum = 0; k < pts.length && sum < SHOW_SCHOOLS; k++) { pick.push(pts[k]); sum += pts[k].n; }
    if (!pick.length) { track('near_me_result', { method: 'schools', found: false }); box.innerHTML = '<p class="drv-muted">No CDL school list is in this data release.</p>'; return; }
    const files = Object.fromEntries(await Promise.all([...new Set(pick.map((p) => p.st))].map(async (st) => [st, await getJSON(`data/schools/${st}.json`)])));
    const list = [];
    for (const p of pick) {
      const j = files[p.st], ci = Object.fromEntries(j.cols.map((c, i) => [c, i]));
      for (const r of j.rows) {
        if (slugify(r[ci.city]) !== p.slug) continue;
        list.push({ ...p, name: tidy(r[ci.name]), provider: r[ci.provider] ? tidy(r[ci.provider]) : '', city: tidy(r[ci.city]), web: /^https?:\/\//i.test(r[ci.web] || '') ? r[ci.web] : '' }); // http(s) only, never a javascript: link
      }
    }
    list.sort((a, b) => a.d - b.d || a.name.localeCompare(b.name));
    const shown = list.slice(0, SHOW_SCHOOLS);
    const near = shown[0];
    track('near_me_result', { method: 'schools', found: !!near });
    if (!near) { box.innerHTML = '<p class="drv-muted">No CDL school found near you in this list.</p>'; return; }
    // Website only as listed in the registry (build-schools.mjs webUrl), nofollow ugc like the school posts.
    const name = (x) => (x.web ? `<a href="${esc(x.web)}" rel="nofollow ugc" aria-label="${esc(x.name)}, website as listed in the registry">${esc(x.name)}</a>` : esc(x.name));
    const posts = [];
    for (const x of shown) if (x.cityPost && !posts.some((q) => q.st === x.st && q.slug === x.slug)) posts.push({ st: x.st, slug: x.slug, label: `CDL schools in ${x.city}, ${x.st}`, href: schoolsCityPath(x.st, x.slug) });
    for (const st of [...new Set(shown.map((x) => x.st))]) if (S.st[st]?.[0]) posts.push({ st, label: `All CDL schools in ${N?.[st]?.[0] || STATE_NAMES[st] || st}`, href: schoolsPagePath(st) });
    box.innerHTML = `<h3 class="drv-h">Nearest CDL schools</h3>
<ul class="drv-links nr-schools">${shown.map((x) => `<li><span>${name(x)}${x.provider ? `<small>${esc(x.provider)}</small>` : ''}</span><span>${esc(x.city)}, ${x.st}<br>${int(Math.round(x.d))} mi</span></li>`).join('')}</ul>
${posts.length ? `<ul class="drv-links">${posts.map((q) => `<li><a href="${q.href}">${esc(q.label)}</a></li>`).join('')}</ul>` : ''}
<p class="drv-fine">Public, in-person training locations on FMCSA's Training Provider Registry; distances are to the center of each school's city. A listing means the provider registered; it is not a rating. A name links to the school's website only when the registry lists one. ${esc(sourceText(date(S.asOf)))}</p>`;
  } catch (e) {
    box.innerHTML = '<p class="drv-muted">The CDL school list could not load just now.</p>';
  }
}

export function open(opener) {
  if (!dlg) build();
  getNear().catch(() => {});
  track('near_me_open');
  show(dlg, opener);
}
