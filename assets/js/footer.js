// The site footer, one copy of the markup for every page. Pure module: scripts/build-pages.mjs writes
// it into every generated post and every fixed page of the built site; core.js imports it only as a
// fallback, on a page served without it (the repo root in a local preview).
// It repeats on ~3,900 pages, so keep it short: every byte here is ~4 MB of site.
import { STATE_NAMES } from './states.js';
import { sourceText } from './source.js';

const CODES = Object.keys(STATE_NAMES).sort();
const a = ([label, href]) => `<a href="${href}">${label}</a>`;

/** Sister site (same owner): QuizBuffet's free CDL Class A practice test, HTML-escaped for an href.
 *  Used in the footer and the CDL school posts' driver advice (build-pages schoolAdvice). */
export const QB_CDL = 'https://quizbuffet.com/cdl-class-a/?utm_source=dotdecoded&amp;utm_medium=referral&amp;utm_campaign=sister_site';

/** "Source: FMCSA data, as of December 12, 2026. Not affiliated ..." (the date part is optional). */
export const dataLine = (asOf) => `${sourceText(asOf)} Not affiliated with FMCSA or USDOT.`;

/**
 * stateHref(st) -> the link for a place (its post, or the interactive view when it has none).
 * lists: [label, href] pairs for the "Top lists" column (only lists that exist).
 */
export function footerHtml({ stateHref = (st) => `/state/?st=${st}`, lists = [], asOf = '', year = new Date().getFullYear() } = {}) {
  const col = (name, links, extra = '') => `<div><p class="fh">${name}</p>${links.map(a).join('')}${extra}</div>`;
  return `<footer class="site-footer"><div class="wrap">
<p class="ft-brand"><a class="logo" href="/">DOT<span>Decoded</span></a> Who’s hauling America, and how safely.</p>
<nav class="ft-cols" aria-label="Footer"><div class="ft-states"><p class="fh">States</p><div class="ft-st">${CODES.map((st) => a([st, stateHref(st)])).join('')}</div><a href="/states/">All states</a></div>
${col('Top lists', [['National facts', '/'], ...lists, ['All rankings', '/rankings/']])}
${col('Tools and learn', [['Search companies', '/search/'], ['Compare', '/compare/'], ['Check a job offer', '/check/'], ['Check a broker', '/broker-check/'], ['Calculators', '/tools/'], ['Saved', '/saved/'], ['Learn', '/learn/'], ['Glossary', '/glossary/']])}
${col('About', [['How it works', '/about/'], ['Ranking method', '/about/#rankings'], ['Data sources', '/about/#sources'], ['Privacy', '/about/#privacy']], '<a href="mailto:hello@dotdecoded.com" translate="no">hello@dotdecoded.com</a><button class="linkish" type="button" id="cookie-settings">Cookie settings</button>')}</nav>
<div class="ft-legal"><p id="built-at">${dataLine(asOf)}</p><p>Figures are averages and counts from public records, not a verdict on any company. Confirm a company's live record on <a href="https://safer.fmcsa.dot.gov/">FMCSA SAFER</a>.</p><p>Studying for your CDL? <a href="${QB_CDL}">Free CDL practice test</a> at QuizBuffet.</p><p>© ${year} DOTDecoded</p><p>Built and managed by <a href="https://artivicolab.com/">ArtivicoLab</a>.</p></div>
</div></footer>`;
}
