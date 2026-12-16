// Clean path URLs of the pre-rendered article pages (scripts/build-pages.mjs) and the rule for which
// cities get one. Pure module: used by the build and by the old query-string pages, which send
// visitors on to the path URL when it exists. Keep both sides reading this one file.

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

/**
 * Send the visitor of an old query-string page on to its pre-rendered page, when that page exists
 * (a HEAD request; GitHub Pages answers 404 for pages the build skipped). Resolves true when leaving.
 * ?live=1 keeps the interactive view.
 */
export async function goToPage(p, hash = '') {
  if (wantsLive()) return false;
  try {
    const res = await fetch(p, { method: 'HEAD' });
    if (res.ok) { location.replace(p + hash); return true; }
  } catch { /* offline or blocked: stay on the interactive view */ }
  return false;
}
