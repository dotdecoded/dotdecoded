// "Near me" (header button and the Driver desk, via driver.js). The browser's location is asked for only
// when the visitor taps "Use my location", never on page load. The nearest city with a page is worked
// out here, on the device, from assets/driver/near.json (written by scripts/build-pages.mjs); the
// coordinates are never sent anywhere or put in analytics. Denied or unavailable: a state picker.
import { $, esc, int, track, asset } from './core.js';
import { makeDialog, show, startState, setState, stateOptions } from './driver.js';
import { statePagePath, cityPagePath, rankingPagePath } from './paths.js';

let nearP = null;
const getNear = () => (nearP ||= fetch(asset('/assets/driver/near.json')).then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}).catch((e) => { nearP = null; throw e; }));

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
  const [name, safest, fresh, rows] = s;
  const n = esc(name);
  return `<ul class="drv-links">${lead}<li><a href="${statePagePath(st)}">${n} overview</a></li>
${safest ? `<li><a href="${rankingPagePath(st, 'safest')}">Safest companies in ${n}</a></li>` : ''}
${fresh ? `<li><a href="${statePagePath(st)}new-this-week/">New companies in ${n} this week</a></li>` : ''}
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
${others.length ? `<h3 class="drv-h">Other cities nearby</h3><ul class="drv-links">${others.map((o) => `<li><a href="${cityPagePath(o.st, o.slug)}">${esc(o.name)}, ${o.st} <span>${int(Math.round(o.d))} mi</span></a></li>`).join('')}</ul>` : ''}`;
    }, (err) => { clearTimeout(slow); locBtn.disabled = false; fail(err.code === 1 ? 'denied' : 'error'); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 1800000 });
  });
}

export function open(opener) {
  if (!dlg) build();
  getNear().catch(() => {});
  track('near_me_open');
  show(dlg, opener);
}
