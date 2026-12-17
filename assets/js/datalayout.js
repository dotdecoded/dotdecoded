// DOTDecoded data layout: where every data file lives and how carrier records are packed.
// Pure module (no DOM, no fetch). Used by scripts/build-data.mjs and the other scripts, so the build and
// the site can never disagree. Three files, one module: carriercodec.js holds the carrier and MC files and
// the carrier record codec, datapaths.js the search, state, city and ranking paths, slug.js the city slug
// rule both use. Pages import the half they need (core.js loads carriercodec.js for a company lookup and
// datapaths.js for a name search); scripts import this file. tests/acceptance.mjs follows the re-exports.

export * from './datapaths.js';
export * from './carriercodec.js';
