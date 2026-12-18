// /state/?st=XX: forward to the pre-rendered hub when the build wrote one, before any other module loads
// (CLAUDE.md "Page weight": a forwarded visit costs this file and the page, not core.js, the view and pages.json).
// The footer's state board (footer.js footerHtml, written into this page by build-pages) links a place to
// /state/<st>/ only when its hub exists, else to /state/?st=XX, so it answers without a fetch. Without a footer
// (a preview of the repo itself) ask pages.json through goToPage, as before. live=1 keeps the interactive view.
const q = new URLSearchParams(location.search);
const st = (q.get('st') || 'GA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
const live = q.get('live') === '1';
const ft = document.querySelector('.site-footer');
let to = null;
if (ft && !live) {
  if (st === 'US') to = ft.querySelector('a[href="/states/"]') ? '/states/' : null;
  else {
    const h = [...ft.querySelectorAll('.ft-st a')].find((a) => a.textContent === st)?.getAttribute('href');
    if (h === `/state/${st.toLowerCase()}/`) to = h;
  }
}
const view = () => import('./state-view.js');
if (to) location.replace(to);
else if (ft || live) view();
else import('./paths.js').then(({ goToPage }) => goToPage(st, 'hub')).then((gone) => gone || view(), view);
