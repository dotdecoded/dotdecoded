// Clean path URLs of the pre-rendered article pages (scripts/build-pages.mjs) and the rule for which
// cities get one. Pure module: used by the build and by the old query-string pages, which send
// visitors on to the path URL when it exists. Keep both sides reading this one file.
import { STATE_NAMES } from './states.js';
import { slugify } from './slug.js';

/** A city gets its own page only with enough data to say something real about it. */
export const CITY_PAGE_MIN = { carriers: 100, inspected: 25, insp: 200 };

/** city.summary -> true when the city has a pre-rendered page. */
export const cityHasPage = (sum) => !!sum && sum.carriers >= CITY_PAGE_MIN.carriers
  && sum.inspected >= CITY_PAGE_MIN.inspected && sum.insp >= CITY_PAGE_MIN.insp;

export const statePagePath = (st) => `/state/${st.toLowerCase()}/`;
export const cityPagePath = (st, slug) => `/city/${st.toLowerCase()}/${slug}/`;
/** National lists live under /us/, state lists under their state. Only lists with a count get a page. */
export const rankingPagePath = (st, slug) => (st === 'US' ? `/us/${slug}/` : `/state/${st.toLowerCase()}/${slug}/`);
export const STATES_HUB = '/states/';
/** CDL school posts (Training Provider Registry): /us/cdl-schools/, /state/<st>/cdl-schools/, /city/<st>/<city>/cdl-schools/. */
export const schoolsPagePath = (st) => rankingPagePath(st, 'cdl-schools');
export const schoolsCityPath = (st, slug) => `${cityPagePath(st, slug)}cdl-schools/`;
/** City x cargo posts (scripts/city-cargo.mjs): /city/<st>/<city>/cargo-<cargo>/, e.g. cargo-reefer. Built only above CITY_CARGO_MIN. */
export const cityCargoPagePath = (st, slug, cargo) => `${cityPagePath(st, slug)}cargo-${cargo}/`;
/** Authority that went inactive this week (ROADMAP #21): /us/revoked-this-week/, /state/<st>/revoked-this-week/. */
export const revokedPagePath = (st) => rankingPagePath(st, 'revoked-this-week');
/** Truck crash posts (crashes where they happened, ROADMAP #14): /us/truck-crashes/, /state/<st>/truck-crashes/, /state/<st>/truck-crashes/<county>/. */
export const crashPagePath = (st) => rankingPagePath(st, 'truck-crashes');
export const crashCountyPath = (st, slug) => `${crashPagePath(st)}${slug}/`;

/** True when the old page was opened with ?live=1 (the interactive view, linked from the article pages). */
export const wantsLive = () => new URLSearchParams(location.search).get('live') === '1';

/** The pre-rendered pages of a place, { hub, lists: [slug], cities: [slug], cityCargo: ['city/cargo'] } (build-pages.mjs writes
 *  /state/<st>/pages.json and /us/pages.json), or null: not a covered place, or a site without posts. */
const placeCache = {};
export function placePages(st) {
  if (st !== 'US' && !(st in STATE_NAMES)) return Promise.resolve(null);
  return (placeCache[st] ||= fetch(st === 'US' ? '/us/pages.json' : `/state/${st.toLowerCase()}/pages.json`)
    .then((r) => (r.ok ? r.json() : null)).catch(() => null));
}

/**
 * Send the visitor of an old query-string page on to its pre-rendered page, when the build wrote one. The
 * place's pages.json says which pages exist, so a place, list or city without a page is never requested
 * (no 404). what: 'hub' (the state page; national: /states/), { list: slug }, { city: slug } or { city: slug, cargo }
 * (a city x cargo post, cityCargoPagePath).
 * Resolves true when leaving. ?live=1 keeps the interactive view.
 */
export async function goToPage(st, what, hash = '') {
  if (wantsLive()) return false;
  const pages = await placePages(st);
  if (!pages) return false;
  const p = what === 'hub' ? (st === 'US' ? STATES_HUB : pages.hub && statePagePath(st))
    : what.list ? pages.lists.includes(what.list) && rankingPagePath(st, what.list)
      : what.city && what.cargo ? (pages.cityCargo || []).includes(`${what.city}/${what.cargo}`) && cityCargoPagePath(st, what.city, what.cargo)
        : what.city ? pages.cities.includes(what.city) && cityPagePath(st, what.city) : null;
  if (!p) return false;
  location.replace(p + hash);
  return true;
}

/** The first site's query pages (city.html?st=TN&city=whiteville and so on), still crawled from its old sitemap. Each
 *  forwards (assets/js/legacy.js) to the most useful real page; the stub's HTML (scripts/legacy-stubs.mjs) also lists links. */
export const LEGACY_VIEWS = { 'city.html': '/city/', 'state.html': '/state/', 'ranking.html': '/rankings/', 'new.html': '/new/', 'carrier.html': '/carrier/' };

/**
 * Where an old query page goes: { tries: [[st, what]], fallback }. Each try is a goToPage() target, in order; the
 * fallback is used when none exists. city: city x cargo post, city post, state hub; ranking: list post, state hub;
 * new: weekly new-companies post, state hub; state: hub. Unknown state: /states/. carrier: the company view by
 * USDOT (or MC) number. ?live=1 keeps the interactive view. Everything else in the query is dropped.
 */
export function legacyPlan(name, search = '') {
  const q = new URLSearchParams(search);
  const view = LEGACY_VIEWS[name];
  if (!view) return { tries: [], fallback: STATES_HUB };
  if (name === 'carrier.html') {
    const dot = (q.get('dot') || '').replace(/\D/g, '').slice(0, 9), mc = (q.get('mc') || '').replace(/\D/g, '').slice(0, 9);
    return { tries: [], fallback: dot ? `${view}?dot=${dot}` : mc ? `${view}?mc=${mc}` : view };
  }
  const st = (q.get('st') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  const known = st === 'US' || st in STATE_NAMES;
  if (q.get('live') === '1') return { tries: [], fallback: known ? `${view}?${new URLSearchParams({ ...Object.fromEntries(q), st })}` : STATES_HUB };
  if (!known) return { tries: [], fallback: STATES_HUB };
  const tries = [];
  if (name === 'city.html') {
    const city = slugify(q.get('city')), cargo = slugify(q.get('cargo'));
    if (city && cargo) tries.push([st, { city, cargo }]);
    if (city) tries.push([st, { city }]);
  } else if (name === 'ranking.html') {
    const r = slugify(q.get('r'));
    if (r) tries.push([st, { list: r }]);
  } else if (name === 'new.html') tries.push([st, { list: 'new-this-week' }]);
  tries.push([st, 'hub']);
  return { tries, fallback: STATES_HUB };
}

/** Run legacyPlan for this old page: the first try that exists, else the fallback. */
export async function legacyForward(name, search) {
  const { tries, fallback } = legacyPlan(name, search);
  for (const [st, what] of tries) if (await goToPage(st, what)) return;
  location.replace(fallback);
}
