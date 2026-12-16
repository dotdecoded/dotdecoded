// The fixed (hand-written) pages: their clean folder URL, the old file name it replaced, the source file
// in the repo, and whether it belongs in the sitemap. Read by build-fixed.mjs (copies pages, writes the
// old-name redirect stubs) and build-sitemaps.mjs. Add a row here when adding a fixed page.
// The old <name>.html files are written only at build time: tiny noindex pages with a canonical to the
// new URL that forward at once, keeping the query string and hash (old links and bookmarks keep working).
// A null source means the clean URL is a generated page (/states/ is written by build-pages.mjs).
export const FIXED = [
  ['/about/', 'about.html', 'about/index.html', true],
  ['/broker-check/', 'broker-check/index.html', 'broker-check/index.html', true],
  ['/carrier/', 'carrier.html', 'carrier/index.html', false],
  ['/check/', 'check.html', 'check/index.html', true],
  ['/city/', 'city.html', 'city/index.html', false],
  ['/compare/', 'compare.html', 'compare/index.html', false],
  ['/glossary/', 'glossary.html', 'glossary/index.html', true],
  ['/', 'index.html', 'index.html', true],
  ['/learn/broker-authority/', 'learn/broker-authority/index.html', 'learn/broker-authority/index.html', true],
  ['/learn/check-a-company/', 'learn-check-a-company.html', 'learn/check-a-company/index.html', true],
  ['/learn/company-page/', 'learn-company-page.html', 'learn/company-page/index.html', true],
  ['/learn/inspection-levels/', 'learn-inspection-levels.html', 'learn/inspection-levels/index.html', true],
  ['/learn/mc-number/', 'learn-mc-number.html', 'learn/mc-number/index.html', true],
  ['/learn/mcs-150/', 'learn-mcs-150.html', 'learn/mcs-150/index.html', true],
  ['/learn/operating-authority/', 'learn-operating-authority.html', 'learn/operating-authority/index.html', true],
  ['/learn/out-of-service/', 'learn-out-of-service.html', 'learn/out-of-service/index.html', true],
  ['/learn/safety-rating/', 'learn-safety-rating.html', 'learn/safety-rating/index.html', true],
  ['/learn/usdot-number/', 'learn-usdot-number.html', 'learn/usdot-number/index.html', true],
  ['/learn/', 'learn.html', 'learn/index.html', true],
  ['/new/', 'new.html', 'new/index.html', false],
  ['/rankings/', 'ranking.html', 'rankings/index.html', false],
  ['/saved/', 'saved.html', 'saved/index.html', false],
  ['/search/', 'search.html', 'search/index.html', false],
  ['/state/', 'state.html', 'state/index.html', false],
  ['/states/', 'states.html', null, false],
  ['/tools/axle/', 'tool-axle.html', 'tools/axle/index.html', true],
  ['/tools/cost/', 'tool-cost.html', 'tools/cost/index.html', true],
  ['/tools/deadlines/', 'tool-deadlines.html', 'tools/deadlines/index.html', true],
  ['/tools/hos/', 'tool-hos.html', 'tools/hos/index.html', true],
  ['/tools/mcs150/', 'tool-mcs150.html', 'tools/mcs150/index.html', true],
  ['/tools/rate/', 'tool-rate.html', 'tools/rate/index.html', true],
  ['/tools/', 'tools.html', 'tools/index.html', true],
  ['/violations/', 'violations.html', 'violations/index.html', false],
];
