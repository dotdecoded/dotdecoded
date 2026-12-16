// The visible source line, one wording for every page (owner, 2026-12-16): just "FMCSA data" and the date.
// Dataset names, ids and links live only on /about/ (the method page) and in JSON-LD, never in a visible
// source line. Pure module: used by the page build and the browser views alike.
export const SOURCE = 'FMCSA data';

/** "Source: FMCSA data, as of December 15, 2026." (the date part is optional). */
export const sourceText = (asOf) => `Source: ${SOURCE}${asOf ? `, as of ${asOf}` : ''}.`;
