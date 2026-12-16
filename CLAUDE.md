# DOTDecoded

U.S. trucking safety data by state and city, in plain English. Built from free FMCSA public data.
Live at https://dotdecoded.com (GitHub Pages, repo dotdecoded/dotdecoded). TODO.md tracks what is left.

**Who it is for: everybody.** Anyone curious about trucking where they live (families, researchers,
journalists), shippers and brokers picking a carrier, and drivers picking a company. Write for the general
reader first; drivers and shippers are sub-cases, never the default audience.

**What it is: a data blog.** Every generated page is a post that answers one question from the data
("Best trucking companies in Georgia (2026)", "Which state has the most trucking companies?"). It is about
**states and cities, not single companies** (owner, 2026-12-15): place facts and comparisons lead, company
names appear only in supporting tables. Never write "Marten LLC is this and that".

## Rules that are never broken
- Never publish phone numbers, emails, owners' names, street addresses, plates or VINs. The data build scrubs names/DBAs with no letters, SSN/EIN/card/VIN shapes and any 9+ digit run, and drops a name left with fewer than 3 letters.
- Crash reports don't show fault: say so wherever a crash number appears.
- Only compare rates after 5+ inspections; only rank after minimums (safest: 10 trucks, 20 driver and 20 vehicle inspections).
- Lead with "best" lists, not "worst" lists. Show the formula on the method page (/about/).
- Don't republish the SMS/CSA percentiles Congress had FMCSA hide in 2015; use raw facts.
- Date and source on every page and chart. Every company view links to its live SAFER record.
- Facts, not verdicts: never "safe to use"; the job-offer checker says "matches an active company"; say "not enough data" instead of guessing. No invented facts, no legal or financial promises.
- Don't scrape SAFER. Don't use FMCSA emails for outreach.
- Never put an API token in the repo: GitHub secrets only (SODA_APP_TOKEN).
- **Never commit generated data or pages** (`data/`, `history/`, `/state/*/`, `/city/*/`, `/us/`, `/states/`, sitemap, old-name stubs). Data ships as a GitHub Release file.
- Keep pages light for phone data: data files are capped (company/MC files 20 KB gz, others 35 KB gz); measure before adding anything heavy.
- Tracking: the owner wants everything tracked. Page text must say truthfully what analytics records. Only email addresses are masked in tracked text.
- No em or en dashes anywhere a visitor reads (`noDash()` in build-pages is a safety net, not a licence). No emojis.

## URLs (clean paths only, since 2026-12-15)
- Every page is a folder URL with a trailing slash, lowercase, never `.html`: `/about/`, `/search/`, `/compare/`, `/check/`, `/saved/`, `/glossary/`, `/learn/`, `/learn/<topic>/`, `/tools/`, `/tools/<tool>/`, `/violations/?st=`, `/new/?st=`, `/rankings/?st=&r=`, `/state/?st=` and `/city/?st=&city=` (interactive views, `live=1` keeps them), `/carrier/?dot=`.
- Generated posts: `/` (home), `/states/`, `/state/<st>/`, `/state/<st>/<list>/`, `/state/<st>/new-this-week/`, `/us/<list>/`, `/city/<st>/<city>/`, `/city/<st>/<city>/safest/`. Path helpers: `assets/js/paths.js` (shared with the browser).
- **Company views** (`/carrier/?dot=N`) are noindex lookups. Every link to one carries `rel="nofollow"`; they are never in the sitemap and no new single-company pages are made (that would need Cloudflare: the data is already ~785 MB of the 1 GB Pages limit).
- `scripts/routes.mjs` is the one table of fixed pages: clean URL, old file name, source file, indexable. Add a row when adding a fixed page. Source files live at `<folder>/index.html` and carry `<base href="/">`, so their relative `assets/`, `data/` and links resolve from the root; write links root-absolute (`/learn/mc-number/`) and in-page anchors with the page path (`/about/#sources`), because `#x` alone resolves to `/#x` under that base. `history.replaceState` must use `location.pathname + '?...'` for the same reason.
- Old `<name>.html` addresses are tiny noindex stubs written at build time (`build-fixed.mjs`) with a canonical to the new URL and an immediate redirect that keeps query and hash. Never link to them.

## Posts: the page model (scripts/build-pages.mjs)
Each post: breadcrumb, H1 (the question or the claim people search), a one-sentence answer under it, the
"Data as of" date and source line, 2-3 short paragraphs, sections under H2s phrased as real questions, a
"What does this mean for you?" advice section, a visible FAQ of 3-5 questions answered from the page's own
data, the source line. Tables carry the detail; the prose carries only the one or two most useful facts.
- Home `/`: national facts (stat tiles; most carriers, safest/riskiest states, most new companies this week, biggest cities, crashes per 1,000 carriers, driver out-of-service) each linking to its state or city post, advice, all-states table, national lists. Pre-rendered at build; not written when building into the repo itself, so the tracked `index.html` stays the no-data fallback and the source of the Google tag block.
- State hub, list posts (state, national, city), city hub, new-this-week, states hub. National lists and the US violations view switch on only when all 56 places are built.

### Quality bar: no thin pages (owner rule)
A page exists only with enough real, distinct data to say something specific: several figures, a comparison, and a table of at least 10 carriers. Below the bar it is skipped, never padded. Every number comes from the data; a missing figure drops its sentence. Thresholds sit at the top of `build-pages.mjs` (`MIN_ROWS`, `STATE_MIN`, `DUP_OVERLAP`, `NEW_MIN`, `HOME_STATE_MIN`) and in `assets/js/paths.js` (`CITY_PAGE_MIN`); the build prints what each cut, report those numbers when changing them.
- State hub: 200+ carriers and 500+ inspections (cuts VI, AS, MP).
- List posts: 10+ rows; a list sharing 60%+ of its top carriers with one already kept (order: safest, biggest, size bands, then the rest) is dropped.
- City hub: 100+ carriers, 25+ inspected, 200+ inspections, 10+ plausible fleets. City safest post: 10+ qualifying fleets.
- New this week: 10+ registrations in the 7 days. Home "per carrier" comparisons: states with 1,000+ carriers.

### Writing and advice
- Plain words, short sentences, no wall of figures. Sentence-case headings. US spelling.
- Advice ("What does this mean for you?"): first a general paragraph for any reader, then "If you drive" and "If you ship or broker freight". Built from template branches chosen by the page's own numbers (`placeAdvice`, `listAdvice`, `newAdvice`): rate vs national (five bands), vs the state for cities, driver OOS, how many fleets qualify, one-truck share, Conditional/Unsatisfactory counts, crash count, interstate/intrastate split, list kind (safest, size, improved, miles, hazmat, bus, intrastate, cargo). Practical and honest; links to /learn/ and /tools/ pages. The build prints distinct advice paragraphs and distinct masked shapes (2026-12-15: 9,245 distinct paragraphs, 334 shapes over 3,902 pages). Facts in advice must match the learn pages (e.g. new carriers get a safety audit within 12 months, 120 days for passenger carriers).

### Structured data (must match the visible text)
- Every post: `Article` (headline, description, `datePublished`, `dateModified`, author and publisher Organization DOTDecoded with `/assets/logo.png`, `mainEntityOfPage`), `BreadcrumbList` (not home), `FAQPage` built from the same array that renders the visible FAQ.
- `ItemList` (position, name, url `/carrier/?dot=N`) on every ranked list, state hub, city hub with a list, new-this-week and the states hub (states). `Dataset` on home and state hubs (temporalCoverage = the 24-month window, spatialCoverage, creator FMCSA, `isBasedOn` the data.transportation.gov sources). `WebSite` + `SearchAction` (`/search/?q=`) on home.
- Honest dates: `datePublished` is the day the page first went live, from `scripts/published.json` (commit it; `node scripts/build-pages.mjs <site> --record` adds new paths after a data release). `dateModified` and the sitemap lastmod are the data build date (new-this-week: the latest registration it lists, published = the week's start). Never stamp "today".
- Unique title and description per page, one self canonical.

## Design direction: financial data terminal (owner, 2026-12-15)
The look is a Bloomberg-terminal / Wall Street data desk (not a copy: no logos or names). **Keep**: the amber-on-near-black signature (light "paper terminal" variant), the ticker band of national figures and each state's vehicle OOS with its move vs national (slow scroll, pauses on hover/focus, still for `prefers-reduced-motion`), monospace tabular figures for numbers, small uppercase mono labels, dense tables with thin rules, quote-box stat tiles. **Avoid** the "wacky": uneven spacing, shouting uppercase on long text, a phone header that wraps into a block, tables cut off on phones. Rules:
- Up/down vs national: `▲ +1.8 pts` red when worse, `▼` green when better; arrow and sign are text, colour is only the second cue.
- Post prose, answers, H2 questions, advice and FAQ are readable sans-serif in sentence case; uppercase mono only for small labels.
- Phones: one-row nav under the logo, 2 x 2 stat tiles, secondary table columns (`class="x"`) hidden under 600 px, never sideways scroll.
- One stylesheet `assets/css/site.css` (+ small per-area files); no decorative additions.
- Quick DOT lookup: on screens 860 px and under (where the header search box is hidden) it is the amber `Lookup` button in the header's first row (`.hdr-lookup`); the floating `.lookup-fab` shows only on wider screens. Nothing may float over text on a phone.

## Footer (one markup, every page)
- Source: `footerHtml()` in `assets/js/footer.js` (pure module). `build-pages.mjs` writes it into every generated post and, after the build, into every fixed page copied into the site folder (not when building into the repo itself). `core.js` imports it only as a fallback when a page has no footer (repo-root preview). Never hand-write a footer in a page.
- Contents, in order: brand line with the tagline "U.S. trucking safety data by state and city, in plain English."; a nav with four columns: States (all 56 codes as a board, sorted by code; a place without a post links to its interactive view `/state/?st=XX`; plus All states), Top lists (National facts, the national lists that exist, New companies this week `/#new`, All rankings), Tools and learn, About (How it works, Ranking method, Data sources, Privacy, Cookie settings button `#cookie-settings`); then the data line "Data: FMCSA public records via data.transportation.gov, as of <build date>. Not affiliated with FMCSA or USDOT." (`#built-at`), the "averages, not a verdict" disclaimer with the SAFER link, and the copyright year (data build year).
- Layout: amber top rule, small uppercase mono column labels, sans links; 4 columns, 2 under 860 px (states across the top), 1 under 360 px; links at least 24 px tall (about 40 px on phones). No email or contact address as text.
- It repeats on ~3,900 pages: 3,153 bytes now (~0.9 KB gz), each 1 KB added costs ~4 MB of site. Every link must resolve (`check-pages.mjs` checks them); add only links to pages that exist.

## Driver tools (every page, added by core.js `setupDriver`)
- **What**: a "Near me" button in the header, and a dock with **Driver** (left-edge tab from 1240 px, else a button) and **Axle fix**. On phones (860 px and under) the dock is a slim bar at the bottom; it hides while the footer is on screen and while the cookie banner is open. Nothing is in the page HTML: core.js adds the buttons (about 0.75 KB gz with their CSS in site.css, per page). Everything else loads on first tap: `assets/js/driver.js` (drawer, shared helpers), `driver-axle.js`, `driver-near.js`, `assets/css/driver.css`, and the data below.
- **Driver desk drawer**: state size and weight limits (state picker; defaults to the page's state on `/state/<st>/` and `/city/<st>/...` pages, else the last state picked, localStorage `dd-driver-st`) and the G.O.A.L. (Get Out And Look) checklist with a small animation (still for `prefers-reduced-motion`).
- **Axle fix**: scale ticket (or an example) against the chosen state's limits; says which group is over and animates the slide that fixes it. Rules of thumb only, labelled "Approximate. Re-scale after every move": trailer tandem 250 to 500 lb a hole, fifth wheel about 500 lb a notch. Gross over: no slide fixes it. Kingpin check assumes a 53 ft trailer and 6 in holes. Steer limit = the state's single-axle figure unless the driver types a tire/axle rating. Forms carry `.tool-form`, so typed weights never reach analytics.
- **Near me**: asks for the location only when "Use my location" is tapped, never on load. The nearest city page is computed in the browser from `/assets/driver/near.json` (written by build-pages.mjs from `scripts/city-coords.json`; only cities and lists that were built). Coordinates are never sent or tracked (events `near_me_open`, `near_me_result` carry no location; a picked state is sent). Denied or unavailable: a state picker.
- **Truck limits data** `assets/driver/truck-limits.json` (51 records, 50 states + DC, checked 2026-12-15): kingpin to rear axle, steer rule, single, tandem, gross, notes, sources, confidence. **Official sources only** (statutes on legislature sites, state DOT/DPS/DMV pages, FHWA, eCFR). **Never copy industry charts** (J.J. Keller, bigtruckguide and the like; they have known errors) and never name or attribute any company's card. Display rules: steer shows what the law sets (no made-up 12,500); CT, NY and MA headline the federal Interstate 20,000/34,000 with the state's higher figure in a note (`off`); WY gross reads as the bridge formula, not 117,000 (`grossText`); a null is "Not confirmed, check the state", never a guess; medium-confidence states carry a "Verify" marker. **Recheck every state once a year** (and when a legislature changes a limit): update the figures, sources and `checked` date together.
- **City coordinates** `scripts/city-coords.json`: from the US Census Gazetteer (public domain), via `node scripts/build-city-coords.mjs <dataDir> [gazetteerDir]`. Re-run and commit after a data release that adds city pages; build-pages prints how many city pages have no coordinates (2026-12-15: 39 of 2,543, left out of Near me).

## How it is built
- Static site, no framework, no bundler. ES modules in `assets/js/`. `core.js`: shared layout (header, ticker, footer fallback via `footer.js`), `getMeta`, `getCarrier`, `searchNames`, `track()`. Page-only code loads lazily. `datalayout.js` is the single source of data file paths.
- Theme: `data-theme` on `<html>`, localStorage `dd-theme`; every page has the same head snippet (Google tag + consent defaults, color-scheme metas, inline theme script before the stylesheet).
- Analytics: GTM `GTM-K33VF7V5` to GA4, Consent Mode v2 (denied by default in EEA/UK/CH), banner in `consent.js`, choice in localStorage `dd-consent`. Events via `track()`; `page_type` keeps the old names (`learn-mc-number`, `tool-hos`, `ranking`) so reports stay comparable.

## Data
- Sources: data.transportation.gov (Socrata): census `az4n-8mr2`, inspections `fx4q-ay7w`, crashes `aayw-vxb3`, licensing `6eyk-hxee`, OOS orders `p2mt-9ige`, Motus `b7hi-urve`, violations `876r-jsdb`. 24-month window.
- `scripts/build-data.mjs` (env: `STATES`, `DATA_LAYOUT=2`, `CACHE_DIR`, `BUILD_OUT_DIR`, caps) and `scripts/build-violations.mjs` (env: `STATES`, `VIOL_PARTS_DIR`, `NATIONAL_STATES=all`, `RESUME=1`; run with `node --max-old-space-size=256`).
- Raw downloads and backups live OUTSIDE the site folder in `/Users/gradikayamba/dotdecoded-cache/`; never deploy it.
- Coverage: 56 places (50 states, DC, PR, GU, VI, AS, MP).

## Build pipeline and deploy
1. New data: build locally, `tar -czf data.tar.gz data`, publish a release `data-YYYYMMDD-...`.
2. `.github/workflows/deploy.yml` (push to main, or `gh workflow run deploy.yml` after a data release): downloads the newest `data-*` release into `_site`, then `build-fixed.mjs _site` (fixed pages, assets, CNAME, old-name stubs), `build-pages.mjs _site`, `build-sitemaps.mjs _site`, `check-pages.mjs _site`, then fails the deploy if the site is over 1 GB.
3. Sitemap `/sitemap.xml`: indexable fixed pages (routes.mjs) and the generated posts only; never query-string views, company pages or stubs.
- Size (2026-12-15, after the footer): ~124 MB of posts, ~3,900 posts, 920 MB site in all by the deploy check's byte count (910 MB by `du -sh`). GitHub Pages: 1 GB site, ~100 GB/month bandwidth.

## Local preview and checks before reporting done
- Build like deploy into a scratch folder with `data` symlinked:
  `mkdir -p /tmp/site && ln -s "$PWD/data" /tmp/site/data && node scripts/build-fixed.mjs /tmp/site && node scripts/build-pages.mjs /tmp/site && node scripts/build-sitemaps.mjs /tmp/site && node scripts/check-pages.mjs /tmp/site`
  then `python3 -m http.server 8080 --bind 127.0.0.1` in that folder. (Serving the repo root also works for fixed pages, without posts or home.)
- `check-pages.mjs` must pass: unique titles/descriptions, self canonicals, JSON-LD parses with the types each kind needs, FAQ questions visible, no dashes, every internal link resolves, no `.html` links, sitemap only indexable existing pages.
- `node scripts/tests/datalayout.test.mjs`; acceptance suite `PLAYWRIGHT_PATH=<playwright> node tests/acceptance.mjs --base http://127.0.0.1:8080 [--states GA,TX]` (budgets, data caps, privacy scan, typing test).
- Load the real pages in a browser: both themes, 390 px and 1280 px, no page errors, no sideways scroll. In every browser test block `googletagmanager.com` and `google-analytics.com` and set localStorage `dd-consent`.

## Working conventions
- Commit or push only when the owner asks. Don't commit `data/`, `history/`, screenshots, or the old `build-data.yml` workflow (it commits data; to be replaced).

## Next: the blog layer (not built yet)
Owner direction 2026-12-15: a `/blog/` index (newest first, excerpts, paginated plain HTML), topic hubs (By state, Rankings, New companies, National facts), standalone national question posts where the data answers with a meaningful table (most carriers, highest/lowest OOS, most crashes per carrier, most new companies this week/month, biggest US fleets, state vs neighbours), "Related posts" at the bottom of every post, `/feed.xml` with honest dates (published.json and data dates), `Blog`/`BlogPosting` schema, and latest posts on the home page. Same quality bar and size limit.
