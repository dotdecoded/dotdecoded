// Every generated table (<table class="t">) becomes click-to-sort and keyboard-scrollable, in one pass
// over the finished page so the table builders in build-pages.mjs stay as they are:
// - the .table-wrap box gets tabindex="0", role="region" and the caption as its aria-label (it scrolls
//   sideways on narrow screens, so keyboard users must be able to reach and scroll it);
// - the table gets data-sort (assets/js/sortable.js, loaded on the first header click) and class "rk"
//   when its first column is the published rank "#" (that column and the name beside it stay put);
// - each plain-text header becomes a <button> (no type attribute: no table sits in a form, and it saves
//   about 1 MB over the site); rate columns (OOS, out of service) sort lowest first on the first click,
//   so a reader sees the best first (the "lead with best" rule).
// Rows that must stay at the bottom carry data-pin; cells whose text does not sort carry data-sort-value
// (both written by the table builders).
const WRAP = /<div class="table-wrap"><table class="t"><caption class="sr-only">([^<]*)<\/caption><thead><tr>([\s\S]*?)<\/tr><\/thead>/g;

export function sortableTables(html) {
  return html.replace(WRAP, (m, cap, ths) => {
    const heads = ths.replace(/<th([^>]*)>([^<]+)<\/th>/g, (t, a, l) =>
      `<th${a}${/OOS|out of service/i.test(l) ? ' data-sort-first="asc"' : ''}><button>${l}</button></th>`);
    return `<div class="table-wrap" tabindex="0" role="region" aria-label="${cap}"><table class="t${ths.startsWith('<th>#</th>') ? ' rk' : ''}" data-sort><caption class="sr-only">${cap}</caption><thead><tr>${heads}</tr></thead>`;
  });
}
