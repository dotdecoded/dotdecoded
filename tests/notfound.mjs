// The 404 page in a real browser ("Missing pages (404)" in CLAUDE.md; 404.html from build-pages.mjs, guesses in
// assets/js/notfound.js and notfound-guess.js, whose pure logic is also tested by scripts/tests/notfound.test.mjs).
//
//   PLAYWRIGHT_PATH=<.../node_modules/playwright-core> node tests/notfound.mjs --base http://127.0.0.1:8080 [--chrome <executable>]
//
// The server must answer a missing path with 404.html and status 404, as GitHub Pages does (python3 -m http.server
// does not: it sends its own page). For each broken address below: status 404, noindex,follow, no canonical, the
// missing address shown, still on the same URL after the guesses (never a redirect), the expected "Did you mean"
// link among at most 8, a USDOT or MC number put into the search box, no page error; at 375 px no sideways scroll
// and the search field 16 px or more. A guess whose target page is not in this build is reported as skipped.
// Exit code 1 on any failure. Google tag hosts are blocked.
import { BASE, launch, newCtx, reporter } from './lib/browser.mjs';

// [broken address, href a suggestion must have (null: no guess needed), value expected in the search box]
const CASES = [
  ['/city/ga/atlnta/', '/city/ga/atlanta/'],
  ['/state/georiga/', '/state/ga/'],
  ['/Georgia/Atlanta', '/city/ga/atlanta/'],
  ['/towing/tx/houston', '/state/tx/towing-companies/'],
  ['/carrier/1963449/', '/carrier/?dot=1963449', '1963449'],
  ['/mc-123456', null, 'MC 123456'],
  ['/abuot/', '/about/'],
  ['/tools/hoss/', '/tools/hos/'],
  ['/city/springfield/', /^\/city\/[a-z]{2}\/springfield\/$/],
  ['/pages/city.html?st=TN&city=whiteville', /^\/(city|state)\/tn\//],
  ['/xq7z-junk/zz9/', null],
];

const browser = await launch();
const T = reporter('notfound');
const exists = async (href) => typeof href !== 'string' || href.includes('?') || (await fetch(BASE + href, { method: 'HEAD' }).then((r) => r.ok).catch(() => false));

for (const [w, h] of [[1280, 900], [375, 667]]) {
  const phone = w < 641;
  const ctx = await newCtx(browser, { viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  for (const [url, want, q] of phone ? CASES.slice(0, 3) : CASES) {
    const tag = `${url} ${w}px`;
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const res = await page.goto(BASE + url, { waitUntil: 'networkidle' });
    T.check(res.status() === 404, `${tag}: status ${res.status()}, want 404`);
    await page.waitForTimeout(500);
    const s = await page.evaluate(() => ({
      url: location.pathname + location.search,
      robots: document.querySelector('meta[name=robots]')?.content,
      canonical: !!document.querySelector('link[rel=canonical]'),
      path: document.getElementById('nf-path')?.textContent || '',
      did: [...document.querySelectorAll('#nf-did:not([hidden]) ol a')].map((a) => a.getAttribute('href')),
      q: document.getElementById('nf-q')?.value || '',
      qpx: parseFloat(getComputedStyle(document.getElementById('nf-q') || document.body).fontSize),
      wide: document.documentElement.scrollWidth - innerWidth,
    }));
    T.check(s.url === url, `${tag}: moved to ${s.url} (the 404 never redirects)`);
    T.check(s.robots === 'noindex,follow' && !s.canonical, `${tag}: robots "${s.robots}", canonical ${s.canonical}`);
    T.check(s.path.length > 1, `${tag}: missing address not shown`);
    T.check(s.did.length <= 8, `${tag}: ${s.did.length} suggestions (max 8)`);
    if (want) {
      const hit = s.did.some((x) => (want instanceof RegExp ? want.test(x) : x === want));
      if (hit || (await exists(want))) T.check(hit, `${tag}: no suggestion ${want} among ${s.did.join(' ') || 'none'}`);
      else console.log(`  skipped ${tag}: ${want} is not in this build`);
    }
    if (q) T.check(s.q === q, `${tag}: search box "${s.q}", want "${q}"`);
    if (phone) T.check(s.wide <= 0 && s.qpx >= 16, `${tag}: sideways overflow ${s.wide} px, search field ${s.qpx} px`);
    T.check(!errs.length, `${tag}: page errors: ${errs.slice(0, 3).join('; ')}`);
    if (!phone) console.log(`  ${url}: ${s.did.slice(0, 4).join(' ')}${s.did.length > 4 ? ' ...' : ''}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
T.done();
