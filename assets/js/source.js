// The visible source line, one wording for every page (owner, 2026-12-16): just "FMCSA data" and the date.
// Dataset names, ids and links live only on /about/ (the method page) and in JSON-LD, never in a visible
// source line. Pure module: used by the page build and the browser views alike.
export const SOURCE = 'FMCSA data';

/** "Source: FMCSA data, as of December 15, 2026." (the date part is optional). */
export const sourceText = (asOf) => `Source: ${SOURCE}${asOf ? `, as of ${asOf}` : ''}.`;

// The brand (owner 2026-12-18, "write what it means"): the name stays DOTDecoded, said "D.O.T. Decoded", and the
// header spells out what it stands for on every page ("D.O.T. data, decoded" where the row is tight, site.css).
// One markup for the page build and core.js layout().
export const MEANING = 'Department of Transportation data, decoded';
export const LOGO = `<a class="logo" href="/" aria-label="DOTDecoded (D.O.T. Decoded): ${MEANING}">DOT<span>Decoded</span><small><i>Department of Transportation</i><i>D.O.T.</i> data, decoded</small></a>`;
