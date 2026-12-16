# DOTDecoded

U.S. trucking safety data by state and city, in plain English. Built from free FMCSA public data.
Live at https://dotdecoded.com (GitHub Pages, repo dotdecoded/dotdecoded). TODO.md is the short checklist;
docs/ROADMAP.md holds every planned feature with its data source, status and warnings.

**Who it is for: everybody.** Anyone curious about trucking where they live (families, researchers,
journalists), shippers and brokers picking a carrier, and drivers picking a company. Write for the general
reader first; drivers and shippers are sub-cases, never the default audience.

**What it is: a data blog.** Every generated page is a post that answers one question from the data
("Best trucking companies in Georgia (2026)", "Which state has the most trucking companies?"). It is about
**states and cities, not single companies** (owner, 2026-12-15): place facts and comparisons lead, company
names appear only in supporting tables. Never write "Marten LLC is this and that".

## Read first (2 minutes)
- **Product**: a data blog of state, city and list posts built from free FMCSA records, for everybody. Company views exist only as noindex lookups. The look is a financial data terminal.
- **Master plan**: the owner's book "Trucking Site: The Complete Book v4" (2026-12-14). It is distilled in docs/ROADMAP.md with the owner's later overrides ("Decisions since the book"). Where they differ, the later decision wins.
- **Hard rules**: the non-negotiables below; no thin pages; no dashes or emojis in visible text; never commit data or generated pages; never push `main` without the owner's go.
- **Before you change anything**: read TODO.md and the ROADMAP row for the feature, check `git log` and the open branches (other agents may be working), and add a TODO item if the work is new.
- **Before you report done**: the pre-ship checklist below, then mark the TODO and ROADMAP items done in the same commit.
- **Do not ask what is already decided here.** Ask the owner only for the open decisions listed in TODO.md ("Owner decisions"), anything that costs money or changes hosting, and anything that would publish a new kind of personal or company-level data.

## Rules that are never broken (non-negotiables, from the book and the owner)
- Never publish phone numbers, emails, owners' names, street addresses, plates or VINs. The data build scrubs names/DBAs with no letters, SSN/EIN/card/VIN shapes and any 9+ digit run, and drops a name left with fewer than 3 letters.
- Crash reports don't show fault: say so under every crash number, in tables, tiles, prose and charts. Never name or suggest a company as the cause of a crash, and never write "hire a lawyer".
- Only compare rates after 5+ inspections; only rank after minimums (safest: 10 trucks, 20 driver and 20 vehicle inspections; trend: 5+ checks in each year). Below a minimum the page says "not enough data".
- Lead with "best" lists, not "worst" lists. Show the formula on the method page (/about/).
- Don't republish the SMS/CSA percentiles or scores Congress had FMCSA hide in 2015 (that includes the SMS datasets `kjg3-diqy`, `rbkj-cgst`, `4wxs-vbns`, `8mt8-2mdr` and the monthly summaries); use raw inspection, crash and census facts.
- Date and source under every number, table and chart (screenshots travel without context). Every company view and lookup links to its live SAFER record (`https://safer.fmcsa.dot.gov/`).
- Facts, not verdicts: never "safe to use"; the job-offer checker says "matches an active company"; say "not enough data" instead of guessing. No invented facts, no legal or financial promises.
- Don't scrape SAFER or the medical examiner registry. Never use FMCSA contact info (emails, phones) for outreach: use the contact info on a company's own website.
- Self-reported figures (trucks, drivers, miles, cargo boxes) are labelled as self-reported; a name change, a fleet drop or a revocation is stated as a dated fact, never with a reason.
- Never put an API token in the repo: GitHub secrets only (SODA_APP_TOKEN).
- **Secrets (state as of 2026-12-16).** `DATA_DISPATCH_TOKEN` is SET on dotdecoded/dotdecoded: a fine-grained personal access token, resource owner the `dotdecoded` organization, repository access only `dotdecoded-data`, permission Contents read and write (Metadata read-only is automatic). It lets `weekly-data.yml` and `deploy.yml` start the data site deploy. `SODA_APP_TOKEN` is NOT set yet (strongly recommended: without it Socrata throttles the runner hard, see Pitfalls "Socrata throttling on runners"). Check with `gh secret list -R dotdecoded/dotdecoded` (shows names and dates, never values).
  - **Expiry:** fine-grained tokens expire. When one does, `weekly-data.yml` still publishes the release and saves history, then fails at the data site step with an auth error. Fix: the owner regenerates it (profile picture, Settings, Developer settings at the very bottom of the left menu, Personal access tokens, Fine-grained tokens, the token "dotdecoded data deploy", Regenerate) and saves it with `gh secret set DATA_DISPATCH_TOKEN -R dotdecoded/dotdecoded`, then re-run the failed workflow. A new token must pick resource owner `dotdecoded`, not the personal account, and an expiry well past January 1 (the New Year run needs it).
  - **Handling a token:** tell the owner to run `gh secret set` in their own terminal and paste it there, never into the chat. If one is pasted into the chat anyway, set it with `printf '%s' ... | gh secret set ...` (never echo it into a file, log, commit or report), confirm access with `gh api repos/dotdecoded/dotdecoded-data --jq .permissions.push`, and mention that regenerating it is the safe option. Never print a secret value back.
- **Never commit generated data or pages** (`data/`, snapshots, `/state/*/`, `/city/*/`, `/us/`, `/states/`, sitemap, old-name stubs). Data ships as a GitHub Release file. The one exception is the weekly summary `history/<YYYY>-W<NN>.json` (aggregates only, owner approved 2026-12-15; see "Weekly history").
- Keep pages light for phone data: data files are capped (company/MC files 20 KB gz, others 35 KB gz); measure before adding anything heavy.
- Tracking: the owner wants everything tracked. Page text must say truthfully what analytics records. Only email addresses are masked in tracked text.
- No em or en dashes anywhere a visitor reads (`noDash()` in build-pages is a safety net, not a licence). No emojis.

## URLs (clean paths only, since 2026-12-15)
- Every page is a folder URL with a trailing slash, lowercase, never `.html`: `/about/`, `/search/`, `/compare/`, `/check/`, `/saved/`, `/glossary/`, `/learn/`, `/learn/<topic>/`, `/tools/`, `/tools/<tool>/`, `/violations/?st=`, `/new/?st=`, `/rankings/?st=&r=`, `/state/?st=` and `/city/?st=&city=` (interactive views, `live=1` keeps them), `/carrier/?dot=`.
- Generated posts: `/` (home), `/states/`, `/state/<st>/`, `/state/<st>/<list>/`, `/state/<st>/new-this-week/`, `/us/new-this-week/`, `/us/<list>/`, `/city/<st>/<city>/`, `/city/<st>/<city>/safest/`, and the CDL school posts `/us/cdl-schools/`, `/state/<st>/cdl-schools/`, `/city/<st>/<city>/cdl-schools/` (a city CDL post can exist without a city hub). Path helpers: `assets/js/paths.js` (shared with the browser).
- **Company views** (`/carrier/?dot=N`) are noindex lookups. Every link to one carries `rel="nofollow"`; they are never in the sitemap and no new single-company pages are made (the data site is already ~795 MB of its own 1 GB Pages limit).
- `scripts/routes.mjs` is the one table of fixed pages: clean URL, old file name, source file, indexable. Add a row when adding a fixed page. Source files live at `<folder>/index.html` and carry `<base href="/">`, so their relative `assets/` and links resolve from the root (data paths go through `dataUrl()`, see Data hosting); write links root-absolute (`/learn/mc-number/`) and in-page anchors with the page path (`/about/#sources`), because `#x` alone resolves to `/#x` under that base. `history.replaceState` must use `location.pathname + '?...'` for the same reason.
- Old `<name>.html` addresses are tiny noindex stubs written at build time (`build-fixed.mjs`) with a canonical to the new URL and an immediate redirect that keeps query and hash. Never link to them.

## Posts: the page model (scripts/build-pages.mjs)
Each post: breadcrumb, H1 (the question or the claim people search), a one-sentence answer under it, the
"Data as of" date and source line, 2-3 short paragraphs, sections under H2s phrased as real questions, a
"What does this mean for you?" advice section, a visible FAQ of 3-5 questions answered from the page's own
data, the source line. Tables carry the detail; the prose carries only the one or two most useful facts.
- Home `/`: national facts (stat tiles; most carriers, safest/riskiest states, most new companies this week, biggest cities, crashes per 1,000 carriers, driver out-of-service) each linking to its state or city post, advice, all-states table, national lists. Pre-rendered at build; not written when building into the repo itself, so the tracked `index.html` stays the no-data fallback and the source of the Google tag block.
- State hub, list posts (state, national, city), city hub, new-this-week, states hub. National lists and the US violations view switch on only when all 56 places are built.
- **New this week** (owner 2026-12-16, "show all, no limits"): a state post `/state/<st>/new-this-week/` lists every registration of its week (no row cap; TX, the biggest, about 12 KB gz of HTML) and needs `NEW_MIN` (10). The national post `/us/new-this-week/` (kind `newUs`, only when all 56 places and `states/US.json` are built and share one week) ranks all 56 places (count, share, per 1,000 carriers for places with 1,000+, last 30 days, change vs the last saved week from `history/` when one exists), lists the 15 busiest cities, pre-renders the newest `NEW_US_SHOW` (100) companies, and gives every place below `NEW_MIN` a section `#st-<st>` with its companies (`#small` for the places with none). So every company of the week is reachable from it without JavaScript (state post or section). "Show all" loads the rest on demand (`assets/js/new-us.js`, imported by a one-line inline module on that page only): the national files `states/US-new-week.json` + `-2`, `-3`... (`usNewWeekPath`, 500 rows each, about 13 KB gz; written by build-data's assembly) or, on an older release without them, every place's own `-new.json` (about 270 KB gz). Rows use the same markup on both sides (`assets/js/new-week.js`, pure). State hubs link to their post and the national post; a hub without a post says "N new companies registered this week" and links to its section. Linked from home ("most new" facts and National lists), `/states/` and the footer. 2026-12-15 data: 1,528 companies, 34 state posts, 17 places listed on the national post, 5 with none; national post 16 KB gz HTML, 35.3 KB first visit (budget 47).

### Quality bar: no thin pages (owner rule)
A page exists only with enough real, distinct data to say something specific: several figures, a comparison, and a table of at least 10 carriers. Below the bar it is skipped, never padded. Every number comes from the data; a missing figure drops its sentence. Thresholds sit at the top of `build-pages.mjs` (`MIN_ROWS`, `STATE_MIN`, `DUP_OVERLAP`, `NEW_MIN`, `HOME_STATE_MIN`) and in `assets/js/paths.js` (`CITY_PAGE_MIN`); the build prints what each cut, report those numbers when changing them.
- State hub: 200+ carriers and 500+ inspections (cuts VI, AS, MP).
- List posts: 10+ rows; a list sharing 60%+ of its top carriers with one already kept (order: safest, biggest, size bands, then the rest) is dropped.
- City hub: 100+ carriers, 25+ inspected, 200+ inspections, 10+ plausible fleets. City safest post: 10+ qualifying fleets.
- New this week: 10+ registrations in the 7 days for a state post; places below it are listed on `/us/new-this-week/` instead. Home "per carrier" comparisons: states with 1,000+ carriers.
- CDL schools (`SCHOOL_MIN`, `SCHOOL_CITY_MIN`): a state post needs 10+ public in-person training locations, a city post 10+; smaller cities stay in the state post's table. List of 2026-12-16: 49 state posts (cut: AS, GU, MP, VI with none, DC 3, PR 1, RI 4), 22 city posts, plus `/us/cdl-schools/`.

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
- Phones: one-row nav under the logo, 2 x 2 stat tiles. **Tables never hide data on small screens** (owner 2026-12-15): every column stays and a wide table scrolls sideways inside its own box; the page itself never scrolls sideways. (`class="x"` on secondary columns is left in the markup but hides nothing now.)
- One stylesheet `assets/css/site.css` (+ small per-area files); no decorative additions.
- Quick DOT lookup: on screens 860 px and under (where the header search box is hidden) it is the amber `Lookup` button in the header's first row (`.hdr-lookup`); the floating `.lookup-fab` shows only on wider screens. Nothing may float over text on a phone.

## Tables: sortable, scroll in their box, sticky header (owner 2026-12-15)
Every data table sorts by clicking a column header (asc/desc toggle, ▲/▼ after the active label as text, `aria-sort` on the `th`, the header is a `<button>` so the keyboard works). Rules, all in `assets/js/sortable.js`:
- **Opt in**: `<table data-sort>` with a `<button>` in each `th`. Generated posts get this for free: `sortableTables()` (`scripts/table-markup.mjs`) rewrites every `<table class="t">` with a `<caption>` once the page is built (adds `data-sort`, the buttons, `class="rk"` when the first column is `#`, and the focusable wrapper). JS-rendered tables write the same markup (`charts.js` and `violations.js` "Show as table", `tools/cost.js`, `learn/mcs-150/`). The interactive carrier lists (`carrier-table.js`, `lists.js`, `violations-page.js`) keep their own sort, which sorts the whole list including rows not loaded yet; same arrows and rules.
- **Loading**: zero code until used. `core.js` has one delegated click listener that imports `sortable.js` on the first header click (works for tables rendered later), and a scroll listener that imports `sticky-head.js` on the first scroll of a page with a table.
- **Hit area**: a click anywhere in a header cell sorts, not only on the label (`core.js` clicks the cell's button; the floating copy does the same), for `data-sort` tables and the interactive lists alike. The label is often half the cell or less (owner report 2026-12-16 on the home all-states table).
- **Guards**: `check-pages.mjs` fails any page (generated or fixed) with a table in a `.table-wrap` that lacks `data-sort`, a `<button>` in every header cell, the focusable labelled box, or a page module that imports `core.js`. Browser test `PLAYWRIGHT_PATH=<playwright> node tests/tables.mjs --base http://127.0.0.1:8080 [--chrome <executable>]`: one page of each kind (from `pages.json`) plus home, `/states/` and `/learn/mcs-150/` at 390 and 1280 px; every column sorts and reverses with `aria-sort`, a click beside the label sorts, the floating header shows under the site header inside the tallest table, sorts on click without moving the page, and is gone after the table; no console errors.
- **Values**: a cell's `data-sort-value` if present, else its first line (text before `<br>`/`<small>`), first figure parsed (commas, %, pts, ▲/▼ ignored). Write `data-sort-value` in the build where the text does not sort (dates: `20261212`; the chart month column: its row index). Column type: `th` `data-type="num"|"text"`, else `class="l"` is text, `class="num"` or any column of a `.t` table is numeric, else text.
- **Direction**: numbers biggest first on the first click, text A to Z. Rate columns (OOS, out of service) start lowest first (`data-sort-first="asc"`, added by `sortableTables()` for headers matching OOS/out of service), so the first view is the best (the "lead with best" rule). Empty, "Too few", "None", "n/a", "Not given", "Unclear" always sort last. Ties keep the published order.
- **Ranks**: rows move, text never changes: `#` keeps the published rank, and clicking `#` restores the published order. ItemList JSON-LD stays the published order.
- **Pinned rows**: mark them in the build with `data-pin` (the "United States" row and a city page's state row in `placeTable`, the cost tool's Total); they stay at the bottom in their order. Never guess pinned rows from text.
- **Small screens**: `.table-wrap` scrolls sideways (`overflow-x: auto`, `position: relative` so `.sr-only` text inside cells stays in the box instead of widening the page), has `tabindex="0" role="region" aria-label="<caption>"`, the first column (and in `.rk` tables `#` plus the name) is `position: sticky` with an opaque background, numbers do not wrap, names wrap at 10.5rem on phones, and a right-edge shade (CSS scroll-shadow background, no JS) shows more columns and disappears at the end.
- **Sticky header**: `overflow-x` stops `position: sticky` from holding a header to the page, so `sticky-head.js` shows a copy of the header row (`.thead-float`, `position: fixed`, `aria-hidden`, buttons out of the tab order) under the site header (top 0 on phones, where the header is not sticky) while a table's top is above it and its body is on screen. The copy is a scroll box kept at the table's `scrollLeft`, takes the real cells' widths every frame, re-clones when the real header changes (aria-sort), and passes clicks to the real buttons without moving the page.
- **Bytes** (2026-12-15): about 0.5 KB gz eager per page (CSS ~0.36 KB, core.js ~0.13 KB, 40 to 110 B of markup per post); `sortable.js` 1.4 KB gz and `sticky-head.js` 1.4 KB gz load only when used. Site +2.8 MB raw over ~11,400 tables (no `type` on the generated buttons to save ~1 MB: no table is in a form).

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
- Static site, no framework, no bundler. ES modules in `assets/js/`. `core.js`: `DATA_BASE`/`dataUrl()` (where data is fetched from), shared layout (header, ticker, footer fallback via `footer.js`), `getJSON`, `getMeta`, `getCarrier`, `searchNames`, `track()`. Page-only code loads lazily. `datalayout.js` is the single source of data file paths.
- Theme: `data-theme` on `<html>`, localStorage `dd-theme`; every page has the same head snippet (Google tag + consent defaults, color-scheme metas, inline theme script before the stylesheet).
- Analytics: GTM `GTM-K33VF7V5` to GA4, Consent Mode v2 (denied by default in EEA/UK/CH), banner in `consent.js`, choice in localStorage `dd-consent`. Events via `track()`; `page_type` keeps the old names (`learn-mc-number`, `tool-hos`, `ranking`) so reports stay comparable.

## Data
- Sources: data.transportation.gov (Socrata): census `az4n-8mr2`, inspections `fx4q-ay7w`, crashes `aayw-vxb3`, OOS orders `p2mt-9ige`, authority and insurance from Motus (`inys-ebih`, `b7hi-urve`, suspension notices `nnvr-vhtn`; `scripts/authority.mjs`, see "Operating authority (Motus)"), violations `876r-jsdb`. 24-month window. CDL schools: FMCSA's Training Provider Registry download (not on Socrata; see "CDL schools").
- `scripts/build-data.mjs` (env: `STATES`, `DATA_LAYOUT=2`, `CACHE_DIR`, `BUILD_OUT_DIR`, caps; `BUILD_ANCHOR`, `BUILD_PHASE`, `BUILD_PARTS_DIR` for staged parts) and `scripts/build-violations.mjs` (env: `STATES`, `VIOL_PARTS_DIR`, `NATIONAL_STATES=all`, `RESUME=1`; run with `node --max-old-space-size=256`).
- Raw downloads and backups live OUTSIDE the site folder in `/Users/gradikayamba/dotdecoded-cache/`; never deploy it.
- Coverage: 56 places (50 states, DC, PR, GU, VI, AS, MP).

## Data hosting (since 2026-12-16): two Pages sites
- The data files are NOT in the dotdecoded.com Pages artifact. They are served by a second Pages site, repo
  `dotdecoded/dotdecoded-data`, at `https://data.dotdecoded.com/` (Cloudflare-proxied CNAME `data` -> `dotdecoded.github.io`;
  fallback `https://dotdecoded.github.io/dotdecoded-data/`). Its layout mirrors `data/` without the prefix:
  `data/meta.json` -> `https://data.dotdecoded.com/meta.json`. GitHub Pages sends `Access-Control-Allow-Origin: *`.
  Its `release.txt` names the data release it serves. That repo holds only a README, `.nojekyll`, `.gitignore`, `CNAME`
  and its workflow; never commit data there either.
- Browser: every data fetch goes through `getJSON()` in `core.js`, which maps `data/...` to `DATA_BASE + ...` with
  `dataUrl()`. `DATA_BASE` is the one setting (one line, single-quoted, ends in `/`; the deploy workflow and the
  acceptance suite read it). New code fetching data must use `getJSON`, never a bare `fetch('data/...')`. Nothing
  reads data same-origin (`assets/js/pack/reader.js` is an unwired spike with its own `configure({ base })`).
- Build: the scripts still read the local `data/` (the deploy unpacks the release into `_site/data`), then the
  deploy deletes `_site/data` before upload. Main artifact: ~125 MB (was ~920 MB).
- Order: data site first, then the main site. A main site built from release X must not go live while the data site
  serves an older release (or the reverse for long): pages and data would disagree.

## Build pipeline and deploy
0. **Automatic, every week**: `.github/workflows/weekly-data.yml`. Since 2026-12-16 (owner) it is **staged**: no
   Socrata token needed. The build is cut into 114 parts fetched a few per run over the weekend and kept in a draft
   release `stage-<cycle>`; the run that completes the set assembles and publishes (details: "Staged weekly data"
   below). With the `SODA_APP_TOKEN` secret set, the scheduled run does a **one-shot** build instead (one job, as before).
   Either way the same `publish` job runs the guard `scripts/check-data-release.mjs` (all 56 places with carriers,
   every state file, no empty or unparsable file, viol view complete, under 1 GB; vs the previous release: data date
   newer, US carriers no more than 5% down or 10% up, any place with 500+ carriers no more than 15% down, national
   inspections no more than 10% down), the datalayout test and a full page build + `check-pages.mjs` on the new data.
   Only if all pass: `data.tar.gz` (top folder `data/`, as every release) to a **draft** release, size checked, then
   published as `data-YYYYMMDD-all56` (data date; `-2`, `-3` on a same-day rerun) and marked Latest. Then it
   dispatches `weekly-history.yml -f tag=<tag> -f deploy=false`, deploys the data site (step 2, by
   `repository_dispatch`, needs `DATA_DISPATCH_TOKEN`; without it the run fails at that step with the manual commands,
   after the release and history are saved), waits for its `release.txt`, runs `deploy.yml`, and finally deletes all
   but the newest 4 `data-*` releases (never `snap-*`, never `stage-*`, never the one the data site serves). Manual
   run: `gh workflow run weekly-data.yml` (`-f mode=oneshot|staged`, `-f force=true` skips the comparison with the
   previous release for a deliberate big change, `-f publish=false` is a dry run, `-f deploy=false` publishes only,
   `-f restart=true` starts the staged cycle again). A guard failure publishes nothing: read the `::error::` lines,
   and if FMCSA really changed that much, rerun with `force=true` (staged: `-f mode=staged -f force=true`).
1. New data by hand (only if the workflow cannot run): build locally, `tar -czf data.tar.gz data`, publish a release `data-YYYYMMDD-...`.
2. Deploy the data site: `gh workflow run deploy.yml -R dotdecoded/dotdecoded-data` (optional `-f tag=data-...`;
   default newest `data-*` release), wait for it to finish. It fails if over 1 GB.
3. `.github/workflows/deploy.yml` (push to main, or `gh workflow run deploy.yml` after a data release): downloads the newest `data-*` release into `_site`, then `build-fixed.mjs _site` (fixed pages, assets, CNAME, old-name stubs), `build-pages.mjs _site`, `build-sitemaps.mjs _site`, `check-pages.mjs _site`, deletes `_site/data`, then fails the deploy if the site is over 1 GB. Before building it checks the
   data site's `release.txt` equals the release it uses: if not, with a `DATA_DISPATCH_TOKEN` secret (fine-grained PAT,
   dotdecoded-data, Contents read and write) it sends a `data-release` repository_dispatch there and waits up to 30 min;
   without the token it fails with the manual command (step 2), and you re-run it after.
4. Sitemap `/sitemap.xml`: indexable fixed pages (routes.mjs) and the generated posts only; never query-string views, company pages or stubs.
- Size (2026-12-16): main site 125 MB by the deploy check's byte count (~124 MB of posts, ~3,900 posts; it was 920 MB with data/), data site 795 MB. GitHub Pages: 1 GB per site, ~100 GB/month bandwidth (soft) per site.

## Staged weekly data (since 2026-12-16, owner decision)
- To finish a cycle faster by hand: `gh workflow run weekly-data.yml -R dotdecoded/dotdecoded -f mode=staged -f parallel=4` (each fetch job is its own runner; scheduled runs use 1).
Why: anonymous Socrata calls from GitHub's shared runner IPs get throttled for long spells (dry run 49874850802 died at
CA; 49878427939 sat on 429/503 at AZ for 15 minutes and gave up). Short runs on fresh runners spread that out.
- **Parts** (`scripts/stage-lib.mjs` `partIds`, 114): `global` (national averages, OOS orders, dataset dates, pending
  Motus suspension notices: `build-data.mjs BUILD_PHASE=global`), `data-<ST>` x 56 (`BUILD_PHASE=state`, needs global),
  `viol-<ST>` x 56 (`build-violations.mjs VIOL_PARTS_ONLY=1`), `schools` (optional, as in the one-shot build). The
  assembly (`BUILD_PHASE=assemble`, then the violations combine with every part present, then schools) does
  everything that spans places: national lists and the carrier ranks they patch, the national new-this-week files, carrier shards, MC files, search,
  `meta.json`, `build.json`, `viol/US.json` and the national HOS benchmark. A one-shot build runs the very same
  three phases in one process, so the files are the same (checked 2026-12-16 on VT, RI, DE with cached responses:
  staged vs the old one-shot code, every data file byte-identical, only `builtAt`/timings differ).
- **Storage**: a draft release `stage-<cycle>` (never `data-*`, so no reader of data releases sees it; drafts are
  visible only to people and tokens with write access). One `part-<id>.tar.gz` per part, then `part-<id>.json`
  (sha256, bytes, fetch start and end): a part is done when both exist. The cycle's anchor and deadline are in the
  release notes (`<!-- stage-config {...} -->`), written once. A failed part leaves `attempt-<id>.json`. Markers:
  `published.json`, `guard-failed.json`. Parts are a few MB to tens of MB (global 2.2 MB, VT 0.4 MB); GitHub allows
  2 GB per asset and 1,000 assets per release. Drafts are deleted a week after their deadline (`stage-data.mjs prune`).
  Not actions cache (7-day eviction, not visible) or artifacts (per run; cross-run download needs run ids).
- **Schedule** (UTC): weekly window Saturday 00:00 to Tuesday 06:00, hourly at :17; New Year window January 1 00:00
  to January 3 00:00, every 20 minutes (:03, :23, :43) with 4 parallel fetch jobs. A run: `plan` (starts the cycle,
  fetches `global`, hands out parts), `fetch` (matrix; each job takes its fixed list, stops starting parts after
  `STAGE_BUDGET_MIN` and after the first failure), `assemble` when every required part is in, `publish`. Settings
  are the `STAGE_*` env lines at the top of `weekly-data.yml`. The `weekly-data` concurrency group runs one at a time.
- **Skips**: a weekly window whose ISO week already has a `data-*` release does nothing (history keeps one file per ISO
  week and never rewrites a saved one). So the first window after the switch, Saturday 2026-12-19, is skipped
  (2026-W51 has `data-20261215-all56`); the first staged cycle is `wk-20261226`. New Year skips only once a release
  dated January 1 or later exists.
- **Deadline**: Tuesday 06:00 (New Year: January 3 00:00). The 06:17 Tuesday run (January 3 00:17) fails with an
  `::error::` naming the missing parts if the cycle was not published: nothing is published that week and the
  previous release stays live. A complete cycle whose guard failed is not re-assembled every hour.
- **Data date** (`meta.builtAt`): the cycle's anchor, the moment its first run started, before any part was fetched.
  Every date in the build comes from it (24-month window, mileage cutoff year, "new companies" windows), so parts
  fetched two days apart share one window, and the data never claims a date later than its first fetch. The real
  span is `meta.fetched` (`from`, `to`) and per part in `build.json` `fetch`. `viol/meta.json` `builtAt` is the anchor
  too. New Year: the anchor of the January 1 cycle is on or after 00:00 January 1, so "(YEAR)" flips with data
  fetched in the new year only.
- **Progress**: `gh release view stage-wk-YYYYMMDD -R dotdecoded/dotdecoded` (drafts show for the owner) lists the
  assets; the run summary of each `weekly-data.yml` run says how many parts are done, which failed before, and the
  expected finish at the pace so far. `gh run list -w weekly-data.yml -R dotdecoded/dotdecoded`.
- **Stuck week**: if one part keeps failing (look at `attempt-<id>.json` and that run's log), wait (later runs retry
  it), or run `gh workflow run weekly-data.yml -f mode=staged` to add a run now, or `-f mode=oneshot` (best with
  the token). `-f restart=true` drops the cycle's parts and starts again with a new anchor. To refetch one bad part,
  delete its two assets (`gh release delete-asset stage-<cycle> part-<id>.tar.gz` and `.json`). Never edit the notes.
- **Expected timing without a token**: unknown until real runs; the 2026-12-16 dry runs saw throttle spells of 5 to
  15+ minutes on one IP. Weekly: 78 hourly runs for 113 required parts; it works if runs average about 1.5 parts.
  New Year: about 12 fetch jobs an hour; if each gets 2 parts, about 5 hours (published around 06:00 to 08:00 UTC
  January 1), worse with heavy throttling (still within January 1 to 2). The biggest places (CA, TX, FL) are the
  risk: a part fails when one request stays throttled for 6 minutes. With `SODA_APP_TOKEN` none of this applies.
- **Limits**: public repo, so Actions minutes are free; scheduled runs can start late or be dropped at busy times
  (hence :17 and many runs); GitHub disables schedules after 60 days without repository activity (the weekly
  history bot commit counts; a long run of failed weeks would stop it); the runner disk (about 14 GB free) holds
  the parts (~1.5 GB unpacked) and data (~0.8 GB).
- **Tests**: `node scripts/tests/stage-lib.test.mjs` (windows, deadlines, skips, hand-out, failed-part order,
  estimate). End to end without GitHub: `STAGE_LOCAL_DIR=<scratch> STAGE_WORK=<scratch> STAGE_PLACES=VT,RI,DE
  CACHE_DIR=<cache> EVENT=workflow_dispatch MODE=staged node scripts/stage-data.mjs plan`, then `fetch <tag> <ids>`,
  `status <tag>`, `assemble <tag> <outDir>` (`TEST_FORCE_NATIONAL=1` also builds national lists from those places).

## Local preview and checks before reporting done
- Build like deploy into a scratch folder with `data` symlinked:
  `mkdir -p /tmp/site && ln -s "$PWD/data" /tmp/site/data && node scripts/build-fixed.mjs /tmp/site && node scripts/build-pages.mjs /tmp/site && node scripts/build-sitemaps.mjs /tmp/site && node scripts/check-pages.mjs /tmp/site`
  then remove the `data` symlink (as the deploy does) and run `python3 -m http.server 8080 --bind 127.0.0.1` in that folder. Pages fetch
  data from the live data site (`DATA_BASE`), so a local preview shows the deployed data; to preview unreleased data, point
  `DATA_BASE` at a local data server temporarily and never commit that. (Serving the repo root also works for fixed pages, without posts or home.)
- `check-pages.mjs` must pass: unique titles/descriptions, self canonicals, JSON-LD parses with the types each kind needs, FAQ questions visible, no dashes, every internal link resolves (a `#fragment` into a generated page must match an `id` there), no `.html` links, sitemap only indexable existing pages. Every data table in a `.table-wrap` has the sort markup and loader (see Tables).
- `node scripts/tests/datalayout.test.mjs` and `node scripts/tests/school-web.test.mjs`; tables `PLAYWRIGHT_PATH=<playwright> node tests/tables.mjs --base http://127.0.0.1:8080` (Tables section); acceptance suite `PLAYWRIGHT_PATH=<playwright> node tests/acceptance.mjs --base http://127.0.0.1:8080 [--states GA,TX] [--data-base <url>]` (data base defaults to the build's `DATA_BASE`) (budgets, data caps, privacy scan, typing test).
- Load the real pages in a browser: both themes, 390 px and 1280 px, no page errors, no sideways scroll. In every browser test block `googletagmanager.com` and `google-analytics.com` and set localStorage `dd-consent`.

## Data sources and Socrata queries
All FMCSA data comes from data.transportation.gov (Socrata). Join everything on `dot_number`; inspection detail files join to the inspection file on `inspection_id`. Full catalog with status: docs/ROADMAP.md.

| Dataset | ID | State filter | Used now |
|---|---|---|---|
| Company Census (who, trucks, drivers, cargo, rating, MCS-150 date) | `az4n-8mr2` | `phy_state='GA'`, active `status_code='A'` | yes, `build-data.mjs` |
| Vehicle Inspection File (3 years of inspections) | `fx4q-ay7w` | `insp_carrier_state='GA'` | yes (24-month window) |
| Crash File | `aayw-vxb3` | `crash_carrier_state='GA'` | yes |
| Inspections and Violations | `876r-jsdb` | none: fetched by `inspection_id` | yes, `build-violations.mjs` |
| Out-of-service orders | `p2mt-9ige` | | yes |
| Motus Carrier, all with history (official; only part of the registry so far) | `inys-ebih` | `bus_state_code='GA'` | yes, preferred row per docket and type (`scripts/authority.mjs`) |
| Motus Complete Carrier, all with history (every company; FMCSA calls it a validation copy) | `b7hi-urve` | `bus_state_code='GA'` | yes, fills every docket the official file lacks |
| Motus Complete RevokeSuspend, all with history (notices since 2026-05-18) | `nnvr-vhtn` | none: pending notices nationally | yes, pending involuntary suspension notices (global part) |
| Motus Complete AuthHist / Insur / InsHist (full history) | `p9yb-q9bt` / `6w58-hmdi` / `8smm-x75n` | none (by USDOT or docket) | not yet (#21 revoked this week, #18 insurance history) |
| Motus official Insur / InsHist / AuthHist / RevokeSuspend (Motus-era subset) | `c5y8-a4uz` / `3uet-3z4i` / `yu5v-wbh6` / `wb4f-neki` | | not yet |
| Daily change files (official: carrier, insurance, revocations; complete: `dzd7-ses6`, `7ig2-b7mq`, ...) | `nakq-58th`, `x96h-evps`, `e67p-xyd5` | | not yet |
| Licensing and insurance, Carrier (legacy, frozen 2026-05-14) | `6eyk-hxee` | | **no longer used** (since 2026-12-16) |
| Inspections Per Unit (VINs, plates: never publish) | `wt8s-2hbx` | | not yet (fleet age, averages only) |
| Inspections and Citations | `qbt8-7vic` | | not yet |
| ELDT training locations (Training Provider Registry, Excel download, not Socrata) | tpr.fmcsa.dot.gov `/Search` | "Training Conducted In" (state name) | yes, `build-schools.mjs` |

Query keys (append to `https://data.transportation.gov/resource/<id>.json?`):
- `$limit` rows per call, 50,000 at most; `$offset` rows to skip. **Always pair `$offset` with a stable `$order`** (`$order=dot_number` or `$order=:id`), or pages repeat or skip rows. Stop when a call returns fewer rows than `$limit`.
- `$where` for AND, OR, `>`, `<`; `$select` for only the columns you need (and `count(*)` to count first); `$group` for aggregates.
- Many numbers are stored as text: compare with `::number` (`power_units::number > 50`), otherwise "9" > "50".
- `.csv` instead of `.json` gives a spreadsheet. The whole census: `/api/views/az4n-8mr2/rows.csv?accessType=DOWNLOAD` (big).
- App token: `$$app_token=...` avoids throttling (our scripts send it as the `X-App-Token` header). Only from the environment (`SODA_APP_TOKEN`, a GitHub secret); never in code, a file, a log line or a commit.
- Every Socrata call goes through `scripts/soda-fetch.mjs` (`createSodaFetch`): pacing, Retry-After and the retry policy live there only. A new Socrata caller must use it, never a bare `fetch`.
- Privacy is enforced in the build: every pull `$select`s an allow-list of columns and the build fails if a private column (phone, email, officer names, street address, plate, VIN) appears. Keep it that way when adding a pull.

## Refreshing data (what each step does)
`weekly-data.yml` does all of this every weekend (Pipeline step 0, "Staged weekly data"). By hand:
1. `STATES=ALL node scripts/build-data.mjs` (add `CACHE_DIR=/Users/gradikayamba/dotdecoded-cache/...` while developing, `SNAPSHOT=1` to also write a gitignored `snapshots/<st>/<date>.json.gz`, `SODA_APP_TOKEN` if set). Pulls census, inspections, crashes, Motus authority and OOS orders for the 24-month window, computes national averages, writes `data/` (carriers, mc, search, cities, rankings, states, meta.json) in a temp folder and swaps it in only if the whole build succeeds. Fails on any file over its size cap or more than `MAX_FILES`.
2. `node --max-old-space-size=256 scripts/build-violations.mjs` with the env in the Data section. Writes `data/viol/`. When the 24-month window moves, the national parts need one full refetch (see the script header).
   Then `node scripts/build-schools.mjs data` (add `CACHE_DIR=/Users/gradikayamba/dotdecoded-cache/tpr` to keep the downloaded list). Writes `data/schools/`. Without it the release has no CDL school posts (the build skips them quietly). `weekly-data.yml` runs it after `build-violations.mjs`, not fatal: a failed registry download ships the release without `data/schools` and a warning in the run summary.
3. Check it: `node scripts/tests/datalayout.test.mjs`, a local build of the pages (below) and the acceptance suite.
4. Ship it: `tar -czf data.tar.gz data`, publish a GitHub Release tagged `data-YYYYMMDD-<what>` with that file, then `gh workflow run deploy.yml` (the deploy always uses the newest `data-*` release).
5. New posts get a first-publish date: `node scripts/build-pages.mjs <site> --record` adds new paths to `scripts/published.json`; commit that file.
6. After a release that adds cities, re-run anything that depends on the city list (for example the "Near me" coordinates, once that branch lands).

## CDL schools (ROADMAP #13, since 2026-12-16)
- **Source**: FMCSA's Training Provider Registry (tpr.fmcsa.dot.gov) publishes every registered entry-level driver training (ELDT) location as one public Excel file, the "Download all Training Locations" button on `/Search` (`/content/Locations/Location-List-<YYYYMMDD_HHMM>.xlsx`, renamed on every refresh, so `scripts/build-schools.mjs` reads the link from the search page). It is not on data.transportation.gov (checked 2026-12-16). A US government work, no login or terms against download; never scrape the registry's search results or record pages. The registry's web services (Developer's Toolkit) are only for state licensing agencies and providers, with credentials: do not use them.
- **Script**: `node scripts/build-schools.mjs <dataDir> [file.xlsx]`, no dependencies (a small zip reader plus regexes). It checks the header row and column groups and fails if FMCSA changes the layout, rather than guess. Writes `data/schools/<ST>.json` (cols `name`, `provider`, `city`, `f`, `web`; `travel` rows `name`, `provider`, `f`, `web`; `web` is left off the end of a row with no website; `counts`) and `data/schools/meta.json` (list date, source, national counts), swapped in whole; 35 KB gz cap per file (CA is about 10.4 KB, TX 8.6 KB, since websites were added; 9.0 and 6.7 before).
- **What is kept**: active locations only. Listed: public enrollment, in-person (with city) and traveling trainers. Counted only: private enrollment ("train only their own people": carriers, school districts) and online theory providers. `f` is a bit mask of the 13 training flags in the file's own `flags` list (Class A, B, passenger, school bus: theory, range, public road; hazmat: theory only, by rule).
- **Websites** (owner decision 2026-12-16): a school's name links to its own website only when the registry file's Website column lists one for that location; no link otherwise, never a guessed or searched site. `webUrl()` in `build-schools.mjs` cleans it: trim, `https://` added when the scheme is missing, host lower-cased, trailing `/` and `#fragment` dropped, ad-tracking parameters (`utm_*`, `gclid`, `fbclid`, `gad_*`, ...) removed; rejected: anything with `@` (emails typed into the field, the only rejects in the 2026-12-16 file: 4 of 2,325), IPs, localhost, ports, no real host name, placeholders (`N/A`, `none`, `www`, example.com, mail providers' home pages), phone-shaped values, over 300 characters. Social-media and site-builder pages (facebook.com, sites.google.com, wixsite) are kept: that is what the provider listed. The script logs kept vs rejected with examples. On the pages the link is `rel="nofollow ugc"`, same tab like the site's other outside links, `aria-label` "<name>, website as listed in the registry"; the link text stays the name so sorting is unchanged. ItemList JSON-LD gets `url` only for the school's own site (not a social-media profile). Tests: `node scripts/tests/school-web.test.mjs`. 2026-12-16 file: 1,988 of 4,291 listed in-person locations and 319 of 865 traveling trainers have a website.
- **Privacy**: the file has phone, email, website, street address and ZIP columns; the script never reads phone, email, street or ZIP (column allow-list; the website goes through `webUrl()`) and drops any name that looks like a phone, email, URL or ID number. "Person DBA Business" keeps only the business name. Rows a provider marks "Do NOT Use" are dropped. School names can be a person's name (a sole proprietor without a DBA): owner decision 2026-12-16, shown under the name FMCSA publishes.
- **Pages** (`build-pages.mjs`, "CDL schools" block): `/us/cdl-schools/` (kind `schoolsHub`), `/state/<st>/cdl-schools/` (`schools`), `/city/<st>/<city>/cdl-schools/` (`schoolsCity`); Article, BreadcrumbList, FAQPage and an ItemList of `EducationalOrganization` items (name, city, state; never an address). The source line under these posts is the registry's (`page({ src })`), and every post says a listing is self-certified, not a rating, and that websites are linked only as listed in the registry. `dateModified` is the list's "as of" date. Linked from the state hub ("Driver training"), the city hub (when the city has a CDL post), and "National lists" on home and `/states/`. No browser code reads `data/schools/`. Advice uses `advice(..., ['If you want to drive', 'If you hire drivers'])`.
- **Acceptance**: page type `schools` (the national post and each tested state's post, when built), default budget `BUDGET_OTHER` 47 KB; CA, the biggest, is about 21 KB gz of HTML (19 KB before school websites were linked).
- **ELDT facts used on the pages** (49 CFR 380, checked 2026-12-16): required since February 7, 2022 for a first Class A or B CDL, a B to A upgrade, and a first S, P or H endorsement; hazmat training is theory only; you may train and test in another state (FMCSA "Selecting a Provider"). Re-check when FMCSA changes the rule.
- **Featured or paid school spots** are income: not before the hosting decision (ROADMAP decision f).

## Operating authority (Motus, since 2026-12-16, owner approved)
- **Why**: FMCSA froze the legacy licensing file `6eyk-hxee` on 2026-05-14 (its description says so) when registration moved to Motus. Comparing it with Motus on 2026-12-16 (VT, GA, TX, by USDOT number): in GA 3,735 of 66,174 USDOT numbers in both files had another carrier-authority status in Motus (1,596 active then, inactive now; 957 the reverse) and 977 another liability amount; TX 8,902 of 140,611 and 2,881. Motus also has 3,050 TX and 1,070 GA companies with active authority the legacy file never got.
- **Files** (`scripts/authority.mjs`, all through build-data's `soda()`, so soda-fetch, the cache and the privacy check apply): per place (`state` phase) the official Motus Carrier file `inys-ebih` and the Motus Complete Carrier file `b7hi-urve`, both by `bus_state_code`; for each USDOT, docket and authority type the official row wins and the complete file fills the rest. Nationally (`global` phase) the pending involuntary suspension notices from `nnvr-vhtn` (effective after the data date; about 20,000).
- **Why both carrier files**: the official file holds only part of the registry (VT 181, GA 8,216, TX 24,475 USDOT numbers vs about 1,800, 68,800 and 147,500 in the complete file; inactive history mostly missing). Where both list a USDOT number they agree for 99.7% (GA 8,192 of 8,214, TX 24,406 of 24,471, VT 180 of 181; the rest look like the one-day gap between their updates). The complete file's description says it is "for controlled MOTUS validation and is not an official production publication": the source line on every company view names both files. If FMCSA drops `b7hi-urve`, the build fails at once (404); switch to `inys-ebih` alone only after checking how complete it has become.
- **Entry shape**: one entry per docket, `ops` = every authority on it (`{ type, status }`, status Active, Inactive, Pending or Withdrawn), kinds, hauls and the pending flag derived by `motusDerived()` in `assets/js/datalayout.js` (packed as `['M', docket, bits, bipdReq, bipdFile, ops, susp]`, types as indexes into `MOTUS_TYPES`: append new types, never reorder). `susp` = `{ served, effective }` of a pending suspension notice on an active authority. Older releases' shapes (legacy licensing entries and one-row Motus `'m'` entries, `authUnknown`) still decode and render.
- **What Motus does not have**: common vs contract carrier (shown as "Motor carrier"), and a "revocation pending" flag (the suspension notice replaces it, stated with its two dates). Amounts are whole dollars (the data dictionary says thousands; the values are not). Motus drops entities that never had any authority (GA: 22,091 legacy rows with every status N), so those show "No MC authority on file", the same thing.
- **On the site** (VT and GA build, 2026-12-16, active census carriers): GA 13,965 with an active authority (legacy file: 12,156; 2,335 active now that were not active in the legacy file, 526 the reverse), 716 with a pending suspension notice; VT 532 (legacy 515), 8 notices. No carrier is flagged `authUnknown` any more: a company with no Motus record really has none on file (for example USDOT 7501540, flagged before, is in neither Motus file). Largest carrier shard 18.4 KB gz, MC file 17.4 KB gz (caps 20 KB). Test: `node scripts/tests/authority.test.mjs`.
- **Known gap**: places are joined by the authority file's business state, so a company whose Motus business state differs from its census state is missed (GA 47 legacy-active carriers absent from GA's Motus rows, mostly moved states per the legacy record). Follow-up in TODO.

## Weekly history (since 2026-12-15, owner approved)
FMCSA only shows today's numbers, so the site saves a small summary every week; Tier 4 (fleet growth, fleet drops, survival) and every "up/down since" figure depend on it. **Start now: history cannot be rebuilt later.**
- **What is saved, in git**: `history/<YYYY>-W<NN>.json`, one minified file per ISO week of the **data date** (`meta.builtAt`, never the day the script ran), about 146 KB (64 KB gzipped). Fields: `week`, `dataDate`, `release` (the `data-*` tag), `sources` (each dataset's updated date), `window`, `newSince`, `cols` and rows for `us`, `states` (56 places) and `cities` (every city that passes `cityHasPage`, keyed by state and slug, `cityCols`): active carriers, power units (trucks), drivers, inspected carriers, inspections, driver and vehicle inspections and OOS counts (rolling 24-month window), crashes, killed, injured, new registrations in the 7 and 30 days before the data date (cities: 7 days). National inspections come from `meta.national`, as the pages show them. With two snapshots, `census.left` / `census.joined` count USDOT numbers that left or joined the active census per state (revocations are not in the data otherwise; a move between states counts in neither). Aggregates only: no per-company rows, no names, no personal data.
- **What is saved, outside git**: the per-carrier snapshot `snapshot-<YYYY>-W<NN>.json.gz` (`scripts/build-snapshot.mjs`): per active carrier only USDOT number, power units, drivers, status (`A`, or `O` with an out-of-service order), date added, safety rating, grouped by state. No names, DBA, city, address or contact. About 10.5 MB, attached to the GitHub Release `snap-<YYYY>-W<NN>`, never committed.
- **Regenerate**: `node scripts/build-history.mjs <dataDir> --tag <data-tag> [--snap cur.json.gz --prev-snap prev.json.gz]` and `node scripts/build-snapshot.mjs <dataDir> <out.json.gz> --tag <data-tag>`. Both only read `data/`. The same data writes the same bytes, so re-runs commit nothing. The generator refuses to overwrite a week file that holds newer data.
- **Workflow** `.github/workflows/weekly-history.yml` (Tuesdays 11:00 UTC and by hand): newest `data-*` release unpacked in the runner temp folder, snapshot, history file, bot commit of `history/<week>.json` only (fails if anything else is staged), upload to `snap-<week>`, then `gh workflow run deploy.yml` when a new week was saved (deploy.yml keeps the data-site-first order). `weekly-data.yml` dispatches it right after publishing each week's release (with `deploy=false`, since it deploys the site itself); the Tuesday 11:00 schedule (after the staged deadline) is the safety net and commits nothing when that week is already saved. Staged releases are dated by their Saturday anchor, so each lands in that Saturday's ISO week, and a weekly window whose ISO week already has a release is skipped. A January 1 release saves its own week (for 2027: `2026-W53`; the weekly window of Saturday January 2 is then skipped). Only when January 1 is a Sunday (next: 2034) does it share an ISO week with the Saturday release before it and replace that week's file with newer data; decide then.
- **On the site** (`build-pages.mjs`, `HISTORY_DIR` overrides the folder for local tests): only files with an older data date than the build count. Week over week = the newest earlier file within 35 days, year over year = the file closest to 364 days back (within 10). Shown with both dates: the ticker (US carriers and US trucks), the home and state hub tiles (carriers in %, neutral colour; vehicle and driver OOS in points, red up, green down) and a dated note under the tiles. A state hub gets a "week to week" table once 4+ weeks within 9 exist. With one week saved nothing is shown: never a fake 0%.
- **Privacy rule for anything added here**: aggregates in git, per-carrier facts only in the release snapshot and only the six columns above. Never add names, cities of single carriers, addresses, phones, emails or officers to either.

## Adding a new list or post type (end to end)
1. Add a ROADMAP row and a TODO item. Decide the minimums first ("not enough data" below them) and the formula, and check the book's warnings for it.
2. Data: add a `ranking(slug, group, kind, title, description, list, opts)` call in `scripts/build-data.mjs` (beside `biggest`, `safest`, `cargo-*`). The description is the visible method: write it so a reader can check it. Use an existing `kind` (`safest`, `size`, `improved`, `miles`, `cargo`) where you can; a new `kind` also needs its columns in `columns()` and its advice in `listAdvice()` in `scripts/build-pages.mjs`.
3. Pages: `build-pages.mjs` turns every list with a count into a post at `rankingPagePath(st, slug)` (`assets/js/paths.js`). Put the slug in `LIST_ORDER` if it should win the duplicate check over other lists. Every new sentence comes from the data and drops itself when its figure is missing.
4. A new page kind (not a list): add its builder in `build-pages.mjs`, its JSON-LD (Article, BreadcrumbList, FAQPage from the visible FAQ, ItemList for ranked tables), its path helper in `paths.js`, its row in `pages.json` (the sitemap and `check-pages.mjs` read it), and any rule `check-pages.mjs` should enforce for it.
5. A new fixed page: add a row in `scripts/routes.mjs` and write the source at `<folder>/index.html` with `<base href="/">` and root-absolute links.
6. Links in: the footer (only links to pages that exist), hubs, related lists. The interactive view `/rankings/?st=&r=` reads the same data.
7. Run the pre-ship checklist, report what the quality bar cut (the build prints it), and how many bytes and files the site grew by.

## Pre-ship checklist (every change, before reporting done)
- [ ] Build like deploy into a scratch folder (Local preview section) and `check-pages.mjs` passes.
- [ ] `node scripts/tests/datalayout.test.mjs` and the acceptance suite pass (budgets, data caps, privacy scan, typing test).
- [ ] Size: site under 1 GB by the deploy's byte count with room to spare; report the change in bytes and files. Page budgets in `tests/acceptance.mjs` (`BUDGET`) are only raised with the owner's OK, with the date in the comment.
- [ ] Screenshots of every changed page at 390 px and 1280 px, light and dark; no sideways scroll, nothing floating over text on phones, no page errors. Keep screenshots out of git.
- [ ] No em or en dashes and no emojis in anything a visitor reads, including strings built in browser JS (`noDash()` only covers build-pages output): `grep -rnP '[\x{2013}\x{2014}]' assets *.html */index.html scripts/build-pages.mjs`.
- [ ] Honest dates: no "today" stamps; `datePublished` from `published.json`, `dateModified` from the data date.
- [ ] Every new number has its date, source and, for crashes, the fault note; every minimum shows "not enough data" below it.
- [ ] TODO.md and docs/ROADMAP.md updated in the same commit.

## Pitfalls learned so far
- **FMCSA froze the legacy licensing file on 2026-05-14.** `6eyk-hxee` still shows a fresh "updated" date on Socrata (metadata), but its rows stopped changing; read a dataset's description, not only its date. Authority comes from Motus now ("Operating authority (Motus)"). The Motus datasets come in pairs: "Motus X" (official, partial so far) and "Motus Complete X" (every record, validation label); each has a daily-difference file and an "All With History" file, and the suspension file writes dockets with a hyphen (`MC-1221486`): compare dockets through `normDocket()`.
- **GitHub Pages 1 GB limit.** The site reached about 920 MB, nearly all of it data: carrier shards about 420 MB, search files about 175 MB, city files about 135 MB, violations about 30 MB; posts are only about 125 MB. That is why single-company pages were never added and why data moves to `data.dotdecoded.com`. Every 1 KB added to the shared footer costs about 4 MB across the site.
- **Query-string pages are not posts.** The interactive views (`/state/?st=`, `/city/?st=&city=`, `/rankings/?st=&r=`) are one HTML shell for every query, so Google saw them as thin duplicates. They are noindex, never in the sitemap, and send visitors on to the pre-rendered path page when one exists (`goToPage` in `paths.js`; `live=1` keeps the view).
- **Thin pages hurt the whole site.** A page is only written when the data says something specific (quality bar above). Never pad, never lower a threshold without reporting what it adds.
- **There is no `index.xml`.** `/sitemap.xml` (a plain urlset) is the one sitemap to submit in Search Console; `robots.txt` points to it. Both are written at deploy.
- **CORS for the data site.** Browsers fetch JSON cross-origin from `data.dotdecoded.com`; GitHub Pages sends `Access-Control-Allow-Origin: *`. Any new host must do the same, and local tests must point at the right data base (`--data-base`).
- **Generated pages are gitignored and built in CI.** `/state/*/`, `/city/*/`, `/us/`, `/states/`, `404.html`, the `.html` stubs, `pages.json`, sitemaps and robots.txt exist only in `_site`. Building into the repo folder leaves them around locally: never `git add` them, and use explicit paths in every commit.
- **Do not commit data.** `data/`, `snapshots/` and `*.json.gz` are gitignored; data ships as a release file. In `history/` only `<YYYY>-W<NN>.json` files are tracked (the `.gitignore` allow-rule). The old `build-data.yml` (it committed `data/` and `history/`) is retired, replaced by `weekly-data.yml`; its path stays in `.gitignore` so a leftover local copy can never be committed. Delete any local copy.
- **History cannot be rebuilt.** FMCSA publishes only today's figures. A week the workflow does not save is lost for good, so never delete or rewrite a committed `history/` file (fix the generator for later weeks instead), and never commit a fake or test week (use `HISTORY_DIR` with a scratch copy).
- **`<base href="/">` on fixed pages** makes `#x` resolve to `/#x`: write `/about/#sources`, and `location.pathname + '?...'` in `history.replaceState`.
- **"Newest data release" means newest `publishedAt`, not `createdAt`.** GitHub sets a release's `createdAt` to the date of the commit it points at, so two releases on the same `main` commit tie and an older commit sorts first. `deploy.yml`, `weekly-history.yml` and `weekly-data.yml` sort by `publishedAt`; the data site's own deploy (dotdecoded-data) still sorts by `createdAt` when run without a tag (TODO), so pass `-f tag=` when running it by hand.
- **New Year titles.** Every "(YEAR)" in post titles, h1s, descriptions, Article headlines, og:title and the sitemap lastmod comes from one place: `YEAR = BUILT.slice(0, 4)` in `build-pages.mjs`, where `BUILT` is the data date (`meta.builtAt`). There is no other year in titles (fixed pages and browser `document.title` carry none; the generated footer year uses the same `YEAR`). So titles flip only when data dated in the new year is deployed: `weekly-data.yml` has a New Year window (January 1 00:00 to January 3 00:00 UTC, runs every 20 minutes, 4 parallel fetch jobs; the cycle's anchor and so the data date are on or after 00:00 January 1) for that (verified 2026-12-16 with a faked `builtAt` of 2027-01-01: 3,869 pages say "(2027)", none "(2026)", check-pages passes). If the New Year cycle misses its deadline, the weekly window takes over and titles keep the old year until the next good release: never stamp the year from the clock, the figures are that data's.
- **Socrata throttling on runners (2026-12-16).** GitHub runners share IPs, so anonymous Socrata calls get 429 and 503 in long runs. The first `weekly-data.yml` dry run (49874850802) aborted at CA after 5 quick retries (4 to 60 s). Since then `scripts/soda-fetch.mjs` (used by `build-data.mjs` and `build-violations.mjs`): retries 429/503, other 5xx, 408, timeouts, network errors and broken JSON up to `SODA_TRIES` (10) with jittered doubling backoff (no token: from about 5 s, each wait capped at `SODA_MAX_WAIT_MS` 300 s; token: from 2 s, 60 s cap), never sooner than `Retry-After` (seconds or date), pauses every concurrent request of the process on a throttle and widens the gap between requests (shrinks back on success), starts requests `SODA_DELAY_MS` apart (500 ms without a token, 0 with), and gives up a request once its waits would pass `SODA_RETRY_BUDGET_MS` (30 min). Any other 4xx fails at once (a bad query never gets retried). Tests: `node scripts/tests/soda-fetch.test.mjs` (local fake server, about 1 s). **The app token is strongly recommended**: anonymous runs are slower and can hit the step limits in `weekly-data.yml` (build-data 180 min, violations 100 min, job 355 of the hard 360) on a bad day; with the token the happy path has no delay. If a run fails on throttling anyway, re-run it later or add the token; do not raise `SODA_TRIES` blindly (the step limits are what keep the publish tail safe). The second dry run (49878427939, with these retries) still gave up at AZ after about 15 minutes of continuous 429/503: that is why the scheduled build became staged ("Staged weekly data"), where a part gives up after 6 minutes of throttling and a later run on a fresh runner retries it.
- **Socrata paging** without `$order` silently duplicates or drops rows; text-typed numbers need `::number`.
- **The registry's file name changes on every refresh** (`Location-List-<date>_<time>.xlsx`): never hard-code it; `build-schools.mjs` reads the link from `/Search`. A layout change makes the script fail on purpose.
- **Dashes in browser-built text** slip past `noDash()` (example: the season labels in `violations-page.js`, fixed 2026-12-16). Grep the JS too. A missing figure reads "n/a" (`core.js` formatters), never a lone dash; `sortable.js` already sorts "n/a" last.
- **`.sr-only` inside a scrolling box widens the page.** An absolutely positioned element is clipped by an `overflow` box only if that box (or something inside it) is its containing block; `.table-wrap` is `position: relative` for this. Without it the "below national" screen-reader text in off-screen columns pushed 390 px phones 65 px sideways.

## Way of working (branches, TODO, ROADMAP)
- Several agents may work at once, each on its own branch or git worktree. Work only in the folder and branch you were given; read other branches only with `git -C <dir> diff` or `git log <branch>`.
- Agents commit on their branch with explicit paths (never `git add -A` or `.`), and check `git diff --cached` before each commit. The coordinator reviews, merges and pushes. **Never push or merge to `main` without the owner's go**; a push to `main` deploys the live site.
- Every change that finishes a TODO or ROADMAP item marks it done with the date (`[x] (YYYY-MM-DD)` in TODO.md, **done** in the ROADMAP status) in the same commit. New work gets a TODO item, and a ROADMAP row if it is a feature, before it starts.
- When the owner overrides the book, add it to "Decisions since the book" in docs/ROADMAP.md with the date, and to this file if it changes how to work.
- Don't commit `data/`, snapshots, screenshots, generated pages or the retired `build-data.yml` workflow. `history/` takes only the weekly summary files (the bot commits them; a seed or fix by hand uses an explicit path).
- Raw downloads, caches and backups live in `/Users/gradikayamba/dotdecoded-cache/`, outside the site folder.

## Next: the blog layer (not built yet; ROADMAP "Other ideas")
Owner direction 2026-12-15: a `/blog/` index (newest first, excerpts, paginated plain HTML), topic hubs (By state, Rankings, New companies, National facts), standalone national question posts where the data answers with a meaningful table (most carriers, highest/lowest OOS, most crashes per carrier, most new companies this week/month, biggest US fleets, state vs neighbours), "Related posts" at the bottom of every post, `/feed.xml` with honest dates (published.json and data dates), `Blog`/`BlogPosting` schema, and latest posts on the home page. Same quality bar and size limit.
